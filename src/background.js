// Service worker: welcome page on install, opens Settings, and answers Top 2% lookups from the bundled index
// (loaded once per worker start, so the Scholar page never parses the 30 MB list).
importScripts("analyze.js", "alerts.js");

// First install: open the short "how to use" guide.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("src/options.html#welcome") });
});

let top2Promise = null;

function loadTop2() {
  if (!top2Promise) {
    top2Promise = fetch(chrome.runtime.getURL("data/top2.json.gz"))
      .then((response) => new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json())
      .catch((error) => {
        top2Promise = null;
        throw error;
      });
  }
  return top2Promise;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;
  if (message.type === "open-options") {
    chrome.runtime.openOptionsPage();
    return false;
  }
  if (message.type === "photo-data") {
    // The profile photo lives on scholar.googleusercontent.com; the page cannot read it into a canvas.
    let url;
    try { url = new URL(message.url); } catch (_e) { sendResponse({ ok: false }); return false; }
    if (url.protocol !== "https:" || url.hostname !== "scholar.googleusercontent.com") { sendResponse({ ok: false }); return false; }
    fetch(url.href)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((blob) => (blob.size > 2_000_000 ? Promise.reject(new Error("too large")) : blob.arrayBuffer().then((buf) => ({ buf, type: blob.type }))))
      .then(({ buf, type }) => {
        let bin = "";
        new Uint8Array(buf).forEach((b) => { bin += String.fromCharCode(b); });
        sendResponse({ ok: true, dataUrl: `data:${type || "image/jpeg"};base64,${btoa(bin)}` });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === "top2-lookup") {
    loadTop2()
      .then((index) => sendResponse({
        ok: true,
        year: index.year,
        source: index.source,
        matches: globalThis.SPI.matchTop2(index, message.name, message.affiliation),
      }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true; // keep the channel open for the async answer
  }
  return false;
});

// ---------- Citation alerts ----------
// Profiles are added from the panel ("Citation alerts" button). Twice a day the worker reads each
// watched profile page once (top 100 papers by citations) and notifies when citations went up.
const WATCH_KEY = "watchedProfiles";
const CHECK_ALARM = "citation-check";

async function ensureAlarm() {
  const { [WATCH_KEY]: watched = {} } = await chrome.storage.local.get(WATCH_KEY);
  if (Object.keys(watched).length) {
    if (!(await chrome.alarms.get(CHECK_ALARM))) chrome.alarms.create(CHECK_ALARM, { delayInMinutes: 60, periodInMinutes: 720 });
  } else {
    await chrome.alarms.clear(CHECK_ALARM);
  }
}

async function checkProfiles() {
  const { [WATCH_KEY]: watched = {} } = await chrome.storage.local.get(WATCH_KEY);
  for (const user of Object.keys(watched).slice(0, 5)) {
    try {
      const response = await fetch(`https://scholar.google.com/citations?user=${encodeURIComponent(user)}&hl=en&pagesize=100`, { credentials: "include" });
      const now = SPIAlerts.parseProfileHtml(await response.text());
      if (now.blocked || !response.ok || now.total == null) continue; // try again at the next check
      const before = watched[user].snapshot;
      const change = SPIAlerts.citationGains(before, now);
      if (change.gained > 0) {
        const top = change.papers.slice(0, 3).map((p) => `+${p.gain} ${p.title.slice(0, 70)}`).join("\n");
        chrome.notifications.create(`cites:${user}:${Date.now()}`, {
          type: "basic",
          iconUrl: chrome.runtime.getURL("icons/icon128.png"),
          title: `+${change.gained} new citation${change.gained > 1 ? "s" : ""} · ${now.name || watched[user].name}`,
          message: `${now.total} citations in total.${top ? `\n${top}` : ""}`,
          priority: 1,
        });
      }
      watched[user] = { ...watched[user], name: now.name || watched[user].name, snapshot: { total: now.total, papers: now.papers }, checkedAt: Date.now() };
      await chrome.storage.local.set({ [WATCH_KEY]: watched });
    } catch (error) {
      console.warn("citation check failed", user, error);
    }
    await new Promise((resolve) => setTimeout(resolve, 8000));
  }
}

chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === CHECK_ALARM) checkProfiles(); });
chrome.runtime.onStartup.addListener(ensureAlarm);
chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes[WATCH_KEY]) ensureAlarm(); });
chrome.notifications.onClicked.addListener((id) => {
  const user = id.split(":")[1];
  if (user) chrome.tabs.create({ url: `https://scholar.google.com/citations?user=${encodeURIComponent(user)}&hl=en` });
  chrome.notifications.clear(id);
});
