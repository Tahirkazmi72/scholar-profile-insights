const test = require("node:test");
const assert = require("node:assert/strict");
const SPI = require("../src/analyze.js");

const isMe = SPI.buildNameMatcher("Syed Tahir Ali Shah", []);

test("matches Scholar spellings of the profile name", () => {
  for (const name of ["STA Shah", "ST Ali Shah", "S Tahir Ali Shah", "TA Shah", "Syed Tahir Ali Shah"]) {
    assert.equal(isMe(name), true, name);
  }
  for (const name of ["M Shah", "G Constantinescu", "...", "Shah"]) {
    assert.equal(isMe(name), false, name);
  }
});

test("aliases match exactly", () => {
  const matcher = SPI.buildNameMatcher("Syed Tahir Ali Shah", ["Tahir Kazmi"]);
  assert.equal(matcher("Tahir Kazmi"), true);
});

test("author position", () => {
  const pos = (s) => SPI.authorPosition(SPI.splitAuthors(s), isMe).position;
  assert.equal(pos("STA Shah"), "solo");
  assert.equal(pos("STA Shah, M Mansoor, ..."), "first");
  assert.equal(pos("G Constantinescu, STA Shah, JP Santos"), "second");
  assert.equal(pos("A, B, STA Shah, C"), "middle");
  assert.equal(pos("A, B, STA Shah"), "last");
  assert.equal(pos("A, B, C, ..."), "unknown");
  assert.equal(pos("A, B, C"), "absent");
  // a name at the end of a shortened list is not known to be last
  assert.equal(pos("A, B, STA Shah, ..."), "middle");
});

test("venue classification", () => {
  const c = SPI.classifyVenue;
  assert.equal(c("J. Pure Appl. Microbiol 14 (2), 1423-1430"), "journal");
  assert.equal(c("Sensors 26 (4), 1110"), "journal");
  assert.equal(c("2026 IEEE International Conference on Intelligent Transportation Systems"), "conference");
  assert.equal(c("Proceedings of the 9th International Conference on Information and Computer Technologies"), "conference");
  assert.equal(c("ICCDE 2026, Phuket"), "conference");
  assert.equal(c("arXiv preprint arXiv:2401.00001"), "preprint");
  assert.equal(c("Zenodo"), "dataset");
  assert.equal(c("PhD thesis, University of Aveiro"), "thesis");
  assert.equal(c("Some Venue", "Conference"), "conference");
  // venues seen on a real profile
  assert.equal(c("2026 Intelligent Methods, Systems, and Applications (IMSA), 393-400"), "conference");
  assert.equal(c("Spectrum of Engineering Sciences, 509-524"), "journal");
  assert.equal(c("Ciência & Tecnologia dos Materiais"), "journal");
  assert.equal(c("Int. J. Sci. Eng. Res 11 (2), 949-957"), "journal");
  assert.equal(c(""), "unknown");
});

test("indices", () => {
  const cites = [29, 14, 10, 4, 3, 2, 0, 0];
  assert.equal(SPI.hIndex(cites), 4);
  assert.equal(SPI.gIndex(cites), 7);
  assert.equal(SPI.hIndex([]), 0);
  assert.ok(Math.abs(SPI.eIndex(cites, 4) - Math.sqrt(57 - 16)) < 1e-9);
});

test("venue name and key strip volume, pages and year", () => {
  assert.equal(SPI.venueName("J. Pure Appl. Microbiol 14 (2), 1423-1430, 2020"), "J. Pure Appl. Microbiol");
  assert.equal(SPI.venueName("Sensors 26 (4), 1110"), "Sensors");
  assert.equal(SPI.venueKey("The Journal of Things"), "journal of things");
});

test("duplicates", () => {
  const papers = [
    { title: "Physio-Digital Twin for Human-Centered IoT Mobility: A Proof-of-Concept on the MariaBike Platform" },
    { title: "Physio-digital twin for human-centered IoT mobility: a proof of concept on the MariaBike platform" },
    { title: "Text steganography using character spacing" },
  ];
  assert.equal(SPI.findDuplicates(papers).length, 1);
});

