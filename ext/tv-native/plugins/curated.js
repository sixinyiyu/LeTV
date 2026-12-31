// ==LeTVPlugin==
// {
//   "id": "curated",
//   "name": "Le优选",
//   "version": 1,
//   "api": 2,
//   "provides": ["catalog"],
//   "description": "由后端生成的 Le优选目录，支持加载自定义配置的频道与影视专题",
//   "hosts": ["*"],
//   "settings": [
//     { "name": "url", "kind": "url", "label": "配置地址" }
//   ],
//   "translations": {
//     "en": {
//       "name": "Curated catalog",
//       "description": "Backend-generated Le Select catalog that loads custom-configured channels and media subjects",
//       "settings": { "url": "Configuration URL" }
//     }
//   }
// }
// ==/LeTVPlugin==

// Built-in curated catalog plugin. The JSON is a data-only document described in docs/curated-catalog.md;
// this plugin maps it onto the host's Catalog extension point:
// - channels → Catalog.channels (`page: channel:<id>`); a channel with id `home` is reserved for
//   Catalog.home and is not repeated in the navigation
// - 首页 (Catalog.home) → the reserved `home` channel when present, otherwise the first visible
//   channel (same fallback as before)
// - subjects → Catalog.page sections; each widget becomes one section so mixed movie / TV / live
//   compositions keep their own arrangement and widget title; `widgetType: "video"` mixes movie and
//   TV items in one media section; `widgetType: "collections"` draws movie/music collection cards
//   that open their own `collection:<channel>:<subject>:<collection>` catalog page
// - items → Media (movie/tv), MusicItem (music) or LiveChannel (live); direct play lines travel in
//   `Media.play` and direct music URLs in `MusicItem.extra.url`
// - metadata enrichment is done by the backend that produces the JSON; fields missing here stay empty

const SCHEMA = "letv.curated/v1";
// Static curated documents change infrequently; a 30-minute HTTP cache keeps catalog.page() instant
// instead of blocking on a slow network refresh while the user browses. While the curated source is
// visible the home/schedule refresh revalidates it in the background shortly after expiry.
const CACHE_TTL = 1800;
const PAGE_SIZE = 20;
const PLAYABLE_LAYOUTS = new Set(["hero", "posters", "backdrops", "row1", "row2", "row3", "row4", "list"]);

/** Parses the optional `columns` field (1..4); defaults to 4. */
function columnsOf(raw, fallback) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(4, Math.max(1, Math.floor(value)));
}

/**
 * Resolves a subject's semantic type into the host's SectionLayout:
 * `hero` / `list` stay as-is; `grid` uses `columns` (1..4) and maps to the host's `rowN`.
 * Legacy `row-1`..`row-4` values are still accepted for compatibility; new documents should use
 * `type: "grid"` + `columns`.
 */
function subjectLayout(raw) {
  const type = text(raw.type).toLowerCase();
  if (type === "hero") return { layout: "hero", columns: 4 };
  if (type === "list") return { layout: "list", columns: 1 };
  if (type === "grid") {
    const columns = columnsOf(raw.columns, 4);
    return { layout: `row${columns}`, columns };
  }
  const legacy = /^row-([1-4])$/.exec(type);
  if (legacy) {
    const columns = Number(legacy[1]);
    return { layout: `row${columns}`, columns };
  }
  const columns = columnsOf(raw.columns, 4);
  return { layout: `row${columns}`, columns };
}
const ICONS = new Set([
  "home", "search", "user", "play", "pause", "star", "history", "refresh", "grid", "list",
  "server", "gear", "alert", "more", "tv", "film", "clapper", "sparkles", "mic", "music", "heart",
  "sun", "bolt", "rocket", "smile", "ghost", "globe", "lock",
]);

/** @type {{ url: string; at: number; value: any } | null} */
let cached = null;

function text(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function isHttpUrl(value) {
  const s = text(value);
  return /^https?:\/\//i.test(s);
}

function arr(value) {
  return Array.isArray(value) ? value : [];
}

function obj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

const DAY_INDEX = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};
const DAY_GROUPS = {
  daily: [0, 1, 2, 3, 4, 5, 6],
  everyday: [0, 1, 2, 3, 4, 5, 6],
  weekday: [1, 2, 3, 4, 5],
  weekdays: [1, 2, 3, 4, 5],
  weekend: [0, 6],
  weekends: [0, 6],
};

