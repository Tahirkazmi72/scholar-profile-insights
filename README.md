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

## Deep scan

Scholar's list view shortens long author lists and hides the venue type. Deep scan opens
each article page in the background, one every few seconds (5 s by default; set it in
Settings), and saves the result, so a stopped scan resumes where it stopped and each
article is read only once. If Scholar shows a CAPTCHA the scan stops; solve it on a
Scholar page and resume later.

## Install (developer mode)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. Open a Google Scholar profile. The panel appears above the article list.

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

Developed by Syed Tahir Ali Shah — [LinkedIn](https://pt.linkedin.com/in/syed-tahir-ali-shah-a1582897).
