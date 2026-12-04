import { json, sha256 } from "./manifest.ts";

type FieldLike = {
  name?: string;
  type?: string;
  relationTo?: string | string[];
  hasMany?: boolean;
  fields?: FieldLike[];
  blocks?: { slug: string; fields: FieldLike[] }[];
  tabs?: { name?: string; fields: FieldLike[] }[];
};
type SchemaConfig = {
  collections: { slug: string; fields: unknown[]; versions?: unknown; upload?: unknown; folders?: unknown }[];
  globals: { slug: string; fields: unknown[] }[];
};
export type IdMaps = Record<string, Record<string, number>>;

const collections = ["payload-folders", "media", "themes", "pages"];
const globals = ["header", "footer", "site-settings"];

function fieldContract(field: FieldLike): unknown {
  return {
    name: field.name,
    type: field.type,
    relationTo: field.relationTo,
    hasMany: field.hasMany,
    fields: field.fields?.map(fieldContract),
    blocks: field.blocks?.map((block) => ({ slug: block.slug, fields: block.fields.map(fieldContract) })),
    tabs: field.tabs?.map((tab) => ({ name: tab.name, fields: tab.fields.map(fieldContract) })),
  };
}

export function schemaFingerprint(config: SchemaConfig): string {
  const collectionContract = collections.map((slug) => {
    const collection = config.collections.find((item) => item.slug === slug);
    if (!collection) throw new Error(`Collection ausente do schema: ${slug}`);
    return {
      slug,
      fields: (collection.fields as FieldLike[]).map(fieldContract),
      versions: slug === "pages" ? Boolean(collection.versions) : false,
      upload: slug === "media" ? Boolean(collection.upload) : false,
      folders: Boolean(collection.folders),
    };
  });
  const globalContract = globals.map((slug) => {
    const global = config.globals.find((item) => item.slug === slug);
    if (!global) throw new Error(`Global ausente do schema: ${slug}`);
    return { slug, fields: (global.fields as FieldLike[]).map(fieldContract) };
  });
  return sha256(json({ collections: collectionContract, globals: globalContract }));
}

export function fieldsFor(config: SchemaConfig, slug: string): FieldLike[] {
  const entry = [...config.collections, ...config.globals].find((item) => item.slug === slug);
  if (!entry) throw new Error(`Entidade ausente do schema: ${slug}`);
  return entry.fields as FieldLike[];
}

function mapOne(value: unknown, slug: string, maps: IdMaps, fieldPath: string): unknown {
  if (value === null || value === undefined || value === "") return value;
  const id = typeof value === "object" && value && "id" in value
    ? (value as { id: unknown }).id
    : value;
  if ((typeof id !== "number" && typeof id !== "string") || !/^\d+$/.test(String(id)))
    throw new Error(`Referência inválida em ${fieldPath}.`);
  const mapped = maps[slug]?.[String(id)];
  if (!mapped) throw new Error(`Referência ausente em ${fieldPath}: ${slug} ${String(id)}.`);
  return mapped;
}

function embedded(value: unknown, maps: IdMaps, fieldPath: string): unknown {
  if (Array.isArray(value)) return value.map((item, i) => embedded(item, maps, `${fieldPath}[${i}]`));
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const result = Object.fromEntries(
    Object.entries(record).map(([key, item]) => [key, embedded(item, maps, `${fieldPath}.${key}`)]),
  );
  if (typeof record.relationTo === "string" && "value" in record && maps[record.relationTo])
    result.value = mapOne(record.value, record.relationTo, maps, `${fieldPath}.value`);
  return result;
}

function transformFields(
  data: Record<string, unknown>,
  fields: FieldLike[],
  maps: IdMaps,
  parentPath: string,
): Record<string, unknown> {
  const result = { ...data };
  for (const field of fields) {
    if (!field.name) {
      if (field.fields) Object.assign(result, transformFields(result, field.fields, maps, parentPath));
      if (field.tabs) {
        for (const tab of field.tabs) {
          if (tab.name && result[tab.name] && typeof result[tab.name] === "object")
            result[tab.name] = transformFields(result[tab.name] as Record<string, unknown>, tab.fields, maps, `${parentPath}.${tab.name}`);
          else if (!tab.name) Object.assign(result, transformFields(result, tab.fields, maps, parentPath));
        }
      }
      continue;
    }
    const value = result[field.name];
    if (value === undefined || value === null) continue;
    const fieldPath = `${parentPath}.${field.name}`;
    if (field.type === "relationship" || field.type === "upload") {
      if (typeof field.relationTo === "string")
        result[field.name] = Array.isArray(value)
          ? value.map((item) => mapOne(item, field.relationTo as string, maps, fieldPath))
          : mapOne(value, field.relationTo, maps, fieldPath);
      else if (Array.isArray(field.relationTo))
        result[field.name] = embedded(value, maps, fieldPath);
    } else if (field.type === "blocks" && Array.isArray(value)) {
      result[field.name] = value.map((item, i) => {
        if (!item || typeof item !== "object") throw new Error(`Block inválido em ${fieldPath}[${i}].`);
        const block = item as Record<string, unknown>;
        const definition = field.blocks?.find((option) => option.slug === block.blockType);
        if (!definition) throw new Error(`Block desconhecido em ${fieldPath}: ${String(block.blockType)}.`);
        return transformFields(block, definition.fields, maps, `${fieldPath}[${i}]`);
      });
    } else if (field.type === "array" && Array.isArray(value) && field.fields) {
      result[field.name] = value.map((item, i) =>
        item && typeof item === "object"
          ? transformFields(item as Record<string, unknown>, field.fields!, maps, `${fieldPath}[${i}]`)
          : item,
      );
    } else if (field.type === "group" && field.fields && typeof value === "object") {
      result[field.name] = transformFields(value as Record<string, unknown>, field.fields, maps, fieldPath);
    } else if (field.type === "richText") {
      result[field.name] = embedded(value, maps, fieldPath);
    }
  }
  return result;
}

export function mapReferences(
  config: SchemaConfig,
  slug: string,
  data: Record<string, unknown>,
  maps: IdMaps,
): Record<string, unknown> {
  return transformFields(data, fieldsFor(config, slug), maps, slug);
}
