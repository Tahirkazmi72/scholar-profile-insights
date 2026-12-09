// Share helper (page world). Receives the card from share-attach.js and adds it to a new post:
//  - LinkedIn: clicks the composer's Media button and answers its file picker with the card
//    (the caption is already filled in from the share link);
//  - Facebook: gives the card to the feed's Photo/video input, then pastes the caption;
//  - X: gives the card to the composer's media input and fills in the text.
// It never clicks Post.
(() => {
  "use strict";
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function waitFor(find, seconds) {
    for (let i = 0; i < seconds * 2; i += 1) {
      const found = find();
      if (found) return found;
      await sleep(500);
    }
    return null;
  }

  function giveFile(input, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function pasteText(editor, text) {
    editor.focus();
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }

  async function linkedIn(file) {
    const media = await waitFor(() => document.querySelector('[contenteditable="true"]') &&
      [...document.querySelectorAll("button")].find((b) =>
        /^(media|add media|add a photo|photo)$/i.test((b.getAttribute("aria-label") || b.textContent || "").trim())), 60);
    if (!media) return;
    const proto = HTMLInputElement.prototype;
    const origClick = proto.click;
    const origPicker = proto.showPicker;
    let done = false;
    const restore = () => { proto.click = origClick; if (origPicker) proto.showPicker = origPicker; };
    const feed = (input) => { done = true; restore(); giveFile(input, file); };
    proto.click = function () { return this.type === "file" && !done ? feed(this) : origClick.call(this); };
    if (origPicker) proto.showPicker = function () { return this.type === "file" && !done ? feed(this) : origPicker.call(this); };
    setTimeout(restore, 8000); // never leave the patch in place
    media.click();
  }

  async function facebook(file, caption) {
    const input = await waitFor(() => [...document.querySelectorAll('input[type="file"]')]
      .find((i) => /image/.test(i.accept || "") && !i.closest('[role="dialog"]')), 60);
    if (!input) return;
    giveFile(input, file); // opens "Create post" with the card
    if (!caption) return;
    const editor = await waitFor(() => document.querySelector('[role="dialog"] [contenteditable="true"]'), 30);
    if (editor && !editor.innerText.trim()) { await sleep(500); pasteText(editor, caption); }
  }

  async function x(file, caption) {
    const input = await waitFor(() => document.querySelector('[role="dialog"] input[type="file"]'), 60);
    if (!input) return;
    giveFile(input, file);
    const box = document.querySelector('[role="dialog"] textarea') ||
      document.querySelector('[role="dialog"] [contenteditable="true"]');
    if (!caption || !box) return;
    if (box.tagName === "TEXTAREA") {
      if (box.value) return;
      box.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, caption);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (!box.innerText.trim()) {
      pasteText(box, caption);
    }
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window || !event.data || event.data.source !== "spi-share-attach") return;
    const { site, dataUrl, name, caption } = event.data;
    if (typeof dataUrl !== "string" || !/^data:image\/png;base64,/.test(dataUrl)) return;
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], String(name || "scholar-card.png").replace(/[^\w.-]/g, "_"), { type: "image/png" });
    const text = String(caption || "");
    if (site === "linkedin") await linkedIn(file);
    else if (site === "facebook") await facebook(file, text);
    else if (site === "x") await x(file, text);
  });
})();
