//! This crate's texts in the language the app shows (see tv-i18n): [`TEXTS`], built from every `locales/*.json` by `tv-i18n`.
//! `plugins` gives the capability names the app's TS side uses too.

pub(crate) use tv_i18n::TEXTS;

/// `tr!("area.key", name = value)`: the text of a key of [`TEXTS`] in the language the app shows.
macro_rules! tr {
    ($($arg:tt)*) => {
        ::tv_i18n::tr!($crate::i18n::TEXTS, $($arg)*)
    };
}
pub(crate) use tr;
