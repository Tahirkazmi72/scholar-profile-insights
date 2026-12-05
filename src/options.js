(async function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  function flash(node, message, isError) {
    node.textContent = message;
    node.classList.toggle("error", Boolean(isError));
  }

  async function showSjrStatus() {
    const { sjrMap, sjrInfo } = await chrome.storage.local.get(["sjrMap", "sjrInfo"]);
    flash($("sjrStatus"), sjrMap
      ? `Loaded: ${sjrInfo ? sjrInfo.journals : "?"} journals from ${sjrInfo ? sjrInfo.file : "a SCImago file"}.`
      : "No list loaded yet.");
  }

  async function showCacheStatus() {
    const all = await chrome.storage.local.get(null);
    const n = Object.keys(all).filter((key) => key.startsWith("details:")).length;
    flash($("cacheStatus"), `${n} articles cached.`);
  }

  const synced = await chrome.storage.sync.get({ aliases: "", deepDelay: 5, badges: true });
  $("aliases").value = synced.aliases;
  $("deepDelay").value = synced.deepDelay;
  $("badges").checked = synced.badges !== false;
  showSjrStatus();
  showCacheStatus();

  // Settings save themselves shortly after each change.
  let saveTimer = null;
  async function save() {
    const deepDelay = Math.min(30, Math.max(3, Number($("deepDelay").value) || 5));
    await chrome.storage.sync.set({ aliases: $("aliases").value.trim(), deepDelay, badges: $("badges").checked });
    flash($("saveStatus"), "Saved ✓ Open Scholar tabs update automatically.");
  }
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); };
  $("aliases").addEventListener("input", saveSoon);
  $("deepDelay").addEventListener("input", saveSoon);
  $("deepDelay").addEventListener("change", () => {
    $("deepDelay").value = Math.min(30, Math.max(3, Number($("deepDelay").value) || 5));
    saveSoon();
  });
  $("badges").addEventListener("change", save);

  if (location.hash === "#welcome") $("welcome").hidden = false;
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();

  $("sjrFile").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    flash($("sjrStatus"), "Reading…");
    try {
      const map = globalThis.SPI.parseSjrCsv(await file.text());
      const journals = Object.keys(map).filter((key) => !key.startsWith("issn:")).length;
      if (!journals) throw new Error("No journals with a quartile were found in this file.");
      await chrome.storage.local.set({ sjrMap: map, sjrInfo: { journals, file: file.name, loaded: new Date().toISOString() } });
      showSjrStatus();
    } catch (error) {
      flash($("sjrStatus"), error.message, true);
    }
  });

  $("clearSjr").addEventListener("click", async () => {
    await chrome.storage.local.remove(["sjrMap", "sjrInfo"]);
    showSjrStatus();
  });

  $("clearCache").addEventListener("click", async () => {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((key) => key.startsWith("details:")));
    showCacheStatus();
  });
})();
