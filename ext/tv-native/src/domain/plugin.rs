//! Plugin manifest parser and validator (`// ==LeTVPlugin==` ... `// ==/LeTVPlugin==` header block whose
//! lines are the contents of one JSON object).
//!
//! Object keys: `id` (`[a-z0-9._-]+`), `name`, `version`, `api` (must equal [`API_VERSION`]), `provides`
//! (`catalog`/`source`/`resolver`/`theme`/`live`/`music`), `description`, `hosts` (network allowlist, `*`
//! for user-entered addresses), `imageReferer`, `settings` (plugin-level config), `fields` (instance-level
//! config, `source` / `live` / `music` only), `matches` (required for `resolver`), `login`
//! (`{ "kind": "qrcode", "field": "<field>" }`), and `translations` (`{ "<language>": { "name": ...,
//! "description": ..., "settings": { "<field>": "<label>" }, "fields": {...}, "options": {...} } }`),
//! which overrides display text when parsed via [`PluginManifest::parse_in`].

use std::{collections::BTreeMap, fmt};

use nsh_core::prelude::*;
use serde::Serialize;
use serde_json::{Map, Value};

use super::{
    config::{self, ConfigField},
    login::{ConfigLevel, LoginKind, LoginSpec},
};
use crate::i18n::tr;

const BEGIN: &str = "==LeTVPlugin==";
const END: &str = "==/LeTVPlugin==";

/// Required `api` version supported by this host.
pub const API_VERSION: u32 = 2;

/// Extension points a plugin may declare via `provides`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Capability {
    Catalog,
    Source,
    Resolver,
    Theme,
    Live,
    Music,
}

impl Capability {
    pub fn key(self) -> &'static str {
        match self {
            Self::Catalog => "catalog",
            Self::Source => "source",
            Self::Resolver => "resolver",
            Self::Theme => "theme",
            Self::Live => "live",
            Self::Music => "music",
        }
    }

    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "catalog" => Some(Self::Catalog),
            "source" => Some(Self::Source),
            "resolver" => Some(Self::Resolver),
            "theme" => Some(Self::Theme),
            "live" => Some(Self::Live),
            "music" => Some(Self::Music),
            _ => None,
        }
    }

    pub fn label(self) -> String {
        match self {
            Self::Catalog => tr!("plugins.capability.catalog"),
            Self::Source => tr!("plugins.capability.source"),
            Self::Resolver => tr!("plugins.capability.resolver"),
            Self::Theme => tr!("plugins.capability.theme"),
            Self::Live => tr!("plugins.capability.live"),
            Self::Music => tr!("plugins.capability.music"),
        }
    }
}

/// Parsed and validated plugin manifest.
#[derive(Debug, Clone, PartialEq, JsObject, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: u32,
    pub api: u32,
    pub provides: Vec<Capability>,
    pub description: Option<String>,
    pub hosts: Vec<String>,
    pub image_referer: Option<String>,
    pub settings: Vec<ConfigField>,
    pub fields: Vec<ConfigField>,
    pub matches: Vec<String>,
    pub login: Option<LoginSpec>,
}

/// Manifest parse or validation error.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManifestError(pub String);

impl fmt::Display for ManifestError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&tr!("manifest.invalid", reason = self.0))
    }
}

impl PluginManifest {
    pub fn provides(&self, capability: Capability) -> bool {
        self.provides.contains(&capability)
    }

    pub fn config_fields(&self) -> impl Iterator<Item = &ConfigField> {
        self.settings.iter().chain(&self.fields)
    }

    /// Parses the manifest using its default (unsuffixed) texts.
    pub fn parse(source: &str) -> Result<Self, ManifestError> {
        Self::read(source).map(|(manifest, _)| manifest)
    }

    /// Parses the manifest and applies the most specific matching language tag (`zh-CN` -> `zh`).
    pub fn parse_in(source: &str, language: &str) -> Result<Self, ManifestError> {
        let (mut manifest, translations) = Self::read(source)?;
        let lower = language.to_ascii_lowercase();
        let mut tag = Some(lower.as_str());
        while let Some(t) = tag {
            if let Some(tr_block) = translations.get(t) {
                manifest.localize(tr_block);
                break;
            }
            tag = t.rfind('-').map(|i| &t[..i]);
        }
        Ok(manifest)
    }

