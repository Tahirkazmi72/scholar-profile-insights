// Share helper (isolated world). When the user clicked LinkedIn, Facebook or X in the Share window,
// the card waits in storage for up to 3 minutes. On that site this script hands it, once, to
// share-attach-main.js, which puts the card (and caption) into a new post. Nothing is posted:
// the user reviews the post and clicks Post.
(() => {
  "use strict";
  const KEY = "pendingShare";
  const MAX_AGE = 3 * 60 * 1000;
  const SITES = { linkedin: /(^|\.)linkedin\.com$/, facebook: /(^|\.)facebook\.com$/, x: /(^|\.)(x|twitter)\.com$/ };

  async function run() {
    const { [KEY]: pending } = await chrome.storage.local.get(KEY);
    if (!pending || Date.now() - pending.at > MAX_AGE) return;
    if (!SITES[pending.site] || !SITES[pending.site].test(location.hostname)) return;
    if (!/^data:image\/png;base64,/.test(pending.dataUrl)) return;
    await chrome.storage.local.remove(KEY); // use once
    window.postMessage({
      source: "spi-share-attach",
      site: pending.site,
      dataUrl: pending.dataUrl,
      name: pending.name || "scholar-card.png",
      caption: typeof pending.caption === "string" ? pending.caption : "",
    }, location.origin);
  }
  run();
})();
