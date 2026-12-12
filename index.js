const path = require("path");
const express = require("express");

try { require("dotenv").config(); } catch (e) { /* fine on Vercel */ }

let compression = null;
try { compression = require("compression"); } catch (e) { /* optional */ }

let YouTube = null;
try { ({ YouTube } = require("youtube-sr")); } catch (e) { console.warn("youtube-sr not installed; using YouTube API key only."); }

const app = express();
app.disable("x-powered-by");
if (compression) app.use(compression());
app.use(express.json());

app.use(express.static(path.join(__dirname, "public"), {
    maxAge: "1h",
    setHeaders(res, file) {
        if (/\.(html|js|css)$/.test(file)) res.setHeader("Cache-Control", "no-cache");
    }
}));

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

/* ---------- small in-memory cache with in-flight de-duplication ---------- */
const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;
const cache = new Map();
const inflight = new Map();

function cacheGet(key) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.time > CACHE_MS) { cache.delete(key); return null; }
    return hit.value;
}
function cacheSet(key, value) {
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, { time: Date.now(), value });
}
async function cached(key, producer) {
    const hit = cacheGet(key);
    if (hit) return hit;
    if (inflight.has(key)) return inflight.get(key);
    const job = producer().then(v => { cacheSet(key, v); return v; }).finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
}

const decode = t => String(t || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/* ---------- search providers ---------- */
// 1) youtube-sr: no API key, no daily quota, fast.
async function searchScrape(q) {
    if (!YouTube) throw new Error("scraper unavailable");
    const results = await YouTube.search(q, { limit: 24, type: "video", safeSearch: false });
    return results
        .filter(v => v.id && !v.live)
        .filter(v => !v.duration || (v.duration >= 45000 && v.duration <= 15 * 60000))
        .slice(0, 20)
        .map(v => ({
            id: v.id,
            title: decode(v.title),
            artist: decode(v.channel && v.channel.name || "").replace(/ - Topic$/, ""),
            image: "https://i.ytimg.com/vi/" + v.id + "/mqdefault.jpg",
            duration: v.duration ? Math.round(v.duration / 1000) : 0,
            source: "youtube"
        }));
}

// 2) Official YouTube Data API: used only as a fallback (costs 100 quota units per search).
async function searchApi(q) {
    const key = process.env.YOUTUBE_API_KEY;
    if (!key) throw new Error("no API key");
    const url = new URL("https://www.googleapis.com/youtube/v3/search");
    url.search = new URLSearchParams({
        part: "snippet", type: "video", videoCategoryId: "10", videoEmbeddable: "true",
        maxResults: "20", q, key
    }).toString();
    const r = await fetch(url);
    const data = await r.json();
    if (!r.ok) throw new Error((data.error && data.error.message) || "YouTube API error");
    return (data.items || []).filter(i => i.id && i.id.videoId).map(i => ({
        id: i.id.videoId,
        title: decode(i.snippet.title),
        artist: decode(i.snippet.channelTitle).replace(/ - Topic$/, ""),
        image: "https://i.ytimg.com/vi/" + i.id.videoId + "/mqdefault.jpg",
        duration: 0,
        source: "youtube"
    }));
}

app.get("/api/search", async (req, res) => {
    const q = String(req.query.q || "").trim().replace(/\s+/g, " ").slice(0, 100);
    if (!q) return res.status(400).json({ error: "Please enter a song or artist name." });

    try {
        const songs = await cached("s:" + q.toLowerCase(), async () => {
            try {
                const list = await searchScrape(q);
                if (list.length) return list;
                throw new Error("empty");
            } catch (e) {
                return searchApi(q);
            }
        });
        res.set("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
        res.json(songs);
    } catch (error) {
        console.error("Search error:", error.message);
        res.status(502).json({ error: "Music search is temporarily unavailable. Please try again." });
    }
});

/* ---------- instant suggestions while typing ---------- */
app.get("/api/suggest", async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 60);
    if (q.length < 2) return res.json([]);
    try {
        const list = await cached("g:" + q.toLowerCase(), async () => {
            const url = "https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=" + encodeURIComponent(q);
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 2500);
            try {
                const r = await fetch(url, { signal: ctrl.signal });
                const data = await r.json();
                return Array.isArray(data[1]) ? data[1].slice(0, 7) : [];
            } finally { clearTimeout(timer); }
        });
        res.set("Cache-Control", "public, max-age=600");
        res.json(list);
    } catch (e) {
        res.json([]);
    }
});

if (require.main === module) {
    const port = process.env.PORT || 3000;
    app.listen(port, () => console.log("Sona Play running on http://localhost:" + port));
}

module.exports = app;
