//! Config items: the manifest's `settings` (plugin level, filled in once by the user) and `fields`
//! (instance level, one per playback source instance), plus each `select` item's `options`.
//!
//! ```json
//! "settings": [
//!   { "name": "TOKEN", "kind": "secret", "label": "read access token" },
//!   { "name": "PROXY", "kind": "url", "label": "proxy URL", "optional": true }
//! ],
//! "fields": [
//!   { "name": "ADULT", "kind": "bool", "label": "show age-restricted content" },
//!   { "name": "REGION", "kind": "select", "label": "region", "options": [
//!     { "value": "cn", "label": "Mainland China" },
//!     { "value": "us", "label": "United States" }
//!   ] }
//! ]
//! ```
//!
//! - Kinds: `text`, `secret` (hidden input), `url` (URL keyboard), `bool` (switch), `select` (choose one);
//! - `text` / `secret` / `url` are required by default; set `"optional": true` to make them optional.
//!   `bool` defaults to off and `select` to its first choice, neither ever makes a plugin "needs
//!   configuration", so neither can be optional;
//! - What the user fills in is always stored as a string on the device (switches as `"true"` /
//!   `"false"`, choices as the option's value) and handed to the plugin by type ([`ConfigField::value`]).

use nsh_core::prelude::*;
use serde::Serialize;
use serde_json::Value;

use super::ManifestError;
use crate::i18n::tr;

/// The type of a config item: it decides the control in the UI and the value handed to the plugin.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldKind {
    /// Plain text.
    Text,
    /// Secret: a hidden input.
    Secret,
    /// URL: the URL keyboard.
    Url,
    /// Switch: the plugin gets `true` / `false`, off by default.
    Bool,
    /// Choose one: the plugin gets the selected value, the first choice by default.
    Select,
}

impl FieldKind {
    /// Whether it is text-like (an input field: text, secret, url): it may be left empty, hence required and optional ones.
    pub fn is_textual(self) -> bool {
        matches!(self, Self::Text | Self::Secret | Self::Url)
    }
}

/// One choice of a `select` config item.
#[derive(Debug, Clone, PartialEq, Eq, JsObject, Serialize)]
pub struct ConfigOption {
    /// The value stored and handed to the plugin.
    pub value: String,
    /// The name shown to the user.
    pub label: String,
}

/// One config item.
#[derive(Debug, Clone, PartialEq, JsObject, Serialize)]
pub struct ConfigField {
    /// The name: starts with a letter, then letters, digits and `_`; in a script it is `config.name`.
    pub name: String,
    /// The type.
    pub kind: FieldKind,
    /// The name shown to the user.
    pub label: String,
    /// Whether it is optional (only text-like items can be; switches and choices always have a default).
    pub optional: bool,
    /// The choices of a `select`, in declaration order; empty for other types.
    pub options: Vec<ConfigOption>,
}

