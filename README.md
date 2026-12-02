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

## Cash flow and projections

Each portfolio shows what would be left in hand if everything were sold today: market value,
minus one sell order per line (brokerage fees), minus closing fees, minus tax. The tax follows the
2026 French rules: PEA under 5 years = flat tax 31.4 % on (value − total deposits), PEA over 5 years =
social charges 18.6 % only, CTO = flat tax 31.4 % on (sale price − cost price).
A projection at 5, 10, 15 and 20 years simulates monthly contributions, a constant yearly return and
yearly custody fees; return and monthly amount can be changed on the page.
Deposits live in the `Versements` sheet; fees, tax rates and assumptions in `Paramètres`
(`frais_ordre_*`, `droits_garde_*`, `frais_cloture_*`, `taux_pfu`, `taux_prelevements_sociaux`,
`date_ouverture_pea`, `rendement_annuel`, `versement_mensuel_*`).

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
