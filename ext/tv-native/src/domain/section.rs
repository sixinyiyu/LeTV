//! Home and detail page sections returned by `catalog` plugins.
//!
//! Layouts ([`SectionLayout`]) are a closed set: media rows (`hero`, `posters`, `backdrops`) take
//! inline `items` or an on-demand `list` id; `collections` carries curated movie/music collection
//! cards; `music` / `musiclist` carry playable [`MusicItem`] tracks; `tiles` open lists; `people`,
//! `images`, `facts`, and `text` carry their own payloads. On detail pages
//! (`Page::Detail`), reserved ids (`overview`, `people`, `stills`, `related`) refer to
//! [`BuiltinSection`] slots and `hero` degrades to `backdrops`. Invalid or duplicate-id sections
//! are dropped individually up to [`MAX_SECTIONS`].

use std::collections::HashSet;

use nsh_core::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::live::LiveChannel;
use super::media::{Media, Person, clean, lenient};
use super::music::MusicItem;

const MAX_SECTIONS: usize = 40;
const MAX_ITEMS: usize = 50;
const MAX_TEXT_CHARS: usize = 5000;

/// Visual layout of a section.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PropEnum, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SectionLayout {
    Hero,
    #[default]
    Posters,
    Backdrops,
    Row1,
    Row2,
    Row3,
    Row4,
    List,
    Tiles,
    People,
    Images,
    Facts,
    Text,
    Music,
    Musiclist,
    Collections,
    Live,
    Livelist,
}

impl SectionLayout {
    fn parse(value: Option<&str>) -> Self {
        match value.map(str::trim) {
            Some("hero") => Self::Hero,
            Some("backdrops") => Self::Backdrops,
            Some("row1") | Some("row-1") => Self::Row1,
            Some("row2") | Some("row-2") => Self::Row2,
            Some("row3") | Some("row-3") => Self::Row3,
            Some("row4") | Some("row-4") => Self::Row4,
            Some("list") => Self::List,
            Some("tiles") => Self::Tiles,
            Some("people") => Self::People,
            Some("images") => Self::Images,
            Some("facts") => Self::Facts,
            Some("text") => Self::Text,
            Some("music") => Self::Music,
            Some("musiclist") | Some("music-list") | Some("music_list") => Self::Musiclist,
            Some("collections") => Self::Collections,
            Some("live") => Self::Live,
            Some("livelist") | Some("live-list") | Some("live_list") => Self::Livelist,
            _ => Self::Posters,
        }
    }
}

/// Built-in sections of the detail page referenced by reserved id.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BuiltinSection {
    Overview,
    People,
    Stills,
    Related,
}

impl BuiltinSection {
    pub const DEFAULT: [Self; 4] = [Self::Overview, Self::People, Self::Stills, Self::Related];

    pub fn id(self) -> &'static str {
        match self {
            Self::Overview => "overview",
            Self::People => "people",
            Self::Stills => "stills",
            Self::Related => "related",
        }
    }

    fn section(self, title: Option<String>) -> Section {
        Section {
            id: self.id().to_owned(),
            title: title.unwrap_or_default(),
            builtin: Some(self),
            ..Section::default()
        }
    }
}

/// Category tile linking to a `catalog.list` ranking.
#[derive(Debug, Clone, Default, PartialEq, JsObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tile {
    pub title: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default, deserialize_with = "lenient::string")]
    pub list: String,
    /// Optional catalog page id (`catalog.page`) opened instead of a list.
    #[serde(default, deserialize_with = "lenient::opt_string")]
    pub page: Option<String>,
}

/// One card in a `collections` section: a movie or music collection that opens its own catalog page.
#[derive(Debug, Clone, Default, PartialEq, JsObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionCard {
    #[serde(deserialize_with = "lenient::string")]
    pub id: String,
    #[serde(deserialize_with = "lenient::string")]
    pub title: String,
    /// `"movie"` (movie/TV collection), `"music"` (playlist) or `"live"` (live channels).
    #[serde(default, deserialize_with = "lenient::string")]
    pub kind: String,
    #[serde(default, deserialize_with = "lenient::opt_string")]
    pub image: Option<String>,
    #[serde(default)]
    pub images: Vec<String>,
    #[serde(default, deserialize_with = "lenient::opt_string")]
    pub subtitle: Option<String>,
    /// Catalog page id (`catalog.page`) opened when the card is pressed.
    #[serde(default, deserialize_with = "lenient::opt_string")]
    pub page: Option<String>,
}

