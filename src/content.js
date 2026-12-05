// Injects the insights panel into a Google Scholar profile page.
(function () {
  "use strict";

  const SPI = globalThis.SPI;
  const userId = SPI.profileUserId();
  if (!userId || !document.getElementById("gsc_art")) return;

  const DEVELOPER_URL = "https://pt.linkedin.com/in/syed-tahir-ali-shah-a1582897";

  const TABS = [["overview", "Overview"], ["trends", "Trends"], ["people", "People & Top 2%"], ["health", "Health"], ["indices", "More indices"]];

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

  const fmt = (value, digits) => (value === null || value === undefined || Number.isNaN(value)
    ? "–" : Number(value).toFixed(digits ?? 0));

  // ---------- rendering ----------
  function renderHeader(statusText) {
    const header = el("header", "head");
    const titleBox = el("div", "title");
    titleBox.append(el("strong", null, "Profile insights"), el("span", "muted", statusText || ""));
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
        button("Copy CV list", copyMarkdown, "menu-item"),
      );
      exportMenu.append(summary, items);
      items.addEventListener("click", () => { exportMenu.open = false; });
      const share = button("Share card", shareCard);
      share.title = "Download a 1200×630 image of your key numbers, ready to post on LinkedIn";
      actions.append(share, exportMenu);
    } else if (state.loadError) {
      actions.append(button("Try again", start, "btn primary"));
    }
    actions.append(
      button("Settings", () => chrome.runtime.sendMessage({ type: "open-options" })),
      button(state.collapsed ? "Show" : "Hide", toggleCollapsed, "btn ghost"),
    );
    header.append(titleBox, actions);
    return header;
  }

  function tile(label, value, hint) {
    const t = el("div", "tile");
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
    box.append(el("h3", null, title));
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
    box.append(el("h3", null, title));
    const years = Object.keys(data).map(Number).sort((a, b) => a - b);
    if (!years.length) {
      box.append(el("p", "muted", "No data."));
      return box;
    }
    const span = [];
    for (let y = years[0]; y <= years[years.length - 1]; y += 1) span.push(y);
    const max = Math.max(...span.map((y) => data[y] || 0), 1);
    const chart = el("div", "chart");
    span.forEach((year) => {
      const value = data[year] || 0;
      const col = el("div", "col");
      col.title = `${year}: ${value} ${unit}`;
      const bar = el("div", "col-bar");
      bar.style.height = `${(value / max) * 100}%`;
      col.append(el("div", "col-value", value || ""), bar, el("div", "col-year", `'${String(year).slice(2)}`));
      chart.append(col);
    });
    box.append(chart);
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
    box.append(el("h3", null, "Profile health"));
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
    box.append(el("h3", null, "Top collaborators"));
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
      tile("Papers", m.papers, "Publications on this Scholar profile"),
      tile("Citations", newCites ? `${m.citations} (+${newCites})` : m.citations,
        `Total citations counted by Google Scholar${newCites ? ` (+${newCites} since ${state.changes.since})` : ""}`),
      tile("h-index", m.h, `${m.h} papers have at least ${m.h} citations each`),
      tile("i10-index", m.i10, "Papers with at least 10 citations"),
      tile("Lead role", `${Math.round(m.leadershipShare * 100)}%`, "Share of papers as solo, first or last author"),
      tile("Growth", growth, "Citations in the last full year vs. the year before"),
    );
    if (state.top2) key.append(top2Tile());
    panel.append(explained(key));

    if (!state.tipDismissed) {
      const tip = el("div", "tip");
      tip.append(
        el("span", null, "Quick tour: click any bar or red health item to list those papers · search box finds any paper · Deep scan reads full author lists, citations per year and free PDFs · Export ▾ gives an Excel file and a CV-ready list."),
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
      } else if (state.tab === "trends") {
        grid.append(
          trackerCard(),
          risingCard(r),
          yearChart("Citations per year", r.citationsPerYear, "citations"),
          yearChart("Papers per year", r.papersPerYear, "papers"),
        );
      } else if (state.tab === "people") {
        grid.append(coauthorCard(r), top2Card());
      } else if (state.tab === "health") {
        grid.append(healthCard(r));
      } else if (state.tab === "indices") {
        const all = el("div", "tiles wide");
        all.append(
          tile("g-index", m.g, "Largest g where the top g papers have at least g² citations together"),
          tile("m-quotient", fmt(m.m, 2), `h-index ÷ academic age (${m.academicAge} years since ${m.firstYear})`),
          tile("hI-norm", m.hNorm, "h-index after dividing each paper's citations by its number of authors (papers with a full author list only)"),
          tile("e-index", fmt(m.e, 1), "Excess citations in the h-core beyond h²"),
          tile("Cites / paper", fmt(m.avgCitations, 1)),
          tile("Uncited", `${m.uncited}`),
          tile("Avg. authors", fmt(m.avgAuthors, 1), "Over papers whose author list is complete"),
          tile("Fractional cites", fmt(m.fractionalCitations, 1), "Each paper's citations divided by its number of authors, summed"),
          tile("Papers (5 yrs)", m.papersLast5),
          tile("Academic age", `${m.academicAge} yrs`, `Since the first paper in ${m.firstYear}`),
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
    if (t.error) return tile("Top 2%", "–", t.error);
    const best = t.matches[0];
    if (!best) return tile("Top 2%", "Not listed", `No name match in the ${t.year} Stanford/Elsevier list`);
    return tile("Top 2%", best.instMatch ? "Listed ✓" : "Possible", `${best.name}, ${best.institution}${best.instMatch ? "" : " (institution not confirmed)"}`);
  }

  function top2Card() {
    const box = el("div", "card");
    box.append(el("h3", null, "World's top 2% scientists (Stanford/Elsevier)"));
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
    box.append(el("h3", null, "Since your last visit"));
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
    box.append(el("h3", null, "Rising papers"));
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

  async function shareCard() {
    const canvas = SPI.drawShareCard({ profile: state.profile, result: state.result, developer: "Syed Tahir Ali Shah" });
    canvas.toBlob((blob) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${slug()}-scholar-card.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
    notify("Share card saved to Downloads as a PNG (1200×630, the size LinkedIn uses).");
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
