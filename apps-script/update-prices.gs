/**
 * PEA tracker – price history updater
 * -----------------------------------
 * Paste into the Google Sheet: Extensions > Apps Script.
 *
 * Downloads daily closing prices (Yahoo Finance) for every ETF listed in the
 * "Actifs" tab ("Ticker Yahoo" column) plus the benchmark
 * ("Paramètres" > benchmark_yahoo), then rewrites the whole "Cours" tab.
 *
 * Why a script? GOOGLEFINANCE returns today's price, but Google blocks external
 * access to its historical data, so the website could not draw the chart.
 * This script stores the history as plain values instead.
 */

// Sheet tab names (French, as displayed in the spreadsheet).
const SHEET_ASSETS = 'Actifs';
const SHEET_PRICES = 'Cours';
const SHEET_SETTINGS = 'Paramètres';
const BENCHMARK_COLUMN = 'BENCHMARK';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📈 PEA')
    .addItem('Mettre à jour les cours', 'updatePrices')
    .addItem('Activer la mise à jour quotidienne', 'installDailyTrigger')
    .addToUi();
}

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

/** Entry point: rebuilds the prices tab. */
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
