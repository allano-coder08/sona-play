/* Sona Play - Spotify-style player
   Search: /api/search (server cached, no browser API key) + Jamendo free music.
   Playback: YouTube IFrame player for songs, HTML5 Audio for Jamendo tracks. */
(() => {
"use strict";

const JAMENDO_CLIENT_ID = "0891ffca"; // public identifier, not a secret
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

/* ---------- safe storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

/* ---------- elements ---------- */
const view = $("#view"), main = $("#main"), searchInput = $("#searchInput"), suggestBox = $("#suggest");
const clearBtn = $("#clearSearch"), chips = $("#chips");
const playBtn = $("#playBtn"), prevBtn = $("#prevBtn"), nextBtn = $("#nextBtn");
const shuffleBtn = $("#shuffleBtn"), repeatBtn = $("#repeatBtn"), muteBtn = $("#muteBtn");
const pHeart = $("#pHeart"), pTitle = $("#pTitle"), pArtist = $("#pArtist"), pArt = $("#pArt");
const seek = $("#seek"), vol = $("#vol"), tCur = $("#tCur"), tDur = $("#tDur");
const libraryList = $("#libraryList");

/* ---------- icons ---------- */
const svg = (inner, fill) => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'}>${inner}</svg>`;
const ICONS = {
  note: svg('<path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/>', 1),
  home: svg('<path d="M12 3 3 10.5V21h6.5v-6.5h5V21H21V10.5z"/>', 1),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  code: svg('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'),
  library: svg('<path d="M4 4h2v16H4zM9 4h2v16H9zM14.4 5.3l1.9-.5 4.1 15.4-1.9.5z"/>', 1),
  heart: svg('<path d="M12 20.5 10.7 19.3C5.9 14.9 3 12.3 3 9a4.5 4.5 0 0 1 4.5-4.5c1.7 0 3.4.8 4.5 2.1 1.1-1.3 2.8-2.1 4.5-2.1A4.5 4.5 0 0 1 21 9c0 3.3-2.9 5.9-7.7 10.3z"/>'),
  prev: svg('<path d="M6 6h2v12H6zM9.5 12 18 18V6z"/>', 1),
  next: svg('<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>', 1),
  play: svg('<path d="M8 5v14l11-7z"/>', 1),
  pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>', 1),
  volume: svg('<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/>', 1),
  mute: svg('<path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="m16 9 5 6M21 9l-5 6"/>'),
  shuffle: svg('<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'),
  repeat: svg('<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')
};
const applyIcons = (root = document) => root.querySelectorAll("[data-icon]").forEach(el => { if (ICONS[el.dataset.icon]) el.innerHTML = ICONS[el.dataset.icon]; });

/* ---------- helpers ---------- */
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = s => { if (!Number.isFinite(s) || s < 0) return "0:00"; return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0"); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2600);
}
const setRange = el => el.style.setProperty("--p", (el.max ? (el.value / el.max) * 100 : 0) + "%");

/* ---------- state ---------- */
let liked = store.get("sona_liked", []);
let recent = store.get("sona_recent", []);
let searches = store.get("sona_searches", []);
const lists = { home1: [], home2: [], home3: [], recent: [], liked: [], search: [], free: [] };
let queue = [], qIndex = -1, current = null;
let isPlaying = false, shuffle = false, repeat = false, errorStreak = 0;
let viewName = "home", searchToken = 0, filter = "all", lastSearch = null;

const isLiked = t => liked.some(x => x.id === t.id);
const slim = t => ({ id: t.id, title: t.title, artist: t.artist, image: t.image, duration: t.duration || 0, source: t.source, audio: t.audio || "" });
const save = () => { store.set("sona_liked", liked); store.set("sona_recent", recent); };

/* =====================================================
   SEARCH (fast: server cache + client cache + abort)
===================================================== */
const mem = new Map();
async function cachedJson(key, url, signal, ttlMs = 6 * 3600e3) {
  if (mem.has(key)) return mem.get(key);
  try {
    const s = JSON.parse(sessionStorage.getItem(key) || "null");
    if (s && Date.now() - s.t < ttlMs) { mem.set(key, s.v); return s.v; }
  } catch {}
  const r = await fetch(url, { signal });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.error) || "Search failed.");
  mem.set(key, data);
  try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v: data })); } catch {}
  return data;
}
const searchSongs = (q, signal) => cachedJson("yt:" + q.toLowerCase(), "/api/search?q=" + encodeURIComponent(q), signal);