    fn fields_mut(&mut self, level: ConfigLevel) -> &mut [ConfigField] {
        match level {
            ConfigLevel::Plugin => &mut self.settings,
            ConfigLevel::Instance => &mut self.fields,
        }
    }

    fn localize(&mut self, t: &Translation) {
        if let Some(name) = &t.name {
            self.name = name.clone();
        }
        if let Some(desc) = &t.description {
            self.description = Some(desc.clone());
        }
        for (level, name, label) in &t.labels {
            if let Some(item) = self.fields_mut(*level).iter_mut().find(|f| &f.name == name) {
                item.label = label.clone();
            }
        }
        for (name, value, label) in &t.options {
            if let Some(opt) = self
                .settings
                .iter_mut()
                .chain(&mut self.fields)
                .find(|f| &f.name == name)
                .and_then(|f| f.options.iter_mut().find(|o| &o.value == value))
            {
                opt.label = label.clone();
            }
        }
    }

    fn read(source: &str) -> Result<(Self, BTreeMap<String, Translation>), ManifestError> {
        fn comment(line: &str) -> Option<&str> {
            line.strip_prefix("//").map(str::trim)
        }
        let mut lines = source
            .lines()
            .map(str::trim)
            .skip_while(|l| comment(l) != Some(BEGIN));
        if lines.next().is_none() {
            return Err(ManifestError(tr!("manifest.no_block")));
        }
        let mut json = String::new();
        let mut closed = false;
        for line in lines {
            let Some(text) = comment(line) else {
                return Err(ManifestError(tr!("manifest.block_lines")));
            };
            if text == END {
                closed = true;
                break;
            }
            json.push_str(text);
            json.push('\n');
        }
        if !closed {
            return Err(ManifestError(tr!("manifest.no_end")));
        }
        let value: Value = serde_json::from_str(&json)
            .map_err(|_| ManifestError(tr!("manifest.invalid_json")))?;
        let object = value
            .as_object()
            .ok_or_else(|| ManifestError(tr!("manifest.not_object")))?;
        parse_json(object)
    }
}

#[derive(Default)]
struct Draft {
    id: String,
    name: String,
    version: Option<u32>,
    api: Option<u32>,
    provides: Vec<Capability>,
    description: Option<String>,
    hosts: Vec<String>,
    image_referer: Option<String>,
    settings: Vec<ConfigField>,
    fields: Vec<ConfigField>,
    matches: Vec<String>,
    login: Option<(LoginKind, String)>,
    translations: BTreeMap<String, Translation>,
}

#[derive(Default)]
struct Translation {
    name: Option<String>,
    description: Option<String>,
    labels: Vec<(ConfigLevel, String, String)>,
    options: Vec<(String, String, String)>,
}

fn language_tag(tag: &str) -> bool {
    let mut parts = tag.split('-');
    parts
        .next()
        .is_some_and(|p| (2..=3).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphabetic()))
        && parts.all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_alphanumeric()))
}

fn domains(value: &str) -> impl Iterator<Item = String> + '_ {
    value.split_whitespace().map(str::to_ascii_lowercase)
}

fn json_type(key: &str, expected: &str) -> ManifestError {
    ManifestError(tr!("manifest.json_type", key = key, expected = expected))
}

fn text_value<'a>(value: &'a Value, key: &str) -> Result<&'a str, ManifestError> {
    value.as_str().ok_or_else(|| json_type(key, "string"))
}

fn optional_text(object: &Map<String, Value>, key: &str) -> Result<Option<String>, ManifestError> {
    match object.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => Ok(Some(text_value(value, key)?.trim().to_owned())
            .filter(|text| !text.is_empty())),
    }
}

fn string_list(object: &Map<String, Value>, key: &str) -> Result<Vec<String>, ManifestError> {
    match object.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| text_value(item, key).map(str::to_owned))
            .collect(),
        Some(_) => Err(json_type(key, "array of strings")),
    }
}

