/**
 * Personal Dashboard — Google Apps Script bridge.
 *
 * Paste this whole file into your sheet: Extensions → Apps Script.
 * See apps-script/SETUP.md for the step-by-step guide.
 *
 * Sheet layout it expects: one tab per year ("2026", "2027", …), with a
 * header row containing Date, Day, Item, Notes (any order, any case).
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
        case 'delete': deleteItem_(body, tz); return { ok: true };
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
    var cols = columns_(sheet);
    var values = sheet.getDataRange().getValues();
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var date = toDateString_(row[cols.date], tz);
      var title = String(row[cols.item] == null ? '' : row[cols.item]).trim();
      if (!date || !title || date < from || date > to) continue;
      items.push({
        id: sheet.getName() + ':' + (r + 1),
        date: date,
        item: title,
        notes: cols.notes >= 0 ? String(row[cols.notes] || '') : ''
      });
    }
  }
  items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return items;
}

function addItem_(body, tz) {
  var date = validDate_(body.date);
  var title = requireText_(body.item);
  var sheet = yearSheet_(date.slice(0, 4));
  var cols = columns_(sheet);
  var values = sheet.getDataRange().getValues();

  // Insert after the last row whose date is <= the new date, keeping the tab in date order.
  var insertAt = values.length + 1;
  for (var r = 1; r < values.length; r++) {
    var d = toDateString_(values[r][cols.date], tz);
    if (d && d > date) { insertAt = r + 1; break; }
  }
  if (insertAt <= values.length) sheet.insertRowBefore(insertAt);
  writeRow_(sheet, insertAt, cols, date, title, body.notes);
  return { id: sheet.getName() + ':' + insertAt, date: date, item: title, notes: body.notes || '' };
}

function updateItem_(body, tz) {
  var found = findRow_(body, tz);
  var date = validDate_(body.date);
  var title = requireText_(body.item);
  if (date.slice(0, 4) !== found.sheet.getName()) {
    // Moved to a different year: delete here, add in the right tab.
    found.sheet.deleteRow(found.row);
    return addItem_(body, tz);
  }
  writeRow_(found.sheet, found.row, found.cols, date, title, body.notes);
  return { id: body.id, date: date, item: title, notes: body.notes || '' };
}

function deleteItem_(body, tz) {
  var found = findRow_(body, tz);
  found.sheet.deleteRow(found.row);
}

/** Finds the row for an id, and double-checks it still holds the expected item. */
function findRow_(body, tz) {
  var parts = String(body.id || '').split(':');
  var sheet = SpreadsheetApp.getActive().getSheetByName(parts[0]);
  var row = Number(parts[1]);
  if (!sheet || !(row > 1)) throw new Error('Item not found');
  var cols = columns_(sheet);
  var values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  var currentTitle = String(values[cols.item] || '').trim();
  if (body.original && currentTitle !== String(body.original).trim()) {
    throw new Error('This item changed in the sheet. Refresh and try again.');
  }
  return { sheet: sheet, row: row, cols: cols };
}

function writeRow_(sheet, row, cols, date, title, notes) {
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var d = Utilities.parseDate(date, tz, 'yyyy-MM-dd'); // midnight in the sheet's time zone
  sheet.getRange(row, cols.date + 1).setValue(d);
  if (cols.day >= 0) {
    var dayCell = sheet.getRange(row, cols.day + 1);
    if (!dayCell.getFormula()) dayCell.setValue(Utilities.formatDate(d, tz, 'EEEE'));
  }
  sheet.getRange(row, cols.item + 1).setValue(title);
  if (cols.notes >= 0) sheet.getRange(row, cols.notes + 1).setValue(notes || '');
}

/* ---------- Helpers ---------- */

function yearSheet_(year) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(year);
  if (!sheet) {
    sheet = ss.insertSheet(year);
    sheet.getRange(1, 1, 1, 4).setValues([['Date', 'Day of Week', 'Item', 'Notes']]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Works out which column is which from the header row. Falls back to A–D. */
function columns_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var cols = {};
  Object.keys(HEADER_ALIASES).forEach(function (k) {
    cols[k] = -1;
    for (var i = 0; i < headers.length; i++) {
      if (HEADER_ALIASES[k].indexOf(headers[i]) >= 0) { cols[k] = i; break; }
    }
  });
  if (cols.date < 0) cols.date = 0;
  if (cols.item < 0) cols.item = 2;
  if (cols.day < 0 && headers[1] !== undefined && cols.item !== 1) cols.day = 1;
  if (cols.notes < 0 && lastCol > 3) cols.notes = 3;
  return cols;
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
