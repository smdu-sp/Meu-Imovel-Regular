import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { dataFiles, json, manifestHash, readSnapshot, sha256 } from "./manifest.ts";
import { mapReferences } from "./relations.ts";
import { snapshotArguments } from "./run.ts";
import { openRestoreState } from "./state.ts";

test("snapshot rejects a changed binary and paths outside its package", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mir-snapshot-"));
  try {
    await mkdir(path.join(root, "data"));
    await mkdir(path.join(root, "media"));
    const values = [[], [], [], [], {
      header: { present: false, data: {} },
      footer: { present: false, data: {} },
      "site-settings": { present: false, data: {} },
    }];
    const checksums: Record<string, string> = {};
    for (let i = 0; i < dataFiles.length; i++) {
      const bytes = json(values[i]);
      await writeFile(path.join(root, ...dataFiles[i].split("/")), bytes);
      checksums[dataFiles[i]] = sha256(bytes);
    }
    await writeFile(path.join(root, "media", "test.png"), "original");
    checksums["media/test.png"] = sha256("original");
    const manifest = {
      version: 1, generatedAt: "2026-12-04T00:00:00.000Z", sourceLabel: "test",
      schemaFingerprint: "schema", migrations: [],
      counts: { folders: 0, media: 0, themes: 0, pages: 0, globals: 0 },
      checksums,
      manifestHash: manifestHash({ schemaFingerprint: "schema", checksums }),
    };
    const file = path.join(root, "snapshot-manifest.json");
    await writeFile(file, json(manifest));
    await readSnapshot(root);
    await writeFile(path.join(root, "media", "test.png"), "changed");
    await assert.rejects(readSnapshot(root), /SHA-256 divergente/);
    await writeFile(path.join(root, "media", "test.png"), "original");
    manifest.checksums["../outside"] = sha256("missing");
    manifest.manifestHash = manifestHash(manifest);
    await writeFile(file, json(manifest));
    await assert.rejects(readSnapshot(root), /Caminho inválido/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("nested block, array, group and rich text relationships remap and validate", () => {
  const config = {
    collections: [{ slug: "pages", fields: [{ name: "layout", type: "blocks", blocks: [{
      slug: "example", fields: [
        { name: "image", type: "upload", relationTo: "media" },
        { name: "items", type: "array", fields: [{ name: "page", type: "relationship", relationTo: "pages" }] },
        { name: "content", type: "richText" },
      ],
    }] }] }],
    globals: [],
  };
  const data = { layout: [{
    blockType: "example", image: 1, items: [{ page: 2 }],
    content: { root: { children: [{ type: "upload", relationTo: "media", value: 1 }] } },
  }] };
  const mapped = mapReferences(config, "pages", data, { media: { "1": 51 }, pages: { "2": 72 } });
  const block = (mapped.layout as Record<string, unknown>[])[0];
  assert.equal(block.image, 51);
  assert.equal((block.items as { page: number }[])[0].page, 72);
  assert.equal(((block.content as { root: { children: { value: number }[] } }).root.children[0]).value, 51);
  assert.throws(() => mapReferences(config, "pages", data, { media: {}, pages: { "2": 72 } }), /Referência ausente/);
});

test("restore checkpoint is locked, persisted and tied to target and package", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mir-snapshot-state-"));
  try {
    const first = await openRestoreState(root, "target", "package", "local");
    first.state.maps.pages["1"] = 10;
    await first.save();
    await assert.rejects(openRestoreState(root, "target", "package", "local"), /em execução/);
    await first.close();
    await writeFile(path.join(root, "execution.lock"), json({ pid: 999999999 }));
    const second = await openRestoreState(root, "target", "package", "local");
    assert.equal(second.state.maps.pages["1"], 10);
    await second.close();
    await assert.rejects(openRestoreState(root, "other", "package", "local"), /incompatível/);
    assert.match(await readFile(path.join(root, "restore-state.json"), "utf8"), /"pages"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot CLI keeps verify offline and requires explicit apply identity", () => {
  assert.equal(snapshotArguments(["restore", "--dry-run"]).command, "restore");
  assert.equal(snapshotArguments(["verify"]).command, "verify");
  assert.throws(() => snapshotArguments(["restore", "--apply"]), /actor-id/);
  assert.throws(() => snapshotArguments(["restore", "--apply", "--actor-id", "1", "--target-label", "local", "--dry-run"]));
  assert.throws(() => snapshotArguments(["restore", "--force"]));
});
