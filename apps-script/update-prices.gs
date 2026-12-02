/**
 * PEA tracker – Google Apps Script (bound to the spreadsheet)
 * -----------------------------------------------------------
 * 1. setupSpreadsheet()  : one-off, builds the tabs, formulas and initial data.
 * 2. updatePrices()      : downloads daily closing prices (Yahoo Finance) into "Cours".
 * 3. doGet(e)            : JSON API read by the website (deploy as a web app).
 *
 * The spreadsheet itself stays private. The website only gets data through the
 * web app, and only when it sends the API key stored in "Paramètres" > api_key.
 */

// Sheet tab names (French, as displayed in the spreadsheet).
const SHEET_TRANSACTIONS = 'Transactions';
const SHEET_ASSETS = 'Actifs';
const SHEET_POSITIONS = 'Positions';
const SHEET_PRICES = 'Cours';
const SHEET_SETTINGS = 'Paramètres';
const SHEET_EXPOSURES = 'Expositions';
const BENCHMARK_COLUMN = 'BENCHMARK';
// Every tab is exposed to the API except these (formulas only).
const API_EXCLUDED_TABS = [SHEET_POSITIONS];
const HIDDEN_SETTINGS = ['api_key'];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📈 PEA')
    .addItem('Mettre à jour les cours', 'updatePrices')
    .addItem('Activer la mise à jour quotidienne', 'installDailyTrigger')
    .addToUi();
}

/* ======================= Web API ======================= */

/** GET ?key=... → { updatedAt, tabs: { Actifs: [...], Transactions: [...], ... } } */
function doGet(e) {
  const settings = readSettings_();
  const key = e && e.parameter ? e.parameter.key : '';
  if (!settings.api_key || key !== String(settings.api_key)) {
    return json_({ error: 'unauthorized' });
  }
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const tabs = {};
  ss.getSheets().forEach(sheet => {
    const name = sheet.getName();
    if (API_EXCLUDED_TABS.includes(name)) return;
    const values = sheet.getDataRange().getValues();
    const header = values[0].map(h => String(h).trim());
    tabs[name] = values.slice(1)
      .filter(row => row.some(v => v !== '' && v !== null))
      .map(row => {
        const obj = {};
        header.forEach((h, i) => {
          if (!h) return;
          const v = row[i];
          obj[h] = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v;
        });
        return obj;
      })
      .filter(obj => !(name === SHEET_SETTINGS && HIDDEN_SETTINGS.includes(String(obj['Clé']))));
  });
  return json_({ updatedAt: new Date().toISOString(), tabs: tabs });
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ======================= Prices ======================= */

/** Reads the settings tab as a { key: value } object. */
function readSettings_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_SETTINGS);
  const rows = sheet.getDataRange().getValues().slice(1);
  const settings = {};
  rows.forEach(r => { if (r[0]) settings[String(r[0]).trim()] = r[1]; });
  return settings;
}

/** Fetches daily closes for one Yahoo ticker: { 'yyyy-mm-dd': price } */
function fetchYahooCloses_(ticker, startDate) {
  const period1 = Math.floor(startDate.getTime() / 1000);
  const period2 = Math.floor(Date.now() / 1000) + 86400;
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(ticker) +
    '?period1=' + period1 + '&period2=' + period2 + '&interval=1d&events=div%2Csplit';

  let response;
  for (let attempt = 0; attempt < 3; attempt++) {
    response = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }
    });
    if (response.getResponseCode() === 200) break;
    Utilities.sleep(1500 * (attempt + 1));
  }
  if (response.getResponseCode() !== 200) {
    throw new Error('Yahoo rejected ' + ticker + ' (HTTP ' + response.getResponseCode() + ')');
  }

  const json = JSON.parse(response.getContentText());
  const result = json.chart && json.chart.result && json.chart.result[0];
  if (!result || !result.timestamp) throw new Error('No data for ' + ticker);

  const closes = result.indicators.quote[0].close;
  const timeZone = result.meta.exchangeTimezoneName || 'Europe/Paris';
  const out = {};
  result.timestamp.forEach((ts, i) => {
    if (closes[i] == null) return;
    const day = Utilities.formatDate(new Date(ts * 1000), timeZone, 'yyyy-MM-dd');
    out[day] = Math.round(closes[i] * 10000) / 10000;
  });
  return out;
}