/// Key-value metadata row in a `facts` section.
#[derive(Debug, Clone, Default, PartialEq, JsObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fact {
    pub label: String,
    #[serde(deserialize_with = "lenient::string")]
    pub value: String,
}

/// Normalized section: only fields for `layout` (or `builtin`) are populated.
#[derive(Debug, Clone, Default, PartialEq, JsObject, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub subtitle: Option<String>,
    pub layout: SectionLayout,
    pub builtin: Option<BuiltinSection>,
    pub list: Option<String>,
    #[serde(default)]
    pub ranked: bool,
    /// Number of columns for a `live` or `music` grid (1 to 4); absent keeps the host default.
    #[serde(default)]
    pub columns: Option<u32>,
    pub media: Vec<Media>,
    #[serde(default)]
    pub music: Vec<MusicItem>,
    #[serde(default)]
    pub collections: Vec<CollectionCard>,
    #[serde(default)]
    pub live: Vec<LiveChannel>,
    pub tiles: Vec<Tile>,
    pub people: Vec<Person>,
    pub images: Vec<String>,
    pub facts: Vec<Fact>,
    pub text: Option<String>,
}

/// Target page context (controls built-in section references and `hero` degradation).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Page {
    Home,
    Detail,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSection {
    #[serde(default, deserialize_with = "lenient::opt_string")]
    id: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    subtitle: Option<String>,
    #[serde(default)]
    layout: Option<String>,
    #[serde(default)]
    items: Vec<Value>,
    #[serde(default, deserialize_with = "lenient::opt_string")]
    list: Option<String>,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    ranked: bool,
    #[serde(default)]
    columns: Option<u32>,
}

/// Normalizes plugin sections, dropping invalid or duplicate-id entries up to [`MAX_SECTIONS`].
pub fn normalize_sections(values: Vec<Value>, page: Page) -> Vec<Section> {
    let mut seen = HashSet::new();
    values
        .into_iter()
        .filter_map(|v| normalize(serde_json::from_value::<RawSection>(v).ok()?, page))
        .filter(|s| seen.insert(s.id.clone()))
        .take(MAX_SECTIONS)
        .collect()
}

/// Default detail body sections when a plugin omits `sections`.
pub fn default_detail_sections() -> Vec<Section> {
    BuiltinSection::DEFAULT
        .into_iter()
        .map(|b| b.section(None))
        .collect()
}

