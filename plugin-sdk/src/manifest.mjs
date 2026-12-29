// Reading and validating the `// ==LeTVPlugin==` declaration block in pure JavaScript.
//
// The host (`ext/tv-native/src/domain/plugin.rs`) owns these rules: mirroring them here lets
// `tvp build`, `check`, `dev`, and `publish` work without the engine binary or a Rust toolchain.
// Messages match the English strings in `locales/manifest.json` word for word; drift is caught by
// `test/manifest-conformance.test.mjs` against `tv-plugin <file> manifest`.
import { CliError } from "./util.mjs";

/** The plugin API version this SDK speaks; the manifest's `api` must equal it. */
export const API_VERSION = 2;

/** The extension points a plugin can provide (`provides`). */
export const CAPABILITIES = ["catalog", "source", "resolver", "theme", "live", "music"];

const KINDS = ["text", "secret", "url", "bool", "select"];
const TEXTUAL = ["text", "secret", "url"];
const BEGIN = "==LeTVPlugin==";
const END = "==/LeTVPlugin==";

/**
 * Why a manifest is invalid: the reason shown after "Invalid plugin manifest: ".
 * Extends {@link CliError} so commands report it as one line rather than a stack trace.
 */
export class ManifestError extends CliError {}

const invalid = (reason) => {
  throw new ManifestError(reason);
};

const comment = (line) => {
  const trimmed = line.trim();
  return trimmed.startsWith("//") ? trimmed.slice(2).trim() : null;
};

/** Splits source into lines matching Rust's `str::lines` (no trailing empty line after final LF). */
const sourceLines = (source) => {
  const lines = source.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

const validName = (name) => /^[A-Za-z][A-Za-z0-9_]*$/.test(name);
const languageTag = (tag) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/.test(tag);
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const domains = (value) => value.split(/\s+/).filter(Boolean).map(asciiLower);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const jsonType = (key, expected) => invalid(`${key}: expected ${expected}`);

const textValue = (value, key) => {
  if (typeof value !== "string") jsonType(key, "string");
  return value;
};

const optionalText = (object, key) => {
  const value = object[key];
  if (value === undefined || value === null) return null;
  const text = textValue(value, key).trim();
  return text || null;
};

const stringList = (object, key) => {
  const value = object[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) jsonType(key, "array of strings");
  return value.map((item) => textValue(item, key));
};

const positiveValue = (object, key) => {
  const value = object[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0 || value > 0xffffffff) {
    invalid(`${key} should be a positive integer`);
  }
  return value;
};

/**
 * The raw declaration block of a plugin source: its text (including both markers) and line bounds,
 * or null when there is no block.
 */
export function findBlock(source) {
  const lines = sourceLines(source);
  const start = lines.findIndex((l) => comment(l) === BEGIN);
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && comment(l) === END);
  if (end < 0) return { text: lines.slice(start).join("\n"), start, end: lines.length - 1, closed: false };
  return { text: lines.slice(start, end + 1).join("\n"), start, end, closed: true };
}

/** Parses one `settings[]` / `fields[]` JSON object. `what` is `setting` or `field`. */
function parseField(value, what) {
  if (!isObject(value)) jsonType(what, "object");
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!validName(name)) invalid(`${what}: a name starts with a letter and holds letters, digits and _`);
  const kind = typeof value.kind === "string" ? value.kind : "";
  if (!KINDS.includes(kind)) invalid(`${what} ${name}: the type should be text, secret, url, bool or select`);
  let optional = false;
  if (value.optional !== undefined && value.optional !== null) {
    if (typeof value.optional !== "boolean") jsonType("optional", "boolean");
    optional = value.optional;
  }
  if (optional && !TEXTUAL.includes(kind)) {
    invalid(`${what} ${name}: bool and select always have a default and cannot be optional`);
  }
  let label = name;
  if (typeof value.label === "string" && value.label.trim()) label = value.label.trim();
  else if (value.label !== undefined && value.label !== null && typeof value.label !== "string") {
    jsonType("label", "string");
  }
  let rawOptions = [];
  if (Array.isArray(value.options)) rawOptions = value.options;
  else if (value.options !== undefined && value.options !== null) jsonType("options", "array");
  const options = [];
  for (const item of rawOptions) {
    if (!isObject(item)) invalid('options entries should be { "value": "...", "label": "..." }');
    const optionValue = typeof item.value === "string" ? item.value.trim() : "";
    if (!optionValue) invalid('options entries should be { "value": "...", "label": "..." }');
    let optionLabel = optionValue;
    if (typeof item.label === "string" && item.label.trim()) optionLabel = item.label.trim();
    else if (item.label !== undefined && item.label !== null && typeof item.label !== "string") {
      invalid('options entries should be { "value": "...", "label": "..." }');
    }
    if (options.some((o) => o.value === optionValue)) {
      invalid(`${name}: the choice “${optionValue}” appears twice`);
    }
    options.push({ value: optionValue, label: optionLabel });
  }
  if (kind !== "select" && options.length > 0) invalid(`${name}: only select settings have options`);
  if (kind === "select" && options.length === 0) {
    invalid(`The select setting ${name} declares its choices with options`);
  }
  return { name, kind, label, optional, options };
}

