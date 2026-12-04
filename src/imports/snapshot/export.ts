import { copyFile, lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  dataFiles, json, manifestHash, safePackagePath, sha256, stripDocument,
  type SnapshotData, type SnapshotManifest, type SnapshotMedia, type SnapshotPage,
  type SnapshotRecord,
} from "./manifest.ts";
import { schemaFingerprint } from "./relations.ts";
import { appliedMigrations, openSnapshotRuntime } from "./runtime.ts";
import { verifySnapshot } from "./verify.ts";

const asRecord = (value: unknown) => value as Record<string, unknown> & { id: number };
const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;

export async function exportSnapshot(output: string, sourceLabel: string) {
  if (!sourceLabel.trim()) throw new Error("Informe --target-label para a origem.");
  const runtime = await openSnapshotRuntime();
  const root = path.resolve(output);
  const staging = `${root}.building-${process.pid}-${Date.now()}`;
  const mediaRoot = path.resolve(process.cwd(), "media");
  try {
    const { payload, config } = runtime;
    const find = async (collection: "payload-folders" | "media" | "themes" | "pages", draft = false) =>
      (await payload.find({ collection, depth: 0, pagination: false, draft, overrideAccess: true })).docs.map(asRecord);
    const [folderDocs, mediaDocs, themeDocs, publishedDocs, latestDocs, header, footer, settings] =
      await Promise.all([
        find("payload-folders"), find("media"), find("themes"),
        find("pages"), find("pages", true),
        payload.findGlobal({ slug: "header", depth: 0, overrideAccess: true }),
        payload.findGlobal({ slug: "footer", depth: 0, overrideAccess: true }),
        payload.findGlobal({ slug: "site-settings", depth: 0, overrideAccess: true }),
      ]);
    const records = (docs: ReturnType<typeof asRecord>[]): SnapshotRecord[] =>
      docs.map((doc) => ({ id: doc.id, data: stripDocument(doc) })).sort(byId);
    const published = new Map(publishedDocs.filter((doc) => doc._status === "published").map((doc) => [doc.id, doc]));
    const latest = new Map(latestDocs.map((doc) => [doc.id, doc]));
    const pageIds = [...new Set([...published.keys(), ...latest.keys()])].sort((a, b) => a - b);
    const pages: SnapshotPage[] = pageIds.map((id) => ({
      id,
      published: published.get(id) ? stripDocument(published.get(id)!) : null,
      draft: latest.get(id)?._status === "draft" ? stripDocument(latest.get(id)!) : null,
    }));
    const media: SnapshotMedia[] = mediaDocs.map((doc) => {
      if (typeof doc.filename !== "string" || path.basename(doc.filename) !== doc.filename ||
          doc.filename === "." || doc.filename === "..")
        throw new Error(`Filename inválido na mídia ${doc.id}.`);
      return { id: doc.id, data: stripDocument(doc), file: `media/${doc.filename}` };
    }).sort(byId);
    if (new Set(media.map((item) => item.file)).size !== media.length)
      throw new Error("Mídias com filename duplicado não podem ser exportadas.");
    const global = (doc: unknown) => {
      const record = doc as Record<string, unknown>;
      return { present: Number.isSafeInteger(record.id), data: stripDocument(record) };
    };
    const data: SnapshotData = {
      folders: records(folderDocs), media, themes: records(themeDocs), pages,
      globals: {
        header: global(header), footer: global(footer), "site-settings": global(settings),
      },
    };
    await mkdir(path.join(staging, "data"), { recursive: true });
    await mkdir(path.join(staging, "media"), { recursive: true });
    const payloads: Record<string, unknown> = {
      "data/folders.json": data.folders,
      "data/media.json": data.media,
      "data/themes.json": data.themes,
      "data/pages.json": data.pages,
      "data/globals.json": data.globals,
    };
    const checksums: Record<string, string> = {};
    for (const relative of dataFiles) {
      const bytes = json(payloads[relative]);
      await writeFile(safePackagePath(staging, relative), bytes, { mode: 0o600 });
      checksums[relative] = sha256(bytes);
    }
    for (const item of media) {
      const source = safePackagePath(mediaRoot, String(item.data.filename));
      const stat = await lstat(source);
      if (!stat.isFile() || stat.isSymbolicLink())
        throw new Error(`Mídia inválida no storage: ${item.file}`);
      const destination = safePackagePath(staging, item.file);
      await copyFile(source, destination);
      checksums[item.file] = sha256(await readFile(destination));
    }
    const fingerprint = schemaFingerprint(config);
    const manifest: SnapshotManifest = {
      version: 1,
      generatedAt: new Date().toISOString(),
      sourceLabel,
      schemaFingerprint: fingerprint,
      migrations: await appliedMigrations(runtime.uri),
      counts: {
        folders: data.folders.length, media: media.length, themes: data.themes.length,
        pages: pages.length,
        globals: Object.values(data.globals).filter((item) => item.present).length,
      },
      checksums,
      manifestHash: manifestHash({ schemaFingerprint: fingerprint, checksums }),
    };
    await writeFile(path.join(staging, "snapshot-manifest.json"), json(manifest), { mode: 0o600 });
    await verifySnapshot(staging);
    try {
      const current = await verifySnapshot(root);
      if (current.manifest.manifestHash !== manifest.manifestHash)
        throw new Error("Já existe outro snapshot nesse diretório. Use --output para um novo pacote.");
      return current.manifest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await mkdir(path.dirname(root), { recursive: true });
    await rename(staging, root);
    return manifest;
  } finally {
    await rm(staging, { recursive: true, force: true });
    await runtime.close();
  }
}
