/**
 * Personal Dashboard — Google Apps Script bridge.
 *
 * Paste this whole file into your sheet: Extensions → Apps Script.
 * See apps-script/SETUP.md for the step-by-step guide.
 *
 * Sheet layout it expects: one tab per year ("2026", "2027", …), with a
 * header row (within the top 10 rows) containing Date, Day of Week, Event/Item
 * and Notes. Only those columns are ever shifted when adding or deleting.
 */

var HEADER_ALIASES = {
  date: ['date'],
  day: ['day', 'day of week', 'weekday', 'dow'],
  item: ['item', 'items', 'event', 'title', 'what'],
  notes: ['notes', 'note', 'details', 'description']
};

/* ---------- One-time setup helpers (run these from the editor) ---------- */

/** Creates a new access key and prints it. Run once per person/device group. */
function createAccessKey() {
  var key = Utilities.getUuid().replace(/-/g, '');
  var props = PropertiesService.getScriptProperties();
  var keys = getKeys_();
  keys.push(key);
  props.setProperty('ACCESS_KEYS', keys.join(','));
  Logger.log('New access key (copy this into the dashboard settings):\n' + key);
  return key;
}

/** Revokes every access key. Run createAccessKey() again afterwards. */
function revokeAllKeys() {
  PropertiesService.getScriptProperties().deleteProperty('ACCESS_KEYS');
  Logger.log('All access keys revoked.');
}

/* ---------- Web endpoints ---------- */

function doGet(e) {
  return handle_(function () {
    var p = (e && e.parameter) || {};
    checkKey_(p.key);
    if (p.action === 'ping') return { ok: true };
    var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
    var today = todayString_(tz);
    var from = p.from || addDays_(today, -1);
    var to = p.to || addDays_(today, 60);
    return { ok: true, today: today, timezone: tz, items: listItems_(from, to, tz) };
  });
}

function doPost(e) {
  return handle_(function () {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkKey_(body.key);
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
      switch (body.action) {
        case 'add': return { ok: true, item: addItem_(body, tz) };
        case 'update': return { ok: true, item: updateItem_(body, tz) };
        case 'delete': deleteItem_(body); return { ok: true };
        default: throw new Error('Unknown action');
      }
    } finally {
      lock.releaseLock();
    }
  });
}

/* ---------- Core logic ---------- */

function listItems_(from, to, tz) {
  var ss = SpreadsheetApp.getActive();
  var items = [];
  var y1 = Number(from.slice(0, 4)), y2 = Number(to.slice(0, 4));
  for (var y = y1; y <= y2; y++) {
    var sheet = ss.getSheetByName(String(y));
    if (!sheet) continue;
    var L = layout_(sheet);
    var values = sheet.getDataRange().getValues();
    for (var r = L.headerRow; r < values.length; r++) { // r is 0-based, so this starts on the row after the headers
      var row = values[r];
      var date = toDateString_(row[L.cols.date], tz);
      var title = String(row[L.cols.item] == null ? '' : row[L.cols.item]).trim();
      if (!date || !title || date < from || date > to) continue;
      items.push({
        id: sheet.getName() + ':' + (r + 1),
        date: date,
        item: title,
        notes: L.cols.notes >= 0 ? String(row[L.cols.notes] || '').trim() : ''
      });
    }
  }
  items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return items;
}

function addItem_(body, tz) {
  var date = validDate_(body.date);
  var title = requireText_(body.item);
  var sheet = yearSheet_(date.slice(0, 4), tz);
  var L = layout_(sheet);
  var values = sheet.getDataRange().getValues();
  var last = lastDataRow_(values, L);

  // Insert after the last row whose date is <= the new date, keeping the tab in date order.
  var insertAt = last + 1;
  for (var r = L.headerRow + 1; r <= last; r++) {
    var d = toDateString_(values[r - 1][L.cols.date], tz);
    if (d && d > date) { insertAt = r; break; }
  }
  if (insertAt <= last) {
    // Shift only the calendar columns down, so anything beside them (like the weekday lookup table) stays put.
    blockRange_(sheet, L, insertAt).insertCells(SpreadsheetApp.Dimension.ROWS);
  } else if (insertAt > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), 50);
  }
  writeRow_(sheet, insertAt, L, date, title, body.notes, true, tz);
  return { id: sheet.getName() + ':' + insertAt, date: date, item: title, notes: body.notes || '' };
}

function updateItem_(body, tz) {
  var found = findRow_(body);
  var date = validDate_(body.date);
  var title = requireText_(body.item);
  if (date.slice(0, 4) !== found.sheet.getName()) {
    // Moved to a different year: remove it here, add it in that year's tab.
    blockRange_(found.sheet, found.L, found.row).deleteCells(SpreadsheetApp.Dimension.ROWS);
    return addItem_(body, tz);
  }
  writeRow_(found.sheet, found.row, found.L, date, title, body.notes, false, tz);
  return { id: body.id, date: date, item: title, notes: body.notes || '' };
}

function deleteItem_(body) {
  var found = findRow_(body);
  blockRange_(found.sheet, found.L, found.row).deleteCells(SpreadsheetApp.Dimension.ROWS);
}

/** Finds the row for an id, and double-checks it still holds the expected item. */
function findRow_(body) {
  var parts = String(body.id || '').split(':');
  var sheet = SpreadsheetApp.getActive().getSheetByName(parts[0]);
  if (!sheet) throw new Error('Item not found');
  var L = layout_(sheet);
  var row = Number(parts[1]);
  if (!(row > L.headerRow) || row > sheet.getMaxRows()) throw new Error('Item not found');
  var current = String(sheet.getRange(row, L.cols.item + 1).getValue() || '').trim();
  if (current !== String(body.original || '').trim()) {
    throw new Error('This item changed in the sheet. Refresh and try again.');
  }
  return { sheet: sheet, row: row, L: L };
}