impl ConfigField {
    /// Parses one `settings[]` / `fields[]` JSON object.
    pub(super) fn from_json(value: &Value, what: &str) -> Result<Self, ManifestError> {
        let Some(object) = value.as_object() else {
            return Err(ManifestError(tr!(
                "manifest.json_type",
                key = what,
                expected = "object"
            )));
        };
        let name = object
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or_default();
        if !valid_name(name) {
            return Err(ManifestError(tr!("manifest.setting_name", what = what)));
        }
        let kind_str = object
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let kind = match kind_str {
            "text" => FieldKind::Text,
            "secret" => FieldKind::Secret,
            "url" => FieldKind::Url,
            "bool" => FieldKind::Bool,
            "select" => FieldKind::Select,
            _ => {
                return Err(ManifestError(tr!(
                    "manifest.setting_type",
                    what = what,
                    name = name
                )));
            }
        };
        let optional = match object.get("optional") {
            None | Some(Value::Null) => false,
            Some(Value::Bool(value)) => *value,
            Some(_) => {
                return Err(ManifestError(tr!(
                    "manifest.json_type",
                    key = "optional",
                    expected = "boolean"
                )));
            }
        };
        if optional && !kind.is_textual() {
            return Err(ManifestError(tr!(
                "manifest.setting_optional",
                what = what,
                name = name
            )));
        }
        let label = match object.get("label") {
            None | Some(Value::Null) => name.to_owned(),
            Some(Value::String(text)) if !text.trim().is_empty() => text.trim().to_owned(),
            Some(Value::String(_)) => name.to_owned(),
            Some(_) => {
                return Err(ManifestError(tr!(
                    "manifest.json_type",
                    key = "label",
                    expected = "string"
                )));
            }
        };
        let raw_options = match object.get("options") {
            None | Some(Value::Null) => &[][..],
            Some(Value::Array(items)) => items.as_slice(),
            Some(_) => {
                return Err(ManifestError(tr!(
                    "manifest.json_type",
                    key = "options",
                    expected = "array"
                )));
            }
        };
        let mut options: Vec<ConfigOption> = Vec::with_capacity(raw_options.len());
        for item in raw_options {
            let Some(entry) = item.as_object() else {
                return Err(ManifestError(tr!("manifest.option_form")));
            };
            let option_value = entry
                .get("value")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|text| !text.is_empty())
                .ok_or_else(|| ManifestError(tr!("manifest.option_form")))?;
            let option_label = match entry.get("label") {
                None | Some(Value::Null) => option_value.to_owned(),
                Some(Value::String(text)) if !text.trim().is_empty() => text.trim().to_owned(),
                Some(Value::String(_)) => option_value.to_owned(),
                Some(_) => return Err(ManifestError(tr!("manifest.option_form"))),
            };
            if options.iter().any(|item| item.value == option_value) {
                return Err(ManifestError(tr!(
                    "manifest.option_duplicate",
                    name = name,
                    value = option_value
                )));
            }
            options.push(ConfigOption {
                value: option_value.to_owned(),
                label: option_label,
            });
        }
        if kind != FieldKind::Select && !options.is_empty() {
            return Err(ManifestError(tr!(
                "manifest.option_not_select",
                name = name
            )));
        }
        if kind == FieldKind::Select && options.is_empty() {
            return Err(ManifestError(tr!("manifest.select_options", name = name)));
        }
        Ok(Self {
            name: name.to_owned(),
            kind,
            label,
            optional,
            options,
        })
    }

    /// Converts the stored string into the typed JSON value handed to the plugin (`None` when unfilled).
    /// Text-like items are trimmed and empty ones omitted; switches only accept `"true"`;
    /// unrecognized or missing choices fall back to the first option.
    pub fn value(&self, raw: Option<&str>) -> Option<Value> {
        let raw = raw.map(str::trim).filter(|s| !s.is_empty());
        match self.kind {
            FieldKind::Text | FieldKind::Secret | FieldKind::Url => raw.map(Value::from),
            FieldKind::Bool => Some(Value::Bool(raw == Some("true"))),
            FieldKind::Select => self
                .options
                .iter()
                .find(|o| Some(o.value.as_str()) == raw)
                .or(self.options.first())
                .map(|o| Value::from(o.value.as_str())),
        }
    }

    /// Turns a value the plugin (`validate`, login) hands back into the string stored on the device;
    /// `None` when it does not fit the item's type (switch needs bool, select needs a declared option,
    /// text-like needs a non-empty string).
    pub fn stored(&self, value: &Value) -> Option<String> {
        match (self.kind, value) {
            (FieldKind::Bool, Value::Bool(b)) => Some(b.to_string()),
            (FieldKind::Select, Value::String(s)) => self
                .options
                .iter()
                .any(|o| o.value == *s)
                .then(|| s.clone()),
            (FieldKind::Text | FieldKind::Secret | FieldKind::Url, Value::String(s)) => {
                Some(s.trim().to_owned()).filter(|s| !s.is_empty())
            }
            _ => None,
        }
    }
}