function parseFields(value, what) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) jsonType(what, "array");
  return value.map((item) => parseField(item, what));
}

function parseProvides(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) jsonType("provides", "array of strings");
  const provides = [];
  for (const item of value) {
    const word = textValue(item, "provides");
    if (!CAPABILITIES.includes(word)) invalid(`provides does not know “${word}”`);
    if (!provides.includes(word)) provides.push(word);
  }
  return provides;
}

function parseLogin(value) {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) jsonType("login", "object");
  const kind = value.kind === undefined || value.kind === null ? "" : textValue(value.kind, "login.kind");
  if (kind !== "qrcode") invalid(`login does not know “${kind}” (only qrcode)`);
  const field = typeof value.field === "string" ? value.field.trim() : "";
  if (!field) {
    invalid('login should name the setting the credentials go in: { "kind": "qrcode", "field": "NAME" }');
  }
  return { kind, field };
}

function parseTranslationLabels(entry, key, labels, language) {
  const value = entry[key];
  if (value === undefined || value === null) return;
  if (!isObject(value)) jsonType(key, "object");
  const form = `translations.${key} (${language}) should map names to display text`;
  for (const [name, rawLabel] of Object.entries(value)) {
    const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
    if (!validName(name) || !label) invalid(form);
    labels.push([key, name, label]);
  }
}

function parseTranslations(value) {
  const translations = new Map();
  if (value === undefined || value === null) return translations;
  if (!isObject(value)) jsonType("translations", "object");
  for (const [language, raw] of Object.entries(value)) {
    if (!languageTag(language)) invalid(`Not a language tag: ${language}`);
    if (!isObject(raw)) jsonType("translations", "object");
    const block = { name: null, description: null, labels: [], options: [] };
    for (const key of ["name", "description"]) {
      const text = raw[key];
      if (text === undefined || text === null) continue;
      if (typeof text !== "string") jsonType(`translations.${key}`, "string");
      block[key] = text.trim() || null;
    }
    parseTranslationLabels(raw, "settings", block.labels, language);
    parseTranslationLabels(raw, "fields", block.labels, language);
    if (raw.options !== undefined && raw.options !== null) {
      if (!isObject(raw.options)) jsonType("translations.options", "object");
      const form = `translations.options (${language}) should map names to display text`;
      for (const [name, rawGroup] of Object.entries(raw.options)) {
        if (!isObject(rawGroup)) invalid(form);
        for (const [option, rawLabel] of Object.entries(rawGroup)) {
          const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
          if (!label) invalid(form);
          block.options.push([name, option, label]);
        }
      }
    }
    translations.set(asciiLower(language), block);
  }
  return translations;
}

