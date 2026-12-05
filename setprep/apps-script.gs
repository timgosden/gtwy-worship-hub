/**
 * Set Prep - shared storage (Google Apps Script).
 * NOT ACTIVE until Tim sets it up. It only reads and writes one Google Sheet.
 *
 * Setup (about 5 minutes):
 * 1. Create a new Google Sheet called "Set Prep data".
 * 2. Extensions > Apps Script. Delete what is there and paste this whole file.
 * 3. Project Settings (cog) > Script Properties > Add: PASSCODE = the team passcode.
 * 4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 * 5. Copy the web app URL into setprep/config.js (apiUrl).
 *
 * Data is stored one row per record: coll | id | json | updatedAt | by.
 * The passcode is checked on every request.
 */

var SHEET_NAME = 'Data';

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(['coll', 'id', 'json', 'updatedAt', 'by']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function passOk_(p) {
  var real = PropertiesService.getScriptProperties().getProperty('PASSCODE');
  return !!real && p === real;
}

function readAll_() {
  var v = sheet_().getDataRange().getValues();
  v.shift();
  return v.filter(function (r) { return r[0]; }).map(function (r) {
    return { coll: String(r[0]), id: String(r[1]), json: String(r[2]), updatedAt: r[3], by: r[4] };
  });
}

function doGet(e) {
  if (!passOk_(e.parameter.pass)) return out_({ ok: false, error: 'passcode' });
  return out_({ ok: true, rows: readAll_() });
}

function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad request' }); }
  if (!passOk_(body.pass)) return out_({ ok: false, error: 'passcode' });
  if (body.action === 'all') return out_({ ok: true, rows: readAll_() });
  if (body.action !== 'putMany') return out_({ ok: false, error: 'unknown action' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_();
    var v = sh.getDataRange().getValues();
    var index = {};
    for (var i = 1; i < v.length; i++) index[v[i][0] + '|' + v[i][1]] = i + 1;
    var now = new Date().toISOString();
    var toDelete = [];
    (body.rows || []).forEach(function (r) {
      var key = r.coll + '|' + r.id;
      var row = index[key];
      if (r.del) { if (row) toDelete.push(row); return; }
      var vals = [[r.coll, r.id, r.json, now, body.by || '']];
      if (row) sh.getRange(row, 1, 1, 5).setNumberFormat('@').setValues(vals);
      else { sh.appendRow(vals[0]); index[key] = sh.getLastRow(); }
    });
    toDelete.sort(function (a, b) { return b - a; }).forEach(function (row) { sh.deleteRow(row); });
    return out_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

/* ── Optional reminder email: to the script owner ONLY. Off until you run enableReminders(). ── */

function enableReminders() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyReminder') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('dailyReminder').timeBased().everyDays(1).atHour(8).create();
}

function disableReminders() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyReminder') ScriptApp.deleteTrigger(t);
  });
}

function dailyReminder() {
  var rows = readAll_();
  var sets = {}, checklist = null;
  rows.forEach(function (r) {
    if (r.coll === 'sets') sets[r.id] = JSON.parse(r.json);
    if (r.coll === 'settings' && r.id === 'checklist') checklist = JSON.parse(r.json);
  });
  var steps = (checklist && checklist.steps) || [
    { id: 'set', label: 'Set chosen', daysBefore: 5 }, { id: 'charts', label: 'Charts built in Charts', daysBefore: 4 },
    { id: 'band', label: 'Band email and WhatsApp out', daysBefore: 4 }, { id: 'prod', label: 'Production brief', daysBefore: 3 },
    { id: 'presenter', label: 'Tag or custom songs added to Presenter', daysBefore: 2 }
  ];
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var lines = [];
  // Upcoming Sundays (next 2)
  for (var w = 0; w < 14; w++) {
    var d = new Date(); d.setDate(d.getDate() + w);
    if (d.getDay() !== 0) continue;
    var date = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    var set = sets[date + '_sun-am'] || { checklist: {} };
    steps.forEach(function (s) {
      var due = new Date(d); due.setDate(due.getDate() - s.daysBefore);
      var dueStr = Utilities.formatDate(due, tz, 'yyyy-MM-dd');
      if (!(set.checklist || {})[s.id] && dueStr <= today) {
        lines.push((dueStr < today ? 'OVERDUE: ' : 'Today: ') + s.label + ' (for ' + date + (set.leader ? ', ' + set.leader : '') + ')');
      }
    });
  }
  if (!lines.length) return;
  var me = Session.getEffectiveUser().getEmail(); // only ever the owner of this script
  MailApp.sendEmail(me, 'Set Prep: ' + lines.length + ' thing' + (lines.length > 1 ? 's' : '') + ' due', lines.join('\n'));
}
