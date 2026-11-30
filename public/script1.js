/* =====================================================
   SONA PLAY
   Music search and player (YouTube Data API v3 only)
===================================================== */

/* =====================================================
   1. API CONFIGURATION
===================================================== */

// Paste your NEW, restricted YouTube Data API key here.
// Restrict it in Google Cloud Console (HTTP referrers + YouTube Data API v3 only).
const YOUTUBE_API_KEY = "AIzaSyAmA8taIf1zkXycMFwbGAXFjzbfiolrnkY";

const YOUTUBE_API = "https://www.googleapis.com/youtube/v3/search";

// Cache search results so repeated searches don't use up the daily API quota.
const CACHE_MINUTES = 360;

/* =====================================================
   2. ELEMENT SELECTORS
===================================================== */

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const searchInput = $("#searchInput");
const view = $("#view");

const playBtn = $("#playBtn");
const prevBtn = $("#prevBtn");
const nextBtn = $("#nextBtn");
const pHeart = $("#pHeart");

const pTitle = $("#pTitle");
const pArtist = $("#pArtist");
const pArt = $("#pArt");

const seek = $("#seek");
const tCur = $("#tCur");
const tDur = $("#tDur");
const vol = $("#vol");

const libraryList = $("#libraryList");

const ytContainer = $("#yt-player");

/* =====================================================
   3. ICONS
===================================================== */

const svg = (inner, extra = "") =>
    `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" ${extra}>${inner}</svg>`;

const stroke = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const solid = 'fill="currentColor"';

const ICONS = {
    note: svg('<path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/>', solid),
    home: svg('<path d="M12 3 3 10.5V21h6.5v-6.5h5V21H21V10.5z"/>', solid),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', stroke),
    plus: svg('<path d="M12 5v14M5 12h14"/>', stroke),
    code: svg('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>', stroke),
    library: svg('<path d="M4 4h2v16H4zM9 4h2v16H9zM14.4 5.3l1.9-.5 4.1 15.4-1.9.5z"/>', solid),
    heart: svg('<path d="M12 20.5 10.7 19.3C5.9 14.9 3 12.3 3 9a4.5 4.5 0 0 1 4.5-4.5c1.7 0 3.4.8 4.5 2.1 1.1-1.3 2.8-2.1 4.5-2.1A4.5 4.5 0 0 1 21 9c0 3.3-2.9 5.9-7.7 10.3z"/>', stroke),
    prev: svg('<path d="M6 6h2v12H6zM9.5 12 18 18V6z"/>', solid),
    next: svg('<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>', solid),
    play: svg('<path d="M8 5v14l11-7z"/>', solid),
    pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>', solid),
    volume: svg('<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/>', solid)
};

function applyIcons(root = document) {
    root.querySelectorAll("[data-icon]").forEach(el => {
        const icon = ICONS[el.dataset.icon];
        if (icon) el.innerHTML = icon;
    });
}

/* =====================================================
   4. APPLICATION STATE
===================================================== */

let currentTrack = null;
let currentQueue = [];
let currentIndex = -1;

// Track lists shown on screen. Each card knows which list it belongs to.
const lists = { home: [], recent: [], search: [], liked: [] };

let youtubePlayer = null;
let youtubeReady = false;
let isPlaying = false;

let likedTracks = JSON.parse(localStorage.getItem("sona_liked") || "[]");
let recentlyPlayed = JSON.parse(localStorage.getItem("sona_recent") || "[]");

/* =====================================================
   5. HELPER FUNCTIONS
===================================================== */

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

// YouTube returns titles with HTML entities such as &amp; and &#39;
function decodeHTML(value = "") {
    const box = document.createElement("textarea");
    box.innerHTML = value;
    return box.value;
}

function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "0:00";

    const minutes = Math.floor(seconds / 60);
    const remaining = Math.floor(seconds % 60);

    return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function saveData() {
    localStorage.setItem("sona_liked", JSON.stringify(likedTracks));
    localStorage.setItem("sona_recent", JSON.stringify(recentlyPlayed));
}

function isLiked(track) {
    return likedTracks.some(item => item.id === track.id);
}

function showToast(message) {
    let toast = $("#toast");

    if (!toast) {
        toast = document.createElement("div");
        toast.id = "toast";
        toast.className = "toast";
        document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("show"), 2500);
}

/* =====================================================
   6. YOUTUBE IFRAME PLAYER
===================================================== */

function loadYouTubeAPI() {
    if (window.YT && window.YT.Player) {
        createYouTubePlayer();
        return;
    }

    if (document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) return;

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(script);
}

window.onYouTubeIframeAPIReady = function () {
    createYouTubePlayer();
};

