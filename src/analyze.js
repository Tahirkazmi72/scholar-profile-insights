// Pure analysis functions: no DOM, no chrome.* APIs, so they can be unit-tested in Node.
(function (root) {
  "use strict";

  const PREPRINT = /\b(arxiv|biorxiv|medrxiv|ssrn|preprints?|research ?square|techrxiv|chemrxiv|osf preprints?|authorea)\b/i;
  const DATASET = /\b(zenodo|figshare|github|dataset|data in brief repository|mendeley data)\b/i;
  const PATENT = /\b(patent|us \d{6,}|ep \d{6,})\b/i;
  const THESIS = /\b(thesis|dissertation|tese|tesis|th[eè]se)\b/i;
  const BOOK = /\b(book|chapter|handbook|encyclopedia|edited volume)\b/i;
  const CONFERENCE = /\b(conference|conf\.|proceedings|proc\.|symposium|workshop|congress|summit|colloquium|meeting|forum|convention|lecture notes)\b/i;
  // "ICCDE 2026", "ITSC'26", "2026 Intelligent Methods ... (IMSA)": acronym with a year,
  // a venue that starts with the year, or an all-caps acronym in brackets.
  const CONF_ACRONYM = /\b[A-Z][A-Za-z]*[A-Z]{2,}\s?['’]?\s?(19|20)\d{2}\b|\b[A-Z]{3,}\s?['’]?\d{2}\b|^(19|20)\d{2}\s+\D|\([A-Z][A-Za-z]*[A-Z]{2,}[A-Za-z]*\)/;
  const JOURNAL = /\b(journal|j\.|transactions|trans\.|letters|lett\.|review|revista|magazine|annals|bulletin|acta|archives?|reports|sensors|plos|nature|sciences?|ci[eê]ncias?|tecnologia|frontiers|heliyon|electronics|sustainability|energies|fibers|materials|materiais|spectrum|research|studies)\b/i;
  const VOLUME_ISSUE = /\b\d+\s*\(\s*[\w-]+\s*\)|\bvol\.?\s*\d+|\b\d+\s*,\s*\d+\s*-\s*\d+/i;

  // Scholar's own field name on the article page ("Journal", "Conference", "Book", "Source"...)
  // is the most reliable type signal, so it wins over guessing from the venue text.
  function classifyVenue(venue, fieldName) {
    const field = (fieldName || "").toLowerCase();
    if (field === "journal") return "journal";
    if (field === "conference") return "conference";
    if (field === "book") return "book";
    if (field === "patent office" || field === "inventors") return "patent";
    if (field === "institution") return "thesis";

    const text = String(venue || "").trim();
    if (!text) return "unknown";
    if (PREPRINT.test(text)) return "preprint";
    if (PATENT.test(text)) return "patent";
    if (DATASET.test(text)) return "dataset";
    if (THESIS.test(text)) return "thesis";
    if (CONFERENCE.test(text) || CONF_ACRONYM.test(text)) return "conference";
    if (BOOK.test(text)) return "book";
    if (JOURNAL.test(text) || VOLUME_ISSUE.test(text)) return "journal";
    return "unknown";
  }

  function stripDiacritics(value) {
    return String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function normalizeName(value) {
    return stripDiacritics(value).toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ").trim();
  }

  function splitAuthors(text) {
    return String(text || "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
  }

  // Build a matcher for the profile owner. Scholar writes authors as "STA Shah",
  // "ST Ali Shah" or "S Tahir Ali Shah": surname last, given names often as initials.
  function buildNameMatcher(profileName, aliases) {
    const tokens = normalizeName(profileName).split(" ").filter(Boolean);
    const surname = tokens[tokens.length - 1] || "";
    const givenInitials = new Set(tokens.slice(0, -1).slice(0, 2).map((token) => token[0]));
    const aliasSet = new Set((aliases || []).map(normalizeName).filter(Boolean));

    return function isOwner(author) {
      const name = normalizeName(author);
      if (!name || name === "...") return false;
      if (aliasSet.has(name)) return true;
      const parts = name.split(" ");
      if (parts.length < 2 || parts[parts.length - 1] !== surname) return false;
      if (!givenInitials.size) return true;
      return givenInitials.has(parts[0][0]);
    };
  }

  // Position of the profile owner in an author list.
  // Returns { position: "solo"|"first"|"second"|"last"|"middle"|"unknown"|"absent", index, count, truncated }.
  function authorPosition(authors, isOwner) {
    const truncated = authors.length > 0 && authors[authors.length - 1].replace(/\s/g, "") === "...";
    const list = truncated ? authors.slice(0, -1) : authors;
    const index = list.findIndex(isOwner);
    const count = list.length;

    if (index === -1) {
      return { position: truncated ? "unknown" : "absent", index: -1, count, truncated };
    }
    if (count === 1 && !truncated) return { position: "solo", index, count, truncated };
    if (index === 0) return { position: "first", index, count, truncated };
    if (index === count - 1 && !truncated) return { position: "last", index, count, truncated };
    if (index === 1) return { position: "second", index, count, truncated };
    return { position: "middle", index, count, truncated };
  }

  function hIndex(values) {
    const sorted = [...values].sort((a, b) => b - a);
    let h = 0;
    while (h < sorted.length && sorted[h] >= h + 1) h += 1;
    return h;
  }

  function gIndex(values) {
    const sorted = [...values].sort((a, b) => b - a);
    let sum = 0;
    let g = 0;
    sorted.forEach((value, i) => {
      sum += value;
      if (sum >= (i + 1) * (i + 1)) g = i + 1;
    });
    return g;
  }

  function eIndex(values, h) {
    const sorted = [...values].sort((a, b) => b - a);
    const core = sorted.slice(0, h).reduce((sum, value) => sum + value, 0);
    return Math.sqrt(Math.max(0, core - h * h));
  }

  function normalizeTitle(title) {
    return stripDiacritics(title).toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function titleSimilarity(a, b) {
    const ta = new Set(normalizeTitle(a).split(" ").filter((w) => w.length > 2));
    const tb = new Set(normalizeTitle(b).split(" ").filter((w) => w.length > 2));
    if (!ta.size || !tb.size) return 0;
    let shared = 0;
    ta.forEach((word) => { if (tb.has(word)) shared += 1; });
    return shared / Math.min(ta.size, tb.size);
  }

  function findDuplicates(papers, threshold) {
    const limit = threshold || 0.85;
    const pairs = [];
    for (let i = 0; i < papers.length; i += 1) {
      for (let j = i + 1; j < papers.length; j += 1) {
        const score = titleSimilarity(papers[i].title, papers[j].title);
        if (score >= limit) pairs.push({ a: papers[i], b: papers[j], score });
      }
    }
    return pairs;
  }

  // Strip volume/issue/pages/year from a Scholar venue line to get a journal name for lookups.
  function venueName(venue) {
    return String(venue || "")
      .replace(/,\s*(19|20)\d{2}\s*$/, "")
      .replace(/\s+\d+\s*\(.*$/, "")
      .replace(/\s+\d+[\s,].*$/, "")
      .replace(/[,.;:\s]+$/, "")
      .trim();
  }

  function venueKey(venue) {
    return normalizeTitle(venueName(venue)).replace(/\bthe\b/g, "").replace(/\s+/g, " ").trim();
  }

  function countBy(items, keyFn) {
    const counts = {};
    items.forEach((item) => {
      const key = keyFn(item);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }

  function analyze(profile, papers, options) {
    const opts = options || {};
    const isOwner = buildNameMatcher(profile.name, opts.aliases);
    const currentYear = opts.currentYear || new Date().getFullYear();
    const quartileOf = opts.quartileOf || (() => "");

    const enriched = papers.map((paper) => {
      const authors = splitAuthors(paper.fullAuthors || paper.authors);
      const pos = authorPosition(authors, isOwner);
      const type = classifyVenue(paper.venue, paper.venueField);
      const nAuthors = pos.truncated ? null : pos.count;
      return {
        ...paper,
        authorList: authors,
        position: pos.position,
        positionIndex: pos.index,
        nAuthors,
        type,
        quartile: type === "journal" ? quartileOf(paper.venueName || venueName(paper.venue)) : "",
        fractional: nAuthors ? paper.citations / nAuthors : null,
      };
    });

    const cites = enriched.map((p) => p.citations || 0);
    const h = hIndex(cites);
    const years = enriched.map((p) => p.year).filter(Boolean);
    const firstYear = years.length ? Math.min(...years) : currentYear;
    const academicAge = Math.max(1, currentYear - firstYear + 1);
    const total = cites.reduce((a, b) => a + b, 0);

    const known = enriched.filter((p) => p.nAuthors);
    const hNormValues = known.map((p) => p.citations / p.nAuthors);

    const coauthors = {};
    enriched.forEach((paper) => {
      paper.authorList.forEach((author) => {
        if (author.replace(/\s/g, "") === "..." || isOwner(author)) return;
        coauthors[author] = (coauthors[author] || 0) + 1;
      });
    });

    const perYear = countBy(enriched.filter((p) => p.year), (p) => p.year);
    const chart = profile.citationsPerYear || {};
    const chartYears = Object.keys(chart).map(Number).sort();
    const lastFull = chartYears.filter((y) => y < currentYear).pop();
    const growth = lastFull && chart[lastFull - 1]
      ? (chart[lastFull] - chart[lastFull - 1]) / chart[lastFull - 1]
      : null;

    const leadership = enriched.filter((p) => ["solo", "first", "last"].includes(p.position)).length;
    const recent5 = enriched.filter((p) => p.year && p.year > currentYear - 5);

    return {
      papers: enriched,
      metrics: {
        papers: enriched.length,
        citations: total,
        h,
        g: gIndex(cites),
        i10: cites.filter((c) => c >= 10).length,
        e: eIndex(cites, h),
        m: h / academicAge,
        hNorm: hIndex(hNormValues),
        fractionalCitations: known.reduce((sum, p) => sum + p.fractional, 0),
        avgCitations: enriched.length ? total / enriched.length : 0,
        uncited: cites.filter((c) => c === 0).length,
        firstYear,
        academicAge,
        papersLast5: recent5.length,
        citationsGrowth: growth,
        leadershipShare: enriched.length ? leadership / enriched.length : 0,
        avgAuthors: known.length ? known.reduce((s, p) => s + p.nAuthors, 0) / known.length : null,
      },
      positions: countBy(enriched, (p) => p.position),
      types: countBy(enriched, (p) => p.type),
      quartiles: countBy(enriched.filter((p) => p.type === "journal"), (p) => p.quartile || "n/a"),
      papersPerYear: perYear,
      citationsPerYear: chart,
      coauthors: Object.entries(coauthors).sort((a, b) => b[1] - a[1]),
      duplicates: findDuplicates(enriched),
      notOwner: enriched.filter((p) => p.position === "absent"),
      missingYear: enriched.filter((p) => !p.year),
      missingVenue: enriched.filter((p) => !String(p.venue || "").trim()),
    };
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function toCsv(papers) {
    const header = ["Title", "Authors", "My position", "Authors (n)", "Venue", "Type", "Quartile", "Year", "Citations", "Open access", "Scholar link"];
    const rows = papers.map((p) => [
      p.title, (p.fullAuthors || p.authors), p.position, p.nAuthors ?? "", p.venue, p.type,
      p.quartile, p.year ?? "", p.citations, p.pdf ? "yes" : (p.deepScanned ? "no" : ""), p.link,
    ]);
    return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  }

  function toMarkdown(papers, profileName) {
    const groups = {};
    papers.forEach((p) => { (groups[p.type] = groups[p.type] || []).push(p); });
    const order = ["journal", "conference", "book", "preprint", "thesis", "patent", "dataset", "unknown"];
    const bold = (authors) => splitAuthors(authors).map((a) => (a === profileName ? `**${a}**` : a)).join(", ");
    return order.filter((t) => groups[t]).map((type) => {
      const items = groups[type]
        .sort((a, b) => (b.year || 0) - (a.year || 0))
        .map((p, i) => {
          const authors = p.positionIndex >= 0
            ? p.authorList.map((a, idx) => (idx === p.positionIndex ? `**${a}**` : a)).join(", ")
            : bold(p.fullAuthors || p.authors);
          return `${i + 1}. ${authors}. *${p.title}*. ${p.venue || ""}${p.year ? ` (${p.year})` : ""}.`;
        });
      return `### ${type[0].toUpperCase()}${type.slice(1)} (${items.length})\n\n${items.join("\n")}`;
    }).join("\n\n");
  }

  // Self-citations: a citing work is a self-citation when the profile's Scholar ID is linked in its
  // author line, or one of its listed authors matches the profile name. Shortened author lists ("…")
  // can hide the name, so the count is a lower bound.
  function selfCitations(papers, citedBy, isMe, userId) {
    let checked = 0, self = 0, truncated = 0;
    const perPaper = papers.map((p) => {
      const items = citedBy[p.id] || null;
      if (!items) return { paper: p, scanned: false, self: 0, checked: 0, independent: p.citations };
      const marks = items.map((c) => (userId && c.users.includes(userId)) || c.authors.some((a) => isMe(a)));
      const s = marks.filter(Boolean).length;
      checked += items.length; self += s; truncated += items.filter((c, i) => !marks[i] && c.truncated).length;
      return { paper: p, scanned: true, self: s, checked: items.length, independent: Math.max(0, p.citations - s) };
    });
    const citing = [];
    papers.forEach((p) => (citedBy[p.id] || []).forEach((c) => {
      citing.push({ ...c, cites: p, self: (userId && c.users.includes(userId)) || c.authors.some((a) => isMe(a)) });
    }));
    return {
      checked, self, truncated,
      share: checked ? self / checked : 0,
      scannedPapers: perPaper.filter((x) => x.scanned).length,
      hWithout: hIndex(perPaper.map((x) => x.independent)),
      perPaper: perPaper.filter((x) => x.scanned && x.self).sort((a, b) => b.self - a.self),
      citing: citing.sort((a, b) => (b.year || 0) - (a.year || 0)),
    };
  }

  // CV publication list as an HTML document that Microsoft Word, LibreOffice and Google Docs open directly
  // (saved as .doc). IEEE-like style, grouped by type, newest first, the profile owner in bold.
  const GROUP_TITLES = { journal: "Journal articles", conference: "Conference papers", book: "Books and chapters", preprint: "Preprints",
    thesis: "Theses", patent: "Patents", dataset: "Datasets and software", unknown: "Other publications" };
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function toWordHtml(papers, profile, metrics, dateText) {
    const name = (profile && profile.name) || "";
    const groups = {};
    papers.forEach((p) => { (groups[p.type || "unknown"] = groups[p.type || "unknown"] || []).push(p); });
    const order = ["journal", "conference", "book", "preprint", "thesis", "patent", "dataset", "unknown"];
    let n = 0;
    const sections = order.filter((t) => groups[t]).map((type) => {
      const items = groups[type].slice().sort((a, b) => (b.year || 0) - (a.year || 0) || b.citations - a.citations).map((p) => {
        n += 1;
        const list = p.authorList && p.authorList.length ? p.authorList : splitAuthors(p.fullAuthors || p.authors);
        const authors = list.map((a, idx) => {
          const mine = p.positionIndex >= 0 ? idx === p.positionIndex : a === name;
          return mine ? `<b>${escapeHtml(a)}</b>` : escapeHtml(a);
        }).join(", ");
        const extras = [p.quartile ? `${escapeHtml(p.quartile)}` : "", p.citations ? `cited by ${p.citations}` : ""].filter(Boolean).join(", ");
        return `<p class="ref">[${n}] ${authors}, &ldquo;${escapeHtml(p.title)},&rdquo; <i>${escapeHtml(p.venue || "")}</i>${p.year ? `, ${p.year}` : ""}.${extras ? ` <span class="x">(${extras})</span>` : ""}</p>`;
      });
      return `<h2>${GROUP_TITLES[type]} (${items.length})</h2>
${items.join("\n")}`;
    });
    const m = metrics || {};
    const summary = [`${papers.length} publications`, m.citations != null ? `${m.citations} citations` : "", m.h != null ? `h-index ${m.h}` : "", m.i10 != null ? `i10-index ${m.i10}` : ""].filter(Boolean).join(" · ");
    return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${escapeHtml(name)} – Publications</title>
<style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt}h1{font-size:18pt;margin:0}h2{font-size:13pt;color:#1a56db;border-bottom:1px solid #ccc;margin-top:16pt}.sub{color:#555;margin:2pt 0 10pt}.ref{margin:0 0 6pt 24pt;text-indent:-24pt}.x{color:#666}</style></head>
<body><h1>${escapeHtml(name)}</h1>
<p class="sub">${escapeHtml((profile && profile.affiliation) || "")}<br>${escapeHtml(summary)} (Google Scholar${dateText ? `, ${escapeHtml(dateText)}` : ""})</p>
${sections.join("\n")}
</body></html>`;
  }

  // SCImago CSV: semicolon separated, header includes "Title" and "SJR Best Quartile".
  function parseSjrCsv(text) {
    const lines = String(text || "").split(/\r?\n/).filter(Boolean);
    if (!lines.length) return {};
    const split = (line) => {
      const out = [];
      let cur = "";
      let quoted = false;
      for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (ch === ";" && !quoted) { out.push(cur); cur = ""; }
        else cur += ch;
      }
      out.push(cur);
      return out.map((v) => v.trim());
    };
    const header = split(lines[0]).map((h) => h.toLowerCase());
    const titleCol = header.indexOf("title");
    const qCol = header.findIndex((h) => h.includes("best quartile"));
    const issnCol = header.indexOf("issn");
    if (titleCol === -1 || qCol === -1) throw new Error("Not a SCImago CSV: missing Title or SJR Best Quartile column.");
    const map = {};
    lines.slice(1).forEach((line) => {
      const cols = split(line);
      const q = cols[qCol];
      if (!/^Q[1-4]$/.test(q)) return;
      map[venueKey(cols[titleCol])] = q;
      if (issnCol !== -1) {
        cols[issnCol].split(",").map((s) => s.trim()).filter(Boolean).forEach((issn) => { map[`issn:${issn}`] = q; });
      }
    });
    return map;
  }

  // ---------- citation tracker ----------
  function makeSnapshot(result, date) {
    const papers = {};
    result.papers.forEach((p) => { if (p.id) papers[p.id] = p.citations || 0; });
    return { date, citations: result.metrics.citations, h: result.metrics.h, i10: result.metrics.i10, count: result.papers.length, papers };
  }

  // What changed between an older snapshot and the current analysis result.
  function compareSnapshots(prev, result) {
    if (!prev) return null;
    const byId = {};
    result.papers.forEach((p) => { if (p.id) byId[p.id] = p; });
    const gained = [];
    const added = [];
    Object.values(byId).forEach((p) => {
      if (!(p.id in prev.papers)) added.push(p);
      else if ((p.citations || 0) > prev.papers[p.id]) gained.push({ paper: p, delta: p.citations - prev.papers[p.id] });
    });
    const removed = Object.keys(prev.papers).filter((id) => !(id in byId)).length;
    gained.sort((a, b) => b.delta - a.delta);
    return {
      since: prev.date,
      citations: result.metrics.citations - prev.citations,
      h: result.metrics.h - prev.h,
      i10: result.metrics.i10 - prev.i10,
      gained,
      added,
      removed,
    };
  }

  // Keep one snapshot per day, newest last, at most `limit`.
  function upsertSnapshot(history, snapshot, limit) {
    const list = (history || []).filter((s) => s.date !== snapshot.date);
    list.push(snapshot);
    list.sort((a, b) => (a.date < b.date ? -1 : 1));
    return list.slice(-(limit || 180));
  }

  // ---------- rising papers ----------
  // Uses per-year citations from Deep scan. "Recent" = this year + last year.
  function risingPapers(papers, currentYear, limit) {
    return papers
      .filter((p) => p.citesByYear && Object.keys(p.citesByYear).length)
      .map((p) => {
        const recent = (p.citesByYear[currentYear] || 0) + (p.citesByYear[currentYear - 1] || 0);
        return { paper: p, recent, share: p.citations ? recent / p.citations : 0 };
      })
      .filter((r) => r.recent > 0)
      .sort((a, b) => b.recent - a.recent || b.share - a.share)
      .slice(0, limit || 5);
  }

  // ---------- Top 2% (Stanford/Elsevier) matching ----------
  const INST_STOP = new Set(["university", "universidade", "universidad", "universite", "universitat", "of", "the", "de", "da", "do", "and", "institute", "college", "school", "national", "state"]);

  function instWords(value) {
    return normalizeName(value).split(" ").filter((w) => w.length > 2 && !INST_STOP.has(w));
  }

  // Scopus writes "Surname, Given Names". A record matches when its surname is in the
  // profile name and every given name (or initial) agrees with the profile's given names.
  function matchTop2(index, profileName, affiliation) {
    const tokens = normalizeName(profileName).split(" ").filter(Boolean);
    if (tokens.length < 2 || !index || !index.people) return [];
    const surname = tokens[tokens.length - 1];
    const given = tokens.slice(0, -1);
    const keys = new Set(given.slice(0, 3).map((g) => `${surname}|${g[0]}`));
    const aff = new Set(instWords(affiliation));
    const out = [];
    keys.forEach((key) => {
      (index.people[key] || []).forEach((rec) => {
        const [sur, giv] = String(rec[0]).split(",");
        const surTokens = normalizeName(sur).split(" ").filter(Boolean);
        const givTokens = normalizeName(giv).split(" ").filter(Boolean);
        if (!surTokens.every((t) => tokens.includes(t))) return;
        if (!givTokens.length) return;
        const givenOk = givTokens.every((t) => (t.length === 1 ? given.some((g) => g[0] === t) : tokens.includes(t)));
        // "Wang, Lin" must not match "Zhong Lin Wang": at least two given names (or all
        // of the profile's, if it has fewer) have to agree.
        if (!givenOk || givTokens.length < Math.min(given.length, 2)) return;
        const institution = index.inst[rec[1]] || "";
        const words = instWords(institution);
        const instMatch = words.length > 0 && words.filter((w) => aff.has(w)).length / words.length >= 0.5;
        const hasFullGiven = givTokens.some((t) => t.length > 1);
        if (!hasFullGiven && !instMatch) return; // initials only: too weak without the institution
        const list = (base) => (rec[base] == null ? null : {
          rank: rec[base], subfield: index.subfields[rec[base + 1]] || "", subRank: rec[base + 2], subCount: rec[base + 3],
        });
        out.push({
          name: rec[0], institution, country: rec[2], field: index.fields[rec[11]] || "",
          career: list(3), single: list(7), h: rec[12], selfPct: rec[13], instMatch,
        });
      });
    });
    const seen = new Set();
    return out
      .filter((m) => { const k = `${m.name}|${m.institution}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => Number(b.instMatch) - Number(a.instMatch)
        || ((a.career && a.career.rank) || 1e9) - ((b.career && b.career.rank) || 1e9));
  }

  // Next steps for the citation metrics: which papers move the h-index and i10-index,
  // and how far the next round citation milestone is. Uses only the counts on the profile.
  const MILESTONES = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
  function goals(papers) {
    const sorted = papers.filter((p) => Number.isFinite(p.citations)).slice().sort((a, b) => b.citations - a.citations);
    const total = sorted.reduce((sum, p) => sum + p.citations, 0);
    const h = hIndex(sorted.map((p) => p.citations));
    const target = h + 1;
    const core = sorted.slice(0, target);
    const hNeeds = core.length < target ? null
      : core.filter((p) => p.citations < target).map((p) => ({ paper: p, need: target - p.citations }));
    const i10Near = sorted.filter((p) => p.citations < 10 && p.citations >= 5).slice(0, 5).map((p) => ({ paper: p, need: 10 - p.citations }));
    const next = MILESTONES.find((m) => m > total) || null;
    return {
      h, nextH: target,
      hNeeds,                                   // null: not enough papers yet
      hNeedTotal: hNeeds ? hNeeds.reduce((s, x) => s + x.need, 0) : null,
      papersMissing: core.length < target ? target - core.length : 0,
      i10: sorted.filter((p) => p.citations >= 10).length,
      i10Near,
      citations: total,
      milestone: next, milestoneNeed: next ? next - total : null,
      milestoneShare: next ? total / next : 1,
    };
  }

  const api = {
    matchTop2, goals,
    makeSnapshot, compareSnapshots, upsertSnapshot, risingPapers,
    classifyVenue, buildNameMatcher, authorPosition, splitAuthors, hIndex, gIndex, eIndex,
    titleSimilarity, findDuplicates, venueName, venueKey, analyze, toCsv, toMarkdown, toWordHtml, escapeHtml, selfCitations, parseSjrCsv, normalizeTitle,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SPI = Object.assign(root.SPI || {}, api);
})(typeof globalThis !== "undefined" ? globalThis : this);