async function searchFree(q, signal, limit = 12) {
  const key = "jm:" + (q || "").toLowerCase();
  if (mem.has(key)) return mem.get(key);
  const p = new URLSearchParams({ client_id: JAMENDO_CLIENT_ID, format: "json", limit: String(limit), imagesize: "300", audioformat: "mp32", include: "musicinfo" });
  if (q) p.set("search", q); else p.set("order", "popularity_week");
  const r = await fetch("https://api.jamendo.com/v3.0/tracks/?" + p, { signal });
  if (!r.ok) throw new Error("Free music unavailable.");
  const j = await r.json();
  const tracks = (j.results || []).filter(t => t.audio).map(t => ({
    id: "jm:" + t.id, title: t.name || "Untitled", artist: t.artist_name || "Independent artist",
    image: t.image || t.album_image || "", audio: t.audio, duration: Number(t.duration) || 0,
    source: "jamendo", license: t.license_ccurl || ""
  }));
  mem.set(key, tracks);
  return tracks;
}

/* =====================================================
   RENDERING
===================================================== */
const rowHTML = (t, i, list) => `
  <div class="row${current && current.id === t.id ? " playing" : ""}" data-play="${i}" data-list="${list}" data-id="${esc(t.id)}" tabindex="0" role="button" aria-label="Play ${esc(t.title)}">
    <span class="num">${current && current.id === t.id && isPlaying ? '<span class="eq"><i></i><i></i><i></i></span>' : i + 1}</span>
    <img class="thumb" src="${esc(t.image)}" alt="" loading="lazy" decoding="async">
    <div class="info"><div class="t">${esc(t.title)}</div><div class="a">${esc(t.artist)}${t.source === "jamendo" ? " · Free" : ""}</div></div>
    <span class="dur">${t.duration ? fmt(t.duration) : ""}</span>
    <button class="like ${isLiked(t) ? "liked" : ""}" data-like="${i}" data-list="${list}" aria-label="Like ${esc(t.title)}">${isLiked(t) ? "♥" : "♡"}</button>
  </div>`;

const cardHTML = (t, i, list) => `
  <article class="card${current && current.id === t.id ? " playing" : ""}" data-play="${i}" data-list="${list}" data-id="${esc(t.id)}">
    <div class="art">
      <img src="${esc(t.image)}" alt="" loading="lazy" decoding="async">
      ${t.source === "jamendo" ? '<span class="badge">FREE</span>' : ""}
      <button class="play-fab" data-play="${i}" data-list="${list}" aria-label="Play ${esc(t.title)}">${ICONS.play}</button>
    </div>
    <h3>${esc(t.title)}</h3><p>${esc(t.artist)}</p>
  </article>`;

const skeletonCards = n => `<div class="cards">${'<div class="sk sk-card"></div>'.repeat(n)}</div>`;
const skeletonRows = n => '<div class="sk sk-row"></div>'.repeat(n);
const cards = (list, name) => list.length ? `<div class="cards">${list.map((t, i) => cardHTML(t, i, name)).join("")}</div>` : "";

function setHue(color) { main.style.setProperty("--hue", color); }
const HUES = ["#1e3a2a", "#2a1e3a", "#3a2a1e", "#1e2f3a", "#3a1e2a", "#2f3a1e"];

