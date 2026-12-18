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

/** Creates the "To Do" tab with checkboxes and dropdowns. Safe to run again. */
function setupTodoTab() {
  todoSheet_();
  Logger.log('The "' + TODO_SHEET + '" tab is ready.');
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
    return { ok: true, today: today, timezone: tz, items: listItems_(from, to, tz), todos: listTodos_(today, tz) };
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
        case 'todoAdd': return { ok: true, todo: addTodo_(body, tz) };
        case 'todoUpdate': return { ok: true, todo: updateTodo_(body, tz) };
        case 'todoToggle': toggleTodo_(body, tz); return { ok: true };
        case 'todoDelete': deleteTodo_(body); return { ok: true };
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

/* ---------- To-dos ("To Do" tab) ---------- */

var TODO_SHEET = 'To Do';
var TODO_HEADERS = ['Task', 'Due', 'Done', 'Who', 'Repeat', 'Notes', 'Completed'];
var PEOPLE = ['Alberto', 'Laurie', 'Both'];
var REPEATS = ['Daily', 'Weekly', 'Every 2 weeks', 'Monthly', 'Yearly'];
var T = { task: 0, due: 1, done: 2, who: 3, repeat: 4, notes: 5, completed: 6 };

/** The To Do tab, created with headers, checkboxes and dropdowns if it doesn't exist. */
function todoSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(TODO_SHEET);
  if (sheet) return sheet;
  sheet = ss.insertSheet(TODO_SHEET);
  sheet.getRange(1, 1, 1, TODO_HEADERS.length).setValues([TODO_HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  var rows = sheet.getMaxRows() - 1;
  sheet.getRange(2, T.done + 1, rows, 1).insertCheckboxes();
  sheet.getRange(2, T.who + 1, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(PEOPLE, true).setAllowInvalid(true).build());
  sheet.getRange(2, T.repeat + 1, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(REPEATS, true).setAllowInvalid(true).build());
  sheet.getRange(2, T.due + 1, rows, 1).setNumberFormat('m/d/yyyy');
  sheet.getRange(2, T.completed + 1, rows, 1).setNumberFormat('m/d/yyyy');
  sheet.setColumnWidth(T.task + 1, 280);
  sheet.setColumnWidth(T.notes + 1, 220);
  return sheet;
}

/** Open to-dos, plus ones finished today (shown crossed out until tomorrow). */
function listTodos_(today, tz) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(TODO_SHEET);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  var todos = [];
  for (var r = 1; r < values.length; r++) {
    var t = todoFromRow_(values[r], r + 1, tz);
    if (!t.task) continue;
    if (t.done && t.completed !== today) continue;
    todos.push(t);
  }
  return todos;
}

function todoFromRow_(row, rowNum, tz) {
  return {
    id: 'todo:' + rowNum,
    task: String(row[T.task] || '').trim(),
    due: toDateString_(row[T.due], tz),
    done: row[T.done] === true || String(row[T.done]).toUpperCase() === 'TRUE',
    who: String(row[T.who] || '').trim(),
    repeat: String(row[T.repeat] || '').trim(),
    notes: String(row[T.notes] || '').trim(),
    completed: toDateString_(row[T.completed], tz)
  };
}

function addTodo_(body, tz) {
  var sheet = todoSheet_();
  var row = firstEmptyTodoRow_(sheet);
  writeTodo_(sheet, row, body, tz);
  sheet.getRange(row, T.done + 1).setValue(false);
  return todoFromRow_(sheet.getRange(row, 1, 1, TODO_HEADERS.length).getValues()[0], row, tz);
}

function updateTodo_(body, tz) {
  var f = findTodo_(body);
  writeTodo_(f.sheet, f.row, body, tz);
  return todoFromRow_(f.sheet.getRange(f.row, 1, 1, TODO_HEADERS.length).getValues()[0], f.row, tz);
}

function toggleTodo_(body, tz) {
  var f = findTodo_(body);
  f.sheet.getRange(f.row, T.done + 1).setValue(!!body.done);
  todoDoneChanged_(f.sheet, f.row, !!body.done, tz);
}

function deleteTodo_(body) {
  var f = findTodo_(body);
  f.sheet.deleteRow(f.row);
}

function writeTodo_(sheet, row, body, tz) {
  var task = requireText_(body.task);
  var due = body.due ? Utilities.parseDate(validDate_(body.due), tz, 'yyyy-MM-dd') : '';
  var repeat = REPEATS.indexOf(body.repeat) >= 0 ? body.repeat : '';
  if (repeat && !due) due = Utilities.parseDate(todayString_(tz), tz, 'yyyy-MM-dd');
  sheet.getRange(row, T.task + 1).setValue(task);
  sheet.getRange(row, T.due + 1).setValue(due);
  sheet.getRange(row, T.who + 1).setValue(PEOPLE.indexOf(body.who) >= 0 ? body.who : '');
  sheet.getRange(row, T.repeat + 1).setValue(repeat);
  sheet.getRange(row, T.notes + 1).setValue(body.notes || '');
}

function findTodo_(body) {
  var parts = String(body.id || '').split(':');
  var row = Number(parts[1]);
  var sheet = SpreadsheetApp.getActive().getSheetByName(TODO_SHEET);
  if (parts[0] !== 'todo' || !sheet || !(row > 1) || row > sheet.getMaxRows()) throw new Error('To-do not found');
  var current = String(sheet.getRange(row, T.task + 1).getValue() || '').trim();
  if (current !== String(body.original || '').trim()) {
    throw new Error('This to-do changed in the sheet. Refresh and try again.');
  }
  return { sheet: sheet, row: row };
}

/** First row with no task (rows below may already have checkboxes). */
function firstEmptyTodoRow_(sheet) {
  var values = sheet.getRange(1, T.task + 1, sheet.getMaxRows(), 1).getValues();
  for (var r = values.length - 1; r >= 1; r--) {
    if (String(values[r][0]).trim()) {
      if (r + 2 > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 50);
      return r + 2;
    }
  }
  return 2;
}

/**
 * Runs whenever a to-do is checked or unchecked (from the dashboard or in the sheet).
 * Checking stamps the Completed date and, for repeating to-dos, adds the next one.
 * Unchecking clears the date and removes that next one again.
 */
function todoDoneChanged_(sheet, row, done, tz) {
  var today = todayString_(tz);
  var t = todoFromRow_(sheet.getRange(row, 1, 1, TODO_HEADERS.length).getValues()[0], row, tz);
  var completedCell = sheet.getRange(row, T.completed + 1);
  if (done) {
    if (t.completed) return; // already handled
    completedCell.setValue(Utilities.parseDate(today, tz, 'yyyy-MM-dd'));
    if (t.repeat) {
      var next = firstEmptyTodoRow_(sheet);
      var nextDue = nextDue_(t.due || today, t.repeat, today);
      writeTodo_(sheet, next, { task: t.task, due: nextDue, who: t.who, repeat: t.repeat, notes: t.notes }, tz);
      sheet.getRange(next, T.done + 1).setValue(false);
    }
  } else {
    completedCell.setValue('');
    if (t.repeat && t.completed) {
      var expected = nextDue_(t.due || t.completed, t.repeat, t.completed);
      var values = sheet.getDataRange().getValues();
      for (var r = values.length - 1; r > row - 1; r--) {
        var o = todoFromRow_(values[r], r + 1, tz);
        if (!o.done && o.task === t.task && o.repeat === t.repeat && o.due === expected) {
          sheet.deleteRow(r + 1);
          break;
        }
      }
    }
  }
}

/** Next due date after `from` that is later than `today`. */
function nextDue_(from, repeat, today) {
  var d = from;
  do { d = stepDate_(d, repeat); } while (d <= today);
  return d;
}

function stepDate_(dateStr, repeat) {
  var p = dateStr.split('-').map(Number);
  var y = p[0], m = p[1], day = p[2];
  if (repeat === 'Daily') return addDays_(dateStr, 1);
  if (repeat === 'Weekly') return addDays_(dateStr, 7);
  if (repeat === 'Every 2 weeks') return addDays_(dateStr, 14);
  if (repeat === 'Monthly') { m += 1; if (m > 12) { m = 1; y += 1; } }
  else if (repeat === 'Yearly') { y += 1; }
  else return addDays_(dateStr, 1);
  var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate(); // e.g. Jan 31 → Feb 28
  return y + '-' + pad_(m) + '-' + pad_(Math.min(day, lastDay));
}

/** Simple trigger: ticking a Done box directly in the sheet behaves like ticking it on the dashboard. */
function onEdit(e) {
  try {
    var range = e && e.range;
    if (!range || range.getSheet().getName() !== TODO_SHEET) return;
    if (range.getColumn() !== T.done + 1 || range.getNumRows() !== 1 || range.getRow() < 2) return;
    var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
    todoDoneChanged_(range.getSheet(), range.getRow(), range.getValue() === true, tz);
  } catch (err) {
    // Never block normal editing of the sheet.
  }
}
