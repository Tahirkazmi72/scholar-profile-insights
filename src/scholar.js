// Reading Google Scholar pages. Pages are fetched fresh (not read from the live DOM),
// so other extensions that decorate the page cannot confuse the parser.
(function (root) {
  "use strict";

  const PAGE_SIZE = 100;
  // Bump when loadArticleDetails reads new fields, so Deep scan refreshes old cache entries.
  const DETAILS_VERSION = 2;

  class CaptchaError extends Error {
    constructor() {
      super("Google Scholar asked for a CAPTCHA. Solve it in the page, then try again later.");
      this.name = "CaptchaError";
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function looksBlocked(html) {
    return /gs_captcha_f|id="captcha|unusual traffic|recaptcha/i.test(html);
  }

  async function fetchDoc(url) {
    const response = await fetch(url, { credentials: "include" });
    const html = await response.text();
    if (response.status === 429 || looksBlocked(html)) throw new CaptchaError();
    if (!response.ok) throw new Error(`Scholar returned HTTP ${response.status}`);
    return new DOMParser().parseFromString(html, "text/html");
  }

  function profileUserId(loc) {
    return new URLSearchParams((loc || location).search).get("user");
  }

  function text(el) {
    return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
  }

  function parseProfile(doc) {
    const stats = [...doc.querySelectorAll("#gsc_rsb_st tbody tr")].map((row) =>
      [...row.querySelectorAll("td.gsc_rsb_std")].map((td) => Number(text(td)) || 0));
    const years = [...doc.querySelectorAll(".gsc_g_t")].map((el) => Number(text(el)));
    const lastYear = years.length ? Math.max(...years) : null;
    const citationsPerYear = {};
    years.forEach((year) => { citationsPerYear[year] = 0; });
    // Bars carry z-index 1 for the latest year, 2 for the year before, and so on;
    // years without citations have no bar.
    doc.querySelectorAll(".gsc_g_a").forEach((bar) => {
      const z = Number(bar.style.zIndex);
      if (lastYear && z) citationsPerYear[lastYear - z + 1] = Number(text(bar)) || 0;
    });

    return {
      name: text(doc.querySelector("#gsc_prf_in")),
      affiliation: text(doc.querySelector(".gsc_prf_il")),
      photo: (() => {
        const img = doc.querySelector("#gsc_prf_pup-img");
        const src = img && img.getAttribute("src");
        return src && !/avatar_scholar/.test(src) ? new URL(src, location.href).href : "";
      })(),
      interests: [...doc.querySelectorAll("#gsc_prf_int a")].map((a) => text(a)).filter(Boolean),
      interestLinks: [...doc.querySelectorAll("#gsc_prf_int a")]
        .map((a) => ({ name: text(a), href: a.getAttribute("href") || "" }))
        .filter((x) => x.name.length > 1 && /mauthors=label:/.test(x.href)),
      scholarStats: {
        citations: stats[0] || [], h: stats[1] || [], i10: stats[2] || [],
      },
      citationsPerYear,
    };
  }

  function parseRows(doc) {
    return [...doc.querySelectorAll("tr.gsc_a_tr")].map((row) => {
      const link = row.querySelector("a.gsc_a_at");
      const grays = row.querySelectorAll(".gsc_a_t .gs_gray");
      const venueEl = grays[1] ? grays[1].cloneNode(true) : null;
      if (venueEl) venueEl.querySelectorAll(".gs_oph").forEach((el) => el.remove());
      const href = link ? link.getAttribute("href") || link.getAttribute("data-href") || "" : "";
      const id = new URLSearchParams(href.split("?")[1] || "").get("citation_for_view") || "";
      return {
        id,
        title: text(link),
        link: href ? new URL(href, location.origin).href : "",
        authors: text(grays[0]),
        venue: text(venueEl),
        year: Number(text(row.querySelector(".gsc_a_y span"))) || null,
        citations: Number(text(row.querySelector(".gsc_a_c a"))) || 0,
        citedBy: (() => {
          const a = row.querySelector(".gsc_a_c a");
          const h = a && a.getAttribute("href");
          return h && /[?&]cites=/.test(h) ? new URL(h, location.origin).href : "";
        })(),
      };
    }).filter((paper) => paper.title);
  }

  async function loadAllPapers(userId, onProgress) {
    const papers = [];
    let profile = null;
    for (let start = 0; start < 5000; start += PAGE_SIZE) {
      const url = `/citations?user=${encodeURIComponent(userId)}&hl=en&cstart=${start}&pagesize=${PAGE_SIZE}`;
      const doc = await fetchDoc(url);
      if (!profile) profile = parseProfile(doc);
      const rows = parseRows(doc);
      papers.push(...rows);
      if (onProgress) onProgress(papers.length);
      if (rows.length < PAGE_SIZE) break;
      await sleep(1500 + Math.random() * 1000);
    }
    return { profile, papers };
  }

  // Article page: full author list, exact venue field name, PDF link.
  async function loadArticleDetails(paper) {
    const doc = await fetchDoc(paper.link);
    const fields = {};
    doc.querySelectorAll("#gsc_oci_table .gs_scl").forEach((row) => {
      const name = text(row.querySelector(".gsc_oci_field"));
      if (name) fields[name] = text(row.querySelector(".gsc_oci_value"));
    });
    const venueField = ["Journal", "Conference", "Book", "Source", "Institution", "Patent office"]
      .find((name) => fields[name]);
    const pdfLink = doc.querySelector("#gsc_oci_title_gg a");
    // Per-year citation bars: z-index 1 is the latest year, as on the profile chart.
    const years = [...doc.querySelectorAll(".gsc_oci_g_t")].map((el) => Number(text(el)));
    const lastYear = years.length ? Math.max(...years) : null;
    const citesByYear = {};
    doc.querySelectorAll(".gsc_oci_g_a").forEach((bar) => {
      const z = Number(bar.style.zIndex);
      if (lastYear && z) citesByYear[lastYear - z + 1] = Number(text(bar)) || 0;
    });
    return {
      v: DETAILS_VERSION,
      citesByYear,
      fullAuthors: fields.Authors || fields.Inventors || "",
      venueField: venueField || "",
      venueName: venueField ? fields[venueField] : "",
      publisher: fields.Publisher || "",
      date: fields["Publication date"] || "",
      pdf: pdfLink ? pdfLink.href : "",
      pdfLabel: text(pdfLink),
      deepScanned: true,
    };
  }

  // "Cited by" result page: 10 citing works per page.
  function parseCitedBy(doc, base) {
    return [...doc.querySelectorAll(".gs_r.gs_or")].map((r) => {
      const titleEl = r.querySelector(".gs_rt");
      const link = titleEl && titleEl.querySelector("a");
      const titleCopy = titleEl ? titleEl.cloneNode(true) : null;
      if (titleCopy) titleCopy.querySelectorAll(".gs_ctc, .gs_ctu").forEach((el) => el.remove());
      const meta = r.querySelector(".gs_a");
      const metaText = text(meta);
      const authorsText = metaText.split(" - ")[0] || "";
      const years = (metaText.match(/(?:^|[^0-9])(?:19|20)[0-9]{2}(?![0-9])/g) || []).map((y) => y.replace(/[^0-9]/g, ""));
      return {
        title: text(titleCopy),
        link: link ? new URL(link.getAttribute("href"), base).href : "",
        authors: authorsText.replace(/…$/, "").split(/,\s*/).map((a) => a.trim()).filter(Boolean),
        truncated: /…/.test(authorsText),
        users: meta ? [...meta.querySelectorAll("a[href*='user=']")].map((a) => new URL(a.getAttribute("href"), base).searchParams.get("user")) : [],
        year: years.length ? Number(years[years.length - 1]) : null,
        source: (metaText.split(" - ")[1] || "").trim(),
      };
    }).filter((x) => x.title);
  }

  async function loadCitedBy(paper, maxPages, delayMs, onPage) {
    if (!paper.citedBy) return [];
    const out = [];
    const pages = Math.min(Math.ceil(paper.citations / 10), maxPages);
    for (let i = 0; i < pages; i += 1) {
      const url = new URL(paper.citedBy);
      if (i) url.searchParams.set("start", String(i * 10));
      const items = parseCitedBy(await fetchDoc(url.pathname + url.search), url.href);
      out.push(...items);
      if (onPage) onPage(i + 1, pages);
      if (items.length < 10) break;
      if (i + 1 < pages) await sleep(delayMs + Math.random() * 1500);
    }
    return out;
  }

  // Scholar's page for a research interest lists the profiles with that label,
  // most cited first, 10 per page. One request per interest.
  function parseAuthorSearch(doc, base) {
    return [...doc.querySelectorAll(".gsc_1usr")].map((u, i) => {
      const link = u.querySelector(".gs_ai_name a");
      const img = u.querySelector(".gs_ai_pho img");
      const href = link ? new URL(link.getAttribute("href"), base).href : "";
      return {
        rank: i + 1,
        name: text(link),
        href,
        user: href ? new URL(href).searchParams.get("user") : "",
        affiliation: text(u.querySelector(".gs_ai_aff")),
        email: text(u.querySelector(".gs_ai_eml")),
        citations: Number((text(u.querySelector(".gs_ai_cby")).match(/\d[\d,.]*/) || ["0"])[0].replace(/[,.]/g, "")) || 0,
        photo: img ? new URL(img.getAttribute("src") || "", base).href : "",
        interests: [...u.querySelectorAll(".gs_ai_int a")].map((a) => text(a)),
      };
    });
  }

  async function loadAreaTop(href) {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin) throw new Error("Not a Scholar link");
    return parseAuthorSearch(await fetchDoc(url.href), url.href);
  }

  root.SPI = Object.assign(root.SPI || {}, {
    parseAuthorSearch, loadAreaTop, parseCitedBy, loadCitedBy,
    CaptchaError, sleep, profileUserId, loadAllPapers, loadArticleDetails, DETAILS_VERSION,
  });
})(globalThis);