/* ---------- HOME ---------- */
const CATEGORIES = [
  ["Afrobeats", "#e8115b", "🔥"], ["Kenyan hits", "#1e8a4c", "🇰🇪"], ["Chill vibes", "#477d95", "🌙"],
  ["Gospel", "#8d67ab", "🙏"], ["Hip hop", "#e13300", "🎤"], ["Love songs", "#dc148c", "💜"]
];
const SHELVES = [
  ["home1", "Trending now", "new music hits 2026"],
  ["home2", "Afrobeats essentials", "afrobeats hits"],
  ["home3", "Kenyan favourites", "kenyan music hits"]
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

async function showHome() {
  viewName = "home"; setActive("home"); chips.hidden = true; setHue(HUES[0]);
  lists.recent = recent;
  const quick = CATEGORIES.map(([n, c, e]) => `
    <button class="quick-tile" data-category="${esc(n)}"><span class="qt-art" style="--c:${c}">${e}</span>
    <span class="qt-name">${esc(n)}</span><span class="qt-play">${ICONS.play}</span></button>`).join("");

  view.innerHTML = `
    <h1 class="greet">${greeting()}</h1>
    <div class="quick">${quick}</div>
    ${recent.length ? `<section class="shelf"><div class="shelf-head"><h2>Recently played</h2></div><div id="s-recent">${cards(recent.slice(0, 12), "recent")}</div></section>` : ""}
    ${SHELVES.map(([k, title]) => `<section class="shelf"><div class="shelf-head"><h2>${title}</h2></div><div id="s-${k}">${skeletonCards(6)}</div></section>`).join("")}
    <section class="shelf"><div class="shelf-head"><h2>Free music to discover</h2></div><div id="s-free">${skeletonCards(6)}</div></section>`;

  const token = ++searchToken;
  SHELVES.forEach(async ([k, , q]) => {
    try {
      const tracks = (await searchSongs(q)).slice(0, 12);
      if (token !== searchToken) return;
      lists[k] = tracks;
      const el = $("#s-" + k); if (el) el.innerHTML = cards(tracks, k) || '<p class="muted">Nothing found.</p>';
    } catch (e) {
      const el = $("#s-" + k); if (el && token === searchToken) el.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    }
  });
  try {
    const free = await searchFree("", null, 12);
    if (token !== searchToken) return;
    lists.free = free;
    const el = $("#s-free"); if (el) el.innerHTML = cards(free, "free") || '<p class="muted">Nothing found.</p>';
  } catch (e) {
    const el = $("#s-free"); if (el) el.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}

/* ---------- SEARCH RESULTS ---------- */
async function runSearch(query) {
  query = (query || "").trim().replace(/\s+/g, " ");
  if (!query) { toast("Enter a song or artist name."); return; }
  hideSuggest();
  searchInput.value = query; clearBtn.hidden = false;
  searches = [query, ...searches.filter(s => s.toLowerCase() !== query.toLowerCase())].slice(0, 8);
  store.set("sona_searches", searches);
  viewName = "search"; setActive("search"); chips.hidden = false; lastSearch = query; setHue(HUES[query.length % HUES.length]);
  const token = ++searchToken;
  view.innerHTML = `<div id="res-songs">${skeletonRows(8)}</div>`;
  main.scrollTop = 0;

  const [songsRes, freeRes] = await Promise.allSettled([searchSongs(query), searchFree(query, null, 12)]);
  if (token !== searchToken) return;
  lists.search = songsRes.status === "fulfilled" ? songsRes.value : [];
  lists.free = freeRes.status === "fulfilled" ? freeRes.value : [];
  renderSearch(songsRes.status === "rejected" ? songsRes.reason.message : "");
}

function renderSearch(error = "") {
  if (viewName !== "search") return;
  const songs = lists.search, free = lists.free;
  const showSongs = filter !== "free", showFree = filter !== "songs";
  let html = "";
  if (showSongs && songs.length) html += `<section class="shelf"><div class="shelf-head"><h2>Songs</h2></div><div class="rows">${songs.map((t, i) => rowHTML(t, i, "search")).join("")}</div></section>`;
  if (showFree && free.length) html += `<section class="shelf"><div class="shelf-head"><h2>Free full tracks</h2></div>${cards(free, "free")}</section>`;
  if (!html) html = `<div class="empty"><p>${esc(error || `No results for "${lastSearch}".`)}</p><button data-retry>Try again</button></div>`;
  view.innerHTML = html;
}

/* ---------- LIBRARY ---------- */
function showTracks(title, name, tracks, emptyText) {
  viewName = name; setActive("library"); chips.hidden = true; setHue(name === "liked" ? "#3a2a6a" : "#1e3a2a");
  lists[name] = tracks;
  view.innerHTML = `<section class="shelf"><div class="shelf-head"><h2>${title}</h2></div>` +
    (tracks.length ? `<div class="rows">${tracks.map((t, i) => rowHTML(t, i, name)).join("")}</div>` : `<p class="muted">${emptyText}</p>`) + "</section>";
  main.scrollTop = 0;
}
const showLiked = () => showTracks("Liked Songs", "liked", liked, "Songs you like will appear here.");
const showRecent = () => showTracks("Recently played", "recent", recent, "Songs you play will appear here.");

function renderLibrary() {
  libraryList.innerHTML = `
    <li data-lib="liked"><span class="lib-thumb liked-thumb">♥</span><span class="lib-text"><strong>Liked Songs</strong><small>${liked.length} song${liked.length === 1 ? "" : "s"}</small></span></li>
    <li data-lib="recent"><span class="lib-thumb">${ICONS.note}</span><span class="lib-text"><strong>Recently played</strong><small>${recent.length} song${recent.length === 1 ? "" : "s"}</small></span></li>`;
}

function setActive(name) { $$(".nav-item[data-view]").forEach(i => i.classList.toggle("active", i.dataset.view === name)); }

/* =====================================================
   PLAYBACK ENGINE
===================================================== */
const audio = new Audio();
audio.preload = "none";
let yt = null, ytReady = false, ytLoading = false, pending = null;

function loadYT() {
  if (yt || ytLoading) return;
  ytLoading = true;
  window.onYouTubeIframeAPIReady = makeYT;
  if (window.YT && YT.Player) return makeYT();
  const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.async = true;
  s.onerror = () => { ytLoading = false; toast("Could not load the YouTube player. Check your connection."); };
  document.head.appendChild(s);
}
function makeYT() {
  if (yt) return;
  const holder = $("#yt-player"); holder.innerHTML = '<div id="yt-frame"></div>';
  yt = new YT.Player("yt-frame", {
    width: "200", height: "200",
    playerVars: { autoplay: 0, controls: 0, playsinline: 1, rel: 0, disablekb: 1, origin: location.origin },
    events: {
      onReady() {
        ytReady = true; yt.setVolume(Number(vol.value));
        if (pending) { const t = pending; pending = null; startYT(t); }
      },
      onStateChange(e) {
        const S = YT.PlayerState;
        if (!current || current.source !== "youtube") return;
        if (e.data === S.PLAYING) { errorStreak = 0; setPlaying(true); setupMedia(); }
        else if (e.data === S.PAUSED) setPlaying(false);
        else if (e.data === S.ENDED) onEnded();
        else if (e.data === S.BUFFERING) playBtn.classList.add("loading");
        if (e.data !== S.BUFFERING) playBtn.classList.remove("loading");
      },
      onError() {
        errorStreak++;
        if (errorStreak >= 3) { setPlaying(false); toast("Several songs failed to play. Try another search."); return; }
        toast("That song can't be played here. Skipping…");
        next(true);
      }
    }
  });
}
function startYT(t) { yt.loadVideoById({ videoId: t.id }); yt.setVolume(Number(vol.value)); }

audio.addEventListener("playing", () => { errorStreak = 0; setPlaying(true); playBtn.classList.remove("loading"); setupMedia(); });
audio.addEventListener("pause", () => { if (current && current.source === "jamendo") setPlaying(false); });
audio.addEventListener("waiting", () => playBtn.classList.add("loading"));
audio.addEventListener("ended", onEnded);
audio.addEventListener("error", () => {
  if (!current || current.source !== "jamendo") return;
  errorStreak++;
  if (errorStreak >= 3) { setPlaying(false); toast("Could not play these tracks."); return; }
  toast("Track unavailable. Skipping…"); next(true);
});

function stopOther(source) {
  if (source === "youtube") { audio.pause(); }
  else if (ytReady && yt) { try { yt.stopVideo(); } catch {} }
}

function playTrack(index, listName) {
  if (listName && lists[listName]) queue = lists[listName];
  const t = queue[index]; if (!t) return;
  qIndex = index; current = t;
  updatePlayer(t); remember(t); markPlaying();
  stopOther(t.source);
  playBtn.classList.add("loading");
  if (t.source === "jamendo") {
    audio.src = t.audio; audio.volume = vol.value / 100;
    audio.play().catch(() => { playBtn.classList.remove("loading"); toast("Tap play to start the track."); });
  } else if (ytReady && yt) {
    startYT(t);
  } else {
    pending = t; loadYT();
  }
}

function toggle() {
  if (!current) {
    const first = ["search", "home1", "home2", "free"].find(k => lists[k] && lists[k].length);
    if (first) playTrack(0, first); else toast("Search for a song first.");
    return;
  }
  if (current.source === "jamendo") { isPlaying ? audio.pause() : audio.play().catch(() => {}); }
  else if (ytReady && yt) { isPlaying ? yt.pauseVideo() : yt.playVideo(); }
}

function next(auto) {
  if (!queue.length) return;
  let i;
  if (shuffle && queue.length > 1) { do { i = Math.floor(Math.random() * queue.length); } while (i === qIndex); }
  else i = (qIndex + 1) % queue.length;
  playTrack(i);
}
function prev() {
  if (!queue.length) return;
  if (position() > 4) { seekTo(0); return; }
  playTrack((qIndex - 1 + queue.length) % queue.length);
}
function onEnded() {
  if (repeat && current) { seekTo(0); current.source === "jamendo" ? audio.play() : yt.playVideo(); }
  else next(true);
}

const position = () => current ? (current.source === "jamendo" ? audio.currentTime : (ytReady && yt ? yt.getCurrentTime() || 0 : 0)) : 0;
const duration = () => current ? (current.source === "jamendo" ? (audio.duration || current.duration || 0) : (ytReady && yt ? yt.getDuration() || current.duration || 0 : current.duration || 0)) : 0;
function seekTo(sec) { if (!current) return; current.source === "jamendo" ? (audio.currentTime = sec) : (ytReady && yt && yt.seekTo(sec, true)); }
function setVolume(v) { audio.volume = v / 100; if (ytReady && yt) yt.setVolume(v); }

function setPlaying(v) {
  isPlaying = v;
  playBtn.innerHTML = v ? ICONS.pause : ICONS.play;
  playBtn.setAttribute("aria-label", v ? "Pause" : "Play");
  document.body.classList.toggle("is-playing", v);
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = v ? "playing" : "paused";
  markPlaying();
}

function updatePlayer(t) {
  pTitle.textContent = t.title; pArtist.textContent = t.artist; pArt.src = t.image || "";
  seek.value = 0; setRange(seek); tCur.textContent = "0:00"; tDur.textContent = t.duration ? fmt(t.duration) : "0:00";
  pHeart.classList.toggle("liked", isLiked(t));
  document.title = t.title + " · Sona Play";
}

function markPlaying() {
  $$("[data-id]").forEach(el => {
    const on = !!current && el.dataset.id === current.id;
    el.classList.toggle("playing", on);
    if (el.classList.contains("row")) {
      const num = el.querySelector(".num");
      num.innerHTML = on && isPlaying ? '<span class="eq"><i></i><i></i><i></i></span>' : String(Number(el.dataset.play) + 1);
    }
  });
}

function setupMedia() {
  if (!("mediaSession" in navigator) || !current) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.artist, artwork: current.image ? [{ src: current.image, sizes: "320x180" }] : [] });
  navigator.mediaSession.setActionHandler("play", toggle);
  navigator.mediaSession.setActionHandler("pause", toggle);
  navigator.mediaSession.setActionHandler("previoustrack", prev);
  navigator.mediaSession.setActionHandler("nexttrack", () => next());
}