/** Rebuilds the prices tab from Yahoo Finance. */
function updatePrices() {
  const ss = SpreadsheetApp.getActive();
  const settings = readSettings_();

  let startDate = settings['date_debut_historique'];
  startDate = startDate instanceof Date ? startDate : new Date(startDate || '2020-01-01');

  const assetRows = ss.getSheetByName(SHEET_ASSETS).getDataRange().getValues();
  const header = assetRows[0].map(String);
  const iTicker = header.indexOf('Ticker');
  const iYahoo = header.indexOf('Ticker Yahoo');
  const instruments = assetRows.slice(1)
    .filter(r => r[iTicker] && r[iYahoo])
    .map(r => ({ column: String(r[iTicker]).trim(), yahoo: String(r[iYahoo]).trim() }));
  if (settings['benchmark_yahoo']) {
    instruments.push({ column: BENCHMARK_COLUMN, yahoo: String(settings['benchmark_yahoo']).trim() });
  }

  const series = {};
  const allDays = new Set();
  instruments.forEach(inst => {
    series[inst.column] = fetchYahooCloses_(inst.yahoo, startDate);
    Object.keys(series[inst.column]).forEach(d => allDays.add(d));
  });

  // Align every series on the union of dates, forward-filling gaps.
  const days = Array.from(allDays).sort();
  const lastKnown = {};
  const rows = days.map(day => {
    const [y, m, d] = day.split('-').map(Number);
    const row = [new Date(y, m - 1, d)];
    instruments.forEach(inst => {
      const price = series[inst.column][day];
      if (price != null) lastKnown[inst.column] = price;
      row.push(lastKnown[inst.column] != null ? lastKnown[inst.column] : '');
    });
    return row;
  });

  const sheet = ss.getSheetByName(SHEET_PRICES);
  sheet.clearContents();
  const headerRow = ['Date'].concat(instruments.map(inst => inst.column));
  sheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]);
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, headerRow.length).setValues(rows);
    sheet.getRange(2, 1, rows.length, 1).setNumberFormat('yyyy-mm-dd');
    sheet.getRange(2, 2, rows.length, headerRow.length - 1).setNumberFormat('0.0000');
  }
  ss.toast(rows.length + ' jours de cours mis à jour.', 'Suivi PEA', 5);
}

/** Runs updatePrices every evening, after Euronext closes. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'updatePrices')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('updatePrices').timeBased().everyDays(1).atHour(19).create();
  SpreadsheetApp.getActive().toast('Mise à jour quotidienne activée (vers 19 h).', 'Suivi PEA', 5);
}

/* ======================= One-off setup ======================= */

