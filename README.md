# Scholar Profile Insights

A Chrome extension that adds an insights panel to any Google Scholar profile page
(`scholar.google.com/citations?user=…`). Everything is computed in the browser; no
data is sent anywhere.

## What it shows

- **Indices:** papers, citations, h, g, i10, m-quotient, hI-norm, e-index,
  citations per paper, uncited papers, fractional citations, citation growth.
- **Author position:** 1st, 2nd, middle, last, solo; share of papers in a lead role.
  Click a row to list those papers.
- **Publication type:** journal, conference, book, preprint, thesis, patent, dataset.
  Guessed from the venue text, then made exact by Deep scan.
- **Journal quartile (Q1–Q4):** from the free SCImago list you import in Settings.
- **Open access:** which papers have a free full text that Scholar links (after Deep scan).
- **Charts:** papers per year and citations per year.
- **Top collaborators.**
- **Profile health:** possible duplicates, papers where your name is not in the author
  list (often wrongly merged papers), missing year or venue, unclassified venues.
- **Export:** CSV, JSON, and "Copy CV list" (Markdown grouped by type, your name in bold).
- **Since your last visit:** each visit (one per day) is saved locally; the panel shows new
  citations, which papers gained them, changes in h-index and i10, and a citation trend line.
- **Rising papers:** the papers cited most in the last two years, with a per-year sparkline
  (after Deep scan).
- **Badges in Scholar's list:** type, quartile, your author position and "Free PDF" under
  each paper (can be turned off in Settings).
- **World's top 2% scientists:** checks the profile name against the bundled Stanford/Elsevier
  list (Aug 2025 update, 2024 data; career-long and single-year), with overall and subfield rank.
  Matched by name, with a check mark when the institution also matches.
- **Share card:** a 1200×630 PNG summary of the profile for LinkedIn, a CV or slides.
- **Search:** find any paper by title, venue, co-author or year.
- **Plain-language help:** point at any number marked ⓘ to see what it means; a one-time
  quick tour, and a "How to use" guide that opens on install.
- **Toolbar popup:** search Scholar for a researcher and reopen recently viewed profiles.
- **Deep scan progress:** a progress bar with the time left; the button shows the expected
  duration before you start.

## Deep scan

Scholar's list view shortens long author lists and hides the venue type. Deep scan opens
each article page in the background, one every few seconds (5 s by default; set it in
Settings), and saves the result, so a stopped scan resumes where it stopped and each
article is read only once. If Scholar shows a CAPTCHA the scan stops; solve it on a
Scholar page and resume later.

## Install (developer mode)

1. Download this repository: **Code → Download ZIP**, then unzip it
   (or `git clone https://github.com/Tahirkazmi72/scholar-profile-insights`).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json`).
4. Open a Google Scholar profile. The panel appears above the article list.

The toolbar icon opens Settings: name variants, Deep scan speed, SCImago import and cache.

## Journal quartiles

Download the journal list from scimagojr.com (Journal Rankings → Download data, a CSV)
and choose it under Settings → Journal quartiles. Quartiles are matched by journal name.
WoS/JCR quartiles are not used because that data is licensed.

## Development

```
node --test test/
```

`src/analyze.js` holds the pure analysis code (tested in Node); `src/scholar.js` reads
Scholar pages; `src/content.js` draws the panel; `src/options.*` is the Settings page.

## Developer

Developed by **Syed Tahir Ali Shah** — [Follow on LinkedIn](https://pt.linkedin.com/in/syed-tahir-ali-shah-a1582897)

## Data sources

- Top 2% list: Ioannidis JPA / Elsevier, "Updated science-wide author databases of standardized
  citation indicators", August 2025 data-update (v8), doi:10.17632/btchxktzyw.8, licensed
  CC BY-NC 3.0. `data/top2.json.gz` is a compact index built from Table 1 (career and single
  year). Because of the NC licence this extension must stay free.
- Journal quartiles: SCImago Journal Rank, imported by the user.
