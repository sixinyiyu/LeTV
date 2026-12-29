//! Localized texts for `tv-torrent`: [`TEXTS`], built from every `locales/*.json` by `tv-i18n`.

pub(crate) use tv_i18n::TEXTS;

/// Looks up a localized string in `locales/torrent.json` for the active UI language.
macro_rules! tr {
    ($($arg:tt)*) => {
        ::tv_i18n::tr!($crate::i18n::TEXTS, $($arg)*)
    };
}
pub(crate) use tr;
