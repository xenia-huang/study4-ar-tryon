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
 * Shared links: solo.html calls this URL with ?action=assign&id=<Connect ID> (IH or IL), duo.html with
 * &kind=duo (JH-EN or JL, plus a room code). It refuses an ID already seen (in the IH, IL, JH-EN or JL sheets,
 * or in either assignment log: someone who did solo can't do duo, and the other way round), else sends the person to the group with fewer completed plus on-the-way participants (random on a tie; no cap on either link, Prolific's own place count limits it)
 * and writes a row in ENTRY_BOOK. ?action=room&room=<code> gives the group of a room the duo link handed out.
 * It has its own deployment ("Study 4 solo entry", soloEntryEndpoint in config/session.json), so the
 * receiver deployment the study pages post to keeps its version.
 */

var SHEETS = {
  IH: '1sGY2aymEW4dmbWdKFUzOTrho7_gOLMouyZn3lGC7Ozg',
  IL: '1kjkE8jWsqtUBMToYALf12eK6VC62PV12STGeKzn7Rn4',
  JH: '14PQt0yxeOwioR3HTLd2UAdZVC7O1GNe_Y8yynjW1kFA',
  'JH-EN': '1kndtQHulbwhoo_oL4Oc6d_dnvz4wMkSdTQx2BE0iQxg', // English joint site, standard
  JL: '1-dcm1cAdDzmQxji5L6mA3C310f7aDOBlwMxFPHc_qO4',
  'JL-ZH': '1133HfprifIGe3NGj6T9olQ6yjXVCmUuXyp5wAthZuT0', // joint, variant profile, bilingual site (NT$, JH survey); own direct link, not on the entry links
};
var DATA_TAB = '受試者資料';
var CART_TAB = '購物車明細';
var FIRST_DATA_ROW = 3; // rows 1–2 are the English and Chinese headers
var POST_LOCK_MS = 8000; // a session write waits this long for its turn, then answers busy and the page sends again

var TURN_TTL_SECONDS = 86400; // credentials Cloudflare hands out last 24 h
var TURN_CACHE_SECONDS = 21600; // reuse one set for 6 h (the cache maximum), well inside the 24 h