/** Builds every tab with headers, formulas, formats and the initial portfolio data. */
function setupSpreadsheet() {
  const ss = SpreadsheetApp.getActive();
  ss.rename('Suivi PEA – ETFs');
  // Formulas below use US syntax (commas): write them in en_US, then switch to fr_FR.
  ss.setSpreadsheetLocale('en_US');
  ss.setSpreadsheetTimeZone('Europe/Paris');

  const sheetFor = (name, index) => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name, index);
    sh.clear();
    return sh;
  };
  const styleHeader = (sh, width) => {
    sh.getRange(1, 1, 1, width).setFontWeight('bold').setFontColor('#ffffff').setBackground('#403b8c');
    sh.setFrozenRows(1);
  };

  // Transactions: one row per executed order.
  const tx = sheetFor(SHEET_TRANSACTIONS, 0);
  tx.getRange(1, 1, 1, 9).setValues([['Date', 'Ticker', 'Type', 'Quantité', 'Prix unitaire (€)', 'Frais (€)', 'Montant (€)', 'Note', 'Portefeuille']]);
  // Personal transactions are entered directly in the sheet (not stored in this repository).
  tx.getRange('G1').setFormula('={"Montant (€)";ARRAYFORMULA(IF(LEN(B2:B),IF(C2:C="Vente",-1,1)*D2:D*E2:E+F2:F,))}');
  tx.getRange('A2:A').setNumberFormat('yyyy-mm-dd');
  tx.getRange('E2:G').setNumberFormat('#,##0.00##');
  tx.getRange('C2:C1000').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Achat', 'Vente'], true).build());
  styleHeader(tx, 8);
  tx.setColumnWidths(1, 7, 120);
  tx.setColumnWidth(8, 360);

  // Assets: one row per ETF, live price from GOOGLEFINANCE.
  const assets = sheetFor(SHEET_ASSETS, 1);
  assets.getRange(1, 1, 1, 8).setValues([['Ticker', 'Nom', 'ISIN', 'Catégorie', 'Ticker Yahoo', 'Ticker Google', 'Cours actuel (€)', 'Couleur']]);
  // Holdings are entered directly in the sheet (not stored in this repository).
  const livePrice = [];
  for (let r = 2; r <= 20; r++) livePrice.push(['=IF(F' + r + '="","",IFERROR(GOOGLEFINANCE(F' + r + '),""))']);
  assets.getRange(2, 7, livePrice.length, 1).setFormulas(livePrice).setNumberFormat('#,##0.00##');
  styleHeader(assets, 8);
  assets.setColumnWidth(2, 320);

  // Positions: summary computed with formulas (average cost method).
  const pos = sheetFor(SHEET_POSITIONS, 2);
  pos.getRange(1, 1, 1, 10).setValues([['Ticker', 'Nom', 'Catégorie', 'Quantité', 'PRU (€)', 'Investi (€)', 'Cours (€)', 'Valeur (€)', '+/- value (€)', 'Rendement']]);
  const posFormulas = [];
  for (let r = 2; r <= 21; r++) {
    const buys = 'SUMIFS(Transactions!D:D,Transactions!B:B,$A' + r + ',Transactions!C:C,"Achat")';
    const sells = 'SUMIFS(Transactions!D:D,Transactions!B:B,$A' + r + ',Transactions!C:C,"Vente")';
    const cost = 'SUMIFS(Transactions!G:G,Transactions!B:B,$A' + r + ',Transactions!C:C,"Achat")';
    posFormulas.push([
      '=IF(Actifs!A' + r + '="","",Actifs!A' + r + ')',
      '=IF($A' + r + '="","",Actifs!B' + r + ')',
      '=IF($A' + r + '="","",Actifs!D' + r + ')',
      '=IF($A' + r + '="","",' + buys + '-' + sells + ')',
      '=IF($A' + r + '="","",IFERROR(' + cost + '/' + buys + ',0))',
      '=IF($A' + r + '="","",D' + r + '*E' + r + ')',
      '=IF($A' + r + '="","",Actifs!G' + r + ')',
      '=IF(OR($A' + r + '="",G' + r + '=""),"",D' + r + '*G' + r + ')',
      '=IF(H' + r + '="","",H' + r + '-F' + r + ')',
      '=IF(OR(H' + r + '="",F' + r + '=0),"",I' + r + '/F' + r + ')'
    ]);
  }
  pos.getRange(2, 1, posFormulas.length, 10).setFormulas(posFormulas);
  pos.getRange('A22').setValue('Total');
  pos.getRange('F22:J22').setFormulas([['=SUM(F2:F21)', '', '=SUM(H2:H21)', '=SUM(I2:I21)', '=IF(F22=0,"",I22/F22)']]);
  pos.getRange('A22:J22').setFontWeight('bold');
  pos.getRange('E2:I22').setNumberFormat('#,##0.00');
  pos.getRange('J2:J22').setNumberFormat('0.00%');
  styleHeader(pos, 10);
  pos.setColumnWidth(2, 320);

  // Prices: filled by updatePrices().
  const prices = sheetFor(SHEET_PRICES, 3);
  prices.getRange(1, 1).setValue('Date');
  styleHeader(prices, 1);

  // Settings.
  const settings = sheetFor(SHEET_SETTINGS, 4);
  settings.getRange(1, 1, 7, 3).setValues([
    ['Clé', 'Valeur', 'Description'],
    ['titre', 'Mon PEA', 'Titre affiché sur le site'],
    ['benchmark_nom', 'MSCI World', "Nom de l'indice de comparaison"],
    ['benchmark_yahoo', 'CW8.PA', "Ticker Yahoo de l'indice de comparaison (ETF MSCI World coté en euros)"],
    ['liquidites_pea', 0, 'Solde espèces du PEA (€), à mettre à jour à la main'],
    ['liquidites_cto', 0, 'Solde espèces du CTO (€), à mettre à jour à la main'],
    ['date_debut_historique', new Date(2024, 0, 1), "Date de départ de l'historique téléchargé par updatePrices"],
    ['api_key', Utilities.getUuid(), 'Clé à saisir une fois sur le site. Ne pas partager.']
  ]);
  settings.getRange('B6').setNumberFormat('yyyy-mm-dd');
  settings.getRange('B2:B7').setBackground('#fff8cc');
  styleHeader(settings, 3);
  settings.setColumnWidth(1, 180);
  settings.setColumnWidth(2, 300);
  settings.setColumnWidth(3, 460);

  // Remove the default empty tab if it is still there.
  ['Feuille 1', 'Sheet1', 'Feuille1'].forEach(n => {
    const sh = ss.getSheetByName(n);
    if (sh && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });

  SpreadsheetApp.flush();
  ss.setSpreadsheetLocale('fr_FR');

  updatePrices();
}

/* ======================= Geographic exposures ======================= */

