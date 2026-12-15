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
 *
 * One link for both solo conditions: solo.html calls this URL with ?action=assign&id=<Connect ID>.
 * It refuses an ID already seen (in the IH/IL sheets or the assignment log), else sends the person to
 * the solo group with fewer completed participants (random on a tie) and writes a row in ENTRY_BOOK.
 * It has its own deployment ("Study 4 solo entry", soloEntryEndpoint in config/session.json), so the
 * receiver deployment the study pages post to keeps its version.
 */

var SHEETS = {
  IH: '1sGY2aymEW4dmbWdKFUzOTrho7_gOLMouyZn3lGC7Ozg',
  IL: '1kjkE8jWsqtUBMToYALf12eK6VC62PV12STGeKzn7Rn4',
  JH: '14PQt0yxeOwioR3HTLd2UAdZVC7O1GNe_Y8yynjW1kFA',
  'JH-EN': '1kndtQHulbwhoo_oL4Oc6d_dnvz4wMkSdTQx2BE0iQxg', // English joint site, standard
  JL: '1-dcm1cAdDzmQxji5L6mA3C310f7aDOBlwMxFPHc_qO4',
};
var DATA_TAB = '受試者資料';
var CART_TAB = '購物車明細';
var FIRST_DATA_ROW = 3; // rows 1–2 are the English and Chinese headers

var TURN_TTL_SECONDS = 86400; // credentials Cloudflare hands out last 24 h
var TURN_CACHE_SECONDS = 21600; // reuse one set for 6 h (the cache maximum), well inside the 24 h

// Solo entry link (solo.html): assignment log, groups and target.
var ENTRY_BOOK = '1XSr0dUFWlTTKJExpqg48vxmj1uai0z6VJM7kPsHb6og'; // "Study 4 單人入口分配紀錄"
var ENTRY_TAB = '分配紀錄';
var ENTRY_GROUPS = ['IH', 'IL'];
var ENTRY_TARGET = 100; // completed participants per group; a group stops taking people at this number
var ENTRY_PENDING_MINUTES = 60; // someone sent less than this long ago, not finished yet, still counts as on the way
var ENTRY_AGAIN_MINUTES = 10; // the same ID back this soon, with no row yet in IH/IL (reload, double click): same group again

function doGet(e) {
  var action = e && e.parameter ? String(e.parameter.action || '') : '';
  if (action === 'assign') {
    try {
      return reply(assignSolo(e.parameter.id));
    } catch (err) {
      return reply({ ok: false, error: String(err).slice(0, 200) });
    }
  }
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

/**
 * Solo entry: check the Connect ID, pick IH or IL, log it. Only the assignment log is read and written
 * under the script lock, so people who arrive at once are handled one after the other and each sees the
 * ones before; the IH/IL sheets (completed rows and used IDs) are read before the lock, so the queue moves fast.
 */
function assignSolo(rawId) {
  var id = String(rawId || '').trim();
  if (!id || id.length > 64) return { ok: false, error: 'missing id' };
  var groups = {};
  ENTRY_GROUPS.forEach(function (g) { groups[g] = readGroup(SHEETS[g]); });
  var lock = LockService.getScriptLock();
  lock.waitLock(28000);
  try {
    var log = SpreadsheetApp.openById(ENTRY_BOOK).getSheetByName(ENTRY_TAB);
    var lastRow = log.getLastRow();
    var past = lastRow >= FIRST_DATA_ROW
      ? log.getRange(FIRST_DATA_ROW, 1, lastRow - FIRST_DATA_ROW + 1, 4).getValues().map(function (r) {
        return { at: r[0] instanceof Date ? r[0].getTime() : new Date(String(r[0]).replace(' ', 'T') + '+08:00').getTime(), id: String(r[1]), result: String(r[2]), cond: String(r[3]) };
      })
      : [];
    var out = decideSolo({
      id: id, now: Date.now(), groups: groups, log: past, order: ENTRY_GROUPS,
      target: ENTRY_TARGET, pendingMs: ENTRY_PENDING_MINUTES * 60000, againMs: ENTRY_AGAIN_MINUTES * 60000
    }, Math.random);
    // The apostrophe keeps an ID like 00123 as text.
    var row = [taipeiNow(), "'" + id, out.result, out.cond || ''];
    ENTRY_GROUPS.forEach(function (g) { row.push(out.counts[g].done, out.counts[g].pending); });
    log.appendRow(row);
    SpreadsheetApp.flush();
    return out.cond ? { ok: true, result: out.result, cond: out.cond } : { ok: true, result: out.result };
  } finally {
    lock.releaseLock();
  }
}

/** Connect IDs on any row, and on rows with status complete, of one condition's sheet (lower case). */
function readGroup(sheetId) {
  var sheet = SpreadsheetApp.openById(sheetId).getSheetByName(DATA_TAB);
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var idCol = headers.indexOf('connectid');
  var statusCol = headers.indexOf('status');
  var any = [];
  var complete = [];
  var last = sheet.getLastRow();
  if (idCol >= 0 && last >= FIRST_DATA_ROW) {
    sheet.getRange(FIRST_DATA_ROW, 1, last - FIRST_DATA_ROW + 1, headers.length).getValues().forEach(function (r) {
      var cid = String(r[idCol] || '').trim().toLowerCase();
      if (!cid) return;
      any.push(cid);
      if (statusCol >= 0 && String(r[statusCol]) === 'complete') complete.push(cid);
    });
  }
  return { any: any, complete: complete };
}

/**
 * The decision, with no Google services (unit-tested in tests/unit/soloEntry.test.ts).
 * Counts only people this entry sent: done = sent here and has a complete row in that group's sheet;
 * pending = sent less than pendingMs ago and not complete yet. Rows typed in by hand or from the old
 * direct links don't count toward the 100, but their Connect IDs are still refused.
 * Returns { result: 'assigned' | 'again' | 'used' | 'full', cond?, counts }.
 */
function decideSolo(s, rand) {
  var key = s.id.trim().toLowerCase();
  var counts = {};
  s.order.forEach(function (g) { counts[g] = { done: 0, pending: 0 }; });
  var has = function (list, v) { return list.indexOf(v) >= 0; };
  var mine = null;
  var seenDone = {};
  s.log.forEach(function (row) {
    if (row.result !== 'assigned' && row.result !== 'again') return;
    var g = row.cond;
    if (!counts[g]) return;
    var cid = row.id.trim().toLowerCase();
    if (cid === key && !mine) mine = row;
    if (row.result === 'again' || seenDone[g + '|' + cid]) return;
    seenDone[g + '|' + cid] = true;
    if (has(s.groups[g].complete, cid)) counts[g].done++;
    else if (s.now - row.at < s.pendingMs) counts[g].pending++;
  });
  var inSheets = s.order.some(function (g) { return has(s.groups[g].any, key); });
  if (mine && !inSheets && s.now - mine.at < s.againMs) return { result: 'again', cond: mine.cond, counts: counts };
  if (mine || inSheets) return { result: 'used', counts: counts };
  var open = s.order.filter(function (g) { return counts[g].done < s.target; });
  if (!open.length) return { result: 'full', counts: counts };
  var load = function (g) { return counts[g].done + counts[g].pending; };
  var low = Math.min.apply(null, open.map(load));
  var best = open.filter(function (g) { return load(g) === low; });
  return { result: 'assigned', cond: best[Math.floor(rand() * best.length) % best.length], counts: counts };
}

function taipeiNow() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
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