setInterval(() => {
  if (!current || !isPlaying) return;
  const p = position(), d = duration();
  tCur.textContent = fmt(p); if (d) tDur.textContent = fmt(d);
  if (d && document.activeElement !== seek) { seek.value = (p / d) * 1000; setRange(seek); }
}, 500);

/* ---------- recents & likes ---------- */
function remember(t) {
  recent = [slim(t), ...recent.filter(x => x.id !== t.id)].slice(0, 30);
  save(); renderLibrary(); lists.recent = recent;
}
function toggleLike(t) {
  if (isLiked(t)) { liked = liked.filter(x => x.id !== t.id); toast("Removed from Liked Songs."); }
  else { liked = [slim(t), ...liked]; toast("Added to Liked Songs."); }
  save(); renderLibrary();
  if (current) pHeart.classList.toggle("liked", isLiked(current));
  $$("[data-like]").forEach(b => {
    const t2 = (lists[b.dataset.list] || [])[Number(b.dataset.like)]; if (!t2) return;
    const on = isLiked(t2); b.textContent = on ? "♥" : "♡"; b.classList.toggle("liked", on);
  });
  if (viewName === "liked") showLiked();
}

/* =====================================================
   SEARCH BOX: instant suggestions
===================================================== */
let sugItems = [], sugSel = -1, sugAbort = null;
function hideSuggest() { suggestBox.hidden = true; searchInput.setAttribute("aria-expanded", "false"); sugSel = -1; }
function showSuggest(items, head) {
  sugItems = items; sugSel = -1;
  if (!items.length) return hideSuggest();
  suggestBox.innerHTML = (head ? `<li class="sg-head">${head}</li>` : "") +
    items.map((s, i) => `<li role="option" data-sg="${i}">${ICONS.search}<span>${esc(s)}</span></li>`).join("");
  suggestBox.hidden = false; searchInput.setAttribute("aria-expanded", "true");
}
const fetchSuggest = debounce(async q => {
  if (sugAbort) sugAbort.abort(); sugAbort = new AbortController();
  try {
    const list = await cachedJson("sg:" + q.toLowerCase(), "/api/suggest?q=" + encodeURIComponent(q), sugAbort.signal, 600e3);
    if (searchInput.value.trim() === q && document.activeElement === searchInput) showSuggest(list);
  } catch {}
}, 140);

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim(); clearBtn.hidden = !q;
  if (q.length < 2) { q ? hideSuggest() : showSuggest(searches, "Recent searches"); return; }
  const local = searches.filter(s => s.toLowerCase().startsWith(q.toLowerCase())).slice(0, 3);
  if (local.length) showSuggest(local);
  fetchSuggest(q);
});
searchInput.addEventListener("focus", () => { if (!searchInput.value.trim()) showSuggest(searches, "Recent searches"); });
searchInput.addEventListener("keydown", e => {
  const open = !suggestBox.hidden && sugItems.length;
  if (e.key === "ArrowDown" && open) { e.preventDefault(); sugSel = (sugSel + 1) % sugItems.length; }
  else if (e.key === "ArrowUp" && open) { e.preventDefault(); sugSel = (sugSel - 1 + sugItems.length) % sugItems.length; }
  else if (e.key === "Enter") { e.preventDefault(); runSearch(open && sugSel >= 0 ? sugItems[sugSel] : searchInput.value); searchInput.blur(); return; }
  else if (e.key === "Escape") { hideSuggest(); return; }
  else return;
  $$("#suggest [data-sg]").forEach((el, i) => el.classList.toggle("sel", i === sugSel));
  if (sugSel >= 0) searchInput.value = sugItems[sugSel];
});
suggestBox.addEventListener("mousedown", e => {
  const li = e.target.closest("[data-sg]"); if (!li) return;
  e.preventDefault(); runSearch(sugItems[Number(li.dataset.sg)]);
});
document.addEventListener("click", e => { if (!e.target.closest(".search-wrap")) hideSuggest(); });
clearBtn.addEventListener("click", () => { searchInput.value = ""; clearBtn.hidden = true; searchInput.focus(); showSuggest(searches, "Recent searches"); });