/** Parses `HH:mm` into minutes since midnight (00:00..24:00). */
function clockOf(value) {
  const clock = text(value);
  if (clock === "24:00") return 24 * 60;
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 24 || minute > 59 || (hour === 24 && minute !== 0)) return null;
  return hour * 60 + minute;
}

/** Parses `days` (0=Sunday..6=Saturday, names, or aliases); null = every day, undefined = invalid. */
function daysOf(value) {
  if (value === undefined || value === null || value === "") return null;
  const out = new Set();
  const add = (raw) => {
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 6) {
      out.add(raw);
      return true;
    }
    if (typeof raw === "string") {
      const key = raw.trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(DAY_INDEX, key)) {
        out.add(DAY_INDEX[key]);
        return true;
      }
      if (Object.prototype.hasOwnProperty.call(DAY_GROUPS, key)) {
        for (const day of DAY_GROUPS[key]) out.add(day);
        return true;
      }
    }
    return false;
  };
  if (Array.isArray(value)) {
    for (const raw of value) {
      if (!add(raw)) return undefined;
    }
    return out.size > 0 ? out : undefined;
  }
  return add(value) && out.size > 0 ? out : undefined;
}

function rangeOf(startRaw, endRaw) {
  const startText = text(startRaw);
  const endText = text(endRaw);
  const start = startText ? clockOf(startText) : 0;
  const end = endText ? clockOf(endText) : 24 * 60;
  if (start === null || end === null || start === end) return null;
  return { start, end };
}

/**
 * Parses an optional `schedule`:
 * `{ days?: ..., ranges?: [{ start, end }], start?: "HH:mm", end?: "HH:mm" }`.
 * `ranges` supports multiple time windows in one day; `start`/`end` is the single-window shorthand.
 * Returns null when absent or invalid (invalid schedules do not hide content).
 */
function scheduleOf(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const days = daysOf(raw.days);
  if (days === undefined) return null;
  let ranges;
  if (raw.ranges !== undefined) {
    if (!Array.isArray(raw.ranges) || raw.ranges.length === 0) return null;
    ranges = [];
    for (const value of raw.ranges) {
      const item = obj(value);
      if (!item.start && !item.end) return null;
      const range = rangeOf(item.start, item.end);
      if (!range) return null;
      ranges.push(range);
    }
  } else {
    const range = rangeOf(raw.start, raw.end);
    if (!range) return null;
    ranges = [range];
  }
  return { days, ranges };
}

/** Whether `schedule` allows the device-local time `now`; an omitted schedule allows everything. */
function scheduleAllows(schedule, now) {
  if (!schedule) return true;
  const day = now.getDay();
  const previousDay = (day + 6) % 7;
  const minutes = now.getHours() * 60 + now.getMinutes();
  const dayAllowed = (value) => !schedule.days || schedule.days.has(value);
  for (const range of schedule.ranges) {
    if (range.start < range.end) {
      if (dayAllowed(day) && minutes >= range.start && minutes < range.end) return true;
      continue;
    }
    // Overnight range (e.g. 20:00–08:00): the part after midnight belongs to the previous day's window.
    if (minutes >= range.start && dayAllowed(day)) return true;
    if (minutes < range.end && dayAllowed(previousDay)) return true;
  }
  return false;
}

function fail(message) {
  throw new Error(message);
}

function badSchema(detail) {
  fail(
    i18n.pick({
      en: `Invalid curated catalog (${detail})`,
      zh: `Le优选格式无效（${detail}）`,
    }),
  );
}

function headersOf(value) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, raw] of Object.entries(obj(value))) {
    const name = key.trim();
    const value = text(raw);
    if (name && value) out[name] = value;
  }
  return out;
}

function streamOf(raw) {
  const value = obj(raw);
  const url = text(value.url);
  if (!url) return null;
  /** @type {any} */
  const stream = { url, headers: headersOf(value.headers) };
  const name = text(value.name);
  if (name) stream.name = name;
  return stream;
}

