import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Payload, PayloadRequest } from "payload";
import { json, safePackagePath, sha256, stripDocument, type SnapshotData, type SnapshotManifest, type SnapshotRecord } from "./manifest.ts";
import { mapReferences, schemaFingerprint } from "./relations.ts";
import { appliedMigrations, openSnapshotRuntime } from "./runtime.ts";
import { openRestoreState, type RestoreState } from "./state.ts";
import { verifySnapshot } from "./verify.ts";

type Entity = "payload-folders" | "media" | "themes" | "pages";
type Doc = Record<string, unknown> & { id: number };
type SnapshotWriter = {
  create(args: Record<string, unknown>): Promise<Doc>;
  update(args: Record<string, unknown>): Promise<Doc>;
  updateGlobal(args: Record<string, unknown>): Promise<Record<string, unknown>>;
};

const digest = (doc: Record<string, unknown>) => sha256(json(stripDocument(doc)));
const same = (a: unknown, b: unknown) => json(a) === json(b);

function matches(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected))
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((item, index) => matches(actual[index], item));
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") return false;
    return Object.entries(expected).every(([key, value]) =>
      key === "id" || matches((actual as Record<string, unknown>)[key], value),
    );
  }
  return same(actual, expected);
}

async function current(payload: Payload, collection: Entity, id: number, draft = false): Promise<Doc> {
  return await payload.findByID({ collection, id, draft, depth: 0, overrideAccess: true }) as unknown as Doc;
}

function pendingEntity(pending?: string): string | undefined {
  if (!pending) return undefined;
  if (pending.startsWith("media-link:")) return `media:${pending.slice(11)}`;
  if (pending.startsWith("page-published:")) return `pages:${pending.slice(15)}`;
  if (pending.startsWith("page-draft:")) return `pages:${pending.slice(11)}`;
  return pending;
}

async function validateCheckpoint(
  payload: Payload,
  state: RestoreState,
  manifest: SnapshotManifest,
  data: SnapshotData,
) {
  const mediaById = new Map(data.media.map((item) => [String(item.id), item]));
  for (const [slug, entries] of Object.entries(state.maps)) {
    for (const [sourceId, targetId] of Object.entries(entries)) {
      const key = `${slug}:${sourceId}`;
      if (pendingEntity(state.pending) === key) continue;
      const doc = await current(payload, slug as Entity, targetId, slug === "pages");
      if (state.hashes[key] && digest(doc) !== state.hashes[key])
        throw new Error(`Documento restaurado foi alterado: ${key}.`);
      if (slug === "media") {
        const item = mediaById.get(sourceId);
        if (!item || typeof doc.filename !== "string") throw new Error(`Mídia restaurada inválida: ${sourceId}.`);
        const file = safePackagePath(path.resolve(process.cwd(), "media"), doc.filename);
        if (sha256(await readFile(file)) !== manifest.checksums[item.file])
          throw new Error(`Arquivo restaurado foi alterado: ${item.file}.`);
      }
    }
  }
  for (const [slug, expected] of Object.entries(state.hashes)) {
    if (!slug.startsWith("global:")) continue;
    if (state.pending === slug) continue;
    const doc = await payload.findGlobal({ slug: slug.slice(7) as "header" | "footer" | "site-settings", depth: 0, overrideAccess: true });
    if (digest(doc as unknown as Record<string, unknown>) !== expected)
      throw new Error(`Global restaurado foi alterado: ${slug}.`);
  }
  for (const [sourceId, expected] of Object.entries(state.publishedHashes)) {
    if (state.pending === `page-published:${sourceId}`) continue;
    const targetId = state.maps.pages[sourceId];
    const doc = await current(payload, "pages", targetId, false);
    if (digest(doc) !== expected)
      throw new Error(`Versão publicada foi alterada: página ${sourceId}.`);
  }
}

async function assertEmpty(payload: Payload) {
  for (const collection of ["payload-folders", "media", "themes", "pages"] as const) {
    const found = await payload.find({ collection, limit: 1, depth: 0, overrideAccess: true });
    if (found.totalDocs) throw new Error(`Destino já possui ${collection}; restauração recusada.`);
  }
  for (const slug of ["header", "footer", "site-settings"] as const) {
    const doc = await payload.findGlobal({ slug, depth: 0, overrideAccess: true });
    if (Number.isSafeInteger((doc as { id?: number }).id))
      throw new Error(`Global ${slug} já possui conteúdo; restauração recusada.`);
  }
}

