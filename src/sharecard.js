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
    ctx.fillText(`Scholar Profile Insights · developed by ${developer}`, W - 56, H - 30);
    ctx.textAlign = "left";

    return canvas;
  }

  root.SPI = Object.assign(root.SPI || {}, { drawShareCard: drawCard });
})(globalThis);