function writeRow_(sheet, row, L, date, title, notes, isNew, tz) {
  var d = Utilities.parseDate(date, tz, 'yyyy-MM-dd'); // midnight in the sheet's time zone
  sheet.getRange(row, L.cols.date + 1).setValue(d);
  if (L.cols.day >= 0) {
    var dayCell = sheet.getRange(row, L.cols.day + 1);
    if (isNew || !dayCell.getFormula()) {
      // Reuse the weekday formula from a neighbouring row if there is one; otherwise write the name.
      var formula = '';
      [row + 1, row - 1].forEach(function (r) {
        if (!formula && r > L.headerRow && r <= sheet.getMaxRows()) {
          formula = sheet.getRange(r, L.cols.day + 1).getFormulaR1C1();
        }
      });
      if (formula) dayCell.setFormulaR1C1(formula);
      else dayCell.setValue(Utilities.formatDate(d, tz, 'EEEE'));
    }
  }
  sheet.getRange(row, L.cols.item + 1).setValue(title);
  if (L.cols.notes >= 0) sheet.getRange(row, L.cols.notes + 1).setValue(notes || '');
}

/* ---------- Helpers ---------- */

/** The year's tab, created from the latest year tab's layout if it doesn't exist yet. */
function yearSheet_(year, tz) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(year);
  if (sheet) return sheet;
  var years = ss.getSheets().map(function (s) { return s.getName(); })
    .filter(function (n) { return /^\d{4}$/.test(n); }).sort();
  if (!years.length) {
    sheet = ss.insertSheet(year);
    sheet.getRange(1, 1, 1, 4).setValues([['Date', 'Day of Week', 'Item', 'Notes']]).setFontWeight('bold');
    return sheet;
  }
  var template = ss.getSheetByName(years[years.length - 1]);
  sheet = template.copyTo(ss).setName(year);
  var L = layout_(sheet);
  var last = lastDataRow_(sheet.getDataRange().getValues(), L);
  if (last > L.headerRow) {
    sheet.getRange(L.headerRow + 1, L.firstCol + 1, last - L.headerRow, L.width).clearContent();
  }
  return sheet;
}

/**
 * Works out where the headers are (the first of the top 10 rows with a "Date" cell)
 * and which column is which.
 */
function layout_(sheet) {
  var top = sheet.getRange(1, 1, Math.min(10, sheet.getMaxRows()), Math.max(sheet.getLastColumn(), 1)).getValues();
  var headerRow = 1, headers = top[0];
  for (var r = 0; r < top.length; r++) {
    var norm = top[r].map(function (h) { return String(h).trim().toLowerCase(); });
    if (norm.indexOf('date') >= 0) { headerRow = r + 1; headers = norm; break; }
  }
  headers = headers.map(function (h) { return String(h).trim().toLowerCase(); });
  var cols = {};
  Object.keys(HEADER_ALIASES).forEach(function (k) {
    cols[k] = -1;
    for (var i = 0; i < headers.length; i++) {
      if (HEADER_ALIASES[k].indexOf(headers[i]) >= 0) { cols[k] = i; break; }
    }
  });
  if (cols.date < 0) cols.date = 0;
  if (cols.item < 0) throw new Error('Could not find an "Event" or "Item" column in tab ' + sheet.getName());
  var used = [cols.date, cols.day, cols.item, cols.notes].filter(function (c) { return c >= 0; });
  var firstCol = Math.min.apply(null, used), lastCol = Math.max.apply(null, used);
  return { headerRow: headerRow, cols: cols, firstCol: firstCol, width: lastCol - firstCol + 1 };
}

/** The calendar columns of one row (e.g. B:E), and nothing beside them. */
function blockRange_(sheet, L, row) {
  return sheet.getRange(row, L.firstCol + 1, 1, L.width);
}

/** Last row (1-based) with a date or an item in it. */
function lastDataRow_(values, L) {
  for (var r = values.length - 1; r >= L.headerRow; r--) {
    var v = values[r];
    if (String(v[L.cols.date] || '').trim() || String(v[L.cols.item] || '').trim()) return r + 1;
  }
  return L.headerRow;
}

/** Turns a cell value (real date or text) into "yyyy-MM-dd", or '' if it isn't a date. */
function toDateString_(v, tz) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  var s = String(v || '').trim();
  if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/); // US style M/D/YYYY
  if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad_(m[1]) + '-' + pad_(m[2]);
  var d = new Date(s);
  return isNaN(d) ? '' : Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}

function todayString_(tz) { return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'); }

function addDays_(dateStr, n) {
  var p = dateStr.split('-');
  var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n));
  return d.toISOString().slice(0, 10);
}

function validDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) throw new Error('Invalid date');
  return s;
}

function requireText_(s) {
  var t = String(s || '').trim();
  if (!t) throw new Error('Item text is required');
  return t;
}

function pad_(n) { return ('0' + n).slice(-2); }

function getKeys_() {
  var raw = PropertiesService.getScriptProperties().getProperty('ACCESS_KEYS') || '';
  return raw.split(',').filter(String);
}

function checkKey_(key) {
  var keys = getKeys_();
  if (!keys.length) throw new Error('No access key set up yet. Run createAccessKey() in the script editor.');
  if (!key || keys.indexOf(String(key)) < 0) throw new Error('Wrong access key');
}

function handle_(fn) {
  var result;
  try { result = fn(); } catch (err) { result = { ok: false, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
