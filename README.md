# PEA Tracker

Performance dashboard for an ETF portfolio held in a French PEA, backed by a Google Sheet.

**Live site:** https://anesbenramdhan-abr.github.io/pea-tracker/

## Files

| File | Purpose |
|---|---|
| `index.html` | The dashboard: a single static page (Chart.js), served by GitHub Pages. |
| `apps-script/update-prices.gs` | Google Apps Script that downloads daily closing prices into the sheet's `Cours` tab. |

## How it works

1. The Google Sheet holds four tabs: `Actifs` (assets), `Transactions`, `Cours` (price history) and `Paramètres` (settings).
2. `index.html` reads those tabs through Google's `gviz` JSON endpoint and computes, in the browser:
   - portfolio value, unrealized gain/loss (average cost method),
   - 1-month and year-to-date performance (time-weighted, deposits excluded),
   - portfolio vs. MSCI World chart (base 100), allocation by asset and by class.
3. Today's prices come from `GOOGLEFINANCE`; history comes from the Apps Script (Yahoo Finance), since Google does not expose `GOOGLEFINANCE` history outside the sheet.

## Setup

1. Share the Google Sheet as **Anyone with the link: Viewer**.
2. Set the sheet ID in `CONFIG.SHEET_ID` at the top of `index.html`.
3. In the sheet, open **Extensions > Apps Script**, paste `apps-script/update-prices.gs`, save, reload the sheet, then run **📈 PEA > Mettre à jour les cours** and **Activer la mise à jour quotidienne**.

If the sheet cannot be read, the page falls back to demo data and shows a warning banner.

## Privacy note

Anyone with the sheet link (which is in `index.html`) can read the portfolio data.
