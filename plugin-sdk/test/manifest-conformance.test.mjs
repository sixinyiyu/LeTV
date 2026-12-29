// The JS manifest mirror (src/manifest.mjs) must agree with the host (ext/tv-native), the one
// source of truth. This runs a corpus of manifests through both — the mirror, and the engine's
// `tv-plugin <file> manifest` — and asserts they give the same result or the same error, for
// unsuffixed texts and for a language. Needs the engine (built on demand); skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { tempDir } from "../src/util.mjs";
import { parseManifest, ManifestError } from "../src/manifest.mjs";
import { call, engine } from "../src/engine.mjs";

const HEAD = { id: "demo", name: "Demo", version: 1, api: 2 };
/** A manifest file whose declaration block holds `value` as JSON. */
const wrap = (value) => {
  const json = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const body = json.split("\n").map((line) => `// ${line}`);
  return ["// ==LeTVPlugin==", ...body, "// ==/LeTVPlugin=="].join("\n") + "\n";
};
const withHead = (extra) => ({ ...HEAD, ...extra });

const CASES = {
  "a plain catalog": withHead({ provides: ["catalog"] }),
  "a label of several words": withHead({
    provides: ["catalog"],
    settings: [{ name: "TOKEN", kind: "secret", label: "API  read  token" }],
  }),
  "a select with options": withHead({
    provides: ["catalog"],
    settings: [
      {
        name: "REGION",
        kind: "select",
        label: "Region",
        options: [
          { value: "cn", label: "Mainland China" },
          { value: "us", label: "United States" },
        ],
      },
    ],
  }),
  "a source with fields and a login": withHead({
    provides: ["source"],
    fields: [{ name: "url", kind: "url", label: "Address" }],
    settings: [{ name: "COOKIE", kind: "secret", label: "Cookie" }],
    login: { kind: "qrcode", field: "COOKIE" },
  }),
  "a resolver with matches": withHead({ provides: ["resolver"], matches: ["example.com", "*.cdn.example.net"] }),
  "hosts and an image referer": withHead({
    provides: ["catalog"],
    hosts: ["API.Example.COM", "b.example.net"],
    imageReferer: "https://img.example.com/",
  }),
  "bilingual texts": withHead({
    provides: ["source"],
    description: "中文",
    fields: [
      {
        name: "region",
        kind: "select",
        label: "地区",
        options: [{ value: "cn", label: "中国" }],
      },
    ],
    translations: { en: { name: "Demo EN", description: "English", options: { region: { cn: "China" } } } },
  }),
  // Errors
  "no provides": withHead({}),
  "an unknown capability": withHead({ provides: ["catalogue"] }),
  "a field without source": withHead({ provides: ["catalog"], fields: [{ name: "url", kind: "url", label: "Address" }] }),
  "a resolver without match": withHead({ provides: ["resolver"] }),
  "a duplicate setting": withHead({
    provides: ["catalog"],
    settings: [{ name: "A", kind: "text" }],
    fields: [{ name: "A", kind: "text" }],
  }),
  "a select without options": withHead({ provides: ["catalog"], settings: [{ name: "A", kind: "select", label: "A" }] }),
  "an optional bool": withHead({ provides: ["catalog"], settings: [{ name: "A", kind: "bool", optional: true }] }),
  "a login on a missing field": withHead({ provides: ["source"], login: { kind: "qrcode", field: "NOPE" } }),
  "a login into a bool": withHead({
    provides: ["catalog"],
    settings: [{ name: "COOKIE", kind: "bool", label: "Use" }],
    login: { kind: "qrcode", field: "COOKIE" },
  }),
  "a login into a select": withHead({
    provides: ["catalog"],
    settings: [{ name: "C", kind: "select", label: "Pick", options: [{ value: "a", label: "A" }] }],
    login: { kind: "qrcode", field: "C" },
  }),
  "a login of an unknown method": withHead({
    provides: ["catalog"],
    settings: [{ name: "C", kind: "secret", label: "Cookie" }],
    login: { kind: "password", field: "C" },
  }),
  "a login naming no item": withHead({ provides: ["catalog"], login: { kind: "qrcode" } }),
  "a login into a url": withHead({
    provides: ["catalog"],
    settings: [{ name: "C", kind: "url", label: "Address" }],
    login: { kind: "qrcode", field: "C" },
  }),
  "a bad language tag": withHead({ provides: ["catalog"], translations: { english: { name: "Demo" } } }),
  "an unknown translated setting": withHead({
    provides: ["catalog"],
    translations: { en: { settings: { MISSING: "Label" } } },
  }),
  "an unknown translated choice": withHead({
    provides: ["catalog"],
    settings: [{ name: "R", kind: "select", options: [{ value: "cn" }] }],
    translations: { en: { options: { R: { jp: "Japan" } } } },
  }),
  "a mistyped field": withHead({ provides: ["catalog"], settings: [{ name: "A", kind: "text", optional: "yes" }] }),
};

// Whole files: id / api / version and malformed blocks the body cannot express.
const FILES = {
  "a newer api": wrap({ ...HEAD, api: 3, provides: ["catalog"] }),
  "a bad id": wrap({ ...HEAD, id: "Bad Id", provides: ["catalog"] }),
  "no end marker": "// ==LeTVPlugin==\n// {\"id\":\"d\"}\n",
  "a non-comment line in the block": "// ==LeTVPlugin==\n// {\"id\":\"d\"}\nconst x = 1;\n// ==/LeTVPlugin==\n",
  "invalid JSON in the block": "// ==LeTVPlugin==\n// { not json }\n// ==/LeTVPlugin==\n",
  "a JSON array instead of an object": "// ==LeTVPlugin==\n// [1, 2]\n// ==/LeTVPlugin==\n",
  "no block": "const x = 1;\n",
};

let available = true;
try {
  engine();
} catch {
  available = false;
}

const dir = available ? tempDir("tvp-conformance") : "";

/** The engine's manifest result, as { value } or { error }. */
async function fromEngine(source, language) {
  const file = path.join(dir, "p.js");
  writeFileSync(file, source);
  const r = await call(file, "manifest", language ? [language] : []);
  return r.ok ? { value: r.value } : { error: r.error };
}

/** The mirror's result, in the same shape (the mirror returns the same JSON shape the engine prints). */
function fromMirror(source, language) {
  try {
    return { value: JSON.parse(JSON.stringify(parseManifest(source, language))) };
  } catch (e) {
    if (e instanceof ManifestError) return { error: `Invalid plugin manifest: ${e.message}` };
    throw e;
  }
}

const corpus = { ...Object.fromEntries(Object.entries(CASES).map(([k, v]) => [k, wrap(v)])), ...FILES };

for (const [name, source] of Object.entries(corpus)) {
  test(name, { skip: available ? false : "engine not available" }, async () => {
    for (const language of [undefined, "en"]) {
      const engineResult = await fromEngine(source, language);
      const mirror = fromMirror(source, language);
      assert.deepEqual(mirror, engineResult, `${name} (${language ?? "default"})`);
    }
  });
}
