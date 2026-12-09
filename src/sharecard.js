// Draws a 1200×630 summary image (the size LinkedIn and most sites use for link previews).
(function (root) {
  "use strict";

  const W = 1200;
  const H = 630;
  const C = {
    bg: "#ffffff", panel: "#f5f7fb", border: "#e3e8f0", text: "#141a24", muted: "#5d6675",
    accent: "#1a56db", accent2: "#7a5af8", accent3: "#0e9384", grey: "#a3adbd",
  };
  const FONT = '-apple-system, "Segoe UI", Roboto, Arial, sans-serif';

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
    return `${t}…`;
  }

  function drawCard({ profile, result, developer }) {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    const m = result.metrics;

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = C.accent;
    ctx.fillRect(0, 0, 14, H);

    // Header
    ctx.fillStyle = C.text;
    ctx.font = `700 46px ${FONT}`;
    ctx.fillText(fitText(ctx, profile.name || "Researcher", 1080), 56, 86);
    ctx.fillStyle = C.muted;
    ctx.font = `400 24px ${FONT}`;
    ctx.fillText(fitText(ctx, profile.affiliation || "", 1080), 56, 124);

    // Tiles
    const lead = `${Math.round(m.leadershipShare * 100)}%`;
    const tiles = [
      ["Publications", m.papers], ["Citations", m.citations], ["h-index", m.h],
      ["i10-index", m.i10], ["g-index", m.g], ["Lead author", lead],
    ];
    const tileW = 170;
    const gap = 14;
    tiles.forEach(([label, value], i) => {
      const x = 56 + i * (tileW + gap);
      roundRect(ctx, x, 160, tileW, 108, 14);
      ctx.fillStyle = C.panel;
      ctx.fill();
      ctx.strokeStyle = C.border;
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.font = `700 40px ${FONT}`;
      ctx.fillText(String(value), x + 18, 218);
      ctx.fillStyle = C.muted;
      ctx.font = `500 18px ${FONT}`;
      ctx.fillText(label, x + 18, 250);
    });

    // Citations per year
    const chart = result.citationsPerYear || {};
    const years = Object.keys(chart).map(Number).sort((a, b) => a - b).slice(-8);
    const cx = 56;
    const cy = 300;
    const cw = 620;
    const ch = 250;
    roundRect(ctx, cx, cy, cw, ch, 14);
    ctx.fillStyle = C.panel;
    ctx.fill();
    ctx.fillStyle = C.text;
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText("Citations per year", cx + 20, cy + 34);
    if (years.length) {
      const max = Math.max(...years.map((y) => chart[y] || 0), 1);
      const slot = (cw - 40) / years.length;
      const barW = Math.min(46, slot * 0.6);
      years.forEach((year, i) => {
        const v = chart[year] || 0;
        const bh = (v / max) * 140;
        const bx = cx + 20 + i * slot + (slot - barW) / 2;
        const by = cy + 200 - bh;
        roundRect(ctx, bx, by, barW, Math.max(bh, 2), 5);
        ctx.fillStyle = C.accent;
        ctx.fill();
        ctx.fillStyle = C.muted;
        ctx.font = `500 15px ${FONT}`;
        ctx.textAlign = "center";
        ctx.fillText(String(v), bx + barW / 2, by - 6);
        ctx.fillText(String(year), bx + barW / 2, cy + 226);
        ctx.textAlign = "left";
      });
    }

    // Author position + types
    const px = 700;
    const pw = 444;
    roundRect(ctx, px, cy, pw, ch, 14);
    ctx.fillStyle = C.panel;
    ctx.fill();
    const rows = [
      ["First author", (result.positions.first || 0) + (result.positions.solo || 0), C.accent],
      ["Last author", result.positions.last || 0, C.accent2],
      ["Co-author", (result.positions.second || 0) + (result.positions.middle || 0) + (result.positions.unknown || 0), C.grey],
      ["Journal papers", result.types.journal || 0, C.accent3],
      ["Conference papers", result.types.conference || 0, C.accent2],
    ];
    ctx.fillStyle = C.text;
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText("Authorship and output", px + 20, cy + 34);
    const total = Math.max(m.papers, 1);
    rows.forEach(([label, n, color], i) => {
      const y = cy + 70 + i * 36;
      ctx.fillStyle = C.text;
      ctx.font = `500 17px ${FONT}`;
      ctx.fillText(label, px + 20, y + 5);
      roundRect(ctx, px + 190, y - 8, 180, 14, 7);
      ctx.fillStyle = C.border;
      ctx.fill();
      if (n) {
        roundRect(ctx, px + 190, y - 8, Math.max(14, (n / total) * 180), 14, 7);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.fillStyle = C.muted;
      ctx.font = `600 16px ${FONT}`;
      ctx.fillText(String(n), px + 384, y + 5);
    });

    // Footer
    ctx.fillStyle = C.muted;
    ctx.font = `400 16px ${FONT}`;
    const date = new Date().toISOString().slice(0, 10);
    ctx.fillText(`Google Scholar data · ${date}`, 56, H - 30);
    ctx.textAlign = "right";
    ctx.fillText("Scholar Profile Insights", W - 56, H - 48);
    ctx.fillStyle = C.accent;
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText(`Developed by ${developer}`, W - 56, H - 24);
    ctx.textAlign = "left";

    return canvas;
  }

  // ---------- square (Instagram / Facebook post) and story (Instagram / WhatsApp status) ----------
  function circlePhoto(ctx, img, x, y, r, name) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.closePath();
    if (img) {
      ctx.clip();
      const s = Math.max((2 * r) / img.width, (2 * r) / img.height);
      ctx.drawImage(img, x - (img.width * s) / 2, y - (img.height * s) / 2, img.width * s, img.height * s);
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `700 ${Math.round(r * 0.8)}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const initials = String(name || "?").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
      ctx.fillText(initials, x, y + 2);
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = 6; ctx.strokeStyle = "#ffffff"; ctx.stroke(); ctx.lineWidth = 1;
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    words.forEach((w) => {
      const t = line ? `${line} ${w}` : w;
      if (ctx.measureText(t).width > maxWidth && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = fitText(ctx, `${lines[maxLines - 1]}…`, maxWidth); }
    return lines;
  }

  function drawTall({ profile, result, developer, photo }, w, h) {
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    const m = result.metrics;
    const story = h > w * 1.4;
    const pad = 70;

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#1a56db"); grad.addColorStop(0.55, "#7a5af8"); grad.addColorStop(1, "#0e9384");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);

    let y = story ? 240 : 150;
    circlePhoto(ctx, photo, w / 2, y, story ? 120 : 92, profile.name);
    y += story ? 200 : 150;
    ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
    ctx.font = `800 ${story ? 64 : 54}px ${FONT}`;
    wrapLines(ctx, profile.name || "Researcher", w - 2 * pad, 2).forEach((l) => { ctx.fillText(l, w / 2, y); y += story ? 74 : 62; });
    ctx.font = `500 ${story ? 32 : 28}px ${FONT}`; ctx.fillStyle = "rgba(255,255,255,0.88)";
    wrapLines(ctx, profile.affiliation || "", w - 2 * pad, 2).forEach((l) => { ctx.fillText(l, w / 2, y); y += story ? 42 : 38; });
    ctx.textAlign = "left";

    // 2×3 tiles
    const tiles = [["Publications", m.papers], ["Citations", m.citations], ["h-index", m.h], ["i10-index", m.i10],
      ["g-index", m.g], ["Lead author", `${Math.round(m.leadershipShare * 100)}%`]];
    const cols = 2;
    const gap = 26;
    const tw = (w - 2 * pad - gap) / cols;
    const th = story ? 190 : 150;
    y += story ? 50 : 26;
    tiles.forEach(([label, value], i) => {
      const x = pad + (i % cols) * (tw + gap);
      const ty = y + Math.floor(i / cols) * (th + gap);
      roundRect(ctx, x, ty, tw, th, 28);
      ctx.fillStyle = "rgba(255,255,255,0.95)"; ctx.fill();
      ctx.fillStyle = [C.accent, C.accent2, C.accent3][i % 3];
      ctx.font = `800 ${story ? 84 : 66}px ${FONT}`;
      ctx.fillText(fitText(ctx, String(value), tw - 56), x + 32, ty + th * 0.58);
      ctx.fillStyle = C.muted; ctx.font = `600 ${story ? 30 : 26}px ${FONT}`;
      ctx.fillText(label, x + 32, ty + th * 0.85);
    });
    y += 3 * (th + gap);

    // Interests (story only, if room)
    if (story && profile.interests && profile.interests.length) {
      y += 40;
      ctx.fillStyle = "#ffffff"; ctx.font = `700 34px ${FONT}`; ctx.textAlign = "center";
      ctx.fillText("Research interests", w / 2, y); y += 56;
      ctx.font = `500 30px ${FONT}`; ctx.fillStyle = "rgba(255,255,255,0.92)";
      wrapLines(ctx, profile.interests.join(" · "), w - 2 * pad, 4).forEach((l) => { ctx.fillText(l, w / 2, y); y += 42; });
      ctx.textAlign = "left";
    }

    // Footer: date, then a clear "Developed by" badge.
    const fs = story ? 30 : 24;
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = `500 ${story ? 26 : 21}px ${FONT}`; ctx.textAlign = "center";
    ctx.fillText(`Google Scholar data · ${new Date().toISOString().slice(0, 10)} · Scholar Profile Insights`, w / 2, h - (story ? 150 : 96));
    ctx.font = `800 ${fs}px ${FONT}`;
    const credit = `Developed by ${developer}`;
    const bw = ctx.measureText(credit).width + 56;
    const bh = fs + 26;
    const by = h - (story ? 120 : 76);
    roundRect(ctx, (w - bw) / 2, by, bw, bh, bh / 2);
    ctx.fillStyle = "rgba(15,23,42,0.55)"; ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(credit, w / 2, by + bh / 2 + 1);
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    return canvas;
  }

  const FORMATS = {
    wide: { label: "LinkedIn · Facebook · X (1200×630)", draw: (o) => drawCard(o) },
    square: { label: "Instagram · Facebook post (1080×1080)", draw: (o) => drawTall(o, 1080, 1080) },
    story: { label: "Story · WhatsApp status (1080×1920)", draw: (o) => drawTall(o, 1080, 1920) },
  };

  root.SPI = Object.assign(root.SPI || {}, { drawShareCard: drawCard, shareFormats: FORMATS });
})(globalThis);
