// Injects the insights panel into a Google Scholar profile page.
(function () {
  "use strict";

  const SPI = globalThis.SPI;
  const userId = SPI.profileUserId();
  if (!userId || !document.getElementById("gsc_art")) return;

  const DEVELOPER_URL = "https://pt.linkedin.com/in/syed-tahir-ali-shah-a1582897";

  const TABS = [["overview", "Overview"], ["goals", "Goals 🎯"], ["area", "Top 10 🌍"], ["cites", "Citations 🔎"], ["trends", "Trends"], ["people", "People & Top 2%"], ["health", "Health"], ["indices", "More indices"]];

  const LABELS = {
    position: { first: "1st author", second: "2nd author", middle: "Middle", last: "Last author", solo: "Solo", unknown: "Not in shown list", absent: "Name not found" },
    type: { journal: "Journal", conference: "Conference", book: "Book / chapter", preprint: "Preprint", thesis: "Thesis", patent: "Patent", dataset: "Dataset / repo", unknown: "Unclassified" },
  };
  const ORDER = {
    position: ["first", "second", "middle", "last", "solo", "unknown", "absent"],
    type: ["journal", "conference", "book", "preprint", "thesis", "patent", "dataset", "unknown"],
    quartile: ["Q1", "Q2", "Q3", "Q4", "n/a"],
  };

  const state = {
    profile: null,
    rawPapers: [],
    details: {},
    result: null,
    settings: { aliases: [], deepDelay: 5, badges: true },
    changes: null,
    tab: "overview",
    top2: null,
    history: [],
    sjr: null,
    scanning: false,
    stopScan: false,
    filter: null,
    collapsed: false,
    progress: null,
    loadError: false,
    tipDismissed: true,
    flashTimer: null,
    area: null, // { name, href, loading, list, error, fetchedAt }
  };

  // ---------- storage ----------
  const store = chrome.storage.local;
  const detailsKey = (id) => `details:${id}`;

  async function loadSettings() {
    const synced = await chrome.storage.sync.get({ aliases: "", deepDelay: 5, collapsed: false, badges: true, tab: "overview", tipDismissed: false });
    state.settings.aliases = synced.aliases.split("\n").map((s) => s.trim()).filter(Boolean);
    state.settings.deepDelay = Math.max(3, Number(synced.deepDelay) || 5);
    state.settings.badges = synced.badges !== false;
    state.collapsed = Boolean(synced.collapsed);
    state.tipDismissed = Boolean(synced.tipDismissed);
    state.tab = TABS.some(([id]) => id === synced.tab) ? synced.tab : "overview";
    const local = await store.get("sjrMap");
    state.sjr = local.sjrMap || null;
  }

  async function loadCachedDetails(papers) {
    const keys = papers.map((p) => detailsKey(p.id)).filter(Boolean);
    const cached = keys.length ? await store.get(keys) : {};
    papers.forEach((p) => {
      const hit = cached[detailsKey(p.id)];
      if (hit) state.details[p.id] = hit;
    });
  }

  function quartileOf(name) {
    if (!state.sjr) return "";
    return state.sjr[SPI.venueKey(name)] || "";
  }

  // ---------- panel shell ----------
  const host = document.createElement("div");
  host.id = "spi-host";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = chrome.runtime.getURL("src/panel.css");
  shadow.appendChild(style);
  const panel = document.createElement("section");
  panel.className = "panel";
  shadow.appendChild(panel);
  const anchor = document.getElementById("gsc_art");
  anchor.parentNode.insertBefore(host, anchor);

  function el(tag, cls, content) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (content !== undefined && content !== null) node.textContent = String(content);
    return node;
  }

  function button(label, onClick, cls) {
    const b = el("button", cls || "btn", label);
    b.type = "button";
    b.addEventListener("click", (event) => {
      if (!contextAlive()) {
        render(RELOAD_MESSAGE);
        return;
      }
      onClick(event);
    });
    return b;
  }

  const CARD_ICONS = [[/^author position/i, "✍️"], [/^publication type/i, "📚"], [/^journal quartile/i, "🥇"], [/^open access/i, "🔓"],
    [/^citations per year/i, "📈"], [/^papers per year/i, "🗓️"], [/^profile health/i, "🩺"], [/^top collaborators/i, "🤝"],
    [/^world's top 2%/i, "🏆"], [/^next h-index/i, "🎯"], [/^close to 10/i, "🔟"], [/^next milestone|^citation milestones/i, "🏁"], [/^profile summary/i, "📝"], [/^top 10 in/i, "🌍"], [/^who cited you/i, "🔎"], [/^citing works/i, "📚"], [/^since your last visit/i, "🔔"], [/^rising papers/i, "🚀"]];
  function cardTitle(text) {
    const hit = CARD_ICONS.find(([re]) => re.test(text));
    const h = el("h3", "card-title");
    if (hit) h.append(el("span", "card-icon", hit[1]));
    h.append(el("span", null, text));
    return h;
  }

  const fmt = (value, digits) => (value === null || value === undefined || Number.isNaN(value)
    ? "–" : Number(value).toFixed(digits ?? 0));

  // ---------- rendering ----------
  function renderHeader(statusText) {
    const header = el("header", "head");
    const titleBox = el("div", "title");
    titleBox.append(el("strong", null, "Scholar Profile Insights"), el("span", "muted", statusText || ""));
    const brand = el("div", "brand");
    const photo = state.profile && state.profile.photo;
    if (photo) {
      const img = el("img", "logo photo");
      img.src = photo;
      img.alt = state.profile.name || "";
      img.addEventListener("error", () => img.replaceWith(el("span", "logo", "📊")));
      brand.append(img, titleBox);
    } else {
      brand.append(el("span", "logo", "📊"), titleBox);
    }
    const actions = el("div", "actions");
    if (state.result) {
      const todo = todoPapers().length;
      if (state.scanning) {
        actions.append(button("Stop scan", () => { state.stopScan = true; }, "btn warn"));
      } else if (todo) {
        const scan = button(`Deep scan · ${duration(todo * (state.settings.deepDelay + 1.75))}`, deepScan, "btn primary");
        scan.title = `Opens each of ${todo} article pages slowly (to avoid a CAPTCHA) to read full author lists, the exact publication type, citations per year and free PDF links. Keep this tab open; you can stop at any time and it resumes later.`;
        actions.append(scan);
      } else {
        const done = button("Deep scan ✓", () => notify(`All ${state.rawPapers.length} papers are scanned. To read them again, clear the cache in Settings.`));
        done.title = "Every paper has been scanned";
        actions.append(done);
      }
      const exportMenu = el("details", "menu");
      const summary = el("summary", "btn", "Export ▾");
      const items = el("div", "menu-items");
      items.append(
        // The BOM makes Excel read the file as UTF-8 (names like "António" stay intact).
        button("CSV (Excel)", () => {
          download(`${slug()}-publications.csv`, `﻿${SPI.toCsv(state.result.papers)}`, "text/csv");
          notify(`Saved ${slug()}-publications.csv to your Downloads folder.`);
        }, "menu-item"),
        button("JSON", () => {
          download(`${slug()}-insights.json`, JSON.stringify(exportJson(), null, 2), "application/json");
          notify(`Saved ${slug()}-insights.json to your Downloads folder.`);
        }, "menu-item"),
        button("Word CV (.doc)", () => {
          const when = new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric" });
          download(`${slug()}-publications.doc`, SPI.toWordHtml(state.result.papers, state.profile, state.result.metrics, when), "application/msword");
          notify(`Saved ${slug()}-publications.doc. Open it in Word, LibreOffice or Google Docs.`);
        }, "menu-item"),
        button("Copy CV list", copyMarkdown, "menu-item"),
      );
      exportMenu.append(summary, items);
      items.addEventListener("click", () => { exportMenu.open = false; });
      const watching = Boolean(state.watched);
      const bell = button(watching ? "🔔 Alerts on" : "🔕 Citation alerts", toggleWatch, `btn${watching ? " on" : ""}`);
      bell.title = watching
        ? "You get a Chrome notification when this profile gains citations (checked twice a day). Click to turn off."
        : "Get a Chrome notification when this profile gains new citations (checked twice a day, no server).";
      actions.append(bell);
      const share = button("📣 Share", shareCard);
      share.title = "Share your numbers as an image on LinkedIn, Facebook, Instagram, X or WhatsApp";
      actions.append(share, exportMenu);
    } else if (state.loadError) {
      actions.append(button("Try again", start, "btn primary"));
    }
    actions.append(
      button("Settings", () => chrome.runtime.sendMessage({ type: "open-options" })),
      button(state.collapsed ? "Show" : "Hide", toggleCollapsed, "btn ghost"),
    );
    header.append(brand, actions);
    return header;
  }

  // Each tile can carry an icon and a colour tone (blue, green, purple, orange, teal, gold, rose).
  // 22021 → "22,021"; 154300 → "154k" in tight places.
  function compact(n) {
    if (typeof n !== "number") return String(n);
    return n >= 100000 ? `${Math.round(n / 1000)}k` : n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  }

  function tile(label, value, hint, icon, tone) {
    if (typeof value === "number") value = value.toLocaleString();
    const long = String(value).length > 7 && /[a-z]/i.test(String(value));
    const t = el("div", `tile${tone ? ` tone-${tone}` : ""}${long ? " long" : ""}`);
    if (icon) t.append(el("div", "tile-icon", icon));
    t.append(el("div", "tile-value", value), el("div", "tile-label", hint ? `${label} ⓘ` : label));
    if (hint) {
      t.dataset.tip = `${label}: ${hint}`;
      t.tabIndex = 0;
    }
    return t;
  }

  // A line under a group of tiles that explains the number under the pointer (or keyboard focus).
  const EXPLAIN_HINT = "Point at a number marked ⓘ to see what it means.";
  function explained(tiles) {
    const wrap = el("div", "tiles-wrap");
    const explain = el("p", "explain", EXPLAIN_HINT);
    const show = (event) => {
      const t = event.target.closest && event.target.closest(".tile[data-tip]");
      explain.textContent = t ? t.dataset.tip : EXPLAIN_HINT;
      explain.classList.toggle("on", Boolean(t));
    };
    tiles.addEventListener("mouseover", show);
    tiles.addEventListener("focusin", show);
    tiles.addEventListener("mouseleave", () => { explain.textContent = EXPLAIN_HINT; explain.classList.remove("on"); });
    wrap.append(tiles, explain);
    return wrap;
  }

  // ---------- search ----------
  const searchInput = el("input", "search");
  searchInput.type = "search";
  searchInput.placeholder = "Search papers, venues, co-authors…";
  searchInput.setAttribute("aria-label", "Search your papers");
  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const q = searchInput.value.trim();
      state.filter = q ? { kind: "search", value: q } : null;
      render();
    }, 200);
  });

  function searchPapers(query) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return state.result.papers.filter((p) => {
      const hay = [p.title, p.venue, p.venueName, p.authors, (p.fullAuthors || []).join(" "), p.year, p.publisher]
        .filter(Boolean).join(" ").toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }

  function breakdown(title, counts, order, labels, kind, note) {
    const box = el("div", "card");
    box.append(cardTitle(title));
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const keys = order.filter((k) => counts[k]).concat(Object.keys(counts).filter((k) => !order.includes(k)));
    if (!keys.length) box.append(el("p", "muted", "No data yet."));
    keys.forEach((key) => {
      const row = el("button", `bar-row${state.filter && state.filter.kind === kind && state.filter.value === key ? " active" : ""}`);
      row.type = "button";
      row.title = "Show these papers";
      const label = el("span", "bar-label", labels ? labels[key] || key : key);
      const track = el("span", "bar-track");
      const fill = el("span", `bar-fill k-${kind} v-${key.replace(/[^a-z0-9]/gi, "")}`);
      fill.style.width = `${(counts[key] / total) * 100}%`;
      track.append(fill);
      row.append(label, track, el("span", "bar-count", `${counts[key]} · ${Math.round((counts[key] / total) * 100)}%`));
      row.addEventListener("click", () => setFilter(kind, key));
      box.append(row);
    });
    if (note) box.append(el("p", "note", note));
    return box;
  }

  function yearChart(title, data, unit) {
    const box = el("div", "card");
    box.append(cardTitle(title));
    const years = Object.keys(data).map(Number).sort((a, b) => a - b);
    if (!years.length) {
      box.append(el("p", "muted", "No data."));
      return box;
    }
    // Long careers: show the last 15 years so the bars and labels stay readable.
    const MAX_YEARS = 15;
    const last = years[years.length - 1];
    const first = Math.max(years[0], last - MAX_YEARS + 1);
    const span = [];
    for (let y = first; y <= last; y += 1) span.push(y);
    const max = Math.max(...span.map((y) => data[y] || 0), 1);
    const showValues = span.length <= 12;
    const labelEvery = span.length > 12 ? 2 : 1;
    const chart = el("div", "chart");
    span.forEach((year, i) => {
      const value = data[year] || 0;
      const col = el("div", "col");
      col.title = `${year}: ${value.toLocaleString()} ${unit}`;
      const bar = el("div", "col-bar");
      bar.style.height = `${(value / max) * 100}%`;
      const isPeak = value === max;
      const label = showValues || isPeak || i === span.length - 1 ? compact(value) : "";
      const yearLabel = (span.length - 1 - i) % labelEvery === 0 ? `'${String(year).slice(2)}` : "";
      col.append(el("div", "col-value", value ? label : ""), bar, el("div", "col-year", yearLabel));
      chart.append(col);
    });
    box.append(chart);
    const earlier = years.filter((y) => y < first).reduce((sum, y) => sum + (data[y] || 0), 0);
    if (years[0] < first) box.append(el("p", "note", `Last ${MAX_YEARS} years. Before ${first}: ${earlier.toLocaleString()} ${unit}. Point at a bar for its number.`));
    return box;
  }

  function paperList(papers, emptyText) {
    const list = el("ol", "papers");
    if (!papers.length) list.append(el("li", "muted", emptyText || "None."));
    papers.forEach((p) => {
      const li = el("li");
      const a = el("a", null, p.title);
      a.href = p.link;
      a.target = "_blank";
      a.rel = "noopener";
      const meta = [p.year, LABELS.type[p.type] || p.type, p.quartile, LABELS.position[p.position], `${p.citations} cites`]
        .filter(Boolean).join(" · ");
      li.append(a, el("div", "meta", meta));
      if (p.pdf) {
        const pdf = el("a", "pdf", "PDF");
        pdf.href = p.pdf;
        pdf.target = "_blank";
        pdf.rel = "noopener";
        li.querySelector(".meta").append(" · ", pdf);
      }
      list.append(li);
    });
    return list;
  }

  function healthCard(r) {
    const box = el("div", "card wide");
    box.append(cardTitle("Profile health"));
    const items = [
      ["Possible duplicates", r.duplicates.length, () => r.duplicates.flatMap((d) => [d.a, d.b])],
      ["Your name not found in authors", r.notOwner.length, () => r.notOwner],
      ["Missing year", r.missingYear.length, () => r.missingYear],
      ["Missing venue", r.missingVenue.length, () => r.missingVenue],
      ["Unclassified venue type", (r.types.unknown || 0), () => r.papers.filter((p) => p.type === "unknown")],
    ];
    const grid = el("div", "health");
    items.forEach(([label, count, getter]) => {
      const b = el("button", `health-item ${count ? "bad" : "ok"}`);
      b.type = "button";
      b.append(el("span", "health-count", count), el("span", null, label));
      if (count) b.addEventListener("click", () => { state.filter = { kind: "health", value: label, papers: getter() }; render(); });
      grid.append(b);
    });
    box.append(grid);
    box.append(el("p", "note", "\"Name not found\" usually means a paper was merged into the profile by mistake, or your name is spelled differently there; add the spelling under Settings → name variants if it is yours."));
    return box;
  }

  function coauthorCard(r) {
    const box = el("div", "card");
    box.append(cardTitle("Top collaborators"));
    const list = el("ol", "coauthors");
    r.coauthors.slice(0, 10).forEach(([name, n]) => {
      const li = el("li");
      li.append(el("span", null, name), el("span", "muted", `${n} paper${n > 1 ? "s" : ""}`));
      list.append(li);
    });
    if (!r.coauthors.length) list.append(el("li", "muted", "No co-authors found."));
    box.append(list);
    return box;
  }

  function oaCounts(papers) {
    const scanned = papers.filter((p) => p.deepScanned);
    if (!scanned.length) return {};
    return {
      "Full text found": scanned.filter((p) => p.pdf).length,
      "No full text": scanned.filter((p) => !p.pdf).length,
      "Not scanned": papers.length - scanned.length,
    };
  }

  function setFilter(kind, value) {
    if (state.filter && state.filter.kind === kind && state.filter.value === value) state.filter = null;
    else state.filter = { kind, value };
    render();
  }

  function filteredPapers() {
    const f = state.filter;
    if (!f) return [];
    if (f.papers) return f.papers;
    if (f.kind === "search") return searchPapers(f.value);
    const papers = state.result.papers;
    if (f.kind === "position") return papers.filter((p) => p.position === f.value);
    if (f.kind === "type") return papers.filter((p) => p.type === f.value);
    if (f.kind === "quartile") return papers.filter((p) => p.type === "journal" && (p.quartile || "n/a") === f.value);
    if (f.kind === "oa") {
      if (f.value === "Full text found") return papers.filter((p) => p.pdf);
      if (f.value === "No full text") return papers.filter((p) => p.deepScanned && !p.pdf);
      return papers.filter((p) => !p.deepScanned);
    }
    return [];
  }

  function render(statusText) {
    const searching = shadow.activeElement === searchInput;
    panel.replaceChildren();
    panel.classList.toggle("collapsed", state.collapsed);
    const r = state.result;
    const scanned = r ? r.papers.filter((p) => p.deepScanned).length : 0;
    let status = statusText || (r ? `${r.papers.length} papers · deep-scanned ${scanned}/${r.papers.length}` : "");
    if (!statusText && r && state.collapsed) status = `${r.metrics.citations} citations · h-index ${r.metrics.h} · ${r.papers.length} papers`;
    panel.append(renderHeader(status));
    if (state.scanning && state.progress) {
      const bar = el("div", "progress");
      const fill = el("span");
      fill.style.width = `${Math.round((state.progress.done / Math.max(state.progress.total, 1)) * 100)}%`;
      bar.append(fill);
      panel.append(bar);
    }
    if (state.collapsed || !r) return;

    const m = r.metrics;
    const growth = m.citationsGrowth === null ? "–" : `${m.citationsGrowth >= 0 ? "+" : ""}${Math.round(m.citationsGrowth * 100)}%`;

    // Always-visible summary: one compact row of the key numbers.
    const key = el("div", "tiles compact");
    const newCites = state.changes ? state.changes.citations : null;
    key.append(
      tile("Papers", m.papers, "Publications on this Scholar profile", "📄", "blue"),
      tile("Citations", newCites ? `${m.citations.toLocaleString()} (+${newCites})` : m.citations,
        `Total citations counted by Google Scholar${newCites ? ` (+${newCites} since ${state.changes.since})` : ""}`, "💬", "purple"),
      tile("h-index", m.h, `${m.h} papers have at least ${m.h} citations each`, "📈", "teal"),
      tile("i10-index", m.i10, "Papers with at least 10 citations", "🔟", "orange"),
      tile("Lead role", `${Math.round(m.leadershipShare * 100)}%`, "Share of papers as solo, first or last author", "🧭", "green"),
      tile("Growth", growth, "Citations in the last full year vs. the year before", m.citationsGrowth !== null && m.citationsGrowth < 0 ? "📉" : "🚀", m.citationsGrowth !== null && m.citationsGrowth < 0 ? "rose" : "green"),
    );
    if (state.top2) key.append(top2Tile());
    panel.append(explained(key));

    if (!state.tipDismissed) {
      const tip = el("div", "tip");
      tip.append(
        el("span", null, "👋 Quick tour: click any bar or red health item to list those papers · search box finds any paper · Deep scan reads full author lists, citations per year and free PDFs · Export ▾ gives an Excel file and a CV-ready list."),
        button("Got it", async () => {
          state.tipDismissed = true;
          await chrome.storage.sync.set({ tipDismissed: true });
          render();
        }, "btn ghost"),
      );
      panel.append(tip);
    }

    // Tabs keep the panel short; each tab scrolls inside a fixed height.
    const tabs = el("nav", "tabs");
    TABS.forEach(([id, label]) => {
      const t = button(label, () => { state.tab = id; state.filter = null; chrome.storage.sync.set({ tab: id }); render(); }, `tab${state.tab === id && !(state.filter && state.filter.kind === "search") ? " active" : ""}`);
      tabs.append(t);
    });
    if (!state.filter || state.filter.kind !== "search") searchInput.value = "";
    const tabbar = el("div", "tabbar");
    tabbar.append(tabs, searchInput);
    panel.append(tabbar);
    if (searching) searchInput.focus();

    const body = el("div", "tab-body");
    if (state.filter) {
      const box = el("div", "card wide filter");
      const head = el("div", "filter-head");
      const label = state.filter.kind === "health" ? state.filter.value
        : state.filter.kind === "search" ? `Results for "${state.filter.value}"`
          : (LABELS[state.filter.kind] && LABELS[state.filter.kind][state.filter.value]) || state.filter.value;
      const list = filteredPapers();
      head.append(el("h3", null, `${label} (${list.length})`), button("← Back", () => { state.filter = null; render(); }, "btn ghost"));
      box.append(head, paperList(list, state.filter.kind === "search" ? "No paper matches. Try fewer or shorter words." : "None."));
      body.append(box);
    } else {
      const grid = el("div", "grid");
      const unknownNote = r.positions.unknown
        ? "\"Not in shown list\": Scholar shortened the author list. Run Deep scan to read full author lists."
        : "";
      if (state.tab === "overview") {
        grid.append(
          breakdown("Author position", r.positions, ORDER.position, LABELS.position, "position", unknownNote),
          breakdown("Publication type", r.types, ORDER.type, LABELS.type, "type", scanned < r.papers.length ? "Guessed from the venue text; Deep scan reads Scholar's exact type." : ""),
          breakdown("Journal quartile (SJR)", state.sjr ? r.quartiles : {}, ORDER.quartile, null, "quartile",
            state.sjr ? "From the SCImago list you imported (best quartile of the journal)." : "Import the free SCImago journal list under Settings to see Q1–Q4."),
          breakdown("Open access", oaCounts(r.papers), ["Full text found", "No full text", "Not scanned"], null, "oa",
            scanned ? "A free full text that Scholar links on the article page." : "Run Deep scan to check which papers have a free full text."),
        );
      } else if (state.tab === "goals") {
        grid.append(...goalCards(r));
      } else if (state.tab === "trends") {
        grid.append(
          trackerCard(),
          risingCard(r),
          yearChart("Citations per year", r.citationsPerYear, "citations"),
          yearChart("Papers per year", r.papersPerYear, "papers"),
        );
      } else if (state.tab === "people") {
        grid.append(coauthorCard(r), top2Card());
      } else if (state.tab === "cites") {
        grid.append(...citationCards(r));
      } else if (state.tab === "area") {
        grid.append(areaCard());
      } else if (state.tab === "health") {
        grid.append(healthCard(r));
      } else if (state.tab === "indices") {
        const all = el("div", "tiles wide");
        all.append(
          tile("g-index", m.g, "Largest g where the top g papers have at least g² citations together", "🅖", "blue"),
          tile("m-quotient", fmt(m.m, 2), `h-index ÷ academic age (${m.academicAge} years since ${m.firstYear})`, "⚖️", "purple"),
          tile("hI-norm", m.hNorm, "h-index after dividing each paper's citations by its number of authors (papers with a full author list only)", "👥", "teal"),
          tile("e-index", fmt(m.e, 1), "Excess citations in the h-core beyond h²", "➕", "orange"),
          tile("Cites / paper", fmt(m.avgCitations, 1), undefined, "📊", "blue"),
          tile("Uncited", `${m.uncited}`, undefined, "💤", "rose"),
          tile("Avg. authors", fmt(m.avgAuthors, 1), "Over papers whose author list is complete", "🧑‍🤝‍🧑", "purple"),
          tile("Fractional cites", fmt(m.fractionalCitations, 1), "Each paper's citations divided by its number of authors, summed", "➗", "teal"),
          tile("Papers (5 yrs)", m.papersLast5, undefined, "🗓️", "green"),
          tile("Academic age", `${m.academicAge} yrs`, `Since the first paper in ${m.firstYear}`, "🎓", "gold"),
        );
        const wrap = explained(all);
        wrap.classList.add("wide");
        grid.append(wrap);
      }
      body.append(grid);
    }
    panel.append(body);
    decorateRows();

    const credit = el("p", "note credit");
    const follow = el("a", null, "Follow on LinkedIn");
    follow.href = DEVELOPER_URL;
    follow.target = "_blank";
    follow.rel = "noopener";
    credit.append("Developed by ", el("strong", null, "Syed Tahir Ali Shah"), " — ", follow);
    panel.append(credit);
  }

  // ---------- Who cited me + self-citations (reads Scholar's "Cited by" pages slowly) ----------
  const CITE_PAGES_PER_PAPER = 5; // up to 50 citing works per paper
  const citedByKey = (id) => `citedby:${id}`;

  async function loadCachedCitedBy(papers) {
    const keys = papers.filter((p) => p.id).map((p) => citedByKey(p.id));
    const got = keys.length ? await store.get(keys) : {};
    state.citedBy = {};
    state.citedByCount = {};
    papers.forEach((p) => {
      const c = got[citedByKey(p.id)];
      if (c) { state.citedBy[p.id] = c.items; state.citedByCount[p.id] = c.count; }
    });
  }

  function citeTodo() {
    return state.rawPapers.filter((p) => p.id && p.citations > 0 && p.citedBy && state.citedByCount[p.id] !== p.citations)
      .sort((a, b) => b.citations - a.citations);
  }

  async function scanCitations() {
    if (state.citeScanning) return;
    const todo = citeTodo();
    state.citeScanning = true;
    state.stopCite = false;
    let done = 0;
    try {
      for (const paper of todo) {
        if (state.stopCite) break;
        state.citeProgress = { done, total: todo.length };
        render(`Reading who cited your papers ${done}/${todo.length} · keep this tab open`);
        const items = await SPI.loadCitedBy(paper, CITE_PAGES_PER_PAPER, state.settings.deepDelay * 1000);
        state.citedBy[paper.id] = items;
        state.citedByCount[paper.id] = paper.citations;
        await store.set({ [citedByKey(paper.id)]: { count: paper.citations, items, at: Date.now() } });
        done += 1;
        await SPI.sleep(state.settings.deepDelay * 1000 + Math.random() * 1500);
      }
      state.citeScanning = false;
      notify(state.stopCite ? `Stopped after ${done} papers; the next scan continues from here.` : `Done: read the citing works of ${done} paper${done === 1 ? "" : "s"}.`);
    } catch (error) {
      state.citeScanning = false;
      render(error instanceof SPI.CaptchaError
        ? "Scholar showed a CAPTCHA, so the scan stopped. Solve it on a Scholar page and continue later; finished papers are saved."
        : `Scan error: ${error.message}`);
    }
  }

  function citationCards(r) {
    const cards = [];
    const isMe = SPI.buildNameMatcher(state.profile.name, state.settings.aliases || []);
    const s = SPI.selfCitations(r.papers, state.citedBy || {}, isMe, userId);
    const todo = citeTodo();

    const head = el("div", "card wide");
    head.append(cardTitle("Who cited you"));
    if (state.citeScanning) {
      head.append(el("p", null, `Reading… ${state.citeProgress ? `${state.citeProgress.done}/${state.citeProgress.total} papers` : ""}`),
        button("Stop", () => { state.stopCite = true; }, "btn warn"));
    } else if (todo.length) {
      const pages = todo.reduce((n, p) => n + Math.min(Math.ceil(p.citations / 10), CITE_PAGES_PER_PAPER), 0);
      head.append(el("p", "note", `Reads the "Cited by" list of ${todo.length} paper${todo.length > 1 ? "s" : ""} (${pages} Scholar page${pages > 1 ? "s" : ""}, up to 50 citing works per paper), slowly to avoid a CAPTCHA. Results are saved; only papers with new citations are read again.`),
        button(`🔎 ${s.checked ? "Update" : "Find who cited me"} · ${duration(pages * (state.settings.deepDelay + 2))}`, scanCitations, "btn primary"));
    } else if (s.checked) {
      head.append(el("p", "note", "Up to date. Papers are read again when they gain citations."));
    } else {
      head.append(el("p", "muted", "No cited papers yet."));
    }
    cards.push(head);
    if (!s.checked) return cards;

    const tiles = el("div", "tiles wide");
    tiles.append(
      tile("Citing works read", s.checked, `From ${s.scannedPapers} papers`, "📚", "blue"),
      tile("Self-citations", `${s.self} (${Math.round(s.share * 100)}%)`, `Citing works with ${state.profile.name} among the authors. At least this many: ${s.truncated} citing works have a shortened author list.`, "🪞", s.share > 0.3 ? "rose" : "teal"),
      tile("Independent", s.checked - s.self, "Citing works by other researchers", "🌍", "green"),
      tile("h-index w/o self", s.hWithout, "h-index after removing the self-citations found", "📈", "purple"),
    );
    const wrap = explained(tiles);
    wrap.classList.add("wide");
    cards.push(wrap);

    const listBox = el("div", "card wide");
    listBox.append(cardTitle(`Citing works (${s.citing.length})`));
    const list = el("ol", "cite-list");
    s.citing.slice(0, 60).forEach((c) => {
      const li = el("li", c.self ? "self" : "");
      const a = el("a", null, c.title);
      if (c.link) { a.href = c.link; a.target = "_blank"; a.rel = "noopener"; }
      const meta = el("div", "meta", `${c.authors.join(", ")}${c.truncated ? " …" : ""}${c.source ? ` — ${c.source}` : ""}`);
      const cites = el("div", "meta cites-what", `cites: ${c.cites.title}`);
      li.append(el("span", "yr", c.year || "–"), a);
      if (c.self) li.append(el("span", "tag-self", "self"));
      li.append(meta, cites);
      list.append(li);
    });
    listBox.append(list);
    if (s.citing.length > 60) listBox.append(el("p", "note", `Showing the 60 newest of ${s.citing.length}.`));
    cards.push(listBox);
    return cards;
  }

  // ---------- citation alerts (checked by the service worker) ----------
  async function loadWatch() {
    const { watchedProfiles = {} } = await store.get("watchedProfiles");
    state.watched = watchedProfiles[userId] || null;
  }

  async function toggleWatch() {
    const { watchedProfiles = {} } = await store.get("watchedProfiles");
    if (watchedProfiles[userId]) {
      delete watchedProfiles[userId];
      notify("Citation alerts turned off for this profile.");
    } else {
      if (Object.keys(watchedProfiles).length >= 5) { notify("Alerts work for up to 5 profiles. Turn one off first."); return; }
      const papers = {};
      state.rawPapers.forEach((p) => { if (p.id) papers[p.id] = { title: p.title, citations: p.citations }; });
      watchedProfiles[userId] = {
        name: state.profile.name,
        snapshot: { total: (state.profile.scholarStats && state.profile.scholarStats.citations[0]) ?? state.result.metrics.citations, papers },
        addedAt: Date.now(),
      };
      notify("🔔 Citation alerts on. Chrome will notify you when this profile gains citations (checked twice a day).");
    }
    await store.set({ watchedProfiles });
    state.watched = watchedProfiles[userId] || null;
    render();
  }

  // ---------- Goals: next h-index / i10 / milestone, and a ready-to-paste bio ----------
  function goalPaper(x) {
    const li = el("li");
    const a = el("a", null, x.paper.title);
    a.href = x.paper.link; a.target = "_blank"; a.rel = "noopener";
    li.append(el("span", "need", `+${x.need}`), a, el("div", "meta", `${x.paper.citations} cites now${x.paper.year ? ` · ${x.paper.year}` : ""}`));
    return li;
  }

  function goalCards(r) {
    const g = SPI.goals(r.papers);
    const cards = [];

    const hBox = el("div", "card goal");
    hBox.append(cardTitle(`Next h-index: ${g.h} → ${g.nextH}`));
    if (g.papersMissing) {
      hBox.append(el("p", null, `You need ${g.papersMissing} more cited paper${g.papersMissing > 1 ? "s" : ""} with at least ${g.nextH} citations each.`));
    } else if (!g.hNeeds.length) {
      hBox.append(el("p", null, "Already reached — Scholar will update the h-index soon."));
    } else {
      hBox.append(el("p", "goal-big", `${g.hNeedTotal} more citation${g.hNeedTotal > 1 ? "s" : ""}`),
        el("p", "note", `on ${g.hNeeds.length === 1 ? "this paper lifts" : "these papers lift"} your h-index to ${g.nextH}:`));
      const list = el("ol", "goal-list");
      g.hNeeds.forEach((x) => list.append(goalPaper(x)));
      hBox.append(list);
    }
    cards.push(hBox);

    const iBox = el("div", "card goal");
    iBox.append(cardTitle(`Close to 10 citations (i10-index ${g.i10})`));
    if (g.i10Near.length) {
      const list = el("ol", "goal-list");
      g.i10Near.forEach((x) => list.append(goalPaper(x)));
      iBox.append(list, el("p", "note", "Each of these adds 1 to your i10-index when it reaches 10 citations."));
    } else {
      iBox.append(el("p", "muted", "No paper has 5–9 citations right now."));
    }
    cards.push(iBox);

    const mBox = el("div", "card goal");
    mBox.append(cardTitle(g.milestone ? `Next milestone: ${g.milestone.toLocaleString()} citations` : "Citation milestones"));
    if (g.milestone) {
      const bar = el("div", "goal-bar");
      const fill = el("span");
      fill.style.width = `${Math.round(g.milestoneShare * 100)}%`;
      bar.append(fill);
      mBox.append(el("p", "goal-big", `${g.milestoneNeed.toLocaleString()} to go`), bar,
        el("p", "note", `${g.citations.toLocaleString()} of ${g.milestone.toLocaleString()} (${Math.round(g.milestoneShare * 100)}%)`));
    } else {
      mBox.append(el("p", null, "Beyond every milestone we track. 🎉"));
    }
    cards.push(mBox);

    const bio = profileBio(r);
    const bBox = el("div", "card goal wide");
    bBox.append(cardTitle("Profile summary for CV / LinkedIn"), el("p", "bio", bio));
    bBox.append(button("📋 Copy", async () => {
      try {
        await navigator.clipboard.writeText(bio);
        notify("Summary copied. Paste it into your CV, LinkedIn About or website.");
      } catch (error) {
        render(`Copy failed: ${error.message}`);
      }
    }, "btn primary"));
    cards.push(bBox);
    return cards;
  }

  function profileBio(r) {
    const m = r.metrics;
    const p = state.profile;
    const when = new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const first = (r.positions.first || 0) + (r.positions.solo || 0);
    const parts = [`${p.name}${p.affiliation ? ` (${p.affiliation})` : ""} has ${m.papers} publications with ${m.citations.toLocaleString()} citations, an h-index of ${m.h} and an i10-index of ${m.i10} on Google Scholar (${when}).`];
    if (first) parts.push(`${first} of them as first or sole author.`);
    if (p.interests && p.interests.length) parts.push(`Research interests: ${p.interests.join(", ")}.`);
    return parts.join(" ");
  }

  // ---------- Top 10 profiles in the same research area (Scholar's interest pages) ----------
  const AREA_TTL = 7 * 24 * 3600 * 1000;
  async function openArea(link) {
    state.area = { ...link, loading: true, list: [], error: "" };
    render();
    const key = `area:${link.href}`;
    try {
      const cached = (await store.get(key))[key];
      if (cached && Date.now() - cached.fetchedAt < AREA_TTL) {
        state.area = { ...link, list: cached.list, fetchedAt: cached.fetchedAt };
      } else {
        const list = await SPI.loadAreaTop(link.href);
        await store.set({ [key]: { list, fetchedAt: Date.now() } });
        state.area = { ...link, list, fetchedAt: Date.now() };
      }
    } catch (error) {
      state.area = { ...link, list: [], error: error.message };
    }
    render();
  }

  function areaCard() {
    const box = el("div", "card wide area");
    box.append(cardTitle("Top 10 in your research areas"),
      el("p", "note", "The 10 most-cited Google Scholar profiles for each of your interests. Click an area to switch."));
    const links = (state.profile && state.profile.interestLinks) || [];
    if (!links.length) {
      box.append(el("p", "muted", "This profile lists no research interests, so there is no area to compare with."));
      return box;
    }
    const chips = el("div", "chips");
    links.forEach((link) => {
      const active = state.area && state.area.href === link.href;
      chips.append(button(link.name, () => openArea(link), `chip${active ? " active" : ""}`));
    });
    box.append(chips);
    const a = state.area;
    if (!a) {
      // Load the first area straight away; the others load when their chip is clicked.
      setTimeout(() => { if (!state.area) openArea(links[0]); }, 0);
      box.append(el("p", "muted", "Loading…"));
      return box;
    }
    if (a.loading) { box.append(el("p", "muted", "Loading…")); return box; }
    if (a.error) { box.append(el("p", "muted", `Could not load: ${a.error}`)); return box; }
    if (!a.list.length) { box.append(el("p", "muted", "Scholar shows no profiles for this area.")); return box; }

    const me = SPI.profileUserId();
    const myCites = state.result ? state.result.metrics.citations : 0;
    const list = el("ol", "area-list");
    a.list.forEach((u) => {
      const li = el("li", u.user === me ? "me" : "");
      const rank = el("span", "rank", `#${u.rank}`);
      const pic = el("img", "avatar");
      pic.src = u.photo; pic.alt = ""; pic.loading = "lazy";
      const info = el("div", "who");
      const name = el("a", null, u.name);
      name.href = u.href; name.target = "_blank"; name.rel = "noopener";
      info.append(name, el("div", "meta", [u.affiliation, u.email].filter(Boolean).join(" · ")));
      li.append(rank, pic, info, el("span", "cites", `${u.citations.toLocaleString()}`));
      list.append(li);
    });
    box.append(list);
    const inList = a.list.some((u) => u.user === me);
    const last = a.list[a.list.length - 1];
    box.append(el("p", "note", inList
      ? "🎉 This profile is in the top 10 of this area."
      : `To enter this top 10 a profile needs more than ${last.citations.toLocaleString()} citations${myCites ? ` (this one has ${myCites.toLocaleString()})` : ""}. Only profiles that list "${a.name}" as an interest are ranked.`));
    if (a.fetchedAt) box.append(el("p", "note", `Updated ${new Date(a.fetchedAt).toLocaleDateString()}`));
    return box;
  }

  // ---------- Top 2% scientists (Stanford/Elsevier list, bundled) ----------
  async function loadTop2() {
    try {
      const reply = await chrome.runtime.sendMessage({ type: "top2-lookup", name: state.profile.name, affiliation: state.profile.affiliation });
      state.top2 = reply && reply.ok ? reply : { error: (reply && reply.error) || "lookup failed", matches: [] };
    } catch (error) {
      state.top2 = { error: error.message, matches: [] };
    }
    render();
  }

  function rankText(list) {
    return list ? `#${list.rank.toLocaleString()} overall · #${list.subRank.toLocaleString()} of ${list.subCount.toLocaleString()} in ${list.subfield}` : "not in this list";
  }

  function top2Tile() {
    const t = state.top2;
    if (t.error) return tile("Top 2%", "–", t.error, "🏆", "gold");
    const best = t.matches[0];
    if (!best) return tile("Top 2%", "Not listed", `No name match in the ${t.year} Stanford/Elsevier list`, "🏆", "gold");
    return tile("Top 2%", best.instMatch ? "Listed ✓" : "Possible", `${best.name}, ${best.institution}${best.instMatch ? "" : " (institution not confirmed)"}`, "🏆", "gold");
  }

  function top2Card() {
    const box = el("div", "card");
    box.append(cardTitle("World's top 2% scientists (Stanford/Elsevier)"));
    const t = state.top2;
    if (!t) {
      box.append(el("p", "muted", "Checking the list…"));
      return box;
    }
    if (t.error) {
      box.append(el("p", "muted", `Could not read the list: ${t.error}`));
      return box;
    }
    if (!t.matches.length) {
      box.append(el("p", null, `${state.profile.name} is not in the ${t.year} list.`),
        el("p", "note", "The list covers the top 100,000 scientists by composite citation score and the top 2% of each of 174 subfields, from Scopus data. Most early-career researchers are not in it yet."));
    }
    t.matches.slice(0, 4).forEach((m) => {
      const item = el("div", "top2-item");
      item.append(
        el("p", null, `${m.name}${m.instMatch ? " ✓" : ""}`),
        el("p", "muted small", `${m.institution || "institution not given"} (${String(m.country).toUpperCase()}) · ${m.field}`),
        el("p", "small", `Career-long: ${rankText(m.career)}`),
        el("p", "small", `Year ${t.year}: ${rankText(m.single)}`),
        el("p", "muted small", `Scopus h-index ${m.h} · self-citations ${m.selfPct}%`),
      );
      box.append(item);
    });
    if (t.matches.length) box.append(el("p", "note", "Matched by name. ✓ means the institution also matches the Scholar affiliation; without it, check that this is the same person."));
    box.append(el("p", "note", "Source: Ioannidis / Elsevier, science-wide author databases, Aug 2025 update (CC BY-NC 3.0)."));
    return box;
  }

  // ---------- citation tracker ----------
  const historyKey = () => `history:${userId}`;
  const today = () => new Date().toISOString().slice(0, 10);

  // Compare with the latest snapshot from an earlier day, then save today's.
  async function updateHistory() {
    const key = historyKey();
    const history = (await store.get(key))[key] || [];
    const previous = [...history].reverse().find((s) => s.date < today());
    state.changes = SPI.compareSnapshots(previous, state.result);
    state.history = SPI.upsertSnapshot(history, SPI.makeSnapshot(state.result, today()));
    await store.set({ [key]: state.history });
  }

  function sparkline(values) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 100 24");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "spark");
    const max = Math.max(...values, 1);
    const min = Math.min(...values, 0);
    const points = values.map((v, i) => {
      const x = values.length === 1 ? 50 : (i / (values.length - 1)) * 100;
      const y = 22 - ((v - min) / Math.max(max - min, 1)) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const line = document.createElementNS(svgNS, "polyline");
    line.setAttribute("points", points);
    svg.append(line);
    return svg;
  }

  function signed(n) {
    return `${n > 0 ? "+" : ""}${n}`;
  }

  function trackerCard() {
    const box = el("div", "card");
    box.append(cardTitle("Since your last visit"));
    const c = state.changes;
    if (!c) {
      box.append(el("p", "muted", "First visit recorded. From your next visit (another day) this shows new citations, which papers gained them and how your indices moved."));
      return box;
    }
    const row = el("div", "deltas");
    [["Citations", c.citations], ["h-index", c.h], ["i10", c.i10], ["New papers", c.added.length]].forEach(([label, n]) => {
      const d = el("div", `delta ${n > 0 ? "up" : n < 0 ? "down" : ""}`);
      d.append(el("strong", null, signed(n)), el("span", "muted", label));
      row.append(d);
    });
    box.append(el("p", "muted small", `Compared with ${c.since}`), row);
    if (c.gained.length) {
      const list = el("ol", "gained");
      c.gained.slice(0, 5).forEach(({ paper, delta }) => {
        const li = el("li");
        const a = el("a", null, paper.title);
        a.href = paper.link;
        a.target = "_blank";
        a.rel = "noopener";
        li.append(el("span", "gain", `+${delta}`), a);
        list.append(li);
      });
      box.append(list);
    } else {
      box.append(el("p", "muted", "No paper gained citations since then."));
    }
    if (state.history && state.history.length > 2) {
      box.append(el("p", "muted small", `Total citations over ${state.history.length} visits`), sparkline(state.history.map((s) => s.citations)));
    }
    return box;
  }

  function risingCard(r) {
    const box = el("div", "card");
    const year = new Date().getFullYear();
    box.append(cardTitle("Rising papers"));
    const rising = SPI.risingPapers(r.papers, year, 5);
    if (!rising.length) {
      box.append(el("p", "muted", r.papers.some((p) => p.citesByYear)
        ? `No paper was cited in ${year - 1}–${year} yet.`
        : "Run Deep scan to see which papers are being cited most right now."));
      return box;
    }
    const list = el("ol", "rising");
    rising.forEach(({ paper, recent }) => {
      const li = el("li");
      const a = el("a", null, paper.title);
      a.href = paper.link;
      a.target = "_blank";
      a.rel = "noopener";
      const years = Object.keys(paper.citesByYear).map(Number).sort((x, y) => x - y);
      const series = [];
      for (let y = Math.max(years[0], year - 6); y <= year; y += 1) series.push(paper.citesByYear[y] || 0);
      li.append(a, el("div", "meta", `${recent} citations in ${year - 1}–${year} · ${paper.citations} total`), sparkline(series));
      list.append(li);
    });
    box.append(list);
    return box;
  }

  // ---------- badges in Scholar's own article list ----------
  const BADGE_STYLE = `
    .spi-badges { display: inline-flex; flex-wrap: wrap; gap: 4px; margin: 3px 0 0; }
    .spi-b { font: 600 10.5px/1.6 Arial, sans-serif; padding: 0 6px; border-radius: 9px; background: #eef2f7; color: #344054; white-space: nowrap; }
    .spi-b.journal { background: #e8efff; color: #1a56db; }
    .spi-b.conference { background: #f0ebff; color: #6941c6; }
    .spi-b.lead { background: #e6f6f1; color: #0e7c66; }
    .spi-b.q1 { background: #dcfae6; color: #067647; }
    .spi-b.q2 { background: #e0f2fe; color: #026aa2; }
    .spi-b.q3 { background: #fef0c7; color: #93370d; }
    .spi-b.q4 { background: #fee4e2; color: #b42318; }
    .spi-b.pdf { background: #ecfdf3; color: #067647; }
    .spi-b.warn { background: #fee4e2; color: #b42318; }
  `;

  function ensureBadgeStyle() {
    if (document.getElementById("spi-badge-style")) return;
    const s = document.createElement("style");
    s.id = "spi-badge-style";
    s.textContent = BADGE_STYLE;
    document.head.append(s);
  }

  function badge(text, cls) {
    return el("span", `spi-b ${cls || ""}`, text);
  }

  function decorateRows() {
    if (!state.result || !state.settings.badges) return;
    ensureBadgeStyle();
    const byId = {};
    state.result.papers.forEach((p) => { byId[p.id] = p; });
    document.querySelectorAll("#gsc_a_b tr.gsc_a_tr").forEach((row) => {
      const link = row.querySelector("a.gsc_a_at");
      const href = link ? link.getAttribute("href") || link.getAttribute("data-href") || "" : "";
      const id = new URLSearchParams(href.split("?")[1] || "").get("citation_for_view");
      const paper = byId[id];
      const cell = row.querySelector("td.gsc_a_t");
      if (!paper || !cell) return;
      const signature = [paper.type, paper.quartile, paper.position, Boolean(paper.pdf)].join("|");
      const old = cell.querySelector(".spi-badges");
      if (old && old.dataset.sig === signature) return;
      if (old) old.remove();
      const box = el("div", "spi-badges");
      box.dataset.sig = signature;
      if (paper.type !== "unknown") box.append(badge(LABELS.type[paper.type], paper.type));
      if (paper.quartile) box.append(badge(paper.quartile, paper.quartile.toLowerCase()));
      if (paper.position === "absent") box.append(badge("Name not found", "warn"));
      else if (paper.position !== "unknown") box.append(badge(LABELS.position[paper.position], ["first", "last", "solo"].includes(paper.position) ? "lead" : ""));
      if (paper.pdf) box.append(badge("Free PDF", "pdf"));
      cell.append(box);
    });
  }

  // Scholar adds rows when "Show more" is clicked; badge those too.
  const rowsBody = document.getElementById("gsc_a_b");
  if (rowsBody) new MutationObserver(() => decorateRows()).observe(rowsBody, { childList: true });

  // ---------- Share: image in three sizes + caption + one button per platform (no server) ----------
  async function profilePhotoImage() {
    if (!state.profile.photo) return null;
    try {
      const reply = await chrome.runtime.sendMessage({ type: "photo-data", url: state.profile.photo });
      if (!reply || !reply.ok) return null;
      const img = new Image();
      img.src = reply.dataUrl;
      await img.decode();
      return img;
    } catch (_error) {
      return null;
    }
  }

  function shareCaption() {
    const m = state.result.metrics;
    const p = state.profile;
    const lines = [
      `📊 My research profile on Google Scholar so far: ${m.papers} publications · ${m.citations.toLocaleString()} citations · h-index ${m.h} · i10-index ${m.i10}.`,
    ];
    if (p.interests && p.interests.length) lines.push(`🔬 Working on ${p.interests.slice(0, 4).join(", ")}.`);
    lines.push("Thank you to everyone who reads and cites our work! 🙏");
    lines.push(`🔗 ${location.origin}/citations?user=${userId}`);
    const tags = ["#Research", "#GoogleScholar", "#Academia", "#PhD"].concat(
      (p.interests || []).slice(0, 3).map((t) => `#${t.replace(/\([^)]*\)/g, "").replace(/[^A-Za-z0-9]+/g, "")}`).filter((t) => t.length > 2));
    lines.push("📈 Card made with Scholar Profile Insights — developed by Syed Tahir Ali Shah.");
    lines.push("", [...new Set(tags)].join(" "));
    return lines.join("\n");
  }

  async function shareCard() {
    // Never wait more than 3 s for the photo; without it the card shows initials.
    const photo = await Promise.race([profilePhotoImage(), new Promise((resolve) => setTimeout(() => resolve(null), 3000))]);
    const formats = SPI.shareFormats;
    let format = "wide";
    let blob = null;

    const overlay = el("div", "share-overlay");
    const dlg = el("div", "share-dialog");
    dlg.setAttribute("role", "dialog");
    dlg.setAttribute("aria-label", "Share your profile card");
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

    const top = el("div", "share-top");
    top.append(el("strong", null, "📣 Share your profile card"), button("✕", close, "btn ghost"));
    const sizes = el("div", "chips");
    const preview = el("div", "share-preview");
    const caption = el("textarea", "share-caption");
    caption.value = shareCaption();
    caption.rows = 6;
    const hint = el("p", "note", "");

    async function draw() {
      const canvas = formats[format].draw({ profile: state.profile, result: state.result, developer: "Syed Tahir Ali Shah", photo });
      canvas.className = "share-canvas";
      preview.replaceChildren(canvas);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      sizes.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.f === format));
    }
    Object.entries(formats).forEach(([key, f]) => {
      const c = button(f.label, () => { format = key; draw(); }, "chip");
      c.dataset.f = key;
      sizes.append(c);
    });

    const fileName = () => `${slug()}-scholar-card-${format}.png`;
    const saveImage = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    const copyText = async () => { try { await navigator.clipboard.writeText(caption.value); return true; } catch (_e) { return false; } };
    const copyImage = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); return true; } catch (_e) { return false; }
    };
    const open = (url) => window.open(url, "_blank", "noopener");
    const profileUrl = `${location.origin}/citations?user=${userId}`;

    // Hands the card to share-attach.js on the site that opens next (used once, within 3 minutes).
    const queueShare = async (site, text) => {
      const dataUrl = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(blob); });
      await chrome.storage.local.set({ pendingShare: { site, dataUrl, caption: text, name: fileName(), at: Date.now() } });
    };
    const actions = el("div", "share-actions");
    const say = (t) => { hint.textContent = t; };
    actions.append(
      button("💼 LinkedIn", async () => {
        // share-attach.js adds this card to the post; Ctrl+V is the fallback.
        await queueShare("linkedin", "");
        await copyImage();
        open(`https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(caption.value)}`);
        say("LinkedIn opened: the caption and card are added automatically (wait a few seconds). Click Next, check the post, then Post. If the card is missing, press Ctrl+V in the post.");
      }, "btn share-btn li"),
      button("📘 Facebook", async () => {
        // Facebook's sharer can only preview a link, and Scholar blocks its crawler ("Sorry..."),
        // so open the feed: share-attach.js opens "Create post" with the card and caption.
        await queueShare("facebook", caption.value);
        await copyImage();
        open("https://www.facebook.com/");
        say("Facebook opened: \"Create post\" opens by itself with the card and caption (wait a few seconds). Check it, then click Post. If nothing appears, click \"What's on your mind?\" and press Ctrl+V.");
      }, "btn share-btn fb"),
      button("📸 Instagram", async () => {
        if (format === "wide") { format = "square"; await draw(); }
        saveImage();
        await copyText();
        open("https://www.instagram.com/");
        say("Instagram does not let other sites add a post, so: the square image is in Downloads and the caption is copied. In Instagram choose Create → Post (or Story), pick the image and paste the caption.");
      }, "btn share-btn ig"),
      button("𝕏 X / Twitter", async () => {
        const short = caption.value.split("\n").filter((l) => l && !l.startsWith("🔗") && !l.startsWith("#")).join(" ").slice(0, 230);
        await queueShare("x", `${short} ${profileUrl}`);
        await copyImage();
        open("https://x.com/compose/post");
        say("X opened: the card and a short text are added automatically (wait a few seconds). Check it, then click Post. If the card is missing, press Ctrl+V.");
      }, "btn share-btn x"),
      button("🟢 WhatsApp", async () => {
        const img = await copyImage();
        open(`https://wa.me/?text=${encodeURIComponent(caption.value)}`);
        say(img ? "WhatsApp opened with the caption. Pick a chat, send the text, then press Ctrl+V in the chat to send the card too. For a Status, use Download (Story size)." : "WhatsApp opened with the caption; use Download to get the card.");
      }, "btn share-btn wa"),
    );
    const more = el("div", "share-actions");
    more.append(
      button("⬇️ Download image", () => { saveImage(); say(`Saved ${fileName()} to Downloads.`); }),
      button("🖼️ Copy image", async () => say((await copyImage()) ? "Image copied. Paste it with Ctrl+V." : "Copying images is not allowed here; use Download.")),
      button("📋 Copy caption", async () => say((await copyText()) ? "Caption copied." : "Could not copy.")),
    );
    if (navigator.canShare) {
      more.append(button("📤 Share…", async () => {
        const file = new File([blob], fileName(), { type: "image/png" });
        if (!navigator.canShare({ files: [file] })) { say("This computer has no share menu for images; use the buttons above."); return; }
        try { await navigator.share({ files: [file], text: caption.value }); } catch (_e) { /* cancelled */ }
      }));
    }

    dlg.append(top, sizes, preview, el("label", "share-label", "Caption (edit before sharing)"), caption, actions, more, hint);
    overlay.append(dlg);
    shadow.append(overlay);
    await draw();
  }

  // ---------- actions ----------
  function recompute() {
    const papers = state.rawPapers.map((p) => ({ ...p, ...(state.details[p.id] || {}) }));
    state.result = SPI.analyze(state.profile, papers, { aliases: state.settings.aliases, quartileOf });
  }

  async function toggleCollapsed() {
    state.collapsed = !state.collapsed;
    await chrome.storage.sync.set({ collapsed: state.collapsed });
    render();
  }

  // After the extension is reloaded or updated, scripts in tabs that were already open
  // lose access to chrome.* APIs ("Extension context invalidated") until the page reloads.
  const RELOAD_MESSAGE = "The extension was updated. Refresh this page (F5) to continue; finished papers are saved.";
  const contextAlive = () => Boolean(globalThis.chrome && chrome.runtime && chrome.runtime.id);
  const isContextError = (error) => /context invalidated/i.test(String(error && error.message));

  async function deepScan() {
    if (state.scanning) return;
    if (!contextAlive()) {
      render(RELOAD_MESSAGE);
      return;
    }
    clearTimeout(state.flashTimer);
    state.scanning = true;
    state.stopScan = false;
    const todo = todoPapers();
    const started = Date.now();
    let done = 0;
    try {
      for (const paper of todo) {
        if (state.stopScan) break;
        state.progress = { done, total: todo.length };
        const perPaper = done ? (Date.now() - started) / done / 1000 : state.settings.deepDelay + 1.75;
        render(`Deep scan ${done}/${todo.length} · about ${duration((todo.length - done) * perPaper)} left · keep this tab open`);
        const details = await SPI.loadArticleDetails(paper);
        state.details[paper.id] = details;
        await store.set({ [detailsKey(paper.id)]: details });
        done += 1;
        recompute();
        await SPI.sleep(state.settings.deepDelay * 1000 + Math.random() * 1500);
      }
      state.scanning = false;
      notify(state.stopScan
        ? `Deep scan stopped after ${done} papers. They are saved; the next scan continues from here.`
        : `Deep scan finished: ${done} paper${done === 1 ? "" : "s"} read.`);
    } catch (error) {
      state.scanning = false;
      recompute();
      let message = `Deep scan error: ${error.message}`;
      if (error instanceof SPI.CaptchaError) {
        message = "Scholar showed a CAPTCHA, so the scan stopped. Solve it on a Scholar page and resume later; finished papers are saved.";
      } else if (isContextError(error) || !contextAlive()) {
        message = RELOAD_MESSAGE;
      }
      render(message);
    }
  }

  function todoPapers() {
    return state.rawPapers.filter((p) => p.id && (!state.details[p.id] || state.details[p.id].v !== SPI.DETAILS_VERSION));
  }

  function duration(seconds) {
    if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  }

  // A message in the header that clears itself after a few seconds.
  function notify(message) {
    clearTimeout(state.flashTimer);
    render(message);
    state.flashTimer = setTimeout(() => { if (!state.scanning) render(); }, 7000);
  }

  // Recently opened profiles, listed in the toolbar popup.
  async function rememberProfile() {
    const { recentProfiles = [] } = await store.get("recentProfiles");
    const entry = {
      id: userId,
      name: state.profile.name,
      affiliation: state.profile.affiliation || "",
      citations: state.result.metrics.citations,
      h: state.result.metrics.h,
      date: today(),
    };
    await store.set({ recentProfiles: [entry, ...recentProfiles.filter((p) => p.id !== userId)].slice(0, 6) });
  }

  function slug() {
    return (state.profile.name || "scholar").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  }

  function exportJson() {
    return {
      profile: state.profile,
      metrics: state.result.metrics,
      positions: state.result.positions,
      types: state.result.types,
      quartiles: state.result.quartiles,
      papers: state.result.papers.map(({ authorList, ...rest }) => rest),
      generated: new Date().toISOString(),
    };
  }

  function download(name, content, type) {
    const blob = new Blob([content], { type: `${type};charset=utf-8` });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(SPI.toMarkdown(state.result.papers, state.profile.name));
      notify("Publication list copied. Paste it into your CV (your name in bold, grouped by type).");
    } catch (error) {
      render(`Copy failed: ${error.message}`);
    }
  }

  async function start() {
    state.loadError = false;
    await loadSettings();
    render("Loading all publications…");
    try {
      const { profile, papers } = await SPI.loadAllPapers(userId, (n) => render(`Loading publications… ${n}`));
      state.profile = profile;
      state.rawPapers = papers;
      await loadCachedDetails(papers);
      recompute();
      await updateHistory();
      await loadWatch();
      await loadCachedCitedBy(papers);
      render();
      loadTop2();
      rememberProfile();
    } catch (error) {
      state.loadError = true;
      render(error instanceof SPI.CaptchaError ? error.message
        : isContextError(error) || !contextAlive() ? RELOAD_MESSAGE
          : `Could not read the profile (${error.message}). Check your connection and try again.`);
    }
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (!state.profile) return;
    if (changes.aliases || changes.deepDelay || changes.sjrMap || changes.badges) {
      if (changes.badges && changes.badges.newValue === false) document.querySelectorAll(".spi-badges").forEach((b) => b.remove());
      loadSettings().then(() => { recompute(); render(); });
    }
  });

  start();
})();