test("analyze end to end", () => {
  const profile = { name: "Syed Tahir Ali Shah", citationsPerYear: { 2024: 6, 2025: 8, 2026: 15 } };
  const papers = [
    { id: "1", title: "A", authors: "STA Shah, M Mansoor, ...", venue: "J. Pure Appl. Microbiol 14 (2), 1423-1430", year: 2020, citations: 29 },
    { id: "2", title: "B", authors: "ST Ali Shah, A Khan, A Hussain", venue: "Int. J. Sci. Eng. Res 11 (2)", year: 2020, citations: 14 },
    { id: "3", title: "C", authors: "G Constantinescu, STA Shah", venue: "TEchMA 2025 conference", year: 2025, citations: 0 },
    { id: "4", title: "D", authors: "X Y, Z W", venue: "", year: null, citations: 1 },
  ];
  const r = SPI.analyze(profile, papers, { currentYear: 2026, quartileOf: (name) => (name === "Int. J. Sci. Eng. Res" ? "Q4" : "") });
  assert.equal(r.metrics.papers, 4);
  assert.equal(r.metrics.citations, 44);
  assert.equal(r.metrics.h, 2);
  assert.equal(r.positions.first, 2);
  assert.equal(r.positions.last, 1);
  assert.equal(r.positions.absent, 1);
  assert.equal(r.types.conference, 1);
  assert.equal(r.quartiles.Q4, 1);
  assert.equal(r.notOwner.length, 1);
  assert.equal(r.missingYear.length, 1);
  assert.equal(r.missingVenue.length, 1);
  assert.ok(Math.abs(r.metrics.citationsGrowth - 2 / 6) < 1e-9);
  assert.equal(r.coauthors[0][1], 1);
  const csv = SPI.toCsv(r.papers);
  assert.match(csv.split("\n")[0], /^Title,Authors,My position/);
  assert.match(SPI.toMarkdown(r.papers, profile.name), /\*\*STA Shah\*\*/);
});

test("SCImago CSV parsing", () => {
  const csv = [
    'Rank;Sourceid;Title;Type;Issn;SJR;SJR Best Quartile;H index',
    '1;123;"Sensors";journal;"14248220";0,9;Q2;250',
    '2;456;"The Journal of Things";journal;"12345678, 87654321";1,2;Q1;40',
    '3;789;"No Quartile Journal";journal;"";0;-;1',
  ].join("\n");
  const map = SPI.parseSjrCsv(csv);
  assert.equal(map[SPI.venueKey("Sensors")], "Q2");
  assert.equal(map[SPI.venueKey("Journal of Things")], "Q1");
  assert.equal(map["issn:87654321"], "Q1");
  assert.equal(Object.keys(map).some((k) => k.includes("no quartile")), false);
  assert.throws(() => SPI.parseSjrCsv("a;b\n1;2"));
});

test("citation tracker", () => {
  const profile = { name: "Syed Tahir Ali Shah", citationsPerYear: {} };
  const before = SPI.analyze(profile, [
    { id: "a", title: "A", authors: "STA Shah", venue: "Sensors 1 (1)", year: 2020, citations: 10 },
    { id: "b", title: "B", authors: "STA Shah", venue: "Sensors 1 (1)", year: 2021, citations: 3 },
  ]);
  const snap = SPI.makeSnapshot(before, "2026-12-01");
  const after = SPI.analyze(profile, [
    { id: "a", title: "A", authors: "STA Shah", venue: "Sensors 1 (1)", year: 2020, citations: 12 },
    { id: "b", title: "B", authors: "STA Shah", venue: "Sensors 1 (1)", year: 2021, citations: 3 },
    { id: "c", title: "C", authors: "STA Shah", venue: "Sensors 1 (1)", year: 2026, citations: 0 },
  ]);
  const c = SPI.compareSnapshots(snap, after);
  assert.equal(c.citations, 2);
  assert.equal(c.added.length, 1);
  assert.equal(c.gained[0].paper.id, "a");
  assert.equal(c.gained[0].delta, 2);
  assert.equal(SPI.compareSnapshots(null, after), null);
  let h = SPI.upsertSnapshot([], snap);
  h = SPI.upsertSnapshot(h, { ...snap, citations: 99 });
  assert.equal(h.length, 1);
  assert.equal(h[0].citations, 99);
  h = SPI.upsertSnapshot(h, { ...snap, date: "2026-12-05" });
  assert.deepEqual(h.map((s) => s.date), ["2026-12-01", "2026-12-05"]);
});