/* =====================================================
   EVENTS
===================================================== */
document.addEventListener("click", e => {
  const like = e.target.closest("[data-like]");
  if (like) { e.stopPropagation(); const t = (lists[like.dataset.list] || [])[Number(like.dataset.like)]; if (t) toggleLike(t); return; }

  const nav = e.target.closest(".nav-item[data-view]");
  if (nav) {
    const v = nav.dataset.view;
    if (v === "home") showHome();
    else if (v === "library") showLiked();
    else { setActive("search"); searchInput.focus(); main.scrollTop = 0; }
    return;
  }
  const lib = e.target.closest("[data-lib]");
  if (lib) { lib.dataset.lib === "liked" ? showLiked() : showRecent(); return; }

  const cat = e.target.closest("[data-category]");
  if (cat) { runSearch(cat.dataset.category); return; }

  const chip = e.target.closest(".chip");
  if (chip) { filter = chip.dataset.filter; $$(".chip").forEach(c => c.classList.toggle("active", c === chip)); renderSearch(); return; }

  if (e.target.closest("[data-retry]")) { runSearch(lastSearch); return; }

  const play = e.target.closest("[data-play]");
  if (play) playTrack(Number(play.dataset.play), play.dataset.list);
});
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.classList && e.target.classList.contains("row")) { playTrack(Number(e.target.dataset.play), e.target.dataset.list); return; }
  if (e.code === "Space" && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName)) { e.preventDefault(); toggle(); }
});

