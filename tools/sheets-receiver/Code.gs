/**
 * Study 4 receiver: the try-on site sends each finished session here,
 * and this writes it into the Google Sheet for that condition.
 *
 * Setup (once): script.google.com → New project → paste this file → Deploy → New deployment →
 * type "Web app" → Execute as: Me → Who has access: Anyone → Deploy → copy the Web app URL.
 *
 * Relay (TURN) for the two-person rooms: Project Settings → Script Properties → add
 * CF_TURN_KEY_ID and CF_TURN_API_TOKEN (from Cloudflare → Realtime → TURN Server → the TURN key).
 * The site then calls this URL with ?action=turn and gets short-lived relay credentials.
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

var TURN_TTL_SECONDS = 86400; // credentials Cloudflare hands out last 24 h
var TURN_CACHE_SECONDS = 21600; // reuse one set for 6 h (the cache maximum), well inside the 24 h

function doGet(e) {
  var action = e && e.parameter ? String(e.parameter.action || '') : '';
  if (action !== 'turn') return reply({ ok: false, error: 'unknown action' });
  try {
    return reply({ ok: true, iceServers: turnServers() });
  } catch (err) {
    return reply({ ok: false, error: String(err).slice(0, 200) });
  }
}

/** Short-lived Cloudflare TURN credentials, cached so most visitors don't call Cloudflare. */
function turnServers() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('turn');
  if (hit) return JSON.parse(hit);
  var props = PropertiesService.getScriptProperties();
  var keyId = props.getProperty('CF_TURN_KEY_ID');
  var token = props.getProperty('CF_TURN_API_TOKEN');
  if (!keyId || !token) throw new Error('relay not set up');
  var res = UrlFetchApp.fetch(
    'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(keyId.trim()) + '/credentials/generate-ice-servers',
    {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token.trim() },
      payload: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
      muteHttpExceptions: true
    }
  );
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('Cloudflare answered ' + code);
  var servers = JSON.parse(res.getContentText()).iceServers || [];
  cache.put('turn', JSON.stringify(servers), TURN_CACHE_SECONDS);
  return servers;
}

/** Run this once from the editor after adding the Script Properties: it logs how many relay addresses came back. */
function testTurn() {
  CacheService.getScriptCache().remove('turn');
  var servers = turnServers();
  Logger.log('relay entries: ' + servers.length + ', addresses: ' + servers.reduce(function (n, s) { return n + [].concat(s.urls).length; }, 0));
}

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