test("rising papers", () => {
  const papers = [
    { title: "old", citations: 30, citesByYear: { 2020: 20, 2021: 10 } },
    { title: "hot", citations: 9, citesByYear: { 2025: 4, 2026: 5 } },
    { title: "warm", citations: 6, citesByYear: { 2024: 3, 2025: 3 } },
    { title: "none", citations: 2 },
  ];
  const r = SPI.risingPapers(papers, 2026, 5);
  assert.deepEqual(r.map((x) => x.paper.title), ["hot", "warm"]);
  assert.equal(r[0].recent, 9);
});

test("top 2% matching", () => {
  const index = {
    inst: ["Stanford University School of Medicine", "Chinese Academy of Sciences", "Hubei Lab"],
    fields: ["Medicine", "Nano"], subfields: ["General", "Nanoscience"],
    people: {
      "ioannidis|j": [["Ioannidis, John P.A.", 0, "usa", 14, 0, 1, 100, 22, 0, 2, 100, 0, 200, 5.1]],
      "wang|z": [["Wang, Zhong Lin", 1, "chn", 1, 1, 1, 50, 1, 1, 1, 50, 1, 293, 14.3]],
      "wang|l": [["Wang, Lin", 2, "chn", 25835, 1, 9, 50, null, null, null, null, 1, 40, 3]],
    },
  };
  const m = SPI.matchTop2(index, "John P. A. Ioannidis", "Stanford University");
  assert.equal(m.length, 1);
  assert.equal(m[0].instMatch, true);
  assert.equal(m[0].career.rank, 14);
  const w = SPI.matchTop2(index, "Zhong Lin Wang", "Georgia Tech");
  assert.deepEqual(w.map((x) => x.name), ["Wang, Zhong Lin"]);
  assert.equal(SPI.matchTop2(index, "Syed Tahir Ali Shah", "University of Aveiro").length, 0);
  const single = SPI.matchTop2(index, "Lin Wang", "Hubei Lab");
  assert.equal(single[0].single, null);
});

test("goals: next h-index, i10 and milestone", () => {
  const papers = [29, 14, 10, 5, 3, 2, 1, 0].map((c, i) => ({ title: `P${i}`, citations: c }));
  const g = SPI.goals(papers);
  assert.equal(g.h, 4);
  assert.equal(g.nextH, 5);
  assert.deepEqual(g.hNeeds.map((x) => [x.paper.title, x.need]), [["P4", 2]]);
  assert.equal(g.hNeedTotal, 2);
  assert.equal(g.citations, 64);
  assert.equal(g.milestone, 100);
  assert.equal(g.milestoneNeed, 36);
  assert.deepEqual(g.i10Near.map((x) => x.need), [5]);
  const g2 = SPI.goals([{ citations: 9 }, { citations: 4 }, { citations: 4 }, { citations: 1 }]);
  assert.equal(g2.h, 3);
  assert.deepEqual(g2.hNeeds.map((x) => x.need), [3]);  // the 4th paper (1 cite) needs 3 to reach 4
  assert.equal(SPI.goals([{ citations: 3 }]).papersMissing, 1);
});