// Solo entry link (solo.html): assignment log and groups (no cap: Prolific stops the study at its own count).
var ENTRY_BOOK = '1XSr0dUFWlTTKJExpqg48vxmj1uai0z6VJM7kPsHb6og'; // "Study 4 單人入口分配紀錄"
var ENTRY_PENDING_MINUTES = 60; // someone sent less than this long ago, not finished yet, still counts as on the way
var ENTRY_AGAIN_MINUTES = 10; // the same ID back this soon, with no row yet in the group sheets (reload, double click): same group again
// The two shared links. solo.html: one person, IH or IL. duo.html: the person from CloudResearch, who then
// brings a friend into a room; JH-EN or JL, the room code is chosen here so the friend lands in the same group.
var ENTRIES = {
  // No cap on either link (Infinity): groups stay balanced, nobody is turned away as full; Prolific's own place count stops recruitment.
  solo: { tab: '分配紀錄', groups: ['IH', 'IL'], target: Infinity },
  duo: { tab: '雙人分配紀錄', groups: ['JH-EN', 'JL'], target: Infinity }
};
var ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function doGet(e) {
  var action = e && e.parameter ? String(e.parameter.action || '') : '';
  if (action === 'assign') {
    try {
      return reply(assignEntry(e.parameter.id, e.parameter.kind === 'duo' ? 'duo' : 'solo', e.parameter.only));
    } catch (err) {
      return reply({ ok: false, error: String(err).slice(0, 200) });
    }
  }
  if (action === 'room') {
    try {
      return reply(roomGroup(e.parameter.room));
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
 * Shared link (solo or duo): check the Connect ID, pick the group, log it. Only the assignment log is read and
 * written under the script lock, so people who arrive at once are handled one after the other and each sees the
 * ones before; the group sheets (completed rows and used IDs) are read before the lock, so the queue moves fast.
 * duo also hands out the room code (kept in the log's last column), and the same code again on a repeat.
 */
function assignEntry(rawId, kind, rawOnly) {
  var entry = ENTRIES[kind];
  // &only=GROUP: still refuses repeat IDs and logs, but only ever hands out this group (a group of this link's kind).
  var only = String(rawOnly || '').trim().toUpperCase();
  if (entry.groups.indexOf(only) < 0) only = '';
  var id = String(rawId || '').trim();
  if (!id || id.length > 64) return { ok: false, error: 'missing id' };
  var groups = {};
  entry.groups.forEach(function (g) { groups[g] = readGroup(SHEETS[g]); });
  // The other shared link's people are refused too: their group sheets (JH, the bilingual site, is not checked).
  var other = ENTRIES[kind === 'duo' ? 'solo' : 'duo'];
  var otherIds = [];
  other.groups.forEach(function (g) { otherIds = otherIds.concat(readGroup(SHEETS[g]).any); });
  // The bilingual joint site (JH) is no group of either link, but its people already took part: refuse them too.
  otherIds = otherIds.concat(readGroup(SHEETS.JH).any);
  var width = 4 + entry.groups.length * 2 + 1;
  var lock = LockService.getScriptLock();
  lock.waitLock(28000);
  try {
    var book = SpreadsheetApp.openById(ENTRY_BOOK);
    var log = book.getSheetByName(entry.tab);
    var lastRow = log.getLastRow();
    var rows = lastRow >= FIRST_DATA_ROW ? log.getRange(FIRST_DATA_ROW, 1, lastRow - FIRST_DATA_ROW + 1, width).getValues() : [];
    var past = rows.map(function (r) {
      return { at: r[0] instanceof Date ? r[0].getTime() : new Date(String(r[0]).replace(' ', 'T') + '+08:00').getTime(), id: String(r[1]), result: String(r[2]), cond: String(r[3]), room: String(r[width - 1] || '') };
    });
    // ...and the other link's assignment log (people it let in, even before they have a row).
    var otherLog = book.getSheetByName(other.tab);
    var otherLast = otherLog.getLastRow();
    if (otherLast >= FIRST_DATA_ROW) {
      otherLog.getRange(FIRST_DATA_ROW, 2, otherLast - FIRST_DATA_ROW + 1, 2).getValues().forEach(function (r) {
        var result = String(r[1]);
        if (result === 'assigned' || result === 'again') otherIds.push(String(r[0]).trim().toLowerCase());
      });
    }
    var out = decideSolo({
      id: id, now: Date.now(), groups: groups, log: past, order: entry.groups, otherIds: otherIds,
      target: entry.target, only: only, pendingMs: ENTRY_PENDING_MINUTES * 60000, againMs: ENTRY_AGAIN_MINUTES * 60000
    }, Math.random);
    var room = '';
    if (kind === 'duo' && out.cond) {
      var key = id.toLowerCase();
      if (out.result === 'again') {
        for (var i = 0; i < past.length && !room; i++) if (past[i].id.trim().toLowerCase() === key && past[i].room) room = past[i].room;
      }
      if (!room) room = newRoom(past);
    }
    // The apostrophe keeps an ID like 00123 as text.
    var row = [taipeiNow(), "'" + id, out.result, out.cond || ''];
    entry.groups.forEach(function (g) { row.push(out.counts[g].done, out.counts[g].pending); });
    if (kind === 'duo') row.push(room);
    log.appendRow(row);
    SpreadsheetApp.flush();
    if (!out.cond) return { ok: true, result: out.result };
    return room ? { ok: true, result: out.result, cond: out.cond, room: room } : { ok: true, result: out.result, cond: out.cond };
  } finally {
    lock.releaseLock();
  }
}

/** A six-character room code not already in the duo log. */
function newRoom(past) {
  var used = {};
  past.forEach(function (r) { if (r.room) used[r.room] = true; });
  for (var tries = 0; tries < 20; tries++) {
    var code = '';
    for (var i = 0; i < 6; i++) code += ROOM_ALPHABET.charAt(Math.floor(Math.random() * ROOM_ALPHABET.length));
    if (!used[code]) return code;
  }
  return code;
}

/** The group of a room the duo link handed out, so a friend who types the code joins the same group. */
function roomGroup(rawRoom) {
  var room = String(rawRoom || '').trim().toLowerCase();
  if (!/^[a-z0-9]{4,12}$/.test(room)) return { ok: false, error: 'bad room' };
  var entry = ENTRIES.duo;
  var log = SpreadsheetApp.openById(ENTRY_BOOK).getSheetByName(entry.tab);
  var lastRow = log.getLastRow();
  if (lastRow < FIRST_DATA_ROW) return { ok: true, cond: '' };
  var width = 4 + entry.groups.length * 2 + 1;
  var rows = log.getRange(FIRST_DATA_ROW, 1, lastRow - FIRST_DATA_ROW + 1, width).getValues();
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][width - 1]).toLowerCase() === room && entry.groups.indexOf(String(rows[i][3])) >= 0) return { ok: true, cond: String(rows[i][3]) };
  }
  return { ok: true, cond: '' };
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
 * pending = sent less than pendingMs ago and not complete yet. A group takes no one new once done + pending
 * reaches the target; with target Infinity (both links now) or null there is no cap. Rows typed in by hand or from the old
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
  // Seen by the other shared link (its sheets or its log): never a place here.
  if (has(s.otherIds || [], key)) return { result: 'used', counts: counts };
  if (mine && !inSheets && s.now - mine.at < s.againMs) return { result: 'again', cond: mine.cond, counts: counts };
  if (mine || inSheets) return { result: 'used', counts: counts };
  // A place is taken by someone done or still on the way, so a group never ends past the target;
  // a place held by a dropout opens again once pendingMs has passed.
  var load = function (g) { return counts[g].done + counts[g].pending; };
  var noCap = s.target === null || s.target === undefined;
  var open = s.order.filter(function (g) { return (!s.only || g === s.only) && (noCap || load(g) < s.target); });
  if (!open.length) return { result: 'full', counts: counts };
  var low = Math.min.apply(null, open.map(load));
  var best = open.filter(function (g) { return load(g) === low; });
  return { result: 'assigned', cond: best[Math.floor(rand() * best.length) % best.length], counts: counts };
}

