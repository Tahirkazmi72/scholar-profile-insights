// Service worker: welcome page on install, opens Settings, and answers Top 2% lookups from the bundled index
// (loaded once per worker start, so the Scholar page never parses the 30 MB list).
importScripts("analyze.js");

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