function createYouTubePlayer() {
    if (youtubePlayer || !window.YT || !YT.Player) return;

    let container = ytContainer;

    if (!container) {
        container = document.createElement("div");
        container.id = "yt-player";
        document.body.appendChild(container);
    }

    container.innerHTML = `<div id="youtube-player-frame"></div>`;

    youtubePlayer = new YT.Player("youtube-player-frame", {
        height: "1",
        width: "1",

        playerVars: {
            autoplay: 0,
            controls: 0,
            playsinline: 1,
            rel: 0
        },

        events: {
            onReady: function () {
                youtubeReady = true;

                if (vol) youtubePlayer.setVolume(Number(vol.value || 80));

                // If the user clicked a song before the player was ready, play it now.
                if (currentTrack) {
                    youtubePlayer.loadVideoById(currentTrack.id);
                }
            },

            onStateChange: function (event) {
                if (event.data === YT.PlayerState.ENDED) playNext();

                if (event.data === YT.PlayerState.PLAYING) {
                    isPlaying = true;
                    updatePlayButton();
                }

                if (event.data === YT.PlayerState.PAUSED) {
                    isPlaying = false;
                    updatePlayButton();
                }
            },

            onError: function () {
                showToast("This video can't be played. Skipping...");
                playNext();
            }
        }
    });
}

/* =====================================================
   7. YOUTUBE SEARCH (with caching)
===================================================== */

async function searchYouTube(query) {
    if (!YOUTUBE_API_KEY || YOUTUBE_API_KEY === "YOUR_YOUTUBE_API_KEY") {
        throw new Error("Add your YouTube API key at the top of script.js.");
    }

    const cacheKey = "sona_cache_" + query.toLowerCase();

    try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");

        if (cached && Date.now() - cached.time < CACHE_MINUTES * 60000) {
            return cached.tracks;
        }
    } catch (error) {
        /* ignore bad cache */
    }

    const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        videoCategoryId: "10",
        videoEmbeddable: "true",
        maxResults: "18",
        q: query,
        key: YOUTUBE_API_KEY
    });

    const response = await fetch(`${YOUTUBE_API}?${params.toString()}`);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error?.message || "YouTube search failed.");
    }

    const tracks = (data.items || [])
        .filter(item => item.id && item.id.videoId)
        .map(item => ({
            id: item.id.videoId,
            title: decodeHTML(item.snippet.title),
            artist: decodeHTML(item.snippet.channelTitle),
            image:
                item.snippet.thumbnails.high?.url ||
                item.snippet.thumbnails.medium?.url ||
                item.snippet.thumbnails.default?.url ||
                "",
            source: "youtube"
        }));

    try {
        localStorage.setItem(cacheKey, JSON.stringify({ time: Date.now(), tracks }));
    } catch (error) {
        /* storage full: skip caching */
    }

    return tracks;
}

/* =====================================================
   8. TRACK CARD
===================================================== */

function musicCard(track, index, listName) {
    return `
        <article class="card music-card"
            data-play-index="${index}"
            data-list="${listName}">

            <div class="art">
                <img
                    src="${escapeHTML(track.image || "")}"
                    alt=""
                    loading="lazy">

                <button
                    class="play-fab"
                    data-play-index="${index}"
                    data-list="${listName}"
                    aria-label="Play ${escapeHTML(track.title)}">
                    ${ICONS.play}
                </button>

                <button
                    class="like-track ${isLiked(track) ? "liked" : ""}"
                    data-like-index="${index}"
                    data-list="${listName}"
                    aria-label="Like ${escapeHTML(track.title)}">
                    ${isLiked(track) ? "♥" : "♡"}
                </button>
            </div>

            <div class="card-info">
                <h3>${escapeHTML(track.title)}</h3>
                <p>${escapeHTML(track.artist)}</p>
            </div>
        </article>
    `;
}

function cardsHTML(tracks, listName, emptyText) {
    return tracks.length
        ? tracks.map((track, i) => musicCard(track, i, listName)).join("")
        : `<p class="muted">${emptyText}</p>`;
}

/* =====================================================
   9. SEARCH
===================================================== */

async function searchMusic(query) {
    query = (query || "").trim();

    if (!query) {
        showToast("Enter a song or artist name.");
        return;
    }

    setActiveNav("search");

    view.innerHTML = `<h2>Searching for "${escapeHTML(query)}"...</h2>`;

    try {
        const tracks = await searchYouTube(query);

        lists.search = tracks;

        view.innerHTML = `
            <section class="shelf">
                <h2>Results for "${escapeHTML(query)}"</h2>
                <div class="cards">
                    ${cardsHTML(tracks, "search", "No songs found.")}
                </div>
            </section>
        `;

        if (!tracks.length) showToast("No songs found.");

    } catch (error) {
        console.error("Search error:", error);

        view.innerHTML = `
            <h2>Search unavailable</h2>
            <p class="muted">${escapeHTML(error.message)}</p>
        `;
    }
}