fn positive_value(object: &Map<String, Value>, key: &str) -> Result<Option<u32>, ManifestError> {
    match object.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(number)) => number
            .as_u64()
            .filter(|value| *value > 0 && *value <= u64::from(u32::MAX))
            .map(|value| Some(value as u32))
            .ok_or_else(|| ManifestError(tr!("manifest.positive", what = key))),
        Some(_) => Err(ManifestError(tr!("manifest.positive", what = key))),
    }
}

fn parse_provides(value: Option<&Value>) -> Result<Vec<Capability>, ManifestError> {
    match value {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => {
            let mut provides = Vec::new();
            for item in items {
                let word = text_value(item, "provides")?;
                let capability = Capability::parse(word).ok_or_else(|| {
                    ManifestError(tr!("manifest.unknown_provides", word = word))
                })?;
                if !provides.contains(&capability) {
                    provides.push(capability);
                }
            }
            Ok(provides)
        }
        Some(_) => Err(json_type("provides", "an array of strings")),
    }
}

fn parse_fields(value: Option<&Value>, what: &str) -> Result<Vec<ConfigField>, ManifestError> {
    match value {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| ConfigField::from_json(item, what))
            .collect(),
        Some(_) => Err(json_type(what, "array")),
    }
}

fn parse_login(value: Option<&Value>) -> Result<Option<(LoginKind, String)>, ManifestError> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(object)) => {
            let kind_str = match object.get("kind") {
                None | Some(Value::Null) => "",
                Some(value) => text_value(value, "login.kind")?,
            };
            let kind = LoginKind::parse(kind_str).ok_or_else(|| {
                ManifestError(tr!("manifest.unknown_login", kind = kind_str))
            })?;
            let field = match object.get("field") {
                Some(Value::String(field)) if !field.trim().is_empty() => field.trim().to_owned(),
                _ => return Err(ManifestError(tr!("manifest.login_field"))),
            };
            Ok(Some((kind, field)))
        }
        Some(_) => Err(json_type("login", "object")),
    }
}

fn parse_translation_labels(
    entry: &Map<String, Value>,
    key: &str,
    level: ConfigLevel,
    language: &str,
) -> Result<Vec<(ConfigLevel, String, String)>, ManifestError> {
    let Some(value) = entry.get(key) else {
        return Ok(Vec::new());
    };
    if value.is_null() {
        return Ok(Vec::new());
    }
    let Some(labels) = value.as_object() else {
        return Err(json_type(key, "an object"));
    };
    let mut out = Vec::new();
    for (name, raw_label) in labels {
        let Some(label) = raw_label
            .as_str()
            .map(str::trim)
            .filter(|label| !label.is_empty())
        else {
            return Err(ManifestError(tr!(
                "manifest.translation_form",
                key = key,
                language = language
            )));
        };
        if !config::valid_name(name) {
            return Err(ManifestError(tr!(
                "manifest.translation_form",
                key = key,
                language = language
            )));
        }
        out.push((level, name.clone(), label.to_owned()));
    }
    Ok(out)
}

