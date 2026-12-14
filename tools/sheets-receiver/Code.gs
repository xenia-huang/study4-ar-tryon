/**
 * Study 4 receiver: the try-on site sends each finished session here,
 * and this writes it into the Google Sheet for that condition.
 *
 * Setup (once): script.google.com → New project → paste this file → Deploy → New deployment →
 * type "Web app" → Execute as: Me → Who has access: Anyone → Deploy → copy the Web app URL.
 */

var SHEETS = {
  IH: '1sGY2aymEW4dmbWdKFUzOTrho7_gOLMouyZn3lGC7Ozg',
  IL: '1kjkE8jWsqtUBMToYALf12eK6VC62PV12STGeKzn7Rn4',
  JH: '14PQt0yxeOwioR3HTLd2UAdZVC7O1GNe_Y8yynjW1kFA',
  'JH-EN': '1kndtQHulbwhoo_oL4Oc6d_dnvz4wMkSdTQx2BE0iQxg', // English joint site, high PSC
  JL: '1-dcm1cAdDzmQxji5L6mA3C310f7aDOBlwMxFPHc_qO4',
};
var DATA_TAB = '受試者資料';
var CART_TAB = '購物車明細';
var FIRST_DATA_ROW = 3; // rows 1–2 are the English and Chinese headers

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var data = JSON.parse(e.postData.contents);
    var id = SHEETS[String(data.cond || '').toUpperCase()];
    if (!id) return reply({ ok: false, error: 'unknown cond' });
    var book = SpreadsheetApp.openById(id);
    var row = data.row || {};
    var pid = String(row.pid || '');

    var sheet = book.getSheetByName(DATA_TAB);
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var target = rowFor(sheet, headers, pid);
    if (row.status === 'complete') { row.laststep = ''; row.reason = ''; }
    headers.forEach(function (name, i) {
      // Leave formula and survey columns alone.
      if (!name || name === 'exclude' || !(name in row)) return;
      sheet.getRange(target, i + 1).setValue(row[name]);
    });

    var lines = data.lines || [];
    if (lines.length) {
      var cart = book.getSheetByName(CART_TAB);
      var cartHeaders = cart.getRange(1, 1, 1, cart.getLastColumn()).getValues()[0];
      lines.forEach(function (line) {
        line.pid = pid;
        cart.appendRow(cartHeaders.map(function (name) { return name in line ? line[name] : ''; }));
      });
    }
    return reply({ ok: true, row: target });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * The row already holding this pid (a repeat send, or an unfinished row now being completed),
 * else the first row with no pid.
 */
function rowFor(sheet, headers, pid) {
  var col = headers.indexOf('pid') + 1 || 2;
  var last = Math.max(sheet.getLastRow(), FIRST_DATA_ROW);
  var ids = sheet.getRange(FIRST_DATA_ROW, col, last - FIRST_DATA_ROW + 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (pid && String(ids[i][0]) === pid) return FIRST_DATA_ROW + i;
  }
  for (var j = 0; j < ids.length; j++) {
    if (ids[j][0] === '' || ids[j][0] === null) return FIRST_DATA_ROW + j;
  }
  return last + 1;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run this once from the editor to check the script can open every sheet. */
function testAccess() {
  Object.keys(SHEETS).forEach(function (cond) {
    Logger.log(cond + ': ' + SpreadsheetApp.openById(SHEETS[cond]).getName());
  });
}
