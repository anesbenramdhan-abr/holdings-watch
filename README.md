# Holdings Watch

Family dashboard to track our investments (stocks and ETFs today, real estate and more to come), backed by a private Google Sheet.

BEN RAMDHAN Family: Yasmine, Anas & Baya, Hedi.

**Live site:** https://anesbenramdhan-abr.github.io/holdings-watch/

## Files

| File | Purpose |
|---|---|
| `index.html` | The dashboard: a single static page (Chart.js), served by GitHub Pages. |
| `apps-script/update-prices.gs` | Google Apps Script bound to the sheet: setup, daily price history (Yahoo Finance) and the JSON API used by the site. |

## Portfolios

The site shows one tab per portfolio: **PEA — ANAS** (default), **CTO**, and **Immobilier** (coming soon).
Each transaction is assigned to a portfolio through the `Portefeuille` column of the `Transactions` sheet
(`PEA` or `CTO`; empty means `PEA`). Cash balances live in `Paramètres` as `liquidites_pea` and `liquidites_cto`.
The active tab is kept in the URL hash (`#pea`, `#cto`), so each portfolio can be bookmarked.

## How it works

1. The Google Sheet stays private. It holds five tabs: `Transactions`, `Actifs` (assets), `Positions`, `Cours` (price history) and `Paramètres` (settings).
2. The Apps Script is deployed as a web app. `doGet` returns the sheet data as JSON, only when the request carries the API key stored in `Paramètres > api_key`.
3. `index.html` asks for that key once, keeps it in the browser's `localStorage`, calls the web app and computes, in the browser:
   - portfolio value, unrealized gain/loss (average cost method),
   - 1-month and year-to-date performance (time-weighted, deposits excluded),
   - portfolio vs. MSCI World chart (base 100), allocation by asset and by class.
4. Today's prices come from `GOOGLEFINANCE`; history comes from `updatePrices()` (Yahoo Finance).

## Setup

1. In the sheet, open **Extensions > Apps Script**, paste `apps-script/update-prices.gs` and run `setupSpreadsheet` once.
2. **Deploy > New deployment > Web app**, execute as *Me*, access *Anyone*. Copy the `/exec` URL into `CONFIG.API_URL` in `index.html`.
3. Open the site and enter the key from `Paramètres > api_key`.
4. Optional: run **📈 PEA > Activer la mise à jour quotidienne** in the sheet to refresh prices every evening.

Without a valid key, the page only shows demo data.