fn parse_translations(
    value: Option<&Value>,
) -> Result<BTreeMap<String, Translation>, ManifestError> {
    let mut out = BTreeMap::new();
    let Some(value) = value else {
        return Ok(out);
    };
    if value.is_null() {
        return Ok(out);
    }
    let Some(languages) = value.as_object() else {
        return Err(json_type("translations", "an object"));
    };
    for (language, raw) in languages {
        if !language_tag(language) {
            return Err(ManifestError(tr!("manifest.language", language = language)));
        }
        let Some(entry) = raw.as_object() else {
            return Err(json_type("translations", "an object"));
        };
        let mut block = Translation::default();
        if let Some(value) = entry.get("name") {
            match value {
                Value::Null => {}
                Value::String(text) => {
                    block.name = (!text.trim().is_empty()).then(|| text.trim().to_owned());
                }
                _ => return Err(json_type("translations.name", "a string")),
            }
        }
        if let Some(value) = entry.get("description") {
            match value {
                Value::Null => {}
                Value::String(text) => {
                    block.description =
                        (!text.trim().is_empty()).then(|| text.trim().to_owned());
                }
                _ => return Err(json_type("translations.description", "a string")),
            }
        }
        block.labels.extend(parse_translation_labels(
            entry,
            "settings",
            ConfigLevel::Plugin,
            language,
        )?);
        block.labels.extend(parse_translation_labels(
            entry,
            "fields",
            ConfigLevel::Instance,
            language,
        )?);
        if let Some(value) = entry.get("options") {
            if !value.is_null() {
                let Some(groups) = value.as_object() else {
                    return Err(json_type("translations.options", "an object"));
                };
                for (name, raw_group) in groups {
                    let Some(group) = raw_group.as_object() else {
                        return Err(ManifestError(tr!(
                            "manifest.translation_form",
                            key = "options",
                            language = language
                        )));
                    };
                    for (option, raw_label) in group {
                        let Some(label) = raw_label
                            .as_str()
                            .map(str::trim)
                            .filter(|label| !label.is_empty())
                        else {
                            return Err(ManifestError(tr!(
                                "manifest.translation_form",
                                key = "options",
                                language = language
                            )));
                        };
                        block.options.push((name.clone(), option.clone(), label.to_owned()));
                    }
                }
            }
        }
        out.insert(language.to_ascii_lowercase(), block);
    }
    Ok(out)
}

fn parse_json(
    object: &Map<String, Value>,
) -> Result<(PluginManifest, BTreeMap<String, Translation>), ManifestError> {
    let mut draft = Draft::default();
    draft.id = optional_text(object, "id")?.unwrap_or_default();
    draft.name = optional_text(object, "name")?.unwrap_or_default();
    draft.version = positive_value(object, "version")?;
    draft.api = positive_value(object, "api")?;
    draft.provides = parse_provides(object.get("provides"))?;
    draft.description = optional_text(object, "description")?;
    draft.hosts = string_list(object, "hosts")?
        .iter()
        .flat_map(|value| domains(value))
        .collect();
    draft.image_referer = optional_text(object, "imageReferer")?;
    draft.settings = parse_fields(object.get("settings"), "setting")?;
    draft.fields = parse_fields(object.get("fields"), "field")?;
    draft.matches = string_list(object, "matches")?
        .iter()
        .flat_map(|value| domains(value))
        .collect();
    draft.login = parse_login(object.get("login"))?;
    draft.translations = parse_translations(object.get("translations"))?;
    draft.finish()
}

impl Draft {

