// Type-checks the built-in plugins (ext/tv-native/plugins) and the example one (plugin-sdk/examples) against plugin-sdk/tv-plugin.d.ts.
// It uses the TypeScript compiler `nsh check` downloads (run `nsh check` once first); TV_TSC names another one.
//
// Usage: node tools/check-plugins.mjs (exits non-zero on type errors)
import path from "node:path";
import { typescriptCompiler } from "./lib/nsh.mjs";
import { main, repo, run } from "./lib/run.mjs";

main(() => {
  const tsc = process.env.TV_TSC || typescriptCompiler();
  if (!tsc) throw new Error("TypeScript compiler not found: run nsh check once (it downloads one) or set TV_TSC");
  run(tsc, ["-p", path.join(repo, "plugin-sdk", "tsconfig.json")]);
  console.log("plugin types check out");
});