function playLinesOf(raw) {
  /** @type {any[]} */
  const lines = [];
  const direct = text(raw.playurl);
  if (direct) {
    lines.push({ name: "线路1", episodes: [{ name: "正片", url: direct, headers: headersOf(raw.headers) }] });
  }
  for (const value of arr(raw.playlines)) {
    const line = obj(value);
    /** @type {any[]} */
    const episodes = [];
    for (const episodeValue of arr(line.episodes)) {
      if (typeof episodeValue === "string") {
        if (episodeValue.trim()) episodes.push({ name: "", url: episodeValue.trim() });
        continue;
      }
      const episode = obj(episodeValue);
      const url = text(episode.url);
      if (!url) continue;
      /** @type {any} */
      const item = { url };
      const name = text(episode.name);
      if (name) item.name = name;
      const headers = headersOf(episode.headers);
      if (Object.keys(headers).length > 0) item.headers = headers;
      episodes.push(item);
    }
    if (episodes.length > 0) lines.push({ name: text(line.name), episodes });
  }
  return lines;
}

function mediaOf(raw) {
  /** @type {any[]} */
  const play = text(raw.action).toLowerCase() === "detail" ? [] : playLinesOf(raw);
  /** @type {any} */
  const media = {
    id: text(raw.id),
    kind: raw.kind === "tv" ? "tv" : "movie",
    title: text(raw.title),
  };
  const optional = [
    ["originalTitle", "originalTitle"],
    ["year", "year"],
    ["poster", "poster"],
    ["backdrop", "backdrop"],
    ["logo", "logo"],
    ["subtitle", "subtitle"],
    ["overview", "overview"],
  ];
  for (const [key, target] of optional) {
    const value = text(raw[key]);
    if (value) media[target] = value;
  }
  if (typeof raw.rating === "number" && Number.isFinite(raw.rating)) media.rating = raw.rating;
  const badges = arr(raw.badges).map(text).filter(Boolean);
  if (badges.length > 0) media.badges = badges.slice(0, 6);
  if (play.length > 0) media.play = play;
  return media;
}

/** Maps a `kind: "music"` item onto the host `MusicItem` shape. Requires a direct HTTP(S) URL. */
function musicOf(raw) {
  const url = text(raw.url || raw.playurl || raw.playUrl);
  if (!isHttpUrl(url)) return null;
  /** @type {any} */
  const music = {
    id: text(raw.id),
    title: text(raw.title),
  };
  const artist = text(raw.artist || raw.singer || raw.author);
  if (artist) music.artist = artist;
  const album = text(raw.album);
  if (album) music.album = album;
  const artwork = text(raw.artwork || raw.cover || raw.poster || raw.thumb);
  if (isHttpUrl(artwork)) music.artwork = artwork;
  if (raw.duration !== undefined && raw.duration !== null && raw.duration !== "") music.duration = raw.duration;
  /** @type {any} */
  const extra = { url };
  const headers = headersOf(raw.headers);
  if (Object.keys(headers).length > 0) extra.headers = headers;
  music.extra = extra;
  return music;
}

function liveChannelOf(raw) {
  /** @type {any[]} */
  const streams = [];
  for (const value of arr(raw.streams)) {
    const stream = streamOf(value);
    if (stream) streams.push(stream);
  }
  const direct = text(raw.playurl);
  if (direct) streams.push({ url: direct, headers: headersOf(raw.headers) });
  if (streams.length === 0) return null;
  /** @type {any} */
  const channel = { name: text(raw.title), streams };
  const group = text(raw.group);
  if (group) channel.group = group;
  const logo = text(raw.logo || raw.poster);
  if (logo) channel.logo = logo;
  return channel;
}

/** All item ids referenced by a widget, including items grouped inside `collections` cards. */
function widgetItemIds(widget) {
  const ids = [];
  const add = (value) => {
    const id = text(value);
    if (id && !ids.includes(id)) ids.push(id);
  };
  for (const value of arr(widget.raw.itemIds)) add(value);
  for (const rawCollection of arr(widget.raw.collections)) {
    for (const value of arr(obj(rawCollection).itemIds)) add(value);
  }
  return ids;
}