/**
 * One-off: creates the "Expositions" tab with the country / region weights of each ETF.
 * Weights come from each ETF's monthly factsheet; update them when new factsheets are published.
 */
function setupExposures() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEET_EXPOSURES);
  if (!sh) sh = ss.insertSheet(SHEET_EXPOSURES, 4);
  sh.clear();

  // Fill with your own ETFs: [ticker, country, region, weight (0-1), source].
  const rows = [];
  if (!rows.length) return;

  sh.getRange(1, 1, 1, 6).setValues([['Ticker', 'Pays', 'Région', 'Poids', 'Source', 'Valeur exposée (€)']]);
  sh.getRange(2, 1, rows.length, 5).setValues(rows);

  // Formulas use US syntax: write them in en_US, then restore the French locale.
  const locale = ss.getSpreadsheetLocale();
  ss.setSpreadsheetLocale('en_US');
  const formulas = rows.map((_, i) => {
    const r = i + 2;
    return ['=IF(A' + r + '="","",D' + r + '*SUMIFS(Positions!$H:$H,Positions!$A:$A,A' + r + '))'];
  });
  sh.getRange(2, 6, formulas.length, 1).setFormulas(formulas);
  SpreadsheetApp.flush();
  ss.setSpreadsheetLocale(locale);

  sh.getRange(2, 4, rows.length, 1).setNumberFormat('0.00%');
  sh.getRange(2, 6, rows.length, 1).setNumberFormat('#,##0.00');
  sh.getRange(1, 1, 1, 6).setFontWeight('bold').setFontColor('#ffffff').setBackground('#403b8c');
  sh.setFrozenRows(1);
  sh.setColumnWidth(2, 190);
  sh.setColumnWidth(3, 190);
  sh.setColumnWidth(5, 420);
  sh.setColumnWidth(6, 150);
}


/**
 * One-off: adds the "Versements" tab (cash deposited on each account) and the
 * parameters used for the "net if sold today" figure and the projections.
 * Fill "Versements" and "date_ouverture_pea" with your own data afterwards.
 */
function setupCashflow() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName('Versements') || ss.insertSheet('Versements');
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, 4).setValues([['Date', 'Portefeuille', 'Montant (€)', 'Note']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const params = [
    ['date_ouverture_pea', '', "Date d'ouverture du PEA : exonération d'impôt sur le revenu après 5 ans"],
    ['taux_pfu', 0.314, 'Flat tax 2026 : 12,8 % impôt sur le revenu + 18,6 % prélèvements sociaux'],
    ['taux_prelevements_sociaux', 0.186, 'Prélèvements sociaux 2026 (PEA de plus de 5 ans)'],
    ['frais_ordre_pct_pea', 0.005, 'Courtage en % du montant de l\'ordre'],
    ['frais_ordre_fixe_pea', 0, 'Frais fixe par ordre sous le seuil (€)'],
    ['frais_ordre_seuil_pea', 0, 'Seuil du frais fixe (€)'],
    ['frais_ordre_min_pea', 0, 'Minimum par ordre (€)'],
    ['frais_cloture_pea', 0, 'Frais de clôture du PEA (€)'],
    ['droits_garde_pct_pea', 0.004, 'Droits de garde annuels en % de la valeur (plafond légal 0,40 %)'],
    ['droits_garde_ligne_pea', 5, 'Droits de garde annuels par ligne (plafond légal 5 €)'],
    ['frais_ordre_pct_cto', 0.006, 'Courtage en % au-delà du seuil'],
    ['frais_ordre_fixe_cto', 1.99, 'Frais fixe par ordre sous le seuil (€)'],
    ['frais_ordre_seuil_cto', 500, 'Seuil du frais fixe (€)'],
    ['frais_ordre_min_cto', 0, 'Minimum par ordre (€)'],
    ['frais_cloture_cto', 0, 'Frais de clôture du CTO (€)'],
    ['droits_garde_pct_cto', 0, 'Droits de garde annuels en %'],
    ['droits_garde_ligne_cto', 0, 'Droits de garde annuels par ligne (€)'],
    ['rendement_annuel', 0.07, 'Hypothèse de rendement annuel brut pour les projections'],
    ['versement_mensuel_pea', 0, 'Versement mensuel prévu sur le PEA (projection)'],
    ['versement_mensuel_cto', 0, 'Versement mensuel prévu sur le CTO (projection)']
  ];
  const ps = ss.getSheetByName(SHEET_SETTINGS);
  const existing = ps.getDataRange().getValues().map(r => String(r[0]).trim());
  params.forEach(p => { if (!existing.includes(p[0])) ps.appendRow(p); });
}
