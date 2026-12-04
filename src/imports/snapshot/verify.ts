import { readSnapshot, type SnapshotData } from "./manifest.ts";
import { mapReferences, type IdMaps } from "./relations.ts";

export function sourceIdMaps(data: SnapshotData): IdMaps {
  const entries = (items: { id: number }[]) =>
    Object.fromEntries(items.map((item) => [String(item.id), item.id]));
  return {
    "payload-folders": entries(data.folders),
    media: entries(data.media),
    themes: entries(data.themes),
    pages: entries(data.pages),
  };
}

export async function verifySnapshot(root: string) {
  const result = await readSnapshot(root);
  const { data } = result;
  const maps = sourceIdMaps(data);
  const { default: config } = await import("../../payload.config.ts");
  const schema = await config;
  const foldersById = new Map(data.folders.map((folder) => [folder.id, folder]));

  for (const folder of data.folders) {
    if (typeof folder.data.name !== "string" || !folder.data.name)
      throw new Error(`Pasta ${folder.id} sem nome.`);
    if (folder.data.folder != null && !maps["payload-folders"][String(folder.data.folder)])
      throw new Error(`Pasta pai ausente: ${folder.id}.`);
    const visited = new Set<number>([folder.id]);
    let parent = folder.data.folder;
    while (parent != null) {
      const id = Number(parent);
      if (visited.has(id)) throw new Error(`Ciclo na hierarquia da pasta ${folder.id}.`);
      visited.add(id);
      parent = foldersById.get(id)?.data.folder;
    }
  }
  if (new Set(data.media.map((item) => item.file)).size !== data.media.length)
    throw new Error("Arquivos de mídia duplicados no snapshot.");
  for (const item of data.media) {
    if (typeof item.data.filename !== "string" ||
        item.file !== `media/${item.data.filename}`)
      throw new Error(`Arquivo da mídia ${item.id} não corresponde ao filename.`);
    if (item.data.folder != null && !maps["payload-folders"][String(item.data.folder)])
      throw new Error(`Pasta da mídia ${item.id} ausente.`);
    mapReferences(schema, "media", item.data, maps);
  }
  for (const item of data.themes) mapReferences(schema, "themes", item.data, maps);
  const slugs = data.pages.map((page) => page.draft?.slug ?? page.published?.slug);
  if (new Set(slugs).size !== slugs.length)
    throw new Error("Slugs de páginas duplicados no snapshot.");
  for (const page of data.pages) {
    if (page.published && page.published._status !== "published")
      throw new Error(`Estado publicado inválido na página ${page.id}.`);
    if (page.draft && page.draft._status !== "draft")
      throw new Error(`Estado de rascunho inválido na página ${page.id}.`);
    if (page.published?.slug !== (page.draft?.slug ?? page.published?.slug))
      throw new Error(`Slugs divergentes na página ${page.id}.`);
    for (const version of [page.published, page.draft])
      if (version) {
        if (typeof version.slug !== "string" || typeof version.title !== "string")
          throw new Error(`Página ${page.id} sem título ou slug.`);
        mapReferences(schema, "pages", version, maps);
      }
  }
  for (const slug of ["header", "footer", "site-settings"] as const)
    if (data.globals[slug].present)
      mapReferences(schema, slug, data.globals[slug].data, maps);
  return result;
}