    fn finish(mut self) -> Result<(PluginManifest, BTreeMap<String, Translation>), ManifestError> {
        // Plugin ids map directly to `<data_dir>/plugin-storage/<id>.json`, so reject Windows
        // reserved DOS device names (bare or dotted stem) and leading/trailing/consecutive dots.
        let id_stem = self.id.split('.').next().unwrap_or(&self.id);
        let id_ok = !self.id.is_empty()
            && self.id.bytes().all(|b| {
                b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_' | b'.')
            })
            && !self.id.starts_with('.')
            && !self.id.ends_with('.')
            && !self.id.contains("..")
            && !is_windows_reserved_name(id_stem);
        if !id_ok {
            return Err(ManifestError(tr!("manifest.id")));
        }
        if self.name.is_empty() {
            return Err(ManifestError(tr!("manifest.no_name")));
        }
        let version = self
            .version
            .ok_or_else(|| ManifestError(tr!("manifest.no_version")))?;
        let api = self
            .api
            .ok_or_else(|| ManifestError(tr!("manifest.no_api")))?;
        if api > API_VERSION {
            return Err(ManifestError(tr!(
                "manifest.api_newer",
                api = api,
                supported = API_VERSION
            )));
        }
        if api < API_VERSION {
            return Err(ManifestError(tr!(
                "manifest.api_older",
                api = api,
                supported = API_VERSION
            )));
        }
        if self.provides.is_empty() {
            return Err(ManifestError(tr!("manifest.no_provides")));
        }
        if let Some(referer) = &self.image_referer
            && !(referer.starts_with("https://") || referer.starts_with("http://"))
        {
            return Err(ManifestError(tr!("manifest.image_referer")));
        }
        if !self.fields.is_empty()
            && !self.provides.contains(&Capability::Source)
            && !self.provides.contains(&Capability::Live)
            && !self.provides.contains(&Capability::Music)
        {
            return Err(ManifestError(tr!("manifest.field_source")));
        }
        if self.provides.contains(&Capability::Resolver) && self.matches.is_empty() {
            return Err(ManifestError(tr!("manifest.resolver_match")));
        }

        let login = match self.login.take() {
            None => None,
            Some((kind, field)) => {
                let find =
                    |list: &[ConfigField]| list.iter().find(|f| f.name == field).map(|f| f.kind);
                let (level, field_kind) = match (find(&self.settings), find(&self.fields)) {
                    (Some(k), _) => (ConfigLevel::Plugin, k),
                    (None, Some(k)) => (ConfigLevel::Instance, k),
                    (None, None) => {
                        return Err(ManifestError(tr!("manifest.login_no_field", field = field)));
                    }
                };
                if !field_kind.is_textual() {
                    return Err(ManifestError(tr!(
                        "manifest.login_field_kind",
                        field = field
                    )));
                }
                Some(LoginSpec { kind, field, level })
            }
        };

        let mut names: Vec<&str> = self
            .settings
            .iter()
            .chain(&self.fields)
            .map(|f| f.name.as_str())
            .collect();
        names.sort_unstable();
        if let Some(pair) = names.windows(2).find(|w| w[0] == w[1]) {
            return Err(ManifestError(tr!(
                "manifest.duplicate_setting",
                name = pair[0]
            )));
        }
        for (language, tr_block) in &self.translations {
            for (level, name, _) in &tr_block.labels {
                let (items, key) = match level {
                    ConfigLevel::Plugin => (&self.settings, "settings"),
                    ConfigLevel::Instance => (&self.fields, "fields"),
                };
                if !items.iter().any(|f| &f.name == name) {
                    return Err(ManifestError(tr!(
                        "manifest.translation_unknown",
                        key = key,
                        language = language,
                        name = name
                    )));
                }
            }
            for (name, value, _) in &tr_block.options {
                let exists = self
                    .settings
                    .iter()
                    .chain(&self.fields)
                    .find(|f| &f.name == name)
                    .is_some_and(|f| f.options.iter().any(|o| &o.value == value));
                if !exists {
                    return Err(ManifestError(tr!(
                        "manifest.translation_option",
                        language = language,
                        name = name,
                        value = value
                    )));
                }
            }
        }
        let manifest = PluginManifest {
            id: self.id,
            name: self.name,
            version,
            api,
            provides: self.provides,
            description: self.description,
            hosts: self.hosts,
            image_referer: self.image_referer,
            settings: self.settings,
            fields: self.fields,
            matches: self.matches,
            login,
        };
        Ok((manifest, self.translations))
    }
}

