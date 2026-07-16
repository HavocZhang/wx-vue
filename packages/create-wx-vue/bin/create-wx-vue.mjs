#!/usr/bin/env node

import { runCli } from "../src/index.mjs";

runCli().catch((error) => {
  console.error(`create-wx-vue: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
