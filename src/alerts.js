// Citation alerts: read a Scholar profile page as plain HTML (the service worker has no DOMParser)
// and compare it with the last check. Shared by the service worker and the tests.
(function (root) {
  "use strict";

  const decode = (s) => String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ").trim();

  function parseProfileHtml(html) {
    const text = String(html || "");
    if (/gs_captcha_f|id="captcha|unusual traffic|recaptcha/i.test(text)) return { blocked: true };
    const nameMatch = text.match(/<div id="gsc_prf_in"[^>]*>([\s\S]*?)<\/div>/);
    const totalMatch = text.match(/<td class="gsc_rsb_std">(\d+)<\/td>/);
    const papers = {};
    const rowRe = /<tr class="gsc_a_tr">([\s\S]*?)<\/tr>/g;
    let row;
    while ((row = rowRe.exec(text))) {
      const r = row[1];
      const title = r.match(/class="gsc_a_at"[^>]*>([\s\S]*?)<\/a>/);
      const id = r.match(/citation_for_view=([^"&]+)/);
      const cites = r.match(/class="gsc_a_ac gs_ibl"[^>]*>(\d*)<\/a>/);
      if (title && id) papers[decode(id[1])] = { title: decode(title[1]), citations: cites && cites[1] ? Number(cites[1]) : 0 };
    }
    return {
      blocked: false,
      name: nameMatch ? decode(nameMatch[1]) : "",
      total: totalMatch ? Number(totalMatch[1]) : null,
      papers,
    };
  }

  // What changed since the last check: total gain and the papers that gained, most first.
  function citationGains(before, now) {
    if (!before || before.total == null || now.total == null) return { gained: 0, papers: [] };
    const papers = Object.entries(now.papers)
      .map(([id, p]) => ({ id, title: p.title, gain: p.citations - ((before.papers[id] && before.papers[id].citations) || 0), citations: p.citations }))
      .filter((p) => p.gain > 0)
      .sort((a, b) => b.gain - a.gain);
    return { gained: now.total - before.total, papers };
  }

  const api = { parseProfileHtml, citationGains };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SPIAlerts = api;
})(globalThis);