/// Identifier rule: starts with ASCII letter, followed by ASCII alphanumerics or `_`.
pub(super) fn valid_name(name: &str) -> bool {
    name.bytes().next().is_some_and(|b| b.is_ascii_alphabetic())
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn field(value: Value) -> ConfigField {
        ConfigField::from_json(&value, "setting").unwrap()
    }

    fn select() -> ConfigField {
        field(json!({
            "name": "REGION",
            "kind": "select",
            "label": "地区",
            "options": [
                { "value": "cn", "label": "中国大陆" },
                { "value": "us" }
            ]
        }))
    }

    #[test]
    fn parses_fields() {
        let f = field(json!({
            "name": "PROXY",
            "kind": "url",
            "label": "代理地址",
            "optional": true
        }));
        assert_eq!(
            (f.kind, f.optional, f.label.as_str()),
            (FieldKind::Url, true, "代理地址")
        );
        let token = field(json!({ "name": "TOKEN", "kind": "secret" }));
        assert!(token.kind.is_textual() && !token.optional);
        assert_eq!(token.label, "TOKEN");
        assert!(
            !field(json!({ "name": "ADULT", "kind": "bool" }))
                .kind
                .is_textual()
        );
        let s = select();
        assert_eq!(
            s.options,
            [
                ConfigOption {
                    value: "cn".into(),
                    label: "中国大陆".into()
                },
                ConfigOption {
                    value: "us".into(),
                    label: "us".into()
                },
            ]
        );
    }

    #[test]
    fn invalid_fields() {
        for (value, expected) in [
            (json!({ "name": "1x", "kind": "text" }), "名称"),
            (json!({ "name": "KEY", "kind": "number" }), "类型"),
            (
                json!({ "name": "KEY", "kind": "bool", "optional": true }),
                "不能设为 optional",
            ),
            (
                json!({ "name": "KEY", "kind": "select", "optional": true, "options": [{ "value": "a" }] }),
                "不能设为 optional",
            ),
            (json!({ "name": "KEY", "kind": "select" }), "要声明 options"),
            (
                json!({ "name": "A", "kind": "text", "options": [{ "value": "x" }] }),
                "只有 select",
            ),
            (
                json!({ "name": "REGION", "kind": "select", "options": [{ "value": "cn" }, { "value": "cn" }] }),
                "重复",
            ),
            (
                json!({ "name": "REGION", "kind": "select", "options": [{ "label": "x" }] }),
                "options",
            ),
        ] {
            let e = ConfigField::from_json(&value, "setting").unwrap_err().0;
            assert!(e.contains(expected), "{value:?} -> {e}");
        }
    }

    #[test]
    fn values_are_converted_by_type() {
        let text = field(json!({ "name": "T", "kind": "text" }));
        assert_eq!(text.value(Some("  a ")), Some(json!("a")));
        assert_eq!(text.value(Some("  ")), None);
        assert_eq!(text.value(None), None);
        let flag = field(json!({ "name": "B", "kind": "bool" }));
        assert_eq!(flag.value(Some("true")), Some(json!(true)));
        assert_eq!(flag.value(Some("yes")), Some(json!(false)));
        assert_eq!(flag.value(None), Some(json!(false)));
        let s = select();
        assert_eq!(s.value(Some("us")), Some(json!("us")));
        assert_eq!(s.value(Some("jp")), Some(json!("cn")));
        assert_eq!(s.value(None), Some(json!("cn")));
    }

    #[test]
    fn values_returned_by_plugin() {
        assert_eq!(
            field(json!({ "name": "T", "kind": "url" }))
                .stored(&json!(" https://a/ "))
                .as_deref(),
            Some("https://a/")
        );
        assert_eq!(
            field(json!({ "name": "T", "kind": "url" })).stored(&json!(1)),
            None
        );
        assert_eq!(
            field(json!({ "name": "B", "kind": "bool" }))
                .stored(&json!(true))
                .as_deref(),
            Some("true")
        );
        assert_eq!(
            field(json!({ "name": "B", "kind": "bool" })).stored(&json!("true")),
            None
        );
        assert_eq!(select().stored(&json!("us")).as_deref(), Some("us"));
        assert_eq!(select().stored(&json!("jp")), None);
    }
}
