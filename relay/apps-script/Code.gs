/**
 * SpendLens: safety net for the Telegram expense bot.
 *
 * Telegram keeps a bot's unread messages for only 24 hours. SpendLens reads them itself whenever it is running
 * and says hello here every 30 minutes. This script does nothing at all while those hellos keep coming. Only
 * when it has heard nothing for SILENT_HOURS does the hourly timer copy the waiting messages out of Telegram
 * into this spreadsheet's "queue" sheet, where they wait (for as long as it takes) until SpendLens starts and
 * collects them.
 *
 * Setup (once), from a new Google Sheet: Extensions > Apps Script, paste this file, then
 *   1. Project Settings > Script properties, add:
 *        BOT_TOKEN   the token from @BotFather
 *        ALLOWED_ID  your numeric Telegram ID (the bot tells you; it is TELEGRAM_USER_ID in .env.local)
 *        SECRET      any long random text; the same value goes in .env.local as TELEGRAM_RELAY_SECRET
 *   2. Triggers > Add trigger: function "rescue", time-driven, hour timer, every hour.
 *   3. Deploy > New deployment > Web app, execute as "Me", access "Anyone". Copy the web app URL into
 *      .env.local as TELEGRAM_RELAY_URL. (Anyone can reach the URL, but every call must carry SECRET.)
 *
 * Nothing here needs editing; the three values live in Script properties, not in the code.
 */
const SILENT_HOURS = 12;
const QUEUE = 'queue';

function props_() {
  return PropertiesService.getScriptProperties();
}

function queue_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(QUEUE);
  if (!sheet) {
    sheet = book.insertSheet(QUEUE);
    sheet.appendRow(['update_id', 'saved_at', 'update']);
  }
  return sheet;
}

/** Rows of the queue as [{row, id, update}], oldest first. */
function queued_() {
  const sheet = queue_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 3).getValues()
    .map((r, i) => ({ row: i + 2, id: Number(r[0]), update: r[2] }))
    .filter(r => r.id);
}

function telegram_(method, payload) {
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + props_().getProperty('BOT_TOKEN') + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true,
  });
  const data = JSON.parse(res.getContentText());
  if (!data.ok) throw new Error(method + ': ' + data.description);
  return data.result;
}

function sender_(update) {
  const part = update.message || update.callback_query || {};
  return part.from ? String(part.from.id) : '';
}

/** The hourly timer. Returns straight away unless SpendLens has been silent for SILENT_HOURS. */
function rescue() {
  const p = props_();
  const seen = Number(p.getProperty('LAST_SEEN') || 0);
  if (!seen) {                       // first run: start the clock instead of racing a SpendLens that is running
    p.setProperty('LAST_SEEN', String(Date.now()));
    return;
  }
  if (Date.now() - seen < SILENT_HOURS * 3600 * 1000) return;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const updates = telegram_('getUpdates', { timeout: 0, limit: 100, allowed_updates: ['message', 'callback_query'] });
    if (!updates.length) return;
    const allowed = String(p.getProperty('ALLOWED_ID') || '');
    const have = new Set(queued_().map(r => r.id));
    const rows = updates
      .filter(u => allowed && sender_(u) === allowed && !have.has(u.update_id))
      .map(u => [u.update_id, new Date(), JSON.stringify(u)]);
    if (rows.length) {
      const sheet = queue_();
      sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
      SpreadsheetApp.flush();        // on the sheet before Telegram is told to forget them
    }
    const next = Math.max.apply(null, updates.map(u => u.update_id)) + 1;
    telegram_('getUpdates', { offset: next, limit: 1, timeout: 0 });
    const messages = rows.filter(r => JSON.parse(r[2]).message).length;
    if (messages) {
      telegram_('sendMessage', {
        chat_id: allowed,
        text: 'SpendLens is off. Saved ' + messages + (messages === 1 ? ' message' : ' messages') +
              ' for later ✓ They will be added when it next starts.',
      });
    }
  } finally {
    lock.releaseLock();
  }
}

/** Constant-time comparison, so the secret can't be guessed a character at a time. */
function same_(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}

/** SpendLens calls this: {secret, action: "pull"} (also the hello) or {secret, action: "ack", ids: [...]}. */
function doPost(e) {
  let out;
  try {
    const body = JSON.parse(e.postData.contents);
    const secret = props_().getProperty('SECRET');
    if (!secret || !same_(body.secret, secret)) {
      out = { ok: false, error: 'forbidden' };
    } else {
      const lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try {
        if (body.action === 'pull') {
          props_().setProperty('LAST_SEEN', String(Date.now()));
          out = { ok: true, updates: queued_().map(r => JSON.parse(r.update)) };
        } else if (body.action === 'ack') {
          const done = new Set((body.ids || []).map(Number));
          const sheet = queue_();
          queued_().reverse().forEach(r => { if (done.has(r.id)) sheet.deleteRow(r.row); });
          out = { ok: true };
        } else {
          out = { ok: false, error: 'unknown action' };
        }
      } finally {
        lock.releaseLock();
      }
    }
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
