import { parseArgs } from "node:util";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { exportSnapshot } from "./export.ts";
import { restoreSnapshot } from "./restore.ts";
import { verifySnapshot } from "./verify.ts";

export function snapshotArguments(args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: {
      input: { type: "string" },
      output: { type: "string" },
      "state-dir": { type: "string" },
      "target-label": { type: "string" },
      "actor-id": { type: "string" },
      "dry-run": { type: "boolean" },
      apply: { type: "boolean" },
    },
  });
  const command = positionals[0];
  if (positionals.length !== 1 || !["export", "verify", "restore"].includes(command))
    throw new Error("Use export, verify ou restore.");
  if (values.apply && values["dry-run"])
    throw new Error("--apply e --dry-run são incompatíveis.");
  if (command === "export" && (!values["target-label"] || values.apply || values["dry-run"] ||
      values["actor-id"] || values.input || values["state-dir"]))
    throw new Error("Export exige --target-label e aceita somente --output.");
  if (command === "verify" && (values.apply || values["dry-run"] || values["actor-id"] ||
      values["target-label"] || values.output || values["state-dir"]))
    throw new Error("Verify aceita apenas --input.");
  if (command === "restore" && values.output)
    throw new Error("Restore não aceita --output.");
  if (command === "restore" && !values.apply && (values["actor-id"] || values["target-label"] || values["state-dir"]))
    throw new Error("Restore offline aceita somente --input e --dry-run.");
  if (command === "restore" && values.apply &&
      (!/^[1-9]\d*$/.test(values["actor-id"] || "") || !values["target-label"]))
    throw new Error("Restore --apply exige --actor-id e --target-label.");
  return { command, ...values };
}

export async function runSnapshot(args = process.argv.slice(2), print = true) {
  const options = snapshotArguments(args);
  const input = options.input || ".local/payload-snapshot";
  let result: Record<string, unknown>;
  if (options.command === "export") {
    const manifest = await exportSnapshot(options.output || ".local/payload-snapshot", options["target-label"]!);
    result = {
      mode: "export", completed: true,
      output: path.resolve(options.output || ".local/payload-snapshot"),
      manifestHash: manifest.manifestHash, counts: manifest.counts,
    };
  } else if (options.command === "verify" || !options.apply) {
    const { manifest } = await verifySnapshot(input);
    result = {
      mode: options.command === "verify" ? "verify" : "dry-run",
      completed: true, input: path.resolve(input),
      manifestHash: manifest.manifestHash, counts: manifest.counts,
    };
  } else {
    result = await restoreSnapshot(
      input,
      options["state-dir"] || ".local/payload-snapshot-state",
      Number(options["actor-id"]),
      options["target-label"]!,
    );
  }
  if (print) console.log(JSON.stringify(result, null, 2));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runSnapshot().catch((error) => {
    console.error(String(error instanceof Error ? error.message : "Falha no snapshot.")
      .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[destino omitido]"));
    process.exitCode = 1;
  });
}
