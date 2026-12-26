/**
 * ربط منصة KORVEX مع Google Sheet عبر Apps Script.
 * الأعمدة: A تاريخ، B منتج، C اسم، D هاتف، E ولاية، F مدينة، G كمية،
 * H متغير، I سعر، J توصيل (delevery)، K مجموع، L حالة، M اتصالات، N ملاحظات.
 * غيّر SECRET_TOKEN قبل النشر؛ التوكن الافتراضي مرفوض عمدًا.
 */
var SECRET_TOKEN = 'CHANGE_ME';

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function checkToken_(token) {
  if (!SECRET_TOKEN || SECRET_TOKEN === 'CHANGE_ME' || String(SECRET_TOKEN).length < 24) return false;
  var given = String(token || '');
  var diff = given.length ^ String(SECRET_TOKEN).length;
  var len = Math.max(given.length, String(SECRET_TOKEN).length);
  for (var i = 0; i < len; i++) {
    diff |= (given.charCodeAt(i % Math.max(1, given.length)) || 0)
      ^ (String(SECRET_TOKEN).charCodeAt(i % String(SECRET_TOKEN).length) || 0);
  }
  return diff === 0;
}
function getSheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!name) return ss.getSheets()[0];
  return ss.getSheetByName(name); // null عند الغياب: لا كتابة في ورقة أخرى بصمت
}
function safeText_(value) {
  var text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}
function phoneKey_(value) {
  var digits = String(value || '').replace(/\D/g, '');
  return digits.slice(-9);
}
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!checkToken_(p.token)) return json_({ error: 'توكن غير صحيح أو غير مضبوط' });
  if (p.action === 'ping') return json_({ ok: true });
  var sheet = getSheet_(p.sheet);
  if (!sheet) return json_({ error: 'الورقة غير موجودة: ' + p.sheet });
  return json_({ ok: true, sheet: sheet.getName(), rows: sheet.getDataRange().getDisplayValues() });
}
function doPost(e) {
  var body = {};
  var raw = e && e.postData && e.postData.contents;
  if (raw) {
    try { body = JSON.parse(raw); } catch (err) { body = (e && e.parameter) || {}; }
  } else body = (e && e.parameter) || {};
  if (!checkToken_(body.token)) return json_({ error: 'توكن غير صحيح أو غير مضبوط' });
  var sheet = getSheet_(body.sheet);
  if (!sheet) return json_({ error: 'الورقة غير موجودة: ' + body.sheet });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (body.action === 'update') {
      var row = Number(body.row);
      if (!Number.isInteger(row) || row < 2 || row > sheet.getLastRow()) {
        return json_({ error: 'رقم صف غير صالح' });
      }
      if (body.phone && phoneKey_(sheet.getRange(row, 4).getDisplayValue()) !== phoneKey_(body.phone)) {
        return json_({ error: 'هاتف الصف لا يطابق الطلبية؛ لم تُكتب الحالة' });
      }
      if (body.product && String(sheet.getRange(row, 2).getDisplayValue()).trim() !== String(body.product).trim()) {
        return json_({ error: 'منتج الصف لا يطابق الطلبية؛ لم تُكتب الحالة' });
      }
      if (body.status !== undefined) sheet.getRange(row, 12).setValue(safeText_(body.status)); // L
      if (body.calls !== undefined) sheet.getRange(row, 13).setValue(safeText_(body.calls));   // M
      if (body.notes !== undefined) sheet.getRange(row, 14).setValue(safeText_(body.notes));   // N
      return json_({ ok: true, row: row });
    }
    var data = body.order || body;
    if (body.action === 'appendOrder' || (data && data.product !== undefined && data.phone !== undefined)) {
      var props = PropertiesService.getScriptProperties();
      var key = String(body.idempotencyKey || data.idempotencyKey || '');
      if (key && props.getProperty('append:' + key)) {
        return json_({ ok: true, duplicate: true, row: Number(props.getProperty('append:' + key)) });
      }
      sheet.appendRow([
        safeText_(data.date), safeText_(data.product), safeText_(data.name), safeText_(data.phone),
        safeText_(data.wilaya), safeText_(data.commune), Number(data.quantity) || 1,
        safeText_(data.variant), Number(data.price) || 0,
        data.deleveryPrice === '' || data.deleveryPrice === undefined ? '' : Number(data.deleveryPrice),
        Number(data.total) || 0, safeText_(data.status || ''), safeText_(data.calls || ''),
        safeText_(data.notes || '')
      ]);
      var appendedRow = sheet.getLastRow();
      if (key) props.setProperty('append:' + key, String(appendedRow));
      return json_({ ok: true, row: appendedRow });
    }
    if (body.action === 'append') {
      var values = Array.isArray(body.values) ? body.values.slice(0, 14).map(safeText_) : [];
      if (!values.length) return json_({ error: 'values فارغة' });
      sheet.appendRow(values);
      return json_({ ok: true, row: sheet.getLastRow() });
    }
    return json_({ error: 'action غير معروف' });
  } finally {
    lock.releaseLock();
  }
}