function normalizeItem(raw) {
  const value = obj(raw);
  const id = text(value.id);
  const title = text(value.title);
  const kind = text(value.kind).toLowerCase();
  if (!id || !title || !["movie", "tv", "live", "music"].includes(kind)) return null;
  if (kind === "live") {
    const channel = liveChannelOf(value);
    return channel ? { id, kind, title, raw: value, channel } : null;
  }
  if (kind === "music") {
    const music = musicOf(value);
    return music ? { id, kind, title, raw: value, music } : null;
  }
  return { id, kind, title, raw: value, media: mediaOf(value), action: text(value.action).toLowerCase() };
}

function normalizeCatalog(raw) {
  const value = obj(raw);
  if (text(value.schema) !== SCHEMA) badSchema("schema");
  if (!Array.isArray(value.channels) || !Array.isArray(value.items)) badSchema("channels/items");

  /** @type {Map<string, any>} */
  const items = new Map();
  for (const rawItem of value.items) {
    const item = normalizeItem(rawItem);
    if (item && !items.has(item.id)) items.set(item.id, item);
  }

  /** @type {any[]} */
  const channels = [];
  /** @type {Map<string, any>} */
  const channelById = new Map();
  for (const rawChannel of value.channels) {
    const channelRaw = obj(rawChannel);
    const id = text(channelRaw.id);
    const title = text(channelRaw.title);
    if (!id || !title || channelById.has(id)) continue;
    /** @type {any[]} */
    const subjects = [];
    for (const rawSubject of arr(channelRaw.subjects)) {
      const subjectRaw = obj(rawSubject);
      const subjectId = text(subjectRaw.id);
      const subjectTitle = text(subjectRaw.title);
      if (!subjectId || !subjectTitle) continue;
      /** @type {any[]} */
      const widgets = [];
      for (const rawWidget of arr(subjectRaw.widgets)) {
        const widgetRaw = obj(rawWidget);
        const widgetId = text(widgetRaw.id);
        const widgetType = text(widgetRaw.widgetType).toLowerCase();
        if (!widgetId || !["movie", "tv", "video", "live", "music", "text", "tiles", "collections"].includes(widgetType)) continue;
        widgets.push({ id: widgetId, raw: widgetRaw, widgetType });
      }
      if (widgets.some((widget) => widget.widgetType === "text" || widget.widgetType === "tiles") ||
          widgets.some((widget) => widgetItemIds(widget).length > 0)) {
        subjects.push({ id: subjectId, raw: subjectRaw, title: subjectTitle, widgets });
      }
    }
    if (subjects.length === 0) continue;
    const channel = {
      id,
      title,
      subtitle: text(channelRaw.subtitle),
      description: text(channelRaw.description),
      backdrop: text(channelRaw.backdrop),
      icon: text(channelRaw.icon).toLowerCase(),
      schedule: scheduleOf(channelRaw.schedule),
      subjects,
    };
    channels.push(channel);
    channelById.set(id, channel);
  }

  return {
    raw: value,
    name: text(value.name),
    description: text(value.description),
    schedule: scheduleOf(value.schedule),
    items,
    channels,
    channelById,
  };
}

async function load() {
  const url = text(config.url);
  if (!url) fail(i18n.pick({ en: "Configure the curated catalog URL first", zh: "请先配置 Le优选地址" }));
  if (cached && cached.url === url && Date.now() - cached.at < CACHE_TTL * 1000) return cached.value;
  try {
    const body = await http.get(url, undefined, { cache: CACHE_TTL });
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      badSchema("JSON");
    }
    const value = normalizeCatalog(parsed);
    cached = { url, at: Date.now(), value };
    return value;
  } catch (error) {
    // Keep the last successful catalog when a refresh fails (backend may be temporarily down).
    if (cached && cached.url === url) {
      console.info(`curated catalog refresh failed, using cache: ${error && error.message}`);
      return cached.value;
    }
    throw error;
  }
}

