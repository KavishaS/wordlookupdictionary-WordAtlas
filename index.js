(function () {
    "use strict";

    const INITIAL_DEF_LIMIT = 4;
    const THEME_KEY = "wordatlas.theme.v8";
    const QUICK_WORDS = [
        "serendipity",
        "ephemeral",
        "eloquent",
        "resilience",
        "ubiquitous",
        "pragmatic",
    ];

    const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

    const els = {
        brandHome: document.getElementById("brand-home"),
        themeToggle: document.getElementById("theme-toggle"),
        themeColorMeta: document.getElementById("theme-color-meta"),
        navSavedCount: document.getElementById("nav-saved-count"),
        pageRoot: document.getElementById("page-root"),
        statusRegion: document.getElementById("status-region"),
        audio: document.getElementById("sound"),
        toastContainer: document.getElementById("toast-container"),
    };

    const state = {
        view: "explore",
        wotd: window.__WORDATLAS_BOOTSTRAP__ || null,
        exploreItems: [],
        stats: { totalLookups: 0, savedWords: 0, uniqueWords: 0, cachedWords: 0 },
        insights: { streakDays: 0, todayLookups: 0, topWords: [], posBreakdown: [] },
        history: [],
        saved: [],
        savedFilter: "",

        currentWord: "",
        entries: null,
        selectedEntryIndex: 0,
        selectedPos: "all",
        expanded: new Set(),
    };

    let abortCtrl = null;
    let activeAudioBtn = null;

    // =========================================================================
    // Safe DOM & SVG Builders
    // =========================================================================

    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);
        if (attrs) {
            for (const [k, v] of Object.entries(attrs)) {
                if (v === null || v === undefined || v === false) continue;
                if (k === "className") node.className = v;
                else if (k.startsWith("on") && typeof v === "function") {
                    node.addEventListener(k.slice(2).toLowerCase(), v);
                } else if (v === true) node.setAttribute(k, "");
                else node.setAttribute(k, String(v));
            }
        }
        for (const child of children) {
            if (child === null || child === undefined || child === false) continue;
            node.append(
                typeof child === "string" || typeof child === "number"
                    ? document.createTextNode(String(child))
                    : child
            );
        }
        return node;
    }

    function svgEl(tag, attrs, ...children) {
        const ns = "http://www.w3.org/2000/svg";
        const n = document.createElementNS(ns, tag);
        if (attrs) {
            for (const [k, v] of Object.entries(attrs)) {
                n.setAttribute(k, String(v));
            }
        }
        for (const c of children) if (c) n.appendChild(c);
        return n;
    }

    function uiIcon(paths, filled = false) {
        return svgEl(
            "svg",
            {
                viewBox: "0 0 24 24",
                fill: filled ? "currentColor" : "none",
                stroke: filled ? "none" : "currentColor",
                "stroke-width": "1.9",
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
                "aria-hidden": "true",
            },
            ...paths.map((p) => {
                const { tag, ...rest } = p;
                return svgEl(tag, rest);
            })
        );
    }

    const icons = {
        search: () =>
            uiIcon([
                { tag: "circle", cx: "11", cy: "11", r: "7" },
                { tag: "path", d: "m20 20-3.5-3.5" },
            ]),
        volume: () =>
            uiIcon([
                { tag: "polygon", points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5" },
                { tag: "path", d: "M15.54 8.46a5 5 0 0 1 0 7.07" },
                { tag: "path", d: "M19.07 4.93a10 10 0 0 1 0 14.14" },
            ]),
        bookmark: (filled) =>
            uiIcon([{ tag: "path", d: "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" }], filled),
        copy: () =>
            uiIcon([
                { tag: "rect", x: "9", y: "9", width: "13", height: "13", rx: "2" },
                { tag: "path", d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" },
            ]),
        link: () =>
            uiIcon([
                { tag: "path", d: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" },
                { tag: "path", d: "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" },
            ]),
        arrowRight: () =>
            uiIcon([
                { tag: "path", d: "M5 12h14" },
                { tag: "path", d: "m12 5 7 7-7 7" },
            ]),
        arrowLeft: () =>
            uiIcon([
                { tag: "path", d: "M19 12H5" },
                { tag: "path", d: "m12 19-7-7 7-7" },
            ]),
        close: () => uiIcon([{ tag: "path", d: "M18 6 6 18M6 6l12 12" }]),
        download: () =>
            uiIcon([
                { tag: "path", d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" },
                { tag: "polyline", points: "7 10 12 15 17 10" },
                { tag: "line", x1: "12", y1: "15", x2: "12", y2: "3" },
            ]),
        external: () =>
            uiIcon([
                { tag: "path", d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" },
                { tag: "polyline", points: "15 3 21 3 21 9" },
                { tag: "line", x1: "10", y1: "14", x2: "21", y2: "3" },
            ]),
    };

    // Decorative Cartographic Compass Rose SVG
    function compassSvg(className) {
        return svgEl(
            "svg",
            {
                viewBox: "0 0 200 200",
                class: className,
                fill: "none",
                stroke: "#e6c182",
                "aria-hidden": "true",
            },
            svgEl("circle", { cx: "100", cy: "100", r: "92", "stroke-width": "0.9", "stroke-dasharray": "3 4" }),
            svgEl("circle", { cx: "100", cy: "100", r: "78", "stroke-width": "1.2" }),
            svgEl("circle", { cx: "100", cy: "100", r: "56", "stroke-width": "0.7" }),
            svgEl("circle", { cx: "100", cy: "100", r: "14", "stroke-width": "1" }),
            svgEl("polygon", { points: "100,8 108,88 100,100 92,88", fill: "#e6c182", "fill-opacity": "0.55", stroke: "none" }),
            svgEl("polygon", { points: "100,192 108,112 100,100 92,112", fill: "#e6c182", "fill-opacity": "0.35", stroke: "none" }),
            svgEl("polygon", { points: "8,100 88,92 100,100 88,108", fill: "#e6c182", "fill-opacity": "0.35", stroke: "none" }),
            svgEl("polygon", { points: "192,100 112,92 100,100 112,108", fill: "#e6c182", "fill-opacity": "0.35", stroke: "none" }),
            svgEl("line", { x1: "36", y1: "36", x2: "164", y2: "164", "stroke-width": "0.6" }),
            svgEl("line", { x1: "164", y1: "36", x2: "36", y2: "164", "stroke-width": "0.6" })
        );
    }

    // Subtle longitude/latitude grid SVG
    function latLonSvg() {
        return svgEl(
            "svg",
            {
                viewBox: "0 0 1200 420",
                preserveAspectRatio: "xMidYMid slice",
                class: "hero-latlon-svg",
                fill: "none",
                stroke: "#e6c182",
                "stroke-width": "1",
                "aria-hidden": "true",
            },
            svgEl("path", { d: "M0 80 Q 600 150 1200 80" }),
            svgEl("path", { d: "M0 200 Q 600 280 1200 200" }),
            svgEl("path", { d: "M0 320 Q 600 390 1200 320" }),
            svgEl("ellipse", { cx: "600", cy: "210", rx: "280", ry: "260" }),
            svgEl("ellipse", { cx: "600", cy: "210", rx: "500", ry: "360" }),
            svgEl("line", { x1: "600", y1: "0", x2: "600", y2: "420", "stroke-dasharray": "4 6" })
        );
    }

    function ornamentHeading(label, title, subtitle) {
        return el(
            "div",
            { className: "section-heading-center anim-in" },
            el(
                "div",
                { className: "ornament-head" },
                el("span", { className: "ornament-line" }),
                el("span", { className: "ornament-label" }, `✦  ${label}  ✦`),
                el("span", { className: "ornament-line right" })
            ),
            el("h2", null, title),
            subtitle ? el("p", null, subtitle) : null
        );
    }

    function showToast(msg) {
        const t = el("div", { className: "toast", role: "status" }, msg);
        els.toastContainer.appendChild(t);
        setTimeout(() => {
            t.classList.add("is-leaving");
            setTimeout(() => t.remove(), 220);
        }, 2200);
    }

    function posClass(pos) {
        const p = (pos || "").toLowerCase();
        if (p === "noun") return "pos-noun";
        if (p === "verb") return "pos-verb";
        if (p === "adjective") return "pos-adjective";
        if (p === "adverb") return "pos-adverb";
        return "pos-other";
    }

    function unique(list) {
        const seen = new Set();
        const out = [];
        for (const item of list || []) {
            if (typeof item !== "string") continue;
            const c = item.trim();
            const k = c.toLowerCase();
            if (c && !seen.has(k)) {
                seen.add(k);
                out.push(c);
            }
        }
        return out;
    }

    function isHttpUrl(str) {
        try {
            const u = new URL(str);
            return u.protocol === "https:" || u.protocol === "http:";
        } catch {
            return false;
        }
    }

    function getPhonetic(entry) {
        if (entry.phonetic && entry.phonetic.trim()) return entry.phonetic.trim();
        for (const p of entry.phonetics || []) {
            if (p && p.text && p.text.trim()) return p.text.trim();
        }
        return "";
    }

    function getAudioList(entry) {
        const seen = new Set();
        const out = [];
        for (const p of entry.phonetics || []) {
            if (!p || !p.audio || typeof p.audio !== "string") continue;
            let url = p.audio.trim();
            if (url.startsWith("//")) url = "https:" + url;
            if (!isHttpUrl(url) || seen.has(url)) continue;
            seen.add(url);
            const low = url.toLowerCase();
            let label = "Listen";
            if (low.includes("-us.") || low.includes("_us_") || low.includes("-us-")) label = "US";
            else if (low.includes("-uk.") || low.includes("_uk_") || low.includes("-uk-")) label = "UK";
            else if (low.includes("-au.") || low.includes("_au_") || low.includes("-au-")) label = "AU";
            if (out.some((x) => x.label === label)) label = `Audio ${out.length + 1}`;
            out.push({ url, label });
        }
        return out;
    }

    function relativeTime(unixSec) {
        if (!unixSec) return "";
        const diff = Math.max(0, Math.floor(Date.now() / 1000 - unixSec));
        if (diff < 60) return "just now";
        if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
        if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
        return `${Math.floor(diff / 86400)}d ago`;
    }

    function isSaved(word) {
        const low = (word || "").toLowerCase();
        return state.saved.some((s) => s.word.toLowerCase() === low);
    }

    function setUrlWord(word) {
        try {
            const u = new URL(window.location.href);
            if (word) u.searchParams.set("word", word);
            else u.searchParams.delete("word");
            window.history.pushState({ word }, "", u.toString());
        } catch {}
    }

    function setActiveNav(view) {
        state.view = view;
        const active = view === "entry" ? "explore" : view;
        document.querySelectorAll("[data-view]").forEach((btn) => {
            btn.classList.toggle("is-active", btn.getAttribute("data-view") === active);
        });
    }

    function syncSavedBadge() {
        els.navSavedCount.textContent = String(state.saved.length);
        els.navSavedCount.hidden = state.saved.length === 0;
    }

    function toggleTheme() {
        const cur = document.documentElement.getAttribute("data-theme") || "light";
        const next = cur === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try {
            localStorage.setItem(THEME_KEY, next);
        } catch {}
        if (els.themeColorMeta) {
            els.themeColorMeta.content = next === "dark" ? "#071422" : "#fcf8ed";
        }
    }

    // =========================================================================
    // Audio
    // =========================================================================

    function stopAudio() {
        if (!els.audio.paused) {
            els.audio.pause();
            els.audio.currentTime = 0;
        }
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        if (activeAudioBtn) {
            activeAudioBtn.classList.remove("is-playing");
            activeAudioBtn = null;
        }
    }

    function speak(word, btn) {
        if (!("speechSynthesis" in window)) {
            showToast("Audio unavailable");
            return;
        }
        stopAudio();
        const u = new SpeechSynthesisUtterance(word);
        u.lang = "en-US";
        u.rate = 0.94;
        if (btn) {
            activeAudioBtn = btn;
            btn.classList.add("is-playing");
        }
        u.onend = () => {
            if (activeAudioBtn === btn) {
                btn.classList.remove("is-playing");
                activeAudioBtn = null;
            }
        };
        u.onerror = () => {
            if (activeAudioBtn === btn) {
                btn.classList.remove("is-playing");
                activeAudioBtn = null;
            }
        };
        window.speechSynthesis.speak(u);
    }

    function playAudio(url, word, btn) {
        if (activeAudioBtn === btn) {
            stopAudio();
            return;
        }
        stopAudio();
        if (!url) return speak(word, btn);
        activeAudioBtn = btn;
        btn.classList.add("is-playing");
        els.audio.src = url;
        els.audio.play().catch(() => speak(word, btn));
    }

    els.audio.addEventListener("ended", () => {
        if (activeAudioBtn) {
            activeAudioBtn.classList.remove("is-playing");
            activeAudioBtn = null;
        }
    });

    function waveBars() {
        return el("span", { className: "wave-bars", "aria-hidden": "true" }, el("span"), el("span"), el("span"));
    }

    // =========================================================================
    // Search Bar with Live Autocomplete (/api/suggest)
    // =========================================================================

    function buildSearchBar(initialValue, compact = false) {
        const input = el("input", {
            type: "search",
            id: "inp-word",
            name: "word",
            value: initialValue || "",
            placeholder: compact
                ? "Chart another word…"
                : "Search any word — meanings, phonetics, synonyms…",
            autocomplete: "off",
            autocorrect: "off",
            autocapitalize: "off",
            spellcheck: "true",
            "aria-label": "Search for a word",
        });

        const suggestMenu = el("ul", { className: "suggest-menu", role: "listbox", hidden: true });

        const clearBtn = el(
            "button",
            {
                type: "button",
                className: "clear-btn",
                "aria-label": "Clear search",
                hidden: !initialValue,
                onClick: () => {
                    input.value = "";
                    clearBtn.hidden = true;
                    suggestMenu.hidden = true;
                    input.focus();
                },
            },
            icons.close()
        );

        let timer = null;
        let seq = 0;

        async function fetchSuggestions(query) {
            const mySeq = ++seq;
            const trimmed = query.trim();
            if (!trimmed) {
                suggestMenu.hidden = true;
                return;
            }
            try {
                const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`);
                if (!res.ok || mySeq !== seq) return;
                const data = await res.json();
                const items = (data.suggestions || []).filter(
                    (w) => w.toLowerCase() !== trimmed.toLowerCase()
                );
                if (!items.length) {
                    suggestMenu.hidden = true;
                    return;
                }
                suggestMenu.replaceChildren(
                    ...items.map((w) =>
                        el(
                            "li",
                            { role: "option" },
                            el(
                                "button",
                                {
                                    type: "button",
                                    className: "suggest-opt",
                                    onMouseDown: (ev) => {
                                        ev.preventDefault();
                                        suggestMenu.hidden = true;
                                        lookupWord(w);
                                    },
                                },
                                icons.search(),
                                el("span", null, w)
                            )
                        )
                    )
                );
                suggestMenu.hidden = false;
            } catch {
                suggestMenu.hidden = true;
            }
        }

        input.addEventListener("input", () => {
            clearBtn.hidden = !input.value.length;
            clearTimeout(timer);
            timer = setTimeout(() => fetchSuggestions(input.value), 120);
        });

        input.addEventListener("blur", () => {
            setTimeout(() => {
                suggestMenu.hidden = true;
            }, 140);
        });

        const form = el(
            "form",
            {
                className: "search-bar" + (compact ? " compact" : ""),
                role: "search",
                novalidate: true,
                onSubmit: (e) => {
                    e.preventDefault();
                    suggestMenu.hidden = true;
                    lookupWord(input.value);
                },
            },
            el("span", { className: "search-icon" }, icons.search()),
            input,
            clearBtn,
            el("button", { type: "submit", className: "search-submit" }, compact ? "Search" : "Explore")
        );

        return el("div", { className: "search-wrap" }, form, suggestMenu);
    }

    // =========================================================================
    // API Sync
    // =========================================================================

    async function refreshMeta() {
        try {
            const [sRes, hRes, stRes, iRes] = await Promise.all([
                fetch("/api/saved"),
                fetch("/api/history"),
                fetch("/api/stats"),
                fetch("/api/insights"),
            ]);
            if (sRes.ok) state.saved = (await sRes.json()).items || [];
            if (hRes.ok) state.history = (await hRes.json()).items || [];
            if (stRes.ok) state.stats = await stRes.json();
            if (iRes.ok) state.insights = await iRes.json();
        } catch {}
        syncSavedBadge();
    }

    async function loadWotd() {
        try {
            const res = await fetch("/api/wotd");
            if (!res.ok) throw new Error("Failed");
            const data = await res.json();
            state.wotd = data.wotd;
            state.exploreItems = data.explore || [];
        } catch {}
    }

    async function toggleSaveWord(entry) {
        const word = entry.word || state.currentWord;
        const m = entry.meanings?.[0];
        try {
            if (isSaved(word)) {
                await fetch(`/api/saved/${encodeURIComponent(word)}`, { method: "DELETE" });
                showToast(`Removed “${word}” from saved`);
            } else {
                await fetch("/api/saved", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        word,
                        phonetic: getPhonetic(entry),
                        pos: m?.partOfSpeech || "",
                        definition: m?.definitions?.[0]?.definition || "",
                    }),
                });
                showToast(`Bookmarked “${word}”`);
            }
            await refreshMeta();
            const btn = document.getElementById("save-entry-btn");
            if (btn) {
                const on = isSaved(word);
                btn.classList.toggle("is-saved", on);
                btn.replaceChildren(icons.bookmark(on), on ? "Saved" : "Save");
            }
        } catch {
            showToast("Could not save word");
        }
    }

    // =========================================================================
    // View: EXPLORE (Warm Premium Atlas Home)
    // =========================================================================

    function renderExplore() {
        stopAudio();
        setActiveNav("explore");
        state.currentWord = "";
        state.entries = null;

        // Cinematic Atlas Hero
        const hero = el(
            "section",
            { className: "atlas-hero" },
            el("div", { className: "hero-art-layer" }, latLonSvg(), compassSvg("hero-compass-svg")),
            el(
                "div",
                { className: "hero-content anim-in" },
                el(
                    "div",
                    { className: "logo-crest" },
                    el("img", {
                        src: "/assets/wordatlas-logo.png",
                        alt: "WordAtlas — Explore, Learn, Discover",
                        className: "hero-logo",
                    })
                ),
                el(
                    "h1",
                    { className: "hero-headline" },
                    "Chart the meaning of ",
                    el("em", null, "every word.")
                ),
                el(
                    "p",
                    { className: "hero-lead" },
                    "Clear definitions, native pronunciations, literary examples, and connected synonyms in a single enduring atlas."
                )
            )
        );

        const horizonSearch = el("div", { className: "horizon-search-slot anim-in delay-1" }, buildSearchBar(""));

        const quickPins = el(
            "div",
            { className: "quick-pins anim-in delay-1" },
            el("span", null, "Popular routes:"),
            ...QUICK_WORDS.map((w) =>
                el("button", { type: "button", className: "pin-chip", onClick: () => lookupWord(w) }, w)
            )
        );

        // Home Folio Sections
        const sections = [];

        // Featured Word of the Day Folio Spread
        const w = state.wotd;
        if (w) {
            const noteItems = state.history.length
                ? state.history.slice(0, 4).map((h) => ({
                      word: h.word,
                      hint: h.pos || "recent discovery",
                  }))
                : state.exploreItems.slice(0, 4);

            const notesList = el("ul", { className: "notes-list" });
            noteItems.forEach((item, idx) => {
                notesList.appendChild(
                    el(
                        "li",
                        null,
                        el(
                            "button",
                            { type: "button", className: "notes-btn", onClick: () => lookupWord(item.word) },
                            el("span", { className: "notes-num" }, String(idx + 1).padStart(2, "0")),
                            el(
                                "span",
                                { className: "notes-copy" },
                                el("span", { className: "notes-word" }, item.word),
                                el("span", { className: "notes-hint" }, item.hint)
                            ),
                            icons.arrowRight()
                        )
                    )
                );
            });

            const streak = state.insights?.streakDays || 0;
            const spread = el(
                "section",
                { className: "anim-in delay-2" },
                ornamentHeading(
                    "Featured Entry",
                    "Word of the Day",
                    "A handpicked term to sharpen your vocabulary"
                ),
                el(
                    "div",
                    { className: "folio-spread" },
                    el(
                        "div",
                        { className: "folio-navy" },
                        compassSvg("folio-watermark"),
                        el(
                            "span",
                            { className: "folio-stamp" },
                            `✦ ${w.dateLabel || "Today's Edition"}`
                        ),
                        el(
                            "div",
                            { className: "folio-word-row" },
                            el("h3", { className: "folio-word" }, w.word),
                            el(
                                "button",
                                {
                                    type: "button",
                                    className: "brass-audio-btn",
                                    "aria-label": `Pronounce ${w.word}`,
                                    title: "Listen",
                                    onClick: (e) => speak(w.word, e.currentTarget),
                                },
                                icons.volume()
                            )
                        ),
                        el(
                            "div",
                            { className: "folio-meta" },
                            el("span", { className: "folio-pos" }, w.pos),
                            el("span", { className: "folio-ipa" }, w.phonetic)
                        ),
                        el("p", { className: "folio-def" }, w.definition),
                        el(
                            "button",
                            { type: "button", className: "folio-cta", onClick: () => lookupWord(w.word) },
                            "Open Full Entry",
                            icons.arrowRight()
                        )
                    ),
                    el(
                        "div",
                        { className: "folio-notes" },
                        el(
                            "div",
                            { className: "notes-header" },
                            el(
                                "span",
                                { className: "notes-kicker" },
                                state.history.length ? "Recent Trail" : "Field Notes"
                            ),
                            el(
                                "span",
                                { className: "streak-medallion" },
                                streak > 0
                                    ? `${streak} ${streak === 1 ? "day" : "days"} streak`
                                    : "Start streak"
                            )
                        ),
                        notesList
                    )
                )
            );
            sections.push(spread);
        }

        // Typographic Atlas Ledger (Double Brass Rule Stats)
        sections.push(
            el(
                "section",
                { className: "atlas-ledger anim-in delay-2", "aria-label": "Reading ledger" },
                el(
                    "div",
                    { className: "ledger-cell" },
                    el("div", { className: "ledger-num" }, state.stats.uniqueWords || 0),
                    el("div", { className: "ledger-label" }, "Words Explored")
                ),
                el(
                    "div",
                    { className: "ledger-cell" },
                    el("div", { className: "ledger-num" }, state.saved.length),
                    el("div", { className: "ledger-label" }, "Bookmarked")
                ),
                el(
                    "div",
                    { className: "ledger-cell" },
                    el("div", { className: "ledger-num" }, state.insights?.todayLookups || 0),
                    el("div", { className: "ledger-label" }, "Today's Lookups")
                ),
                el(
                    "div",
                    { className: "ledger-cell" },
                    el("div", { className: "ledger-num" }, state.insights?.streakDays || 0),
                    el(
                        "div",
                        { className: "ledger-label" },
                        (state.insights?.streakDays || 0) === 1 ? "Day Streak" : "Days Streak"
                    )
                )
            )
        );

        // Curated Expedition Discover Grid
        if (state.exploreItems.length) {
            const grid = el("div", { className: "expedition-grid" });
            state.exploreItems.forEach((item, idx) => {
                grid.appendChild(
                    el(
                        "button",
                        {
                            type: "button",
                            className: `expedition-card ${posClass(item.pos)}`,
                            onClick: () => lookupWord(item.word),
                        },
                        el(
                            "div",
                            { className: "exp-top" },
                            el("span", { className: "pos-pill" }, item.pos),
                            el("span", { className: "exp-index" }, `NO. ${String(idx + 1).padStart(2, "0")}`)
                        ),
                        el("span", { className: "exp-word" }, item.word),
                        el("span", { className: "exp-hint" }, item.hint),
                        el("span", { className: "exp-footer" }, "Explore", icons.arrowRight())
                    )
                );
            });

            sections.push(
                el(
                    "section",
                    { className: "anim-in delay-3" },
                    ornamentHeading(
                        "Curated Collection",
                        "Words Worth Discovering",
                        "Select any index card to open its complete dictionary folio"
                    ),
                    grid
                )
            );
        }

        els.pageRoot.replaceChildren(
            hero,
            horizonSearch,
            quickPins,
            el("div", { className: "container home-sections" }, ...sections)
        );
    }

    // =========================================================================
    // View: ENTRY (Cinematic Navy Banner + Folio Reading Body)
    // =========================================================================

    function entrySearchBand(word) {
        return el(
            "div",
            { className: "entry-search-band" },
            el(
                "div",
                { className: "entry-search-inner" },
                el(
                    "button",
                    {
                        type: "button",
                        className: "back-btn",
                        onClick: () => {
                            setUrlWord("");
                            renderExplore();
                        },
                    },
                    icons.arrowLeft(),
                    "Explore"
                ),
                buildSearchBar(word, true)
            )
        );
    }

    function renderLoading(word) {
        setActiveNav("entry");
        els.pageRoot.replaceChildren(
            entrySearchBand(word),
            el(
                "div",
                { className: "container entry-page-wrap" },
                el(
                    "div",
                    { className: "entry-main-col" },
                    el("div", { className: "skel-card" }, el("div", { className: "skel skel-h" }), el("div", { className: "skel skel-s" })),
                    el("div", { className: "skel-card" }, el("div", { className: "skel skel-l" }), el("div", { className: "skel skel-l m" }), el("div", { className: "skel skel-l sm" }))
                )
            )
        );
    }

    function renderEntryError(word, message) {
        setActiveNav("entry");
        els.pageRoot.replaceChildren(
            entrySearchBand(word),
            el(
                "div",
                { className: "container subpage-wrap" },
                el(
                    "section",
                    { className: "empty-box anim-in" },
                    el("h2", null, `No entry found for “${word}”`),
                    el("p", null, message),
                    el(
                        "div",
                        { className: "quick-pins" },
                        ...QUICK_WORDS.slice(0, 4).map((w) =>
                            el("button", { type: "button", className: "pin-chip", onClick: () => lookupWord(w) }, w)
                        )
                    )
                )
            )
        );
    }

    function renderEntry() {
        const entries = state.entries;
        if (!entries || !entries.length) return;
        setActiveNav("entry");

        const entry = entries[state.selectedEntryIndex] || entries[0];
        const word = entry.word || state.currentWord;
        const phonetic = getPhonetic(entry);
        const audios = getAudioList(entry);
        const saved = isSaved(word);

        const pronRow = el("div", { className: "entry-pron-row" });
        if (phonetic) pronRow.appendChild(el("span", { className: "ipa-badge" }, phonetic));
        if (audios.length) {
            audios.forEach((src) =>
                pronRow.appendChild(
                    el(
                        "button",
                        {
                            type: "button",
                            className: "audio-btn",
                            onClick: (e) => playAudio(src.url, word, e.currentTarget),
                        },
                        icons.volume(),
                        waveBars(),
                        src.label
                    )
                )
            );
        } else {
            pronRow.appendChild(
                el(
                    "button",
                    {
                        type: "button",
                        className: "audio-btn",
                        onClick: (e) => speak(word, e.currentTarget),
                    },
                    icons.volume(),
                    waveBars(),
                    "Listen"
                )
            );
        }

        const banner = el(
            "section",
            { className: "entry-banner" },
            el("div", { className: "hero-art-layer" }, latLonSvg()),
            el(
                "div",
                { className: "entry-banner-inner anim-in" },
                el(
                    "div",
                    { className: "entry-banner-top" },
                    el("div", null, el("h1", { className: "entry-word" }, word), pronRow),
                    el(
                        "div",
                        { className: "entry-actions" },
                        el(
                            "button",
                            {
                                type: "button",
                                id: "save-entry-btn",
                                className: "hero-act-btn" + (saved ? " is-saved" : ""),
                                onClick: () => toggleSaveWord(entry),
                            },
                            icons.bookmark(saved),
                            saved ? "Saved" : "Save"
                        ),
                        el(
                            "button",
                            {
                                type: "button",
                                className: "hero-act-btn",
                                onClick: () => {
                                    const m = entry.meanings?.[0];
                                    const def = m?.definitions?.[0]?.definition || "";
                                    const pos = m?.partOfSpeech || "";
                                    const txt = `${word}${phonetic ? ` ${phonetic}` : ""}${pos ? ` (${pos})` : ""} — ${def}`;
                                    navigator.clipboard?.writeText(txt).then(
                                        () => showToast("Definition copied"),
                                        () => showToast("Copy failed")
                                    );
                                },
                            },
                            icons.copy(),
                            "Copy"
                        ),
                        el(
                            "button",
                            {
                                type: "button",
                                className: "hero-act-btn",
                                onClick: () => {
                                    const u = new URL(window.location.href);
                                    u.searchParams.set("word", word);
                                    navigator.clipboard?.writeText(u.toString()).then(
                                        () => showToast("Share link copied"),
                                        () => showToast("Copy failed")
                                    );
                                },
                            },
                            icons.link(),
                            "Share"
                        )
                    )
                )
            )
        );

        const meanings = entry.meanings || [];
        const posCounts = new Map();
        meanings.forEach((m) => {
            const p = m.partOfSpeech || "other";
            posCounts.set(p, (posCounts.get(p) || 0) + (m.definitions?.length || 0));
        });

        let tabsBar = null;
        if (entries.length > 1 || posCounts.size > 1) {
            const inner = el("div", { className: "entry-tabs-inner" });
            if (posCounts.size > 1) {
                inner.appendChild(
                    el(
                        "button",
                        {
                            type: "button",
                            className: "tab-btn" + (state.selectedPos === "all" ? " is-active" : ""),
                            onClick: () => {
                                state.selectedPos = "all";
                                renderEntry();
                            },
                        },
                        "All meanings"
                    )
                );
                for (const [pos, cnt] of posCounts.entries()) {
                    inner.appendChild(
                        el(
                            "button",
                            {
                                type: "button",
                                className: "tab-btn" + (state.selectedPos === pos ? " is-active" : ""),
                                onClick: () => {
                                    state.selectedPos = pos;
                                    renderEntry();
                                },
                            },
                            `${pos} (${cnt})`
                        )
                    );
                }
            }
            if (entries.length > 1) {
                entries.forEach((_, idx) => {
                    const label = ROMAN[idx] || String(idx + 1);
                    inner.appendChild(
                        el(
                            "button",
                            {
                                type: "button",
                                className: "tab-btn" + (idx === state.selectedEntryIndex ? " is-active" : ""),
                                onClick: () => {
                                    state.selectedEntryIndex = idx;
                                    state.selectedPos = "all";
                                    state.expanded.clear();
                                    renderEntry();
                                },
                            },
                            `Entry ${label}`
                        )
                    );
                });
            }
            tabsBar = el("div", { className: "entry-tabs-bar" }, inner);
        }

        const mainCol = el("div", { className: "entry-main-col" });
        const allSyns = [];
        const allAnts = [];

        meanings.forEach((m, mIdx) => {
            const pos = m.partOfSpeech || "other";
            allSyns.push(...(m.synonyms || []));
            allAnts.push(...(m.antonyms || []));
            (m.definitions || []).forEach((d) => {
                allSyns.push(...(d.synonyms || []));
                allAnts.push(...(d.antonyms || []));
            });

            if (state.selectedPos !== "all" && pos !== state.selectedPos) return;
            const defs = m.definitions || [];
            const key = `${state.selectedEntryIndex}-${mIdx}`;
            const exp = state.expanded.has(key);
            const shown = exp ? defs : defs.slice(0, INITIAL_DEF_LIMIT);

            const list = el("ol", { className: "def-list" });
            shown.forEach((d, idx) => {
                const body = el("div", { className: "def-body" }, el("p", { className: "def-text" }, d.definition || ""));
                if (d.example) body.appendChild(el("p", { className: "def-example" }, d.example));
                const ds = unique(d.synonyms);
                const da = unique(d.antonyms);
                if (ds.length) {
                    const row = el("div", { className: "inline-rels" }, el("span", { className: "rel-k" }, "Similar:"));
                    ds.slice(0, 6).forEach((s) =>
                        row.appendChild(el("button", { type: "button", className: "rel-chip syn", onClick: () => lookupWord(s) }, s))
                    );
                    body.appendChild(row);
                }
                if (da.length) {
                    const row = el("div", { className: "inline-rels" }, el("span", { className: "rel-k" }, "Opposite:"));
                    da.slice(0, 6).forEach((a) =>
                        row.appendChild(el("button", { type: "button", className: "rel-chip ant", onClick: () => lookupWord(a) }, a))
                    );
                    body.appendChild(row);
                }
                list.appendChild(el("li", { className: "def-item" }, el("span", { className: "def-num" }, idx + 1), body));
            });

            const cardParts = [
                el(
                    "div",
                    { className: "meaning-head" },
                    el("h2", { className: "meaning-pos" }, pos),
                    el("span", { className: "meaning-cnt" }, `${defs.length} ${defs.length === 1 ? "sense" : "senses"}`)
                ),
                list,
            ];

            if (defs.length > INITIAL_DEF_LIMIT) {
                const rem = defs.length - INITIAL_DEF_LIMIT;
                cardParts.push(
                    el(
                        "button",
                        {
                            type: "button",
                            className: "more-btn",
                            onClick: () => {
                                if (exp) state.expanded.delete(key);
                                else state.expanded.add(key);
                                renderEntry();
                            },
                        },
                        exp ? "Show fewer senses" : `Show ${rem} more ${rem === 1 ? "sense" : "senses"}`
                    )
                );
            }

            mainCol.appendChild(el("section", { className: `meaning-card ${posClass(pos)} anim-in` }, ...cardParts));
        });

        const sources = unique(entry.sourceUrls).filter(isHttpUrl);
        if (sources.length) {
            const bar = el("div", { className: "source-bar" }, el("span", null, "Sources:"));
            sources.slice(0, 2).forEach((href) => {
                let host = href;
                try {
                    host = new URL(href).hostname.replace(/^www\./, "");
                } catch {}
                bar.appendChild(
                    el("a", { href, target: "_blank", rel: "noopener noreferrer", className: "source-link" }, host, icons.external())
                );
            });
            mainCol.appendChild(bar);
        }

        const rail = el("aside", { className: "entry-rail", "aria-label": "Lexical map and history" });
        const synList = unique(allSyns).slice(0, 12);
        const antList = unique(allAnts).slice(0, 10);

        if (synList.length) {
            const chips = el("div", { className: "rail-chips" });
            synList.forEach((s) =>
                chips.appendChild(el("button", { type: "button", className: "rel-chip syn", onClick: () => lookupWord(s) }, s))
            );
            rail.appendChild(el("div", { className: "rail-card anim-in" }, el("h3", { className: "rail-title" }, "Synonyms"), chips));
        }
        if (antList.length) {
            const chips = el("div", { className: "rail-chips" });
            antList.forEach((a) =>
                chips.appendChild(el("button", { type: "button", className: "rel-chip ant", onClick: () => lookupWord(a) }, a))
            );
            rail.appendChild(el("div", { className: "rail-card anim-in" }, el("h3", { className: "rail-title" }, "Antonyms"), chips));
        }
        if (state.history.length) {
            const ul = el("ul", { className: "rail-history-list" });
            state.history.slice(0, 6).forEach((h) =>
                ul.appendChild(
                    el(
                        "li",
                        null,
                        el(
                            "button",
                            { type: "button", className: "rail-hist-btn", onClick: () => lookupWord(h.word) },
                            el("span", null, h.word),
                            h.pos ? el("span", { className: "rail-hist-pos" }, h.pos) : null
                        )
                    )
                )
            );
            rail.appendChild(el("div", { className: "rail-card anim-in" }, el("h3", { className: "rail-title" }, "Recent Trail"), ul));
        }

        const kids = [entrySearchBand(word), banner];
        if (tabsBar) kids.push(tabsBar);
        kids.push(el("div", { className: "container entry-page-wrap" }, mainCol, rail));
        els.pageRoot.replaceChildren(...kids);
    }

    // =========================================================================
    // View: SAVED
    // =========================================================================

    function renderSaved() {
        setActiveNav("saved");
        const head = el(
            "div",
            { className: "subpage-head anim-in" },
            el("h1", { className: "subpage-title" }, "Saved Collection"),
            state.saved.length
                ? el(
                      "div",
                      { className: "subpage-actions" },
                      el("a", { href: "/api/export", className: "btn-outline" }, icons.download(), "Export JSON"),
                      el(
                          "button",
                          {
                              type: "button",
                              className: "btn-outline danger",
                              onClick: async () => {
                                  await fetch("/api/saved", { method: "DELETE" });
                                  await refreshMeta();
                                  state.savedFilter = "";
                                  renderSaved();
                                  showToast("Cleared saved words");
                              },
                          },
                          "Clear all"
                      )
                  )
                : null
        );

        const wrap = el("div", { className: "container subpage-wrap" }, head);
        if (!state.saved.length) {
            wrap.appendChild(
                el(
                    "section",
                    { className: "empty-box anim-in" },
                    el("h2", null, "Your collection is empty"),
                    el("p", null, "Bookmark words while reading definitions to build your personal atlas."),
                    el("button", { type: "button", className: "btn-outline", onClick: renderExplore }, "Explore words")
                )
            );
            els.pageRoot.replaceChildren(wrap);
            return;
        }

        const slot = el("div", { className: "anim-in" });
        const filterInput = el("input", {
            type: "search",
            className: "filter-input anim-in",
            placeholder: "Filter saved words…",
            value: state.savedFilter,
            onInput: (e) => {
                state.savedFilter = e.target.value;
                fillSaved(slot);
            },
        });
        fillSaved(slot);
        wrap.append(filterInput, slot);
        els.pageRoot.replaceChildren(wrap);
    }

    function fillSaved(slot) {
        const q = state.savedFilter.trim().toLowerCase();
        const items = q
            ? state.saved.filter(
                  (s) =>
                      s.word.toLowerCase().includes(q) ||
                      (s.definition && s.definition.toLowerCase().includes(q))
              )
            : state.saved;

        if (!items.length) {
            slot.replaceChildren(el("div", { className: "empty-box" }, el("p", null, `No matches for “${state.savedFilter}”.`)));
            return;
        }

        const grid = el("div", { className: "saved-grid" });
        items.forEach((item) =>
            grid.appendChild(
                el(
                    "article",
                    { className: `saved-card ${posClass(item.pos)}` },
                    el(
                        "div",
                        { className: "saved-card-top" },
                        el("button", { type: "button", className: "saved-word-btn", onClick: () => lookupWord(item.word) }, item.word),
                        el(
                            "button",
                            {
                                type: "button",
                                className: "icon-del",
                                "aria-label": `Remove ${item.word}`,
                                onClick: async () => {
                                    await fetch(`/api/saved/${encodeURIComponent(item.word)}`, { method: "DELETE" });
                                    await refreshMeta();
                                    renderSaved();
                                    showToast(`Removed “${item.word}”`);
                                },
                            },
                            icons.close()
                        )
                    ),
                    item.pos ? el("span", { className: "pos-pill" }, item.pos) : null,
                    item.definition ? el("p", { className: "saved-def" }, item.definition) : null
                )
            )
        );
        slot.replaceChildren(grid);
    }

    // =========================================================================
    // View: HISTORY
    // =========================================================================

    function renderHistory() {
        setActiveNav("history");
        const head = el(
            "div",
            { className: "subpage-head anim-in" },
            el("h1", { className: "subpage-title" }, "Reading History"),
            state.history.length
                ? el(
                      "button",
                      {
                          type: "button",
                          className: "btn-outline danger",
                          onClick: async () => {
                              await fetch("/api/history", { method: "DELETE" });
                              await refreshMeta();
                              renderHistory();
                              showToast("History cleared");
                          },
                      },
                      "Clear history"
                  )
                : null
        );

        const wrap = el("div", { className: "container subpage-wrap" }, head);

        if (state.history.length) {
            const topWord = state.insights?.topWords?.[0]?.word || "—";
            wrap.appendChild(
                el(
                    "div",
                    { className: "atlas-ledger anim-in" },
                    el(
                        "div",
                        { className: "ledger-cell" },
                        el("div", { className: "ledger-num" }, state.insights?.streakDays || 0),
                        el(
                            "div",
                            { className: "ledger-label" },
                            (state.insights?.streakDays || 0) === 1 ? "Day Streak" : "Days Streak"
                        )
                    ),
                    el(
                        "div",
                        { className: "ledger-cell" },
                        el("div", { className: "ledger-num" }, state.insights?.todayLookups || 0),
                        el("div", { className: "ledger-label" }, "Lookups Today")
                    ),
                    el(
                        "div",
                        { className: "ledger-cell" },
                        el("div", { className: "ledger-num" }, state.stats.totalLookups || 0),
                        el("div", { className: "ledger-label" }, "All-Time Lookups")
                    ),
                    el(
                        "div",
                        { className: "ledger-cell" },
                        el("div", { className: "ledger-num" }, topWord),
                        el("div", { className: "ledger-label" }, "Most Visited")
                    )
                )
            );
        }

        if (!state.history.length) {
            wrap.appendChild(
                el(
                    "section",
                    { className: "empty-box anim-in" },
                    el("h2", null, "No history yet"),
                    el("p", null, "Every word you chart is logged here so you can revisit it anytime."),
                    el("button", { type: "button", className: "btn-outline", onClick: renderExplore }, "Explore words")
                )
            );
            els.pageRoot.replaceChildren(wrap);
            return;
        }

        const listCard = el("div", { className: "history-list-card anim-in" });
        state.history.forEach((h) =>
            listCard.appendChild(
                el(
                    "div",
                    { className: `history-row ${posClass(h.pos)}` },
                    el(
                        "button",
                        { type: "button", className: "history-main", onClick: () => lookupWord(h.word) },
                        el(
                            "div",
                            { className: "history-line" },
                            el("span", { className: "history-word" }, h.word),
                            h.pos ? el("span", { className: "pos-pill" }, h.pos) : null
                        ),
                        h.definition ? el("span", { className: "history-def" }, h.definition) : null
                    ),
                    el(
                        "div",
                        { className: "history-right" },
                        el("span", { className: "hist-count" }, `${h.count || 1}×`),
                        el("span", { className: "hist-time" }, relativeTime(h.lastLookedUp)),
                        el(
                            "button",
                            {
                                type: "button",
                                className: "icon-del",
                                "aria-label": `Delete ${h.word}`,
                                onClick: async () => {
                                    await fetch(`/api/history/${encodeURIComponent(h.word)}`, { method: "DELETE" });
                                    await refreshMeta();
                                    renderHistory();
                                },
                            },
                            icons.close()
                        )
                    )
                )
            )
        );
        wrap.appendChild(listCard);
        els.pageRoot.replaceChildren(wrap);
    }

    // =========================================================================
    // Lookup
    // =========================================================================

    async function lookupWord(raw, opts = {}) {
        const word = (raw || "").trim();
        if (!word) {
            const inp = document.getElementById("inp-word");
            if (inp) inp.focus();
            showToast("Type a word to explore");
            return;
        }
        stopAudio();
        if (!opts.skipPush) setUrlWord(word);

        if (abortCtrl) abortCtrl.abort();
        abortCtrl = new AbortController();

        state.currentWord = word;
        renderLoading(word);
        els.statusRegion.textContent = `Looking up ${word}`;
        window.scrollTo({ top: 0, behavior: "smooth" });

        try {
            const res = await fetch(`/api/lookup?word=${encodeURIComponent(word)}`, {
                signal: abortCtrl.signal,
            });
            const data = await res.json();
            if (!res.ok) {
                renderEntryError(word, data.detail || data.error || "Check the spelling or try another word.");
                return;
            }
            state.currentWord = data.word || word;
            state.entries = data.entries || [];
            state.selectedEntryIndex = 0;
            state.selectedPos = "all";
            state.expanded.clear();
            await refreshMeta();
            renderEntry();
            els.statusRegion.textContent = `Loaded ${state.currentWord}`;
        } catch (err) {
            if (err && err.name === "AbortError") return;
            renderEntryError(word, "Unable to reach the WordAtlas server.");
        }
    }

    // =========================================================================
    // Events & Boot
    // =========================================================================

    els.brandHome.addEventListener("click", (e) => {
        e.preventDefault();
        setUrlWord("");
        renderExplore();
        window.scrollTo({ top: 0, behavior: "smooth" });
    });

    els.themeToggle.addEventListener("click", toggleTheme);

    document.querySelectorAll("[data-view]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const target = btn.getAttribute("data-view");
            setUrlWord("");
            await refreshMeta();
            if (target === "saved") renderSaved();
            else if (target === "history") renderHistory();
            else renderExplore();
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
    });

    document.addEventListener("keydown", (e) => {
        const tag = (e.target && e.target.tagName) || "";
        const typing = tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable;
        if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
            const inp = document.getElementById("inp-word");
            if (inp) {
                e.preventDefault();
                inp.focus();
                inp.select();
            }
        }
    });

    window.addEventListener("popstate", () => {
        const w = new URLSearchParams(window.location.search).get("word");
        if (w) lookupWord(w, { skipPush: true });
        else renderExplore();
    });

    async function init() {
        await Promise.all([loadWotd(), refreshMeta()]);
        const startWord = new URLSearchParams(window.location.search).get("word");
        if (startWord && startWord.trim()) lookupWord(startWord.trim(), { skipPush: true });
        else renderExplore();
    }

    init();
})();