fn normalize(raw: RawSection, page: Page) -> Option<Section> {
    let id = clean(raw.id)?;
    let title = clean(raw.title);
    if page == Page::Detail
        && let Some(builtin) = BuiltinSection::DEFAULT.into_iter().find(|b| b.id() == id)
    {
        return Some(builtin.section(title));
    }
    let title = title?;
    let mut layout = SectionLayout::parse(raw.layout.as_deref());
    if page == Page::Detail && layout == SectionLayout::Hero {
        layout = SectionLayout::Backdrops;
    }
    let mut s = Section {
        id,
        title,
        subtitle: clean(raw.subtitle),
        layout,
        ranked: raw.ranked,
        columns: raw.columns.map(|value| value.clamp(1, 4)),
        ..Section::default()
    };
    let items = raw.items.into_iter().take(MAX_ITEMS);
    let non_empty = match layout {
        SectionLayout::Hero
        | SectionLayout::Posters
        | SectionLayout::Backdrops
        | SectionLayout::Row1
        | SectionLayout::Row2
        | SectionLayout::Row3
        | SectionLayout::Row4
        | SectionLayout::List => {
            s.list = clean(raw.list);
            s.media = parsed(items, Media::normalize);
            s.list.is_some() || !s.media.is_empty()
        }
        SectionLayout::Music | SectionLayout::Musiclist => {
            s.music = parsed(items, MusicItem::normalize);
            !s.music.is_empty()
        }
        SectionLayout::Collections => {
            s.collections = parsed(items, |c: CollectionCard| {
                let id = clean(Some(c.id))?;
                let title = clean(Some(c.title))?;
                let kind = match clean(Some(c.kind))
                    .unwrap_or_default()
                    .to_ascii_lowercase()
                    .as_str()
                {
                    "music" => "music",
                    "live" => "live",
                    _ => "movie",
                }
                .to_owned();
                let images = c
                    .images
                    .into_iter()
                    .filter_map(|value| clean(Some(value)))
                    .take(3)
                    .collect();
                Some(CollectionCard {
                    id,
                    title,
                    kind,
                    image: clean(c.image),
                    images,
                    subtitle: clean(c.subtitle),
                    page: clean(c.page),
                })
            });
            !s.collections.is_empty()
        }
        SectionLayout::Live | SectionLayout::Livelist => {
            s.live = parsed(items, LiveChannel::normalize);
            !s.live.is_empty()
        }
        SectionLayout::Tiles => {
            s.tiles = parsed(items, |t: Tile| {
                let title = clean(Some(t.title))?;
                let list = clean(Some(t.list));
                let page = clean(t.page);
                if list.is_none() && page.is_none() {
                    return None;
                }
                Some(Tile {
                    title,
                    icon: clean(t.icon),
                    list: list.unwrap_or_default(),
                    page,
                })
            });
            !s.tiles.is_empty()
        }
        SectionLayout::People => {
            s.people = parsed(items, Person::normalize);
            !s.people.is_empty()
        }
        SectionLayout::Images => {
            s.images = items
                .filter_map(|v| clean(v.as_str().map(str::to_owned)))
                .collect();
            !s.images.is_empty()
        }
        SectionLayout::Facts => {
            s.facts = parsed(items, |f: Fact| {
                Some(Fact {
                    label: clean(Some(f.label))?,
                    value: clean(Some(f.value))?,
                })
            });
            !s.facts.is_empty()
        }
        SectionLayout::Text => {
            s.text = clean(raw.text).map(|t| t.chars().take(MAX_TEXT_CHARS).collect());
            s.text.is_some()
        }
    };
    non_empty.then_some(s)
}

