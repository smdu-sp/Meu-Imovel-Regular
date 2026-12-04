import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { json } from "./manifest.ts";
import type { IdMaps } from "./relations.ts";

export type RestoreState = {
  version: 1;
  target: string;
  manifestHash: string;
  label: string;
  maps: IdMaps;
  done: string[];
  hashes: Record<string, string>;
  publishedHashes: Record<string, string>;
  pending?: string;
  completed: boolean;
};

async function replaceFile(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= 6 || !["EACCES", "EBUSY", "EPERM"].includes((error as NodeJS.ErrnoException).code || ""))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt));
    }
  }
}

export async function openRestoreState(directory: string, target: string, manifestHash: string, label: string) {
  await mkdir(directory, { recursive: true });
  const lockPath = path.join(directory, "execution.lock");
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(lockPath, "wx");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    let pid: number;
    try {
      pid = (JSON.parse(await readFile(lockPath, "utf8")) as { pid: number }).pid;
    } catch {
      throw new Error("Restauração em uso ou lock pendente; confira a execução anterior.");
    }
    if (!Number.isSafeInteger(pid) || pid < 1)
      throw new Error("Lock da restauração inválido; confira a execução anterior.");
    try {
      process.kill(pid, 0);
      throw new Error("Restauração já está em execução.");
    } catch (check) {
      if ((check as NodeJS.ErrnoException).code !== "ESRCH") throw check;
    }
    await unlink(lockPath);
    handle = await open(lockPath, "wx");
  }
  const file = path.join(directory, "restore-state.json");
  try {
    await handle.writeFile(json({ pid: process.pid, startedAt: new Date().toISOString() }));
    let existing = false;
    let state: RestoreState;
    try {
      state = JSON.parse(await readFile(file, "utf8")) as RestoreState;
      existing = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      state = {
        version: 1, target, manifestHash, label,
        maps: { "payload-folders": {}, media: {}, themes: {}, pages: {} },
        done: [], hashes: {}, publishedHashes: {}, completed: false,
      };
    }
    if (state.version !== 1 || state.target !== target || state.manifestHash !== manifestHash ||
        !state.maps || !Array.isArray(state.done) || !state.hashes || !state.publishedHashes)
      throw new Error("Checkpoint incompatível com o banco ou pacote; use outro --state-dir.");
    const save = async () => {
      const tmp = file + ".tmp";
      await writeFile(tmp, json(state), { mode: 0o600 });
      await replaceFile(tmp, file);
    };
    return {
      state, existing, save,
      close: async () => {
        await handle.close();
        await unlink(lockPath);
      },
    };
  } catch (error) {
    await handle.close();
    await unlink(lockPath);
    throw error;
  }
}
