import { createRequire } from "node:module";
import { sha256, json } from "./manifest.ts";

export function databaseFingerprint(uri: string): string {
  const target = new URL(uri);
  if (!["postgres:", "postgresql:"].includes(target.protocol))
    throw new Error("O snapshot exige PostgreSQL.");
  return sha256(json([
    target.hostname,
    target.port || "5432",
    target.pathname,
    target.searchParams.get("schema") || "public",
    target.searchParams.get("options") || "",
  ]));
}

export async function openSnapshotRuntime(actorId?: number) {
  if (!process.env.NODE_ENV) Object.assign(process.env, { NODE_ENV: "development" });
  const { loadEnvConfig } = createRequire(import.meta.url)("@next/env") as typeof import("@next/env");
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
    info: () => {}, error: () => {},
  });
  const uri = process.env.DATABASE_URI;
  if (!uri) throw new Error("Defina DATABASE_URI explicitamente.");
  const target = databaseFingerprint(uri);
  if (process.env.PAYLOAD_DROP_DATABASE === "true")
    throw new Error("PAYLOAD_DROP_DATABASE não pode estar habilitado.");
  process.env.DISABLE_PAYLOAD_HMR = "true";

  const [{ default: pg }, { postgresAdapter }, { getPayload, createLocalReq }, { default: configPromise }] =
    await Promise.all([
      import("pg"),
      import("@payloadcms/db-postgres"),
      import("payload"),
      import("../../payload.config.ts"),
    ]);
  const pools: InstanceType<typeof pg.Pool>[] = [];
  const held = new Set<import("pg").PoolClient>();
  class SnapshotPool extends pg.Pool {
    constructor(options: import("pg").PoolConfig) {
      super(options);
      pools.push(this);
      this.on("acquire", (client) => held.add(client));
      this.on("release", (_error, client) => held.delete(client));
    }
  }
  const adapter = postgresAdapter({
    pool: { connectionString: uri },
    push: false,
    disableCreateDatabase: true,
    extensions: [],
    pg: { ...pg, Pool: SnapshotPool },
  });
  const config = await configPromise;
  config.db = { ...adapter, allowIDOnCreate: false, name: "postgres" };
  const closeDatabase = async () => {
    for (const client of held) client.release();
    await Promise.all(pools.map((pool) => pool.end()));
  };
  let payload: Awaited<ReturnType<typeof getPayload>>;
  try {
    payload = await getPayload({ config, key: `snapshot-${Date.now()}-${Math.random()}` });
  } catch (error) {
    await closeDatabase();
    throw error;
  }
  try {
    let req: Awaited<ReturnType<typeof createLocalReq>> | undefined;
    if (actorId !== undefined) {
      const actor = await payload.findByID({ collection: "users", id: actorId, depth: 0 });
      if (actor.role !== "admin") throw new Error("Executor deve ser um Admin existente.");
      req = await createLocalReq({ user: { ...actor, collection: "users" } }, payload);
    }
    // Read each target to confirm the physical schema exists before any restore write.
    for (const slug of ["payload-folders", "media", "themes", "pages"] as const)
      await payload.find({ collection: slug, limit: 1, depth: 0, overrideAccess: true });
    for (const slug of ["header", "footer", "site-settings"] as const)
      await payload.findGlobal({ slug, depth: 0, overrideAccess: true });
    return {
      payload,
      config,
      req,
      uri,
      target,
      close: async () => {
        try { await payload.destroy(); } finally { await closeDatabase(); }
      },
    };
  } catch (error) {
    await payload.destroy();
    await closeDatabase();
    throw error;
  }
}

export async function appliedMigrations(uri: string): Promise<string[]> {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: uri });
  await client.connect();
  try {
    const table = await client.query<{ name: string }>(
      "SELECT to_regclass('payload_migrations') AS name",
    );
    if (!table.rows[0]?.name) return [];
    const result = await client.query<{ name: string }>(
      "SELECT name FROM payload_migrations ORDER BY name",
    );
    return result.rows.map((row) => row.name);
  } finally {
    await client.end();
  }
}