/* =====================================================
   10. PLAYBACK
===================================================== */

function playTrack(index, listName) {
    if (listName && lists[listName]) {
        currentQueue = lists[listName];
    }

    const track = currentQueue[index];

    if (!track) return;

    currentIndex = index;
    currentTrack = track;

    updatePlayer(track);
    rememberTrack(track);

    if (!youtubeReady || !youtubePlayer) {
        loadYouTubeAPI();
        showToast("Player is loading. Your song will start in a moment.");
        return;
    }

    youtubePlayer.loadVideoById(track.id);
    youtubePlayer.playVideo();

    isPlaying = true;
    updatePlayButton();
}

function updatePlayer(track) {
    if (pTitle) pTitle.textContent = track.title;
    if (pArtist) pArtist.textContent = track.artist;
    if (pArt) pArt.src = track.image || "";

    if (seek) seek.value = 0;
    if (tCur) tCur.textContent = "0:00";
    if (tDur) tDur.textContent = "0:00";

    updateHeart();
}

function updatePlayButton() {
    if (playBtn) playBtn.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
}

function updateHeart() {
    if (!pHeart) return;

    pHeart.classList.toggle("liked", !!currentTrack && isLiked(currentTrack));
}

function togglePlayback() {
    if (!currentTrack) {
        const first = lists.search[0] ? "search" : lists.home[0] ? "home" : null;

        if (first) {
            playTrack(0, first);
        } else {
            showToast("Search for a song first.");
        }

        return;
    }

    if (!youtubePlayer || !youtubeReady) return;

    if (isPlaying) {
        youtubePlayer.pauseVideo();
    } else {
        youtubePlayer.playVideo();
    }
}

function playNext() {
    if (!currentQueue.length) return;

    playTrack((currentIndex + 1) % currentQueue.length);
}

function playPrevious() {
    if (!currentQueue.length) return;

    playTrack((currentIndex - 1 + currentQueue.length) % currentQueue.length);
}

/* =====================================================
   11. RECENTLY PLAYED AND LIKES
===================================================== */

function rememberTrack(track) {
    recentlyPlayed = [
        track,
        ...recentlyPlayed.filter(item => item.id !== track.id)
    ].slice(0, 20);

    saveData();
    renderLibrary();
}

function toggleLike(track) {
    if (isLiked(track)) {
        likedTracks = likedTracks.filter(item => item.id !== track.id);
        showToast("Removed from Liked Songs.");
    } else {
        likedTracks.push(track);
        showToast("Added to Liked Songs.");
    }

    saveData();
    refreshLikeButtons();
    updateHeart();
    renderLibrary();
}

function refreshLikeButtons() {
    $$("[data-like-index]").forEach(button => {
        const track = (lists[button.dataset.list] || [])[Number(button.dataset.likeIndex)];

        if (!track) return;

        const liked = isLiked(track);

        button.textContent = liked ? "♥" : "♡";
        button.classList.toggle("liked", liked);
    });
}

/* =====================================================
   12. PAGES
===================================================== */

async function showHome() {
    setActiveNav("home");

    lists.recent = recentlyPlayed;

    view.innerHTML = `
        <section class="shelf">
            <h2>Good music. Good moments.</h2>

            <div class="tiles">
                <button class="tile" data-category="Afrobeats">Afrobeats</button>
                <button class="tile" data-category="Chill Hits">Chill Hits</button>
                <button class="tile" data-category="Party Vibes">Party Vibes</button>
                <button class="tile" data-category="Love Songs">Love Songs</button>
                <button class="tile" data-category="Gospel">Gospel</button>
                <button class="tile" data-category="Hip Hop">Hip Hop</button>
            </div>

            <h2>Recently played</h2>
            <div id="recent-music" class="cards">
                ${cardsHTML(lists.recent, "recent", "Songs you play will appear here.")}
            </div>

            <h2>Trending now</h2>
            <div id="home-music" class="cards">
                <p class="muted">Loading music...</p>
            </div>
        </section>
    `;

    try {
        lists.home = await searchYouTube("top music hits");

        const home = $("#home-music");

        if (home) home.innerHTML = cardsHTML(lists.home, "home", "No music found.");

    } catch (error) {
        console.error(error);

        const home = $("#home-music");

        if (home) home.innerHTML = `<p class="muted">${escapeHTML(error.message)}</p>`;
    }
}