function subjectIdsOf(subject) {
  const ids = [];
  for (const widget of subject.widgets) {
    for (const id of widgetItemIds(widget)) {
      if (!ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

function collectionKindOf(raw) {
  const kind = text(raw.kind || raw.type).toLowerCase();
  if (kind === "music") return "music";
  if (kind === "live") return "live";
  return "movie";
}

function collectionItemsOf(catalog, raw, kind) {
  return arr(raw.itemIds)
    .map(text)
    .filter(Boolean)
    .map((id) => catalog.items.get(id))
    .filter((item) => {
      if (!item) return false;
      if (kind === "music") return item.kind === "music";
      if (kind === "live") return item.kind === "live";
      return item.kind === "movie" || item.kind === "tv";
    });
}

function collectionSubtitle(kind, matched) {
  if (kind === "music") {
    const titles = matched.slice(0, 4).map((item) => item.title).filter(Boolean);
    return `${matched.length} 首歌曲${titles.length ? ` · ${titles.join(" / ")}` : ""}`;
  }
  if (kind === "live") {
    const names = matched.slice(0, 4).map((item) => text(item.channel?.name || item.title)).filter(Boolean);
    return `${matched.length} 个直播频道${names.length ? ` · ${names.join(" / ")}` : ""}`;
  }
  const genres = [];
  for (const item of matched) {
    for (const genre of arr(item.raw.genres).map(text)) {
      if (genre && !genres.includes(genre)) genres.push(genre);
    }
  }
  const preferred = genres.filter((genre) => genre !== "剧情");
  const chosen = (preferred.length > 0 ? preferred : genres).slice(0, 2);
  return `${matched.length} 部影片${chosen.length ? ` · ${chosen.join(" / ")}` : ""}`;
}

function collectionImagesOf(raw, kind, matched) {
  const explicit = arr(raw.images).map(text).filter(isHttpUrl);
  if (explicit.length > 0) return explicit.slice(0, 3);
  const image = text(raw.image || raw.cover || raw.poster);
  if (isHttpUrl(image)) return [image];
  if (kind === "music") {
    return matched.map((item) => text(item.music?.artwork)).filter(isHttpUrl).slice(0, 1);
  }
  if (kind === "live") {
    return matched.map((item) => text(item.channel?.logo)).filter(isHttpUrl).slice(0, 3);
  }
  return matched
    .map((item) => text(item.media?.poster || item.media?.backdrop))
    .filter(isHttpUrl)
    .slice(0, 3);
}

function collectionCardOf(catalog, channel, subject, raw) {
  const value = obj(raw);
  const id = text(value.id);
  const title = text(value.title);
  if (!id || !title) return null;
  const kind = collectionKindOf(value);
  const matched = collectionItemsOf(catalog, value, kind);
  if (matched.length === 0) return null;
  const images = collectionImagesOf(value, kind, matched);
  const explicit = text(value.image || value.cover || value.poster);
  /** @type {any} */
  const card = { id, title, kind, page: `collection:${channel.id}:${subject.id}:${id}` };
  const image = isHttpUrl(explicit) ? explicit : images[0] || "";
  if (image) card.image = image;
  if (images.length > 0) card.images = images;
  card.subtitle = text(value.subtitle) || collectionSubtitle(kind, matched);
  return card;
}

function findCollection(channel, subjectId, collectionId) {
  const subject = channel.subjects.find((value) => value.id === subjectId);
  if (!subject) return null;
  for (const widget of subject.widgets) {
    if (widget.widgetType !== "collections") continue;
    for (const rawCollection of arr(widget.raw.collections)) {
      const raw = obj(rawCollection);
      if (text(raw.id) === collectionId) return { subject, raw };
    }
  }
  return null;
}

function collectionMediaOf(item) {
  const media = { ...item.media };
  const runtime = text(item.raw.runtime);
  const allGenres = arr(item.raw.genres).map(text).filter(Boolean);
  const preferred = allGenres.filter((genre) => genre !== "剧情");
  const genres = (preferred.length > 0 ? preferred : allGenres).slice(0, 2).join(" / ");
  const extra = [runtime, genres].filter(Boolean).join(" · ");
  if (extra && !media.subtitle) media.subtitle = extra;
  return media;
}

function collectionPage(catalog, channel, subject, rawCollection) {
  const raw = obj(rawCollection);
  const kind = collectionKindOf(raw);
  const matched = collectionItemsOf(catalog, raw, kind);
  if (matched.length === 0) return null;
  const collectionId = text(raw.id);
  const title = text(raw.title) || subject.title;
  const sectionTitle =
    text(raw.sectionTitle) || (kind === "music" ? "歌曲列表" : kind === "live" ? "直播频道" : "影片列表");
  /** @type {any} */
  const page = {
    id: `collection:${channel.id}:${subject.id}:${collectionId}`,
    template: "topic",
    title,
    subtitle: text(raw.subtitle) || collectionSubtitle(kind, matched),
    sections: [],
  };
  const description = text(raw.description);
  if (description) page.description = description;
  if (kind === "music") {
    page.sections = [{
      id: `${subject.id}:${collectionId}:tracks`,
      title: sectionTitle,
      layout: "musiclist",
      items: matched.map((item) => item.music).filter(Boolean),
    }];
  } else if (kind === "live") {
    page.sections = [{
      id: `${subject.id}:${collectionId}:channels`,
      title: sectionTitle,
      layout: "livelist",
      items: matched.map((item) => item.channel).filter(Boolean),
    }];
  } else {
    page.sections = [{
      id: `${subject.id}:${collectionId}:movies`,
      title: sectionTitle,
      layout: "list",
      items: matched.map(collectionMediaOf).filter(Boolean),
    }];
  }
  return page;
}

function sectionId(subject, widget, index) {
  return subject.widgets.length > 1 ? `${subject.id}:${widget.id || index + 1}` : subject.id;
}

/** Maps one widget onto catalog section fields; returns null when it has nothing to show. */
function buildWidgetSection(catalog, channel, subject, widget, index) {
  const widgetTitle = subject.widgets.length > 1 ? text(widget.raw.title) || subject.title : subject.title;
  const spec = subjectLayout(subject.raw);
  const layout =
    widget.widgetType === "live"
      ? "live"
      : widget.widgetType === "music"
        ? "music"
        : widget.widgetType === "text"
          ? "text"
          : widget.widgetType === "tiles"
            ? "tiles"
            : spec.layout;
  /** @type {any} */
  const section = {
    id: sectionId(subject, widget, index),
    title: widgetTitle,
  };
  const subtitle = text(subject.raw.subtitle);
  if (subtitle) section.subtitle = subtitle;
  if (subject.raw.ranked === true && PLAYABLE_LAYOUTS.has(layout)) section.ranked = true;

  if (widget.widgetType === "text") {
    const body = text(widget.raw.text) || subjectIdsOf({ widgets: [widget] })
      .map((id) => catalog.items.get(id))
      .map((item) => (item ? text(item.raw.text || item.raw.content) : ""))
      .filter(Boolean)
      .join("\n\n");
    if (!body) return null;
    section.layout = "text";
    section.text = body;
    return section;
  }

  if (widget.widgetType === "collections") {
    /** @type {any[]} */
    const collections = [];
    for (const rawCollection of arr(widget.raw.collections)) {
      const card = collectionCardOf(catalog, channel, subject, rawCollection);
      if (card) collections.push(card);
    }
    if (collections.length === 0) return null;
    section.layout = "collections";
    section.items = collections;
    return section;
  }

  if (widget.widgetType === "tiles") {
    /** @type {any[]} */
    const tiles = [];
    for (const rawTile of arr(widget.raw.tiles)) {
      const tileRaw = obj(rawTile);
      const title = text(tileRaw.title);
      const page = text(tileRaw.page);
      const list = text(tileRaw.list);
      if (!title || (!page && !list)) continue;
      /** @type {any} */
      const tile = { title };
      const icon = text(tileRaw.icon).toLowerCase();
      if (ICONS.has(icon)) tile.icon = icon;
      if (page) tile.page = page;
      if (list) tile.list = list;
      tiles.push(tile);
    }
    if (tiles.length === 0) return null;
    section.layout = "tiles";
    section.items = tiles;
    return section;
  }

  const ids = widgetItemIds(widget);
  const matched = ids.map((id) => catalog.items.get(id)).filter((item) => {
    if (!item) return false;
    return widget.widgetType === "video"
      ? item.kind === "movie" || item.kind === "tv"
      : item.kind === widget.widgetType;
  });
  if (matched.length === 0) return null;
  section.layout = layout;
  if (widget.widgetType === "live") {
    section.columns = spec.columns;
    section.items = matched.map((item) => item.channel).filter(Boolean);
    return section;
  }
  if (widget.widgetType === "music") {
    section.columns = spec.columns;
    section.items = matched.map((item) => item.music).filter(Boolean);
    return section;
  }
  // Every item of this widget is already rendered inline, and the subject list endpoint returns
  // the same items again, so never attach a `list` target: a "See all" link here would only open
  // a duplicate of the cards already on screen.
  section.items = matched.map((item) => item.media);
  return section;
}

function sectionsForChannel(catalog, channel) {
  /** @type {any[]} */
  const sections = [];
  for (const subject of channel.subjects) {
    for (const [index, widget] of subject.widgets.entries()) {
      const section = buildWidgetSection(catalog, channel, subject, widget, index);
      if (section && !sections.some((existing) => existing.id === section.id)) sections.push(section);
    }
  }
  return sections;
}

/** 首页: a reserved `home` channel when present, otherwise the first visible channel. */
function sectionsForHome(catalog, channels) {
  const homeChannel = channels.find((channel) => channel.id === "home") ?? channels[0];
  return homeChannel ? sectionsForChannel(catalog, homeChannel) : [];
}

function iconFor(channel, index) {
  if (ICONS.has(channel.icon)) return channel.icon;
  const title = channel.title.toLowerCase();
  if (title.includes("直播") || title.includes("live")) return "globe";
  if (title.includes("电影") || title.includes("movie") || title.includes("film")) return "film";
  if (title.includes("剧") || title.includes("tv") || title.includes("series")) return "tv";
  const fallback = ["film", "tv", "sparkles", "globe"];
  return fallback[index % fallback.length];
}

function channelPage(catalog, channel) {
  /** @type {any} */
  const page = {
    id: `channel:${channel.id}`,
    template: "channel",
    title: channel.title,
    sections: sectionsForChannel(catalog, channel),
  };
  if (channel.subtitle) page.subtitle = channel.subtitle;
  if (channel.description) page.description = channel.description;
  if (isHttpUrl(channel.backdrop)) page.backdrop = channel.backdrop;
  return page;
}

function subjectItems(catalog, channelId, subjectId) {
  const channel = catalog.channelById.get(channelId);
  if (!channel) return null;
  const subject = channel.subjects.find((value) => value.id === subjectId);
  if (!subject) return null;
  return subjectIdsOf(subject)
    .map((id) => catalog.items.get(id))
    .filter((item) => item && (item.kind === "movie" || item.kind === "tv"));
}

function paged(list, page) {
  const number = Math.max(1, Math.floor(Number(page) || 1));
  const start = (number - 1) * PAGE_SIZE;
  const end = start + PAGE_SIZE;
  return { items: list.slice(start, end).map((item) => item.media), hasMore: end < list.length };
}

/** Whether the catalog-level and channel-level schedules both allow `now`. */
function channelVisible(catalog, channel, now) {
  return scheduleAllows(catalog.schedule, now) && scheduleAllows(channel.schedule, now);
}

function visibleChannels(catalog, now) {
  return catalog.channels.filter((channel) => channelVisible(catalog, channel, now));
}

function channelContainsItem(channel, itemId) {
  for (const subject of channel.subjects) {
    for (const widget of subject.widgets) {
      if (widgetItemIds(widget).includes(itemId)) return true;
    }
  }
  return false;
}

/** Hides items that are referenced only by channels whose schedule is currently closed. */
function itemVisible(catalog, itemId, now) {
  if (!scheduleAllows(catalog.schedule, now)) return false;
  let referenced = false;
  for (const channel of catalog.channels) {
    if (!channelContainsItem(channel, itemId)) continue;
    referenced = true;
    if (scheduleAllows(channel.schedule, now)) return true;
  }
  return !referenced;
}

/** @type {TV.Catalog} */
export const catalog = {
  async home() {
    const value = await load();
    const now = new Date();
    return sectionsForHome(value, visibleChannels(value, now));
  },

  async channels() {
    const value = await load();
    const now = new Date();
    return visibleChannels(value, now)
      .filter((channel) => channel.id !== "home")
      .map((channel, index) => ({
        id: `channel:${channel.id}`,
        title: channel.title,
        icon: iconFor(channel, index),
        order: index,
        page: `channel:${channel.id}`,
      }));
  },

  async page(id) {
    const value = await load();
    const pageId = text(id);
    const now = new Date();
    const collectionMatch = /^collection:([^:]+):([^:]+):(.+)$/.exec(pageId);
    if (collectionMatch) {
      const channel = value.channelById.get(collectionMatch[1]);
      if (!channel || !channelVisible(value, channel, now)) return null;
      const found = findCollection(channel, collectionMatch[2], collectionMatch[3]);
      return found ? collectionPage(value, channel, found.subject, found.raw) : null;
    }
    const channelId = pageId.replace(/^channel:/, "");
    const channel = value.channelById.get(channelId);
    return channel && channelVisible(value, channel, now) ? channelPage(value, channel) : null;
  },

  async list(id, page) {
    const value = await load();
    const match = /^subject:([^:]+):(.+)$/.exec(text(id));
    if (!match) return { items: [], hasMore: false };
    const channel = value.channelById.get(match[1]);
    if (!channel || !channelVisible(value, channel, new Date())) return { items: [], hasMore: false };
    const items = subjectItems(value, match[1], match[2]);
    return items ? paged(items, page) : { items: [], hasMore: false };
  },

  async search(keyword, page) {
    const value = await load();
    const needle = text(keyword).toLowerCase();
    if (!needle) return { items: [], hasMore: false };
    const matches = [];
    const now = new Date();
    for (const item of value.items.values()) {
      if ((item.kind !== "movie" && item.kind !== "tv") || !itemVisible(value, item.id, now)) continue;
      const raw = item.raw;
      const fields = [item.title, text(raw.originalTitle), ...arr(raw.aliases).map(text)].map((v) => v.toLowerCase());
      if (fields.some((field) => field && field.includes(needle))) matches.push(item);
    }
    return paged(matches, page);
  },

  async detail(id) {
    const value = await load();
    const item = value.items.get(text(id));
    if (!item || (item.kind !== "movie" && item.kind !== "tv") || !itemVisible(value, item.id, new Date())) return null;
    const raw = item.raw;
    // `action: "detail"` keeps list/card clicks on the detail page, but once here its embedded
    // play URLs must still be used before falling back to playback-source matching.
    const media = item.action === "detail" ? mediaOf({ ...raw, action: "auto" }) : item.media;
    /** @type {any} */
    const detail = {
      ...media,
      genres: arr(raw.genres).map(text).filter(Boolean),
      countries: arr(raw.countries).map(text).filter(Boolean),
      runtime: text(raw.runtime) || null,
      episodeCount: typeof raw.episodeCount === "number" && raw.episodeCount > 0 ? raw.episodeCount : null,
      directors: arr(raw.directors).map((value) => {
        const person = typeof value === "string" ? { name: value } : obj(value);
        const name = text(person.name);
        return name ? { name, role: text(person.role) || null, avatar: text(person.avatar) || null } : null;
      }).filter(Boolean),
      cast: arr(raw.cast).map((value) => {
        const person = typeof value === "string" ? { name: value } : obj(value);
        const name = text(person.name);
        return name ? { name, role: text(person.role) || null, avatar: text(person.avatar) || null } : null;
      }).filter(Boolean),
      backdrops: arr(raw.backdrops).map(text).filter(isHttpUrl),
      aliases: arr(raw.aliases).map(text).filter(Boolean),
      ids: Object.fromEntries(Object.entries(obj(raw.ids)).map(([key, value]) => [key, text(value)]).filter(([, value]) => value)),
      seasons: arr(raw.seasons).map((value) => {
        const season = obj(value);
        const number = Number(season.number);
        if (!Number.isFinite(number) || number <= 0) return null;
        /** @type {any} */
        const out = { number };
        const title = text(season.title);
        if (title) out.title = title;
        const year = text(season.year);
        if (year) out.year = year;
        if (Number.isFinite(Number(season.episodeCount)) && Number(season.episodeCount) > 0) out.episodeCount = Number(season.episodeCount);
        const poster = text(season.poster);
        if (poster) out.poster = poster;
        return out;
      }).filter(Boolean),
      sections: [],
    };
    return detail;
  },
};