playBtn.addEventListener("click", toggle);
nextBtn.addEventListener("click", () => next());
prevBtn.addEventListener("click", prev);
pHeart.addEventListener("click", () => current ? toggleLike(current) : toast("Play a song first."));
shuffleBtn.addEventListener("click", () => { shuffle = !shuffle; shuffleBtn.setAttribute("aria-pressed", shuffle); });
repeatBtn.addEventListener("click", () => { repeat = !repeat; repeatBtn.setAttribute("aria-pressed", repeat); });
seek.addEventListener("input", () => { setRange(seek); const d = duration(); if (d) seekTo((seek.value / 1000) * d); });
let lastVol = 80;
vol.addEventListener("input", () => { setRange(vol); setVolume(Number(vol.value)); muteBtn.innerHTML = Number(vol.value) ? ICONS.volume : ICONS.mute; });
muteBtn.addEventListener("click", () => {
  if (Number(vol.value)) { lastVol = Number(vol.value); vol.value = 0; } else vol.value = lastVol || 80;
  vol.dispatchEvent(new Event("input"));
});

/* ---------- init ---------- */
applyIcons(); setRange(seek); setRange(vol);
playBtn.innerHTML = ICONS.play;
renderLibrary();
showHome();
// Warm up the YouTube player after first paint so the first song starts faster.
(window.requestIdleCallback || (f => setTimeout(f, 1200)))(loadYT);
})();