function taipeiNow() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
}

function doPost(e) {
  // One write at a time. When busy, say so and let the page send again, instead of failing
  // after a long wait (50 people finishing together used to lose most rows). The sheet is opened
  // only after the lock: opened earlier, it can show a stale list of rows, and two people then
  // land on the same empty row.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(POST_LOCK_MS)) return reply({ ok: false, error: 'busy' });
  try {
    var data = JSON.parse(e.postData.contents);
    var id = SHEETS[String(data.cond || '').toUpperCase()];
    if (!id) return reply({ ok: false, error: 'unknown cond' });
    var book = SpreadsheetApp.openById(id);
    var sheet = book.getSheetByName(DATA_TAB);
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var row = data.row || {};
    var pid = String(row.pid || '');
    var target = rowFor(sheet, headers, pid);
    if (row.status === 'complete') { row.laststep = ''; row.reason = ''; }
    // Leave formula and survey columns alone. Neighbouring columns go in one call each, so a
    // write holds the lock for a fraction of a second instead of one call per cell.
    var run = null;
    var runs = [];
    headers.forEach(function (name, i) {
      if (!name || name === 'exclude' || !(name in row)) { run = null; return; }
      if (!run) { run = { col: i + 1, values: [] }; runs.push(run); }
      run.values.push(row[name]);
    });
    runs.forEach(function (r) { sheet.getRange(target, r.col, 1, r.values.length).setValues([r.values]); });

    var lines = data.lines || [];
    if (lines.length) {
      var cart = book.getSheetByName(CART_TAB);
      var cartHeaders = cart.getRange(1, 1, 1, cart.getLastColumn()).getValues()[0];
      // A send repeated after a lost answer must not list the purchase twice.
      if (pid && cartHasPid(cart, cartHeaders, pid)) lines = [];
      var cartRows = lines.map(function (line) {
        line.pid = pid;
        return cartHeaders.map(function (name) { return name in line ? line[name] : ''; });
      });
      if (cartRows.length) cart.getRange(cart.getLastRow() + 1, 1, cartRows.length, cartHeaders.length).setValues(cartRows);
    }
    // Write everything before the next send looks for an empty row.
    SpreadsheetApp.flush();
    return reply({ ok: true, row: target });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function cartHasPid(cart, cartHeaders, pid) {
  var col = cartHeaders.indexOf('pid') + 1;
  var last = cart.getLastRow();
  if (!col || last < 2) return false;
  return cart.getRange(2, col, last - 1, 1).getValues().some(function (r) { return String(r[0]) === pid; });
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
