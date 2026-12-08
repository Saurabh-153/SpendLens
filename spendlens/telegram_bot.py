"""Expenses from a Telegram chat: send "450 swiggy dinner" to your bot and it lands in the Expense sheet.

The server is often off, so nothing here assumes it is running when a message is sent:

  * Telegram keeps messages for a bot for 24 hours. While SpendLens runs, a background thread long-polls Telegram
    (`getUpdates`), so a message is added within a second or two; after a start it first works through whatever
    queued up while it was off.
  * Optional safety net (relay/apps-script/Code.gs, TELEGRAM_RELAY_URL): a Google Apps Script that hears from
    SpendLens every 30 minutes. Only when it has heard nothing for 12 hours does it copy the waiting messages out of
    Telegram into a Google Sheet, so they outlive the 24 hours. SpendLens collects them on its next start.

Every update is first saved in `telegram_inbox` (unique on Telegram's update_id) and only then confirmed to Telegram
or the safety net, and the expense is written in the same transaction that marks the inbox row done. A crash at any
point therefore loses nothing and adds nothing twice.

Only one Telegram account may use the bot (TELEGRAM_USER_ID); its expenses go to the bootstrap admin, user 1.
Settings come from the environment (.env.local): TELEGRAM_BOT_TOKEN, TELEGRAM_USER_ID, and optionally
TELEGRAM_RELAY_URL + TELEGRAM_RELAY_SECRET. Without a token nothing here runs.
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import date, datetime

from fastapi import HTTPException
from sqlalchemy import func

import telegram_ai
import telegram_parse as tp
from database import budget_for_month
from db import failover
from db.engine import SessionLocal
from db.models import Category, Expense, Subcategory, TelegramInbox

OWNER = 1                 # the bootstrap admin: the one person this bot serves
POLL_S = 25               # how long one getUpdates call waits for a message
HEARTBEAT_S = 30 * 60     # how often the safety net hears from us (it steps in after 12 hours of silence)
HELP = ("Send an expense as: amount, then what it was.\n"
        "  450 swiggy dinner\n"
        "  1,250.50 petrol\n"
        "  300 milk #yesterday\n"
        "  2k school fees #05/11\n\n"
        "The date is the day you send the message unless you add #yesterday or #dd/mm.\n"
        "I pick the category from your words; tap Change on my reply to correct it, and I'll remember.\n\n"
        "/today  what you spent today\n"
        "/month  this month against your budget\n"
        "/undo  remove the last expense added here")
COMMANDS = [("today", "What you spent today"), ("month", "This month against your budget"),
            ("undo", "Remove the last expense added here"), ("help", "How to send an expense")]

state = {"running": False, "last_sync": None, "last_error": "", "relay_last_ok": None, "relay_error": ""}


class TelegramError(RuntimeError):
    pass


class Problem(Exception):
    """Something the person can fix; the text is shown to them."""


# ---------------------------------------------------------------- settings

def token():
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


def allowed_id():
    raw = os.environ.get("TELEGRAM_USER_ID", "").strip()
    return int(raw) if raw.lstrip("-").isdigit() else None


def relay_url():
    return os.environ.get("TELEGRAM_RELAY_URL", "").strip()


def configured():
    return bool(token())


# ---------------------------------------------------------------- talking to Telegram and the safety net

def _post(url, body, timeout):
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode("utf-8"))
        except Exception:
            raise TelegramError(f"HTTP {e.code}") from None


def tg(method, _timeout=15, **params):
    """Call a Telegram Bot API method; returns its `result`. Tests replace this."""
    data = _post(f"https://api.telegram.org/bot{token()}/{method}", params, _timeout)
    if not data.get("ok"):
        raise TelegramError(f"{method}: {data.get('description') or data}")
    return data.get("result")


def relay(action, **body):
    """Call the safety net (Apps Script web app). Tests replace this."""
    data = _post(relay_url(), {"secret": os.environ.get("TELEGRAM_RELAY_SECRET", ""), "action": action, **body}, 30)
    if not data.get("ok"):
        raise TelegramError(f"safety net: {data.get('error') or data}")
    return data


def _keyboard(buttons):
    return {"inline_keyboard": [[{"text": label, "callback_data": data} for label, data in row] for row in buttons]}


def send(chat_id, text, buttons=None, reply_to=None):
    """Send a message; never raises (a reply that can't be sent must not undo the expense it reports)."""
    params = {"chat_id": chat_id, "text": text}
    if buttons:
        params["reply_markup"] = _keyboard(buttons)
    if reply_to:
        params["reply_parameters"] = {"message_id": reply_to, "allow_sending_without_reply": True}
    try:
        return tg("sendMessage", **params)
    except Exception as e:
        print("telegram: could not send a reply:", e)
        return None


def edit(chat_id, message_id, text, buttons=None):
    """Replace one of the bot's own messages (after a button tap); falls back to a new message."""
    try:
        return tg("editMessageText", chat_id=chat_id, message_id=message_id, text=text,
                  reply_markup=_keyboard(buttons or []))
    except Exception as e:
        if "not modified" in str(e):
            return None
        return send(chat_id, text, buttons)


# ---------------------------------------------------------------- wording

def inr(n):
    whole, frac = f"{abs(n):.2f}".split(".")
    if len(whole) > 3:
        whole = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", whole[:-3]) + "," + whole[-3:]
    return ("-" if n < 0 else "") + "₹" + whole + ("" if frac == "00" else "." + frac)


def _day(iso):
    return date.fromisoformat(iso).strftime("%a %d %b").replace(" 0", " ")


def _place(session, category_id, subcategory_id):
    cat = session.get(Category, category_id)
    sub = session.get(Subcategory, subcategory_id) if subcategory_id else None
    return (cat.name if cat else "?") + (f" › {sub.name}" if sub else "")


def _line(session, e):
    return f"{inr(e.amount)} · {_place(session, e.category_id, e.subcategory_id)} · {_day(e.date)}" + (f"\n{e.note}" if e.note else "")


def _added_buttons(row):
    return [[("Change category", f"c:{row.id}"), ("Undo", f"u:{row.id}")]]


def _pairs(items):
    return [items[i:i + 2] for i in range(0, len(items), 2)]


def _category_buttons(session, row, month):
    cats = tp.open_categories(session, month)
    return _pairs([(f"{c['icon']} {c['name']}".strip(), f"k:{row.id}:{c['id']}") for c in cats])


def _subcategory_buttons(row, category_id, subs):
    rows = _pairs([(s["name"], f"s:{row.id}:{category_id}:{s['id']}") for s in subs])
    return rows + [[("No sub-category", f"s:{row.id}:{category_id}:0"), ("« Back", f"c:{row.id}")]]


# ---------------------------------------------------------------- receiving

def _sender(update):
    part = update.get("message") or update.get("callback_query") or {}
    return (part.get("from") or {}).get("id")


def receive(session, updates, live=True):
    """Save updates to the inbox (commits). Returns how many were new. Anything not from the allowed account is
    dropped; until an account is set, the bot only tells the sender their id so it can be configured."""
    me, new = allowed_id(), 0
    for u in updates:
        msg, cb = u.get("message"), u.get("callback_query")
        if not (msg or cb) or "update_id" not in u:
            continue
        sender = _sender(u)
        if me is None:
            if msg and live:
                send(msg["chat"]["id"], f"Your Telegram ID is {sender}.\nAdd this line to .env.local and restart SpendLens:\n"
                                        f"TELEGRAM_USER_ID={sender}")
            continue
        if sender != me:
            continue
        if session.query(TelegramInbox.id).filter(TelegramInbox.update_id == u["update_id"]).first():
            continue
        if msg:
            session.add(TelegramInbox(update_id=u["update_id"], kind="message", chat_id=msg["chat"]["id"],
                                      message_id=msg.get("message_id", 0),
                                      sent_at=tp.sent_time(msg.get("date") or time.time()).isoformat(sep=" ", timespec="seconds"),
                                      text=(msg.get("text") or msg.get("caption") or "").strip()))
        else:
            on = cb.get("message") or {}
            if live:
                try:
                    tg("answerCallbackQuery", callback_query_id=cb["id"])   # stops the button's spinner
                except Exception:
                    pass
            session.add(TelegramInbox(update_id=u["update_id"], kind="callback", chat_id=(on.get("chat") or {}).get("id") or sender,
                                      message_id=on.get("message_id", 0),
                                      sent_at=datetime.now().isoformat(sep=" ", timespec="seconds"), text=cb.get("data") or ""))
        new += 1
    session.commit()
    return new


def collect_relay(session):
    """Tell the safety net we are alive and bring in anything it rescued. Rows are deleted there only after they
    are committed here."""
    updates = relay("pull").get("updates") or []
    if updates:
        receive(session, updates, live=False)
        relay("ack", ids=[u["update_id"] for u in updates if "update_id" in u])
    return len(updates)


# ---------------------------------------------------------------- turning a message into an expense

def _check(session, category_id, subcategory_id, month, keep_sub=None):
    from routes.expense_routes import ensure_category_open, ensure_sub_ok
    try:
        ensure_category_open(session, category_id, month)
        ensure_sub_ok(session, category_id, subcategory_id, month, keep_sub)
    except HTTPException as e:
        raise Problem(str(e.detail)) from None


def place(session, row, category_id, subcategory_id, learn=False):
    """Add the expense for an inbox row, or move the one it already became, and mark the row added - one commit.
    Returns the expense. Raises Problem."""
    if row.status == "undone":
        raise Problem("That expense was removed. Send it again to add it.")
    try:
        p = tp.parse(row.text, datetime.fromisoformat(row.sent_at))
    except tp.ParseError as e:
        raise Problem(str(e)) from None
    if row.status == "added":
        exp = session.get(Expense, row.expense_id) if row.expense_id else None
        if exp is None:
            raise Problem("That expense was deleted in the app.")
        _check(session, category_id, subcategory_id, exp.date[:7], exp.subcategory_id)
        exp.category_id, exp.subcategory_id = category_id, subcategory_id
    else:
        _check(session, category_id, subcategory_id, p.date[:7])
        exp = Expense(category_id=category_id, date=p.date, amount=p.amount, note=p.note, cashback=0,
                      subcategory_id=subcategory_id)
        session.add(exp)
        session.flush()
        row.expense_id = exp.id
    row.status, row.error = "added", ""
    if learn:
        tp.learn(session, p.note, category_id, subcategory_id)
    session.commit()
    return exp


def remove(session, row):
    """Undo: delete the expense a row became. Returns a line describing it, or raises Problem."""
    exp = session.get(Expense, row.expense_id) if row.status == "added" and row.expense_id else None
    if exp is None:
        raise Problem("There is nothing to undo for that message.")
    text = _line(session, exp)
    session.delete(exp)
    row.status = "undone"
    session.commit()
    return text


def _fail(session, row, why):
    row.status, row.error = "failed", str(why)[:300]
    session.commit()


def _on_expense(session, row):
    try:
        p = tp.parse(row.text, datetime.fromisoformat(row.sent_at))
    except tp.ParseError as e:
        _fail(session, row, e)
        send(row.chat_id, str(e), reply_to=row.message_id)
        return
    month = p.date[:7]
    hit = tp.resolve(session, p.note, month)
    if not hit and p.note:
        cats = tp.open_categories(session, month)
        hit = telegram_ai.suggest(p.note, cats, [s for c in cats for s in tp.open_subcategories(session, c["id"], month)])
    if hit:
        try:
            exp = place(session, row, hit[0], hit[1])
        except Problem as e:
            print("telegram: could not use the suggested category:", e)
        else:
            send(row.chat_id, "Added " + _line(session, exp), _added_buttons(row), reply_to=row.message_id)
            return
    row.status = "needs_category"
    session.commit()
    send(row.chat_id, f"{inr(p.amount)} · {p.note or 'no note'} · {_day(p.date)}\nWhich category?",
         _category_buttons(session, row, month), reply_to=row.message_id)


def _on_callback(session, row):
    kind, *args = row.text.split(":")
    row.status = "done"
    try:
        ids = [int(a) for a in args]
        target = session.get(TelegramInbox, ids[0]) if ids else None
        if target is None or target.kind != "message":
            raise Problem("That message is no longer in SpendLens.")
        if kind == "u":
            edit(row.chat_id, row.message_id, "Removed " + remove(session, target))
            return
        p = tp.parse(target.text, datetime.fromisoformat(target.sent_at))
        exp = session.get(Expense, target.expense_id) if target.status == "added" and target.expense_id else None
        month = exp.date[:7] if exp else p.date[:7]
        head = f"{inr(p.amount)} · {p.note or 'no note'} · {_day(exp.date if exp else p.date)}"
        if kind == "c":
            edit(row.chat_id, row.message_id, head + "\nWhich category?", _category_buttons(session, target, month))
        elif kind == "k":
            subs = tp.open_subcategories(session, ids[1], month)
            if subs:
                edit(row.chat_id, row.message_id, f"{head}\n{_place(session, ids[1], None)}: which sub-category?",
                     _subcategory_buttons(target, ids[1], subs))
            else:
                exp = place(session, target, ids[1], None, learn=True)
                edit(row.chat_id, row.message_id, "Added " + _line(session, exp), _added_buttons(target))
        elif kind == "s":
            exp = place(session, target, ids[1], ids[2] or None, learn=True)
            edit(row.chat_id, row.message_id, "Added " + _line(session, exp), _added_buttons(target))
        else:
            raise Problem("I don't know that button.")
    except (Problem, tp.ParseError) as e:
        session.rollback()
        row.status = "done"
        edit(row.chat_id, row.message_id, str(e))
    except (ValueError, IndexError):
        session.rollback()
        row.status = "done"
    finally:
        session.commit()


def _on_command(session, row):
    cmd = row.text.split()[0][1:].split("@")[0].lower()
    row.status = "done"
    if cmd == "today":
        today = date.today().isoformat()
        rows = session.query(Expense).filter(Expense.date == today).order_by(Expense.id).all()
        lines = [f"{inr(e.amount)} · {_place(session, e.category_id, e.subcategory_id)}" + (f" · {e.note}" if e.note else "")
                 for e in rows[-15:]]
        text = f"Today: {inr(sum(e.amount for e in rows))} in {len(rows)} entr{'y' if len(rows) == 1 else 'ies'}" + \
            ("\n" + "\n".join(lines) if lines else "")
    elif cmd == "month":
        month = date.today().strftime("%Y-%m")
        spent = session.query(func.coalesce(func.sum(Expense.amount), 0)).filter(Expense.date.like(f"{month}-%")).scalar()
        cap = budget_for_month(session, month)["budget_cap"]
        left = cap - spent
        text = f"{date.today().strftime('%B')}: spent {inr(round(spent))} of {inr(round(cap))}\n" + \
            (f"{inr(round(left))} left" if left >= 0 else f"{inr(round(-left))} over budget")
    elif cmd == "undo":
        last = session.query(TelegramInbox).filter(TelegramInbox.kind == "message", TelegramInbox.status == "added") \
            .order_by(TelegramInbox.id.desc()).first()
        try:
            if last is None:
                raise Problem("There is nothing to undo.")
            text = "Removed " + remove(session, last)
        except Problem as e:
            text = str(e)
    elif cmd in ("whoami", "id"):
        text = f"Your Telegram ID is {row.chat_id}."
    else:
        text = HELP
    session.commit()
    send(row.chat_id, text, reply_to=row.message_id)


def work(session, summary=False):
    """Handle every pending inbox row, oldest first. Returns {status: count} for the messages handled. With
    `summary`, a catch-up of several messages ends with one line saying what happened to them."""
    ids = [r.id for r in session.query(TelegramInbox.id).filter(TelegramInbox.status == "pending")
           .order_by(TelegramInbox.update_id).all()]
    counts, chat = {}, None
    for rid in ids:
        row = session.get(TelegramInbox, rid)
        try:
            if row.kind == "callback":
                _on_callback(session, row)
                continue
            if row.text.startswith("/"):
                _on_command(session, row)
                continue
            _on_expense(session, row)
        except Exception as e:  # one bad message must not block the ones behind it
            session.rollback()
            row = session.get(TelegramInbox, rid)
            _fail(session, row, f"{type(e).__name__}: {e}")
            print("telegram: message", rid, "failed:", type(e).__name__, e)
        counts[row.status] = counts.get(row.status, 0) + 1
        chat = row.chat_id
    if summary and sum(counts.values()) > 1:
        parts = [f"{counts[k]} {label}" for k, label in (("added", "added"), ("needs_category", "waiting for a category"),
                                                         ("failed", "I couldn't read")) if counts.get(k)]
        send(chat, f"Caught up on {sum(counts.values())} messages: " + ", ".join(parts) + ".")
    return counts


# ---------------------------------------------------------------- the background thread

def _session():
    s = SessionLocal()
    s.info["user_id"] = OWNER
    return s


def cycle(offset=None, first=False, wait=POLL_S):
    """One round: (on the first round and every 30 minutes) the safety net, then Telegram, then the inbox.
    Returns the offset for the next round. Telegram forgets a batch only when the next call passes that offset,
    which happens after the batch is committed here.

    While PostgreSQL is down and the app is on its read-only copy, nothing is fetched: everything stays queued."""
    if failover.read_only():
        state["last_error"] = "The database is read-only; messages are waiting."
        return offset
    now = time.monotonic()
    with _session() as s:
        if relay_url() and (first or now - cycle.last_ping >= HEARTBEAT_S):
            cycle.last_ping = now
            try:
                collect_relay(s)
                state["relay_last_ok"], state["relay_error"] = datetime.now().isoformat(timespec="seconds"), ""
            except Exception as e:  # the safety net being down must not stop the direct path
                s.rollback()
                state["relay_error"] = f"{type(e).__name__}: {e}"[:200]
                print("telegram: safety net:", e)
        params = {"timeout": wait, "allowed_updates": ["message", "callback_query"]}
        if offset is not None:
            params["offset"] = offset
        updates = tg("getUpdates", _timeout=wait + 10, **params) or []
        if updates:
            receive(s, updates)
            offset = max(u["update_id"] for u in updates) + 1
        work(s, summary=first)
    state["last_sync"], state["last_error"] = datetime.now().isoformat(timespec="seconds"), ""
    return offset


cycle.last_ping = 0.0


def _loop():
    time.sleep(5)   # let the server finish starting
    try:
        tg("setMyCommands", commands=[{"command": c, "description": d} for c, d in COMMANDS])
    except Exception as e:
        print("telegram:", e)
    offset, first = None, True
    while True:
        try:
            if failover.read_only():
                cycle(offset)   # records why nothing is happening
                time.sleep(30)
                continue
            # the first round doesn't wait, so a backlog is answered straight away
            offset = cycle(offset, first, wait=0 if first else POLL_S)
            first = False
        except Exception as e:  # keep the loop alive whatever happens (network down, Telegram busy, ...)
            state["last_error"] = f"{type(e).__name__}: {e}"[:200]
            print("telegram:", state["last_error"])
            time.sleep(15)


def start():
    """Start the bot's daemon thread if a token is configured. Returns whether it did."""
    if not configured() or state["running"]:
        return False
    state["running"] = True
    threading.Thread(target=_loop, daemon=True, name="telegram-bot").start()
    return True