function showLikedSongs() {
    setActiveNav("library");

    lists.liked = likedTracks;

    view.innerHTML = `
        <section class="shelf">
            <h2>Liked Songs</h2>
            <div class="cards">
                ${cardsHTML(likedTracks, "liked", "You haven't liked any songs yet.")}
            </div>
        </section>
    `;
}

function showRecent() {
    setActiveNav("library");

    lists.recent = recentlyPlayed;

    view.innerHTML = `
        <section class="shelf">
            <h2>Recently played</h2>
            <div class="cards">
                ${cardsHTML(recentlyPlayed, "recent", "Songs you play will appear here.")}
            </div>
        </section>
    `;
}

/* =====================================================
   13. LIBRARY (sidebar)
===================================================== */

function renderLibrary() {
    if (!libraryList) return;

    libraryList.innerHTML = `
        <li data-lib="liked">
            <span class="lib-thumb liked-thumb">♥</span>
            <span class="lib-text">
                <strong>Liked Songs</strong>
                <small>${likedTracks.length} song${likedTracks.length === 1 ? "" : "s"}</small>
            </span>
        </li>
        <li data-lib="recent">
            <span class="lib-thumb">${ICONS.note}</span>
            <span class="lib-text">
                <strong>Recently played</strong>
                <small>${recentlyPlayed.length} song${recentlyPlayed.length === 1 ? "" : "s"}</small>
            </span>
        </li>
    `;
}

/* =====================================================
   14. NAVIGATION
===================================================== */

function setActiveNav(name) {
    $$(".nav-item[data-view]").forEach(item => {
        item.classList.toggle("active", item.dataset.view === name);
    });
}

document.addEventListener("click", event => {
    const nav = event.target.closest(".nav-item[data-view]");

    if (nav) {
        const page = nav.dataset.view;

        if (page === "home") showHome();
        if (page === "library") showLikedSongs();

        if (page === "search") {
            setActiveNav("search");
            searchInput?.scrollIntoView({ behavior: "smooth", block: "center" });
            searchInput?.focus();
        }

        return;
    }

    const lib = event.target.closest("[data-lib]");

    if (lib) {
        if (lib.dataset.lib === "liked") showLikedSongs();
        if (lib.dataset.lib === "recent") showRecent();
        return;
    }

    if (event.target.closest("#newPlaylist")) {
        showToast("Playlists are coming soon.");
    }
});

/* =====================================================
   15. CARD EVENTS
===================================================== */

document.addEventListener("click", event => {
    const likeButton = event.target.closest("[data-like-index]");

    if (likeButton) {
        const track = (lists[likeButton.dataset.list] || [])[Number(likeButton.dataset.likeIndex)];

        if (track) toggleLike(track);
        return;
    }

    const playTarget = event.target.closest("[data-play-index]");

    if (playTarget) {
        playTrack(Number(playTarget.dataset.playIndex), playTarget.dataset.list);
        return;
    }

    const category = event.target.closest("[data-category]");

    if (category) searchMusic(category.dataset.category);
});

/* =====================================================
   16. PLAYER CONTROLS
===================================================== */

if (playBtn) playBtn.addEventListener("click", togglePlayback);
if (nextBtn) nextBtn.addEventListener("click", playNext);
if (prevBtn) prevBtn.addEventListener("click", playPrevious);

if (pHeart) {
    pHeart.addEventListener("click", () => {
        if (currentTrack) toggleLike(currentTrack);
        else showToast("Play a song first.");
    });
}

if (searchInput) {
    searchInput.addEventListener("keydown", event => {
        if (event.key === "Enter") searchMusic(searchInput.value);
    });
}

// Seek bar uses a 0-1000 range (see index.html)
if (seek) {
    seek.addEventListener("input", () => {
        if (!youtubeReady || !youtubePlayer) return;

        const duration = youtubePlayer.getDuration();

        if (duration) {
            youtubePlayer.seekTo((Number(seek.value) / 1000) * duration, true);
        }
    });
}

if (vol) {
    vol.addEventListener("input", () => {
        if (youtubeReady && youtubePlayer) {
            youtubePlayer.setVolume(Number(vol.value));
        }
    });
}

// Update progress once a second while playing
setInterval(() => {
    if (!youtubeReady || !youtubePlayer || !isPlaying) return;

    const current = youtubePlayer.getCurrentTime();
    const duration = youtubePlayer.getDuration();

    if (tCur) tCur.textContent = formatTime(current);
    if (tDur) tDur.textContent = formatTime(duration);

    if (seek && duration && document.activeElement !== seek) {
        seek.value = (current / duration) * 1000;
    }
}, 1000);

/* =====================================================
   17. INITIALIZE
===================================================== */

applyIcons();
updatePlayButton();
renderLibrary();
loadYouTubeAPI();
showHome();

console.log("Sona Play initialized.");