/**
 * ربط منصة طلبات COD مع Google Sheet عبر Apps Script
 *
 * خطوات التركيب (مرة واحدة):
 * 1) افتح الشيت > Extensions (الإضافات) > Apps Script
 * 2) امسح المحتوى والصق هذا الكود كاملًا، وغيّر SECRET_TOKEN إلى كلمة سر من عندك
 * 3) Deploy (نشر) > New deployment > Web app
 *    - Execute as: Me (أنا)
 *    - Who has access: Anyone (أي شخص) — الحماية بالتوكن السري
 * 4) انسخ رابط /exec والصقه في إعدادات المنصة مع نفس التوكن
 *
 * الأعمدة المتوقعة: A تاريخ، B منتج، C اسم، D هاتف، E ولاية، F مدينة،
 * H كمية، I عرض، J مجموع، K حالة الطلب، L عدد الاتصالات، M ملاحظات
 */

var SECRET_TOKEN = 'CHANGE_ME'; // ← ضع نفس التوكن في إعدادات المنصة

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(token) {
  return SECRET_TOKEN === 'CHANGE_ME' || token === SECRET_TOKEN;
}

function getSheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return (name && ss.getSheetByName(name)) || ss.getSheets()[0];
}

// جلب البيانات: GET ?action=rows&sheet=Sheet1&token=...
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!checkToken_(p.token)) return json_({ error: 'توكن غير صحيح' });
  if (p.action === 'ping') return json_({ ok: true });
  var sheet = getSheet_(p.sheet);
  var values = sheet.getDataRange().getDisplayValues();
  return json_({ ok: true, sheet: sheet.getName(), rows: values });
}

// دفع البيانات: POST {action:'update', token, sheet, row, status, calls, notes}
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'JSON غير صالح' }); }
  if (!checkToken_(body.token)) return json_({ error: 'توكن غير صحيح' });
  var sheet = getSheet_(body.sheet);
  if (body.action === 'update') {
    var row = Number(body.row);
    if (!row || row < 2) return json_({ error: 'رقم صف غير صالح' });
    if (body.status !== undefined) sheet.getRange(row, 11).setValue(body.status); // K حالة الطلب
    if (body.calls !== undefined) sheet.getRange(row, 12).setValue(body.calls);   // L عدد الاتصالات
    if (body.notes !== undefined) sheet.getRange(row, 13).setValue(body.notes);   // M ملاحظات
    return json_({ ok: true, row: row });
  }
  // طلبية بصيغة المنصة حرفيًا: date, product, name, phone, wilaya, commune,
  // quantity, variant, price, deleveryPrice, total
  var data = body.order || body;
  if (data && data.product !== undefined && data.phone !== undefined) {
    sheet.appendRow([
      data.date,       // A - Date
      data.product,    // B - Product
      data.name,       // C - full name
      data.phone,      // D - Phone
      data.wilaya,     // E - Wilaya
      data.commune,    // F - commune
      data.quantity,   // G - Quantity
      data.variant,    // H - variant مثل أسود/xl
      data.price,      // I - price
      data.deleveryPrice, // J - deleveryPrice
      data.total       // K - Total = price + deleveryPrice
    ]);
    return json_({ ok: true, row: sheet.getLastRow() });
  }
  if (body.action === 'append') {
    // إضافة طلب جديد في آخر الشيت: {values: [..16 قيمة..]}
    sheet.appendRow(body.values || []);
    return json_({ ok: true, row: sheet.getLastRow() });
  }
  return json_({ error: 'action غير معروف' });
}
