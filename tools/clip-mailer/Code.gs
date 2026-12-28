/**
 * Study 4 clip mailer: the bilingual two-person sites (JH, JL-ZH) post the highlight clips a participant ticked,
 * with the address they typed, and this sends the clips to that address as attachments.
 *
 * Its own Apps Script project and deployment, so the session receiver (tools/sheets-receiver) keeps its version
 * and its permissions. Nothing is written to a Sheet or to Drive: the address and the clips are used for the
 * one email and not kept here. MailApp keeps a copy of each sent email in the Sent folder of the account that
 * deploys this script.
 *
 * Setup (once): script.google.com → New project → paste this file → Deploy → New deployment →
 * type "Web app" → Execute as: Me → Who has access: Anyone → Deploy → allow "Send email as you" →
 * copy the Web app URL into config/session.json → clipEmail.endpoint.
 * Run testQuota() from the editor to see how many emails the account can still send today.
 */

// SHA-256 of the study access key (the k= link parameter), the same as accessKeySha256 in config/session.json.
var KEY_SHA256 = '598e7a54d365a0e5d74e92bebb37e4abadf1b52f24534148f3a26a391be3cfdf';
var CONDS = { JH: true, 'JL-ZH': true };
var MAX_CLIPS = 3;
var MAX_CLIP_BYTES = 8 * 1024 * 1024; // one 8-second clip is about 1 MB
var MAX_PER_DAY = 90; // stays under the 100-recipient daily limit of a personal Gmail account
var SENT_CACHE_SECONDS = 21600; // one email per participant code and site within 6 h

var SUBJECT = 'AR Store 精華片段 Your AR Store highlight clips';
var BODY = [
  '你好，',
  '',
  '附件是你在 AR Store 勾選的精華片段。謝謝你參加這次研究。',
  '這封信由系統自動寄出，請不要回覆。',
  '',
  'Hello,',
  '',
  'Attached are the highlight clips you chose in the AR Store. Thank you for taking part in the study.',
  'This email was sent automatically. Please do not reply.',
].join('\n');

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.action !== 'clipmail') return reply({ ok: false, error: 'unknown action' });
    if (sha256Hex(String(data.key || '')) !== KEY_SHA256) return reply({ ok: false, error: 'key' });
    var cond = String(data.cond || '').toUpperCase();
    if (!CONDS[cond]) return reply({ ok: false, error: 'cond' });
    var pid = String(data.pid || '').trim();
    if (!pid || pid.length > 64) return reply({ ok: false, error: 'pid' });
    var email = String(data.email || '').trim();
    if (!isEmail(email)) return reply({ ok: false, error: 'email' });
    var clips = data.clips || [];
    if (!clips.length || clips.length > MAX_CLIPS) return reply({ ok: false, error: 'clips' });

    var attachments = [];
    for (var i = 0; i < clips.length; i++) {
      var mime = String(clips[i].mime || '');
      if (mime !== 'video/webm' && mime !== 'video/mp4') return reply({ ok: false, error: 'type' });
      var bytes = Utilities.base64Decode(String(clips[i].data || ''));
      if (!bytes.length || bytes.length > MAX_CLIP_BYTES) return reply({ ok: false, error: 'size' });
      var ext = mime === 'video/mp4' ? '.mp4' : '.webm';
      attachments.push(Utilities.newBlob(bytes, mime, 'AR-Store-clip-' + (i + 1) + ext));
    }

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return reply({ ok: false, error: 'busy' });
    try {
      var cache = CacheService.getScriptCache();
      var sentKey = 'sent:' + cond + ':' + pid;
      // A second press after a lost answer: the email already went, so answer ok and send nothing.
      if (cache.get(sentKey)) return reply({ ok: true, repeat: true });
      var props = PropertiesService.getScriptProperties();
      var dayKey = 'day:' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
      var today = Number(props.getProperty(dayKey) || 0);
      if (today >= MAX_PER_DAY || MailApp.getRemainingDailyQuota() < 1) return reply({ ok: false, error: 'quota' });
      MailApp.sendEmail({ to: email, subject: SUBJECT, body: BODY, name: 'AR Store', attachments: attachments });
      props.setProperty(dayKey, String(today + 1));
      cache.put(sentKey, '1', SENT_CACHE_SECONDS);
    } finally {
      lock.releaseLock();
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err).slice(0, 80) });
  }
}

function isEmail(text) {
  return text.length <= 254 && /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"'.]{2,}$/.test(text);
}

function sha256Hex(text) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return digest.map(function (b) { var v = (b + 256) % 256; return (v < 16 ? '0' : '') + v.toString(16); }).join('');
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor: logs how many more emails this account may send today. */
function testQuota() {
  Logger.log('Remaining today: ' + MailApp.getRemainingDailyQuota());
}