fn parsed<T: serde::de::DeserializeOwned>(
    items: impl Iterator<Item = Value>,
    keep: impl Fn(T) -> Option<T>,
) -> Vec<T> {
    items
        .filter_map(|v| keep(serde_json::from_value::<T>(v).ok()?))
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn run(values: Value, page: Page) -> Vec<Section> {
        normalize_sections(values.as_array().cloned().unwrap_or_default(), page)
    }

    #[test]
    fn each_layout_normalizes_its_data() {
        let s = run(
            json!([
                { "id": "hot", "title": " 热门 ", "layout": "hero", "list": 7 },
                { "id": "series", "title": "系列", "layout": "posters", "items": [
                    { "id": 1, "kind": "movie", "title": "片" }, { "id": "", "kind": "movie", "title": "无 id" }
                ] },
                { "id": "cats", "title": "分类", "layout": "tiles", "items": [
                    { "title": "动作", "icon": " bolt ", "list": "action" }, { "title": "缺榜单" }
                ] },
                { "id": "cast", "title": "主创", "layout": "people", "items": [{ "name": " 甲 ", "role": "" }, { "name": "" }] },
                { "id": "pics", "title": "图", "layout": "images", "items": [" https://a/1.jpg ", 3, ""] },
                { "id": "awards", "title": "获奖", "layout": "facts", "items": [{ "label": "年份", "value": 1994 }, { "label": "空", "value": " " }] },
                { "id": "notes", "title": "幕后", "layout": "text", "text": " 一段话 " },
            ]),
            Page::Home,
        );
        let ids: Vec<_> = s.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(
            ids,
            ["hot", "series", "cats", "cast", "pics", "awards", "notes"]
        );
        assert_eq!(
            (s[0].title.as_str(), s[0].layout, s[0].list.as_deref()),
            ("热门", SectionLayout::Hero, Some("7"))
        );
        assert_eq!(s[1].media.len(), 1);
        assert_eq!(
            s[2].tiles,
            [Tile {
                title: "动作".into(),
                icon: Some("bolt".into()),
                list: "action".into(),
                page: None
            }]
        );
        assert_eq!(
            (
                s[3].people.len(),
                s[3].people[0].name.as_str(),
                s[3].people[0].role.clone()
            ),
            (1, "甲", None)
        );
        assert_eq!(s[4].images, ["https://a/1.jpg"]);
        assert_eq!(
            s[5].facts,
            [Fact {
                label: "年份".into(),
                value: "1994".into()
            }]
        );
        assert_eq!(s[6].text.as_deref(), Some("一段话"));
    }

    #[test]
    fn music_section_normalizes_tracks() {
        let s = run(
            json!([{
                "id": "classics",
                "title": "欧美经典音乐",
                "layout": "music",
                "columns": 3,
                "items": [
                    {
                        "id": "track-1",
                        "title": "Dancing Queen",
                        "artist": "ABBA",
                        "album": "Arrival",
                        "artwork": "https://img.example.com/cover.jpg",
                        "duration": "03:51",
                        "extra": { "url": "https://music.example.com/1.mp3" }
                    },
                    { "id": "", "title": "无 id" },
                    { "id": "track-2", "title": "" }
                ]
            }]),
            Page::Home,
        );
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].layout, SectionLayout::Music);
        assert_eq!(s[0].columns, Some(3));
        assert_eq!(s[0].music.len(), 1);
        assert_eq!(s[0].music[0].title, "Dancing Queen");
        assert_eq!(s[0].music[0].duration, Some(231));
        assert_eq!(
            s[0].music[0].extra.get("url").and_then(|v| v.as_str()),
            Some("https://music.example.com/1.mp3")
        );
        assert!(s[0].media.is_empty());
        assert!(s[0].live.is_empty());
    }

    #[test]
    fn invalid_sections_are_dropped_individually() {
        let s = run(
            json!([
                { "title": "缺 id", "list": "x" },
                { "id": "a", "list": "x" },
                { "id": "b", "title": "没有内容", "layout": "posters" },
                { "id": "c", "title": "条目全无效", "layout": "facts", "items": [{ "label": "x" }] },
                { "id": "d", "title": "不认识的排布当海报", "layout": "carousel", "list": "x" },
                { "id": "d", "title": "重复", "list": "y" },
                "不是对象",
            ]),
            Page::Home,
        );
        assert_eq!(s.len(), 1);
        assert_eq!(
            (s[0].id.as_str(), s[0].layout),
            ("d", SectionLayout::Posters)
        );
        let s = run(
            json!([{ "id": "people" }, { "id": "related", "title": "推荐", "list": "r" }]),
            Page::Home,
        );
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].builtin, None);
    }

    #[test]
    fn detail_references_builtin_sections() {
        let s = run(
            json!([
                { "id": "people", "title": " 主创 ", "layout": "facts" },
                { "id": "hero", "title": "大图", "layout": "hero", "list": "x" },
                { "id": "overview" },
                { "id": "overview", "title": "重复的只留第一个" },
            ]),
            Page::Detail,
        );
        let got: Vec<_> = s
            .iter()
            .map(|s| (s.id.as_str(), s.builtin, s.title.as_str()))
            .collect();
        assert_eq!(
            got,
            [
                ("people", Some(BuiltinSection::People), "主创"),
                ("hero", None, "大图"),
                ("overview", Some(BuiltinSection::Overview), ""),
            ]
        );
        assert_eq!(s[1].layout, SectionLayout::Backdrops);
        let ids: Vec<_> = default_detail_sections()
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert_eq!(ids, ["overview", "people", "stills", "related"]);
    }

    #[test]
    fn curated_layouts_keep_subtitle_rank_and_live_channels() {
        let s = run(
            json!([
                {
                    "id": "top",
                    "title": "年度榜单",
                    "subtitle": "编辑精选",
                    "layout": "row-3",
                    "ranked": true,
                    "items": [{
                        "id": "m",
                        "kind": "movie",
                        "title": "片",
                        "badges": ["4K", " 经典 ", ""],
                        "play": [{
                            "name": "线路1",
                            "episodes": [{ "name": "正片", "url": "https://e/a.m3u8" }]
                        }]
                    }]
                },
                {
                    "id": "live",
                    "title": "直播",
                    "layout": "live",
                    "columns": 9,
                    "items": [{
                        "name": "CCTV-1",
                        "group": "央视",
                        "streams": [{ "url": "https://e/live.m3u8" }]
                    }]
                }
            ]),
            Page::Home,
        );
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].layout, SectionLayout::Row3);
        assert_eq!(s[0].subtitle.as_deref(), Some("编辑精选"));
        assert!(s[0].ranked);
        let media = &s[0].media[0];
        assert_eq!(
            media.badges.as_deref(),
            Some(&["4K".to_owned(), "经典".to_owned()][..])
        );
        assert_eq!(media.play.as_ref().map(Vec::len), Some(1));
        assert!(media.play.as_ref().unwrap()[0].playable);
        assert_eq!(s[1].layout, SectionLayout::Live);
        assert_eq!(s[1].columns, Some(4));
        assert_eq!(s[1].live.len(), 1);
        assert_eq!(s[1].live[0].name, "CCTV-1");
    }

    #[test]
    fn collection_cards_and_music_list_normalize() {
        let s = run(
            json!([
                {
                    "id": "nostalgic-collections",
                    "title": "怀旧经典-合集",
                    "layout": "collections",
                    "items": [
                        {
                            "id": "c1",
                            "title": "大决战系列",
                            "kind": "movie",
                            "images": ["https://a/1.jpg", "https://a/2.jpg", "https://a/3.jpg", "https://a/4.jpg"],
                            "subtitle": "3 部影片 · 历史 / 战争",
                            "page": "collection:home:x:c1"
                        },
                        {
                            "id": "c2",
                            "title": "F.I.R（飞儿乐团）",
                            "kind": "MUSIC",
                            "image": "https://a/c.jpg",
                            "page": "collection:home:x:c2"
                        },
                        {
                            "id": "c3",
                            "title": "直播合集",
                            "kind": "live",
                            "page": "collection:home:x:c3"
                        },
                        { "id": "", "title": "缺 id" }
                    ]
                },
                {
                    "id": "tracks",
                    "title": "歌曲列表",
                    "layout": "music-list",
                    "items": [
                        { "id": "m1", "title": "我们的爱", "artist": "F.I.R.", "duration": "04:47" },
                        { "id": "", "title": "坏条目" }
                    ]
                },
                {
                    "id": "channels",
                    "title": "直播频道",
                    "layout": "live-list",
                    "items": [
                        {
                            "name": "A",
                            "group": "综合频道",
                            "streams": [{ "url": "https://live.example.com/a.m3u8" }]
                        },
                        { "name": "", "streams": [{ "url": "https://live.example.com/bad.m3u8" }] }
                    ]
                }
            ]),
            Page::Home,
        );
        assert_eq!(s.len(), 3);
        assert_eq!(s[0].layout, SectionLayout::Collections);
        assert_eq!(s[0].collections.len(), 3);
        assert_eq!(s[0].collections[0].kind, "movie");
        assert_eq!(s[0].collections[0].images.len(), 3);
        assert_eq!(
            s[0].collections[0].page.as_deref(),
            Some("collection:home:x:c1")
        );
        assert_eq!(s[0].collections[1].kind, "music");
        assert_eq!(
            s[0].collections[1].image.as_deref(),
            Some("https://a/c.jpg")
        );
        assert_eq!(s[0].collections[2].kind, "live");
        assert_eq!(s[1].layout, SectionLayout::Musiclist);
        assert_eq!(s[1].music.len(), 1);
        assert_eq!(s[1].music[0].duration, Some(287));
        assert_eq!(s[2].layout, SectionLayout::Livelist);
        assert_eq!(s[2].live.len(), 1);
        assert_eq!(s[2].live[0].name, "A");
        assert_eq!(s[2].live[0].group.as_deref(), Some("综合频道"));
    }

    #[test]
    fn counts_and_lengths_are_capped() {
        let many: Vec<Value> = (0..60)
            .map(|i| json!({ "id": i, "title": "x", "list": "l" }))
            .collect();
        assert_eq!(normalize_sections(many, Page::Home).len(), MAX_SECTIONS);
        let items: Vec<Value> = (0..80)
            .map(|i| json!({ "label": "x", "value": i }))
            .collect();
        let s = run(
            json!([{ "id": "f", "title": "x", "layout": "facts", "items": items }]),
            Page::Home,
        );
        assert_eq!(s[0].facts.len(), MAX_ITEMS);
        let long = "字".repeat(MAX_TEXT_CHARS + 10);
        let s = run(
            json!([{ "id": "t", "title": "x", "layout": "text", "text": long }]),
            Page::Home,
        );
        assert_eq!(s[0].text.as_ref().unwrap().chars().count(), MAX_TEXT_CHARS);
    }
}
