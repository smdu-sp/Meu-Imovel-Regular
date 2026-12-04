import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";

export const dataFiles = [
  "data/folders.json",
  "data/media.json",
  "data/themes.json",
  "data/pages.json",
  "data/globals.json",
] as const;

export type SnapshotRecord = { id: number; data: Record<string, unknown> };
export type SnapshotMedia = SnapshotRecord & { file: string };
export type SnapshotPage = {
  id: number;
  published: Record<string, unknown> | null;
  draft: Record<string, unknown> | null;
};
export type SnapshotGlobal = { present: boolean; data: Record<string, unknown> };
export type SnapshotData = {
  folders: SnapshotRecord[];
  media: SnapshotMedia[];
  themes: SnapshotRecord[];
  pages: SnapshotPage[];
  globals: Record<"header" | "footer" | "site-settings", SnapshotGlobal>;
};
export type SnapshotManifest = {
  version: 1;
  generatedAt: string;
  sourceLabel: string;
  schemaFingerprint: string;
  migrations: string[];
  counts: Record<string, number>;
  checksums: Record<string, string>;
  manifestHash: string;
};

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stable(item)]),
    );
  return value;
}

export const json = (value: unknown) => JSON.stringify(stable(value), null, 2) + "\n";

export function stripDocument(doc: Record<string, unknown>): Record<string, unknown> {
  const excluded = new Set([
    "id", "createdAt", "updatedAt", "url", "thumbnailURL", "sizes",
    "globalType", "documentsAndFolders", "_isLocked", "_userEditing",
  ]);
  return Object.fromEntries(
    Object.entries(doc).filter(([key]) => !excluded.has(key)),
  );
}

export function manifestHash(manifest: Pick<SnapshotManifest, "schemaFingerprint" | "checksums">) {
  return sha256(json({
    version: 1,
    schemaFingerprint: manifest.schemaFingerprint,
    checksums: manifest.checksums,
  }));
}

export function safePackagePath(root: string, relative: string): string {
  if (
    !relative || relative.includes("\\") || relative.startsWith("/") ||
    relative.split("/").some((part) => !part || part === "." || part === ".." || part.includes(":"))
  ) throw new Error(`Caminho inválido no snapshot: ${relative}`);
  const target = path.resolve(root, ...relative.split("/"));
  const within = path.relative(path.resolve(root), target);
  if (!within || within.startsWith("..") || path.isAbsolute(within))
    throw new Error(`Caminho fora do snapshot: ${relative}`);
  return target;
}

async function readRegularFile(root: string, relative: string): Promise<Buffer> {
  const target = safePackagePath(root, relative);
  const stat = await lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error(`Arquivo inválido no snapshot: ${relative}`);
  const resolvedRoot = await realpath(root);
  const resolvedFile = await realpath(target);
  const within = path.relative(resolvedRoot, resolvedFile);
  if (!within || within.startsWith("..") || path.isAbsolute(within))
    throw new Error(`Arquivo fora do snapshot: ${relative}`);
  return readFile(target);
}

function assertRecords(value: unknown, name: string): asserts value is SnapshotRecord[] {
  if (!Array.isArray(value)) throw new Error(`${name} precisa ser uma lista.`);
  const ids = new Set<number>();
  for (const item of value) {
    if (!item || typeof item !== "object" || !Number.isSafeInteger(item.id) || item.id < 1 ||
        !item.data || typeof item.data !== "object" || Array.isArray(item.data) || ids.has(item.id))
      throw new Error(`${name} contém documento inválido ou ID duplicado.`);
    ids.add(item.id);
  }
}

export async function readSnapshot(root: string): Promise<{ manifest: SnapshotManifest; data: SnapshotData }> {
  const manifest = JSON.parse((await readRegularFile(root, "snapshot-manifest.json")).toString("utf8")) as SnapshotManifest;
  if (!manifest || manifest.version !== 1 || typeof manifest.schemaFingerprint !== "string" ||
      !manifest.schemaFingerprint || typeof manifest.sourceLabel !== "string" || !manifest.sourceLabel ||
      !Array.isArray(manifest.migrations) ||
      manifest.migrations.some((name) => typeof name !== "string") ||
      !manifest.checksums || typeof manifest.checksums !== "object" ||
      Array.isArray(manifest.checksums) ||
      Object.values(manifest.checksums).some((hash) => !/^[a-f0-9]{64}$/.test(hash)) ||
      manifest.manifestHash !== manifestHash(manifest))
    throw new Error("Manifesto do snapshot inválido ou alterado.");
  const paths = Object.keys(manifest.checksums);
  if (paths.length < dataFiles.length || dataFiles.some((file) => !paths.includes(file)))
    throw new Error("Arquivos de dados obrigatórios ausentes do manifesto.");
  const files = new Map<string, Buffer>();
  for (const relative of paths) {
    const bytes = await readRegularFile(root, relative);
    if (sha256(bytes) !== manifest.checksums[relative])
      throw new Error(`SHA-256 divergente: ${relative}`);
    files.set(relative, bytes);
  }
  const parse = (name: string) => JSON.parse(files.get(`data/${name}.json`)!.toString("utf8")) as unknown;
  const folders = parse("folders");
  const media = parse("media");
  const themes = parse("themes");
  const pages = parse("pages");
  const globals = parse("globals");
  assertRecords(folders, "folders");
  assertRecords(media, "media");
  assertRecords(themes, "themes");
  if (!Array.isArray(pages) || pages.some((page) =>
    !page || !Number.isSafeInteger(page.id) || page.id < 1 ||
    (page.published == null && page.draft == null)))
    throw new Error("pages contém documento inválido.");
  if (new Set(pages.map((page) => page.id)).size !== pages.length)
    throw new Error("pages contém ID duplicado.");
  const globalData = globals as Record<string, SnapshotGlobal> | null;
  if (!globalData || typeof globalData !== "object" ||
      ["header", "footer", "site-settings"].some((slug) =>
        !globalData[slug] || typeof globalData[slug].present !== "boolean" ||
        !globalData[slug].data || typeof globalData[slug].data !== "object"))
    throw new Error("globals inválido.");
  for (const item of media as SnapshotMedia[]) {
    if (typeof item.file !== "string" || !item.file.startsWith("media/") || !paths.includes(item.file))
      throw new Error(`Mídia ${item.id} sem arquivo no pacote.`);
  }
  const data = { folders, media, themes, pages, globals } as SnapshotData;
  const counts = {
    folders: folders.length, media: media.length, themes: themes.length,
    pages: pages.length, globals: Object.values(globalData).filter((item) => item.present).length,
  };
  if (Object.entries(counts).some(([key, count]) => manifest.counts?.[key] !== count))
    throw new Error("Contagens do snapshot divergentes.");
  return { manifest, data };
}