/// Reports whether `stem` matches a reserved Windows DOS device name (case-insensitive).
pub(crate) fn is_windows_reserved_name(stem: &str) -> bool {
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::FieldKind;

    fn block(json: &str) -> String {
        let body = json
            .lines()
            .map(|line| format!("// {line}"))
            .collect::<Vec<_>>()
            .join("\n");
        format!("// ==LeTVPlugin==\n{body}\n// ==/LeTVPlugin==\n")
    }

    fn parse(json: &str) -> Result<PluginManifest, String> {
        PluginManifest::parse(&block(json)).map_err(|e| e.to_string())
    }

    fn parse_in(json: &str, language: &str) -> Result<PluginManifest, String> {
        PluginManifest::parse_in(&block(json), language).map_err(|e| e.to_string())
    }

    const BILINGUAL: &str = r#"{
      "id": "douban",
      "name": "豆瓣",
      "version": 2,
      "api": 2,
      "provides": ["source"],
      "description": "中文说明",
      "hosts": ["m.douban.com"],
      "settings": [{"name": "TOKEN", "kind": "secret", "label": "访问令牌"}],
      "fields": [
        {"name": "region", "kind": "select", "label": "地区", "options": [
          {"value": "cn", "label": "中国"},
          {"value": "us", "label": "美国"}
        ]}
      ],
      "translations": {
        "en": {
          "name": "Douban",
          "settings": {"TOKEN": "Access token"},
          "options": {"region": {"cn": "China"}}
        }
      }
    }"#;

    fn texts(m: &PluginManifest) -> (String, Option<String>, Vec<String>, Vec<String>) {
        let items = m.settings.iter().chain(&m.fields);
        (
            m.name.clone(),
            m.description.clone(),
            items.clone().map(|f| f.label.clone()).collect(),
            items
                .flat_map(|f| f.options.iter().map(|o| o.label.clone()))
                .collect(),
        )
    }

    #[test]
    fn manifest_texts_follow_the_translation_overrides() {
        let english = parse_in(BILINGUAL, "en").unwrap();
        assert_eq!(
            texts(&english),
            (
                "Douban".to_owned(),
                Some("中文说明".to_owned()),
                vec!["Access token".to_owned(), "地区".to_owned()],
                vec!["China".to_owned(), "美国".to_owned()],
            )
        );
        assert_eq!(
            texts(&parse_in(BILINGUAL, "en-US").unwrap()),
            texts(&english)
        );
        let chinese = texts(&parse_in(BILINGUAL, "zh-CN").unwrap());
        assert_eq!(chinese.0, "豆瓣");
        assert_eq!(chinese.2, ["访问令牌", "地区"]);
        assert_eq!(texts(&parse(BILINGUAL).unwrap()), chinese);
        assert_eq!(english.hosts, ["m.douban.com"]);
        assert_eq!(english.fields[0].options[0].value, "cn");
    }

    #[test]
    fn manifest_translations_name_existing_items_and_choices() {
        for (translations, wanted) in [
            (
                r#"{"en": {"settings": {"MISSING": "Label"}}}"#,
                "translations.settings.MISSING",
            ),
            (
                r#"{"en": {"fields": {"TOKEN": "Label"}}}"#,
                "translations.fields.TOKEN",
            ),
            (
                r#"{"en": {"options": {"region": {"jp": "Japan"}}}}"#,
                "translations.options.region.jp",
            ),
            (
                r#"{"en": {"settings": {"TOKEN": ""}}}"#,
                "translations.settings",
            ),
            (r#"{"english": {"name": "Douban"}}"#, "english"),
            (r#"{"en": {"name": 1}}"#, "translations.name"),
        ] {
            let json = format!(
                r#"{{"id":"douban","name":"豆瓣","version":2,"api":2,"provides":["source"],
                  "settings":[{{"name":"TOKEN","kind":"secret"}}],
                  "fields":[{{"name":"region","kind":"select","options":[{{"value":"cn"}}]}}],
                  "translations":{translations}}}"#
            );
            let e = parse_in(&json, "en").unwrap_err();
            assert!(e.contains(wanted), "{translations}: {e}");
        }
    }

    #[test]
    fn parses_manifest() {
        let m = parse(
            r#"{
              "id": "douban",
              "name": "豆瓣",
              "version": 2,
              "api": 2,
              "provides": ["catalog", "source", "catalog"],
              "description": "  说明  ",
              "hosts": ["m.douban.com", "API.example.com x.org"],
              "imageReferer": "https://m.douban.com/",
              "settings": [
                {"name": "TMDB_TOKEN", "kind": "secret", "label": "TMDB 读访问令牌"}
              ],
              "fields": [
                {"name": "api", "kind": "url", "label": "接口地址"},
                {"name": "note", "kind": "text", "optional": true},
                {"name": "mode", "kind": "select", "label": "模式", "options": [
                  {"value": "m3u8", "label": "只要 m3u8"},
                  {"value": "all"}
                ]}
              ],
              "future": {"ignored": true}
            }"#,
        )
        .unwrap();
        assert_eq!(
            (m.id.as_str(), m.name.as_str(), m.version, m.api),
            ("douban", "豆瓣", 2, 2)
        );
        assert_eq!(m.provides, [Capability::Catalog, Capability::Source]);
        assert_eq!(m.description.as_deref(), Some("说明"));
        assert_eq!(m.hosts, ["m.douban.com", "api.example.com", "x.org"]);
        assert_eq!(m.image_referer.as_deref(), Some("https://m.douban.com/"));
        fn fields(v: &[ConfigField]) -> Vec<(&str, FieldKind, &str, bool)> {
            v.iter()
                .map(|f| (f.name.as_str(), f.kind, f.label.as_str(), f.optional))
                .collect()
        }
        assert_eq!(
            fields(&m.settings),
            [("TMDB_TOKEN", FieldKind::Secret, "TMDB 读访问令牌", false)]
        );
        assert_eq!(
            fields(&m.fields),
            [
                ("api", FieldKind::Url, "接口地址", false),
                ("note", FieldKind::Text, "note", true),
                ("mode", FieldKind::Select, "模式", false),
            ]
        );
        let options: Vec<_> = m.fields[2]
            .options
            .iter()
            .map(|o| (o.value.as_str(), o.label.as_str()))
            .collect();
        assert_eq!(options, [("m3u8", "只要 m3u8"), ("all", "all")]);
        assert_eq!(
            m.config_fields()
                .map(|f| f.name.as_str())
                .collect::<Vec<_>>(),
            ["TMDB_TOKEN", "api", "note", "mode"]
        );
    }

    #[test]
    fn resolver_declares_match_hosts() {
        let m = parse(
            r#"{
              "id": "douban",
              "name": "豆瓣",
              "version": 2,
              "api": 2,
              "provides": ["resolver"],
              "matches": ["*.site46.example", "V.Example.com"]
            }"#,
        )
        .unwrap();
        assert!(m.provides(Capability::Resolver));
        assert_eq!(m.matches, ["*.site46.example", "v.example.com"]);
    }

    #[test]
    fn comments_allowed_before_header() {
        let src = format!(
            "// 版权说明\n\n{}",
            block(
                r#"{"id":"douban","name":"豆瓣","version":2,"api":2,"provides":["catalog"]}"#
            )
        );
        assert!(PluginManifest::parse(&src).unwrap().hosts.is_empty());
    }

    #[test]
    fn invalid_manifests() {
        for (src, expected) in [
            ("export function x() {}".to_owned(), "缺少 // ==LeTVPlugin=="),
            (
                "// ==LeTVPlugin==\n// {\"id\":\"d\"}\n".to_owned(),
                "结束行",
            ),
            (
                block(
                    r#"{"id":"Douban","name":"豆瓣","version":1,"api":2,"provides":["catalog"]}"#,
                ),
                "id 应由",
            ),
            (
                block(r#"{"id":"d","version":1,"api":2,"provides":["catalog"]}"#),
                "缺少 name",
            ),
            (
                block(r#"{"id":"d","name":"n","version":"x","api":2,"provides":["catalog"]}"#),
                "version 应为正整数",
            ),
            (
                block(r#"{"id":"d","name":"n","version":1,"api":2,"provides":"catalog"}"#),
                "provides",
            ),
            (
                "// ==LeTVPlugin==\n// {\"id\": \"d\"}\nconst a = 1;\n// ==/LeTVPlugin==\n"
                    .to_owned(),
                "注释行",
            ),
            (
                "// ==LeTVPlugin==\n// { not json }\n// ==/LeTVPlugin==\n".to_owned(),
                "JSON",
            ),
            (
                "// ==LeTVPlugin==\n// [1, 2]\n// ==/LeTVPlugin==\n".to_owned(),
                "JSON 对象",
            ),
        ] {
            let e = PluginManifest::parse(&src).unwrap_err().to_string();
            assert!(e.contains(expected), "{src:?} -> {e}");
        }
        for (body, expected) in [
            (
                r#"{"id":"d","name":"n","version":1,"api":2}"#,
                "provides",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["video"]}"#,
                "provides 不认识「video」",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"name":"token","kind":"text"},{"name":"token","kind":"secret"}]}"#,
                "重名",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"name":"1x","kind":"text"}]}"#,
                "名称",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"name":"KEY","kind":"number"}]}"#,
                "类型",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"name":"KEY","kind":"select"}]}"#,
                "options",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"name":"KEY","kind":"text","options":[{"value":"a"}]}]}"#,
                "只有 select",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"kind":"text"}]}"#,
                "名称",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"fields":[{"name":"api","kind":"url"}]}"#,
                "fields 只用于",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["resolver"]}"#,
                "matches",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["source"],"login":{"kind":"qrcode"}}"#,
                "要写明凭据存进哪个配置项",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["source"],"login":{"kind":"qrcode","field":"COOKIE"}}"#,
                "没有配置项「COOKIE」",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["source"],"fields":[{"name":"D","kind":"select","options":[{"value":"a"}]}],"login":{"kind":"qrcode","field":"D"}}"#,
                "应为文本类",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["source"],"settings":[{"name":"C","kind":"secret"}],"login":{"kind":"sms","field":"C"}}"#,
                "login 不认识「sms」",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"imageReferer":"m.douban.com"}"#,
                "imageReferer",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[1]}"#,
                "应为 object",
            ),
            (
                r#"{"id":"d","name":"n","version":1,"api":2,"provides":["catalog"],"settings":[{"name":"KEY","kind":"text","optional":"yes"}]}"#,
                "optional",
            ),
        ] {
            let e = parse(body).unwrap_err();
            assert!(e.contains(expected), "{body:?} -> {e}");
        }
    }

    #[test]
    fn qr_login_declaration() {
        let m = parse(
            r#"{
              "id": "d",
              "name": "n",
              "version": 1,
              "api": 2,
              "provides": ["source"],
              "settings": [{"name": "COOKIE", "kind": "secret", "label": "Cookie"}],
              "login": {"kind": "qrcode", "field": "COOKIE"}
            }"#,
        )
        .unwrap();
        let login = m.login.unwrap();
        assert_eq!(
            (login.kind, login.field.as_str(), login.level),
            (LoginKind::Qrcode, "COOKIE", ConfigLevel::Plugin)
        );
        let m = parse(
            r#"{
              "id": "d",
              "name": "n",
              "version": 1,
              "api": 2,
              "provides": ["source"],
              "fields": [
                {"name": "DRIVE", "kind": "select", "label": "网盘", "options": [{"value": "quark", "label": "夸克"}]},
                {"name": "COOKIE", "kind": "secret", "label": "Cookie"}
              ],
              "login": {"kind": "qrcode", "field": "COOKIE"}
            }"#,
        )
        .unwrap();
        assert_eq!(m.login.unwrap().level, ConfigLevel::Instance);
        assert_eq!(
            parse(r#"{"id":"d","name":"n","version":1,"api":2,"provides":["source"]}"#)
                .unwrap()
                .login,
            None
        );
    }

    #[test]
    fn plugin_api_version() {
        let check = |api: &str, expected: &str| {
            let src = format!(
                "// ==LeTVPlugin==\n// {{\"id\":\"d\",\"name\":\"n\",\"version\":1,{api}\"provides\":[\"catalog\"]}}\n// ==/LeTVPlugin==\n"
            );
            let e = PluginManifest::parse(&src).unwrap_err().to_string();
            assert!(e.contains(expected), "{e}");
        };
        check("", "缺少 api");
        check("\"api\": 3,", "请更新应用");
        check("\"api\": 1,", "请更新插件");
        check("\"api\": 0,", "api 应为正整数");
    }

    #[test]
    fn rejects_windows_reserved_and_unsafe_dot_plugin_ids() {
        let manifest_with_id = |id: &str| {
            block(&format!(
                r#"{{"id":"{id}","name":"n","version":1,"api":2,"provides":["catalog"]}}"#
            ))
        };
        for bad in [
            "con",
            "prn",
            "aux",
            "nul",
            "com1",
            "com9",
            "lpt1",
            "lpt9",
            "con.plugin",
            "nul.v2",
            "com3.helper",
            ".hidden",
            "trailing.",
            "a..b",
            "..",
        ] {
            let err = PluginManifest::parse(&manifest_with_id(bad))
                .unwrap_err()
                .to_string();
            assert!(err.contains("id"), "expected id rejection for {bad}: {err}");
        }
        // Valid reverse-DNS / dotted and non-reserved ids remain accepted.
        for good in ["com.example.demo", "console", "nullify", "com10", "lpt0"] {
            assert!(
                PluginManifest::parse(&manifest_with_id(good)).is_ok(),
                "expected valid id {good}"
            );
        }
    }
}