async function findOne(payload: Payload, collection: Entity, where: Record<string, unknown>): Promise<Doc | undefined> {
  const found = await payload.find({ collection, where: where as Parameters<Payload["find"]>[0]["where"], limit: 2, depth: 0, draft: collection === "pages", overrideAccess: true });
  if (found.docs.length > 1) throw new Error(`Destino ambíguo: ${collection}.`);
  return found.docs[0] as unknown as Doc | undefined;
}

function folderOrder(items: SnapshotRecord[]): SnapshotRecord[] {
  const ordered: SnapshotRecord[] = [];
  const remaining = new Map(items.map((item) => [item.id, item]));
  while (remaining.size) {
    const count = remaining.size;
    for (const [id, item] of remaining) {
      if (item.data.folder == null || !remaining.has(Number(item.data.folder))) {
        ordered.push(item);
        remaining.delete(id);
      }
    }
    if (remaining.size === count) throw new Error("Ciclo na hierarquia de pastas.");
  }
  return ordered;
}

export async function restoreSnapshot(
  input: string,
  stateDir: string,
  actorId: number,
  label: string,
) {
  const started = Date.now();
  const root = path.resolve(input);
  const stateRoot = path.resolve(stateDir);
  if (stateRoot === root || stateRoot.startsWith(root + path.sep))
    throw new Error("--state-dir não pode ficar dentro do pacote.");
  const { manifest, data } = await verifySnapshot(root);
  const runtime = await openSnapshotRuntime(actorId);
  try {
    const { payload, config, req } = runtime;
    const writer = payload as unknown as SnapshotWriter;
    if (!req) throw new Error("Administrador executor ausente.");
    if (schemaFingerprint(config) !== manifest.schemaFingerprint)
      throw new Error("Schema do destino incompatível com o snapshot.");
    const targetMigrations = await appliedMigrations(runtime.uri);
    if (manifest.migrations.length && targetMigrations.length &&
        !same(targetMigrations, manifest.migrations))
      throw new Error("Migrations aplicadas divergem do snapshot.");
    const checkpoint = await openRestoreState(stateRoot, runtime.target, manifest.manifestHash, label);
    try {
      const { state, save } = checkpoint;
      if (!checkpoint.existing) {
        await assertEmpty(payload);
        await save();
      } else {
        await validateCheckpoint(payload, state, manifest, data);
      }
      const createdThisRun = { folders: 0, media: 0, themes: 0, pages: 0 };
      if (state.completed) return {
        mode: "apply", completed: true, noOp: true, validation: "passed", pending: [],
        counts: manifest.counts, createdThisRun, durationMs: Date.now() - started,
      };
      const done = new Set(state.done);
      const step = async (key: string, action: (wasPending: boolean) => Promise<void>) => {
        if (done.has(key)) return;
        if (state.pending && state.pending !== key)
          throw new Error(`Checkpoint pendente inesperado: ${state.pending}.`);
        const wasPending = state.pending === key;
        state.pending = key;
        await save();
        await action(wasPending);
        state.done.push(key);
        done.add(key);
        delete state.pending;
        await save();
      };
      const write = { req: req as PayloadRequest, overrideAccess: false as const, depth: 0 as const };

      for (const item of folderOrder(data.folders)) {
        const key = `payload-folders:${item.id}`;
        await step(key, async (wasPending) => {
          const parent = item.data.folder == null ? undefined : state.maps["payload-folders"][String(item.data.folder)];
          const expected = { ...item.data, folder: parent ?? null };
          const existing = wasPending ? await findOne(payload, "payload-folders", {
            and: [
              { name: { equals: item.data.name } },
              { folder: parent ? { equals: parent } : { exists: false } },
            ],
          }) : undefined;
          if (existing && !matches(existing, expected)) throw new Error(`Pasta pendente alterada: ${item.id}.`);
          const doc = existing ?? await writer.create({ collection: "payload-folders", data: expected, ...write });
          if (!existing) createdThisRun.folders++;
          state.maps["payload-folders"][String(item.id)] = doc.id;
          state.hashes[key] = digest(doc);
        });
      }
      for (const item of data.media) {
        const key = `media:${item.id}`;
        await step(key, async (wasPending) => {
          const filePath = safePackagePath(root, item.file);
          const folder = item.data.folder == null ? undefined : state.maps["payload-folders"][String(item.data.folder)];
          const metadata: Record<string, unknown> = { ...item.data, folder: folder ?? null };
          delete metadata.parentMedia;
          delete metadata.filename;
          delete metadata.mimeType;
          delete metadata.filesize;
          delete metadata.width;
          delete metadata.height;
          delete metadata.focalX;
          delete metadata.focalY;
          const existing = wasPending ? await findOne(payload, "media", { filename: { equals: item.data.filename } }) : undefined;
          if (existing) {
            const destination = safePackagePath(path.resolve(process.cwd(), "media"), String(existing.filename));
            if (!matches(existing, metadata) || sha256(await readFile(destination)) !== manifest.checksums[item.file])
              throw new Error(`Mídia pendente alterada: ${item.id}.`);
          }
          const doc = existing ?? await writer.create({ collection: "media", data: metadata, filePath, ...write });
          if (!existing) createdThisRun.media++;
          state.maps.media[String(item.id)] = doc.id;
          state.hashes[key] = digest(doc);
        });
      }
      for (const item of data.media.filter((media) => media.data.parentMedia != null)) {
        const key = `media-link:${item.id}`;
        await step(key, async () => {
          const id = state.maps.media[String(item.id)];
          const parentMedia = state.maps.media[String(item.data.parentMedia)];
          const before = await current(payload, "media", id);
          const doc = before.parentMedia === parentMedia ? before :
            await writer.update({ collection: "media", id, data: { parentMedia }, ...write });
          state.hashes[`media:${item.id}`] = digest(doc);
        });
      }
      for (const item of data.themes) {
        const key = `themes:${item.id}`;
        await step(key, async (wasPending) => {
          const expected = mapReferences(config, "themes", item.data, state.maps);
          const existing = wasPending ? await findOne(payload, "themes", { name: { equals: expected.name } }) : undefined;
          if (existing && !matches(existing, expected)) throw new Error(`Tema pendente alterado: ${item.id}.`);
          const doc = existing ?? await writer.create({ collection: "themes", data: expected, ...write });
          if (!existing) createdThisRun.themes++;
          state.maps.themes[String(item.id)] = doc.id;
          state.hashes[key] = digest(doc);
        });
      }
      for (const item of data.pages) {
        const key = `pages:${item.id}`;
        await step(key, async (wasPending) => {
          const source = item.draft ?? item.published!;
          const minimum = {
            title: source.title, slug: source.slug,
            lifecycleStatus: source.lifecycleStatus ?? "active",
            layout: [], _status: "draft",
          };
          const existing = wasPending ? await findOne(payload, "pages", { slug: { equals: source.slug } }) : undefined;
          if (existing && (existing.slug !== source.slug || existing.title !== source.title))
            throw new Error(`Página pendente alterada: ${item.id}.`);
          const doc = existing ?? await writer.create({ collection: "pages", data: minimum, draft: true, ...write });
          if (!existing) createdThisRun.pages++;
          state.maps.pages[String(item.id)] = doc.id;
          state.hashes[key] = digest(doc);
        });
      }
      for (const item of data.pages) {
        const id = state.maps.pages[String(item.id)];
        if (item.published) {
          await step(`page-published:${item.id}`, async () => {
            const expected = mapReferences(config, "pages", item.published!, state.maps);
            const before = await current(payload, "pages", id, false);
            const doc = matches(before, expected) ? before :
              await writer.update({ collection: "pages", id, data: expected, draft: false, ...write });
            state.publishedHashes[String(item.id)] = digest(doc);
            state.hashes[`pages:${item.id}`] = digest(await current(payload, "pages", id, true));
          });
        }
        if (item.draft) {
          await step(`page-draft:${item.id}`, async () => {
            const expected = mapReferences(config, "pages", item.draft!, state.maps);
            const before = await current(payload, "pages", id, true);
            const doc = matches(before, expected) ? before :
              await writer.update({ collection: "pages", id, data: expected, draft: true, ...write });
            state.hashes[`pages:${item.id}`] = digest(doc);
          });
        }
      }
      for (const slug of ["header", "footer", "site-settings"] as const) {
        if (!data.globals[slug].present) continue;
        const key = `global:${slug}`;
        await step(key, async () => {
          const expected = mapReferences(config, slug, data.globals[slug].data, state.maps);
          const before = await payload.findGlobal({ slug, depth: 0, overrideAccess: true });
          const doc = matches(before, expected) ? before :
            await writer.updateGlobal({
              slug, data: expected,
              context: slug === "header" ? { wordpressImportHeaderDraftLinks: true } : {},
              ...write,
            });
          state.hashes[key] = digest(doc as Record<string, unknown>);
        });
      }
      await validateCheckpoint(payload, state, manifest, data);
      state.completed = true;
      await save();
      return {
        mode: "apply", completed: true, noOp: false, validation: "passed", pending: [],
        counts: manifest.counts, createdThisRun, durationMs: Date.now() - started,
      };
    } finally {
      await checkpoint.close();
    }
  } finally {
    await runtime.close();
  }
}
