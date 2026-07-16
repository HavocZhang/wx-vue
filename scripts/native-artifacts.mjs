import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NapiCli } from "@napi-rs/cli";

const root = path.resolve(fileURLToPath(new URL("../packages/native", import.meta.url)));
const npmDirectory = path.join(root, "npm");

for (const entry of await readdir(npmDirectory, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const platformDirectory = path.join(npmDirectory, entry.name);
  for (const file of await readdir(platformDirectory, { withFileTypes: true })) {
    if (file.isFile() && (file.name.endsWith(".node") || file.name.endsWith(".wasm"))) {
      await rm(path.join(platformDirectory, file.name), { force: true });
    }
  }
}

await new NapiCli().artifacts({ cwd: root, outputDir: ".", npmDir: "npm" });
