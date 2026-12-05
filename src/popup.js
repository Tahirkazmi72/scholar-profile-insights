(async function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const open = (url) => { chrome.tabs.create({ url }); window.close(); };

  $("version").textContent = `Version ${chrome.runtime.getManifest().version} · free, runs in your browser`;

  $("find").addEventListener("submit", (event) => {
    event.preventDefault();
    const q = $("query").value.trim();
    if (!q) return;
    open(`https://scholar.google.com/citations?view_op=search_authors&hl=en&mauthors=${encodeURIComponent(q)}`);
  });

  $("help").addEventListener("click", () => open(chrome.runtime.getURL("src/options.html#help")));
  $("settings").addEventListener("click", () => { chrome.runtime.openOptionsPage(); window.close(); });

  const { recentProfiles = [] } = await chrome.storage.local.get("recentProfiles");
  $("empty").hidden = recentProfiles.length > 0;
  recentProfiles.forEach((p) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "profile";
    const name = document.createElement("strong");
    name.textContent = p.name || "Unnamed profile";
    const meta = document.createElement("span");
    meta.className = "muted";
    meta.textContent = `${p.citations} citations · h-index ${p.h}${p.affiliation ? ` · ${p.affiliation}` : ""}`;
    b.append(name, meta);
    b.addEventListener("click", () => open(`https://scholar.google.com/citations?user=${encodeURIComponent(p.id)}&hl=en`));
    li.append(b);
    $("recent").append(li);
  });
})();