/** Validates cross-field manifest invariants. */
function finish(d) {
  if (!d.id || !/^[a-z0-9\-_.]+$/.test(d.id)) invalid("id should be lowercase letters, digits, -, _ and .");
  if (!d.name) invalid("No name");
  if (d.version === null) invalid("No version (a positive integer)");
  if (d.api === null) invalid("No api (the plugin API version)");
  if (d.api > API_VERSION) {
    invalid(`The plugin needs API version ${d.api} and the app supports up to ${API_VERSION}: update the app`);
  }
  if (d.api < API_VERSION) {
    invalid(`The plugin uses the old API version ${d.api} and the app needs ${API_VERSION}: update the plugin`);
  }
  if (d.provides.length === 0) invalid("No provides (catalog, source, live, music, resolver or theme)");
  if (d.imageReferer && !/^https?:\/\//.test(d.imageReferer)) invalid("imageReferer should be an http(s) address");
  if (d.fields.length > 0 && !d.provides.includes("source") && !d.provides.includes("live") && !d.provides.includes("music")) {
    invalid("fields is only for plugins providing source, live or music");
  }
  if (d.provides.includes("resolver") && d.matches.length === 0) {
    invalid("A plugin providing resolver declares the addresses it resolves with matches");
  }

  let login = null;
  if (d.login) {
    const inSettings = d.settings.find((f) => f.name === d.login.field);
    const found = inSettings ?? d.fields.find((f) => f.name === d.login.field);
    if (!found) invalid(`login: no setting “${d.login.field}”`);
    if (!TEXTUAL.includes(found.kind)) {
      invalid(`login: the setting “${d.login.field}” should be textual (text, secret, url)`);
    }
    login = { kind: d.login.kind, field: d.login.field, level: inSettings ? "plugin" : "instance" };
  }

  const all = [...d.settings, ...d.fields];
  const names = all.map((f) => f.name).sort();
  const duplicate = names.find((n, i) => i > 0 && names[i - 1] === n);
  if (duplicate) invalid(`The setting “${duplicate}” appears twice`);

  // Every translated label and option must reference an existing item/choice
  for (const [language, t] of d.translations) {
    for (const [level, name] of t.labels) {
      const items = level === "settings" ? d.settings : d.fields;
      if (!items.some((f) => f.name === name)) {
        invalid(`translations.${level}.${name} (${language}): no such item`);
      }
    }
    for (const [name, value] of t.options) {
      const item = all.find((f) => f.name === name);
      if (!item?.options.some((o) => o.value === value)) {
        invalid(`translations.options.${name}.${value} (${language}): no such choice`);
      }
    }
  }

  return {
    manifest: {
      id: d.id,
      name: d.name,
      version: d.version,
      api: d.api,
      provides: d.provides,
      description: d.description,
      hosts: d.hosts,
      imageReferer: d.imageReferer,
      settings: d.settings,
      fields: d.fields,
      matches: d.matches,
      login,
    },
    translations: d.translations,
  };
}

/** Applies a language's translated texts onto a parsed manifest. */
function localize(manifest, t) {
  if (t.name) manifest.name = t.name;
  if (t.description) manifest.description = t.description;
  for (const [level, name, label] of t.labels) {
    const item = (level === "settings" ? manifest.settings : manifest.fields).find((f) => f.name === name);
    if (item) item.label = label;
  }
  for (const [name, value, label] of t.options) {
    const option = [...manifest.settings, ...manifest.fields]
      .find((f) => f.name === name)
      ?.options.find((o) => o.value === value);
    if (option) option.label = label;
  }
}

/** Parses the comment block's JSON object, mirroring the host's error messages. */
function parseBlockJson(lines) {
  const json = lines.map((line) => comment(line)).join("\n");
  let value;
  try {
    value = JSON.parse(json);
  } catch {
    invalid("The block should contain one JSON object");
  }
  if (!isObject(value)) invalid("The manifest should be a JSON object");
  return value;
}

function readObject(object) {
  const d = {
    id: optionalText(object, "id") ?? "",
    name: optionalText(object, "name") ?? "",
    version: positiveValue(object, "version"),
    api: positiveValue(object, "api"),
    provides: parseProvides(object.provides),
    description: optionalText(object, "description"),
    hosts: stringList(object, "hosts").flatMap(domains),
    imageReferer: optionalText(object, "imageReferer"),
    settings: parseFields(object.settings, "setting"),
    fields: parseFields(object.fields, "field"),
    matches: stringList(object, "matches").flatMap(domains),
    login: parseLogin(object.login),
    translations: parseTranslations(object.translations),
  };
  return finish(d);
}

/**
 * Reads and validates the manifest of a plugin's source; throws a {@link ManifestError} whose
 * message matches the host's error. With `language`, falls back from fuller tags to base tags.
 */
export function parseManifest(source, language) {
  const lines = sourceLines(source);
  const start = lines.findIndex((l) => comment(l) === BEGIN);
  if (start < 0) invalid("No // ==LeTVPlugin== block");
  const body = [];
  let closed = false;
  for (const line of lines.slice(start + 1)) {
    const text = comment(line);
    if (text === null) invalid("The block may only hold // comment lines");
    if (text === END) {
      closed = true;
      break;
    }
    body.push(line);
  }
  if (!closed) invalid("No // ==/LeTVPlugin== end line");
  const { manifest, translations } = readObject(parseBlockJson(body));
  if (language) {
    for (let tag = asciiLower(language); tag; ) {
      const t = translations.get(tag);
      if (t) {
        localize(manifest, t);
        break;
      }
      const dash = tag.lastIndexOf("-");
      tag = dash < 0 ? "" : tag.slice(0, dash);
    }
  }
  return manifest;
}

/** The language tags a manifest carries translations for, in order. */
export function manifestLanguages(source) {
  const block = findBlock(source);
  if (!block || !block.closed) return [];
  const body = sourceLines(block.text).slice(1, -1);
  try {
    const object = parseBlockJson(body);
    return isObject(object.translations) ? Object.keys(object.translations).map(asciiLower) : [];
  } catch {
    return [];
  }
}