test("Word CV export: grouped, owner in bold, escaped", () => {
  const papers = [
    { type: "journal", title: "A <b> & C", venue: "Sensors", year: 2024, citations: 3, quartile: "Q1", authorList: ["STA Shah", "J Santos"], positionIndex: 0 },
    { type: "conference", title: "Conf paper", venue: "ICICT", year: 2026, citations: 0, authors: "M Khan, Syed Tahir Ali Shah" },
  ];
  const html = SPI.toWordHtml(papers, { name: "Syed Tahir Ali Shah", affiliation: "University of Aveiro" }, { citations: 3, h: 1, i10: 0 }, "December 2026");
  assert.match(html, /<h2>Journal articles \(1\)<\/h2>/);
  assert.match(html, /<h2>Conference papers \(1\)<\/h2>/);
  assert.match(html, /\[1\] <b>STA Shah<\/b>, J Santos, &ldquo;A &lt;b&gt; &amp; C,&rdquo; <i>Sensors<\/i>, 2024\. <span class="x">\(Q1, cited by 3\)<\/span>/);
  assert.match(html, /\[2\] M Khan, <b>Syed Tahir Ali Shah<\/b>/);
  assert.match(html, /2 publications · 3 citations · h-index 1 · i10-index 0/);
});

const Alerts = require("../src/alerts.js");
test("citation alerts: parse profile HTML and find gains", () => {
  const row = (id, title, c) => `<tr class="gsc_a_tr"><td class="gsc_a_t"><a href="/citations?view_op=view_citation&amp;hl=en&amp;user=U&amp;citation_for_view=U:${id}" class="gsc_a_at">${title}</a></td><td class="gsc_a_c"><a href="x" class="gsc_a_ac gs_ibl">${c}</a></td></tr>`;
  const page = (total, a, b) => `<div id="gsc_prf_in">Syed Tahir Ali Shah</div><table id="gsc_rsb_st"><tbody><tr><td class="gsc_rsb_std">${total}</td><td class="gsc_rsb_std">58</td></tr></tbody></table>${row("a1", "Paper &amp; One", a)}${row("b2", "Paper Two", b)}`;
  const before = Alerts.parseProfileHtml(page(65, 29, ""));
  assert.equal(before.total, 65);
  assert.equal(before.name, "Syed Tahir Ali Shah");
  assert.deepEqual(before.papers["U:a1"], { title: "Paper & One", citations: 29 });
  assert.equal(before.papers["U:b2"].citations, 0);
  const now = Alerts.parseProfileHtml(page(68, 31, 1));
  const g = Alerts.citationGains(before, now);
  assert.equal(g.gained, 3);
  assert.deepEqual(g.papers.map((p) => [p.title, p.gain]), [["Paper & One", 2], ["Paper Two", 1]]);
  assert.equal(Alerts.parseProfileHtml("please solve the recaptcha").blocked, true);
});

test("self-citations: by Scholar ID or name, h-index without them", () => {
  const isMe2 = SPI.buildNameMatcher("Syed Tahir Ali Shah", []);
  const papers = [{ id: "a", citations: 3 }, { id: "b", citations: 2 }, { id: "c", citations: 2 }];
  const citedBy = {
    a: [{ title: "x", authors: ["STA Shah", "J Santos"], users: [], truncated: false, year: 2025 },
      { title: "y", authors: ["M Khan"], users: ["ME"], truncated: true, year: 2024 },
      { title: "z", authors: ["A Other"], users: [], truncated: false, year: 2026 }],
    b: [{ title: "w", authors: ["B Other", "C Other"], users: [], truncated: true, year: 2023 },
      { title: "v", authors: ["D Other"], users: [], truncated: false, year: 2022 }],
  };
  const r = SPI.selfCitations(papers, citedBy, isMe2, "ME");
  assert.equal(r.checked, 5);
  assert.equal(r.self, 2);
  assert.equal(r.truncated, 1);
  assert.equal(r.scannedPapers, 2);
  assert.equal(r.hWithout, 2); // independent: a=1, b=2, c=2 (not scanned)
  assert.deepEqual(r.citing.map((c) => [c.title, c.self]), [["z", false], ["x", true], ["y", true], ["w", false], ["v", false]]);
});
