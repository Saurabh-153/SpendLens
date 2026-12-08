"""Reading a Telegram message as an expense: "450 swiggy dinner #yesterday" -> amount, date and note, then the
category and sub-category the note belongs to. No network here; telegram_bot.py does the talking.

The date is the day the message was *sent*, never the day it is processed, so a message that waited in the queue
lands on the right day. `#yesterday`, `#today` and `#dd/mm` (or `#dd/mm/yyyy`) override it.
"""
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from database import categories_for_month
from db.models import TelegramKeyword
from subcategories import best_rule, load_rules, match_rules, normalize, sub_allowed, subcategories_for_month

EXAMPLE = "450 swiggy dinner"

_DATE_TAG = re.compile(r"#(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?(?![\w/])")
_WORD_TAG = re.compile(r"#(yesterday|yday|today)\b", re.I)
_AMOUNT = re.compile(r"(?<![\w.,])(?:₹|rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k\b)?(?:\s*(?:rs\b\.?|/-))?(?!\w)", re.I)
MAX_AMOUNT = 10_000_000   # one crore: anything larger in a chat message is a typo (a phone number, an OTP)


class ParseError(ValueError):
    """The message can't be read as an expense; the text is what the bot replies."""


@dataclass
class Parsed:
    amount: float
    date: str      # YYYY-MM-DD
    note: str


def parse(text, sent):
    """Parsed(amount, date, note) from a message sent at `sent` (a local datetime). Raises ParseError."""
    rest = (text or "").strip()
    day = sent.date()

    m = _WORD_TAG.search(rest)
    if m:
        if m.group(1).lower() != "today":
            day -= timedelta(days=1)
        rest = rest[:m.start()] + " " + rest[m.end():]
    m = _DATE_TAG.search(rest)
    if m:
        day = _tagged_day(m, sent.date())
        rest = rest[:m.start()] + " " + rest[m.end():]

    m = _AMOUNT.search(rest)
    if not m:
        raise ParseError(f"I couldn't find an amount. Send it like: {EXAMPLE}")
    amount = float(m.group(1).replace(",", ""))
    if m.group(2):
        amount *= 1000
    if amount <= 0:
        raise ParseError("The amount must be more than zero.")
    if amount > MAX_AMOUNT:
        raise ParseError(f"{m.group(1)} looks too large to be an expense. Send it like: {EXAMPLE}")
    note = re.sub(r"\s+", " ", rest[:m.start()] + " " + rest[m.end():]).strip(" -:,")
    return Parsed(round(amount, 2), day.isoformat(), note)


def _tagged_day(m, sent_day):
    dd, mm, yy = int(m.group(1)), int(m.group(2)), m.group(3)
    try:
        if yy:
            return date(int(yy) + (2000 if len(yy) == 2 else 0), mm, dd)
        day = date(sent_day.year, mm, dd)
        # "#28/12" sent on 2 January means last December, not eleven months from now
        return day if day <= sent_day + timedelta(days=31) else date(sent_day.year - 1, mm, dd)
    except ValueError:
        raise ParseError(f"#{m.group(0)[1:]} is not a date I can read. Use #dd/mm, like #05/11.")


def sent_time(unix_seconds):
    """A Telegram message's `date` (seconds since 1970, UTC) as this computer's local time."""
    return datetime.fromtimestamp(int(unix_seconds))


# ---------------------------------------------------------------- category and sub-category

def words(note):
    return re.findall(r"[a-z0-9]+", normalize(note))


def keyword_of(note):
    """The word remembered when a category is picked for this note: its first word that isn't a number."""
    return next((w for w in words(note) if len(w) >= 3 and not w.isdigit()), None)


def open_categories(session, month):
    """Categories new spend may go to in `month`, in display order."""
    return [c for c in categories_for_month(session, month) if not c["archived"]]


def open_subcategories(session, category_id, month):
    return [s for s in subcategories_for_month(session, month, category_id) if not s["archived"]]


def _by_keyword(session, note, cats):
    learned = {k.keyword: k for k in session.query(TelegramKeyword).all()}
    ids = {c["id"] for c in cats}
    for w in words(note):
        k = learned.get(w)
        if k and k.category_id in ids:
            return k
    return None


def _by_name(note, cats):
    """The category the note's first word names: the whole name, one of its words, or the start of one
    ("groc" for Groceries). None when it names no category or more than one equally well."""
    ws = words(note)
    if not ws:
        return None
    first, best, tied = ws[0], None, False
    for c in cats:
        tokens = words(c["name"])
        if first == "".join(tokens) or first == " ".join(tokens):
            rank = 0
        elif len(first) >= 3 and first in tokens:
            rank = 1
        elif len(first) >= 4 and any(t.startswith(first) for t in tokens):
            rank = 2
        else:
            continue
        if best is None or rank < best[0]:
            best, tied = (rank, c["id"]), False
        elif rank == best[0]:
            tied = True
    return None if best is None or tied else best[1]


def _by_rules(session, note, cats):
    """(category id, sub-category id) when the note rules of exactly one category match best; None on no match or
    a tie ("swiggy" is a rule under both Groceries and Eat Out)."""
    hits = []
    for c in cats:
        hit = best_rule(load_rules(session, c["id"]), note)
        if hit:
            hits.append((hit[0], c["id"], hit[1]))
    if not hits:
        return None
    hits.sort()
    if len(hits) > 1 and hits[0][0] == hits[1][0]:
        return None
    return hits[0][1], hits[0][2]


def sub_for(session, category_id, note, month, preferred=None):
    """The sub-category for a note within a category: `preferred` if it is usable that month, else the note rules."""
    for sid in (preferred, match_rules(load_rules(session, category_id), note)):
        if sid and sub_allowed(session, category_id, sid, month):
            return sid
    return None


def resolve(session, note, month):
    """(category id, sub-category id or None) without asking anyone, or None when the note doesn't say clearly."""
    cats = open_categories(session, month)
    k = _by_keyword(session, note, cats)
    if k:
        return k.category_id, sub_for(session, k.category_id, note, month, k.subcategory_id)
    cid = _by_name(note, cats)
    if cid:
        return cid, sub_for(session, cid, note, month)
    hit = _by_rules(session, note, cats)
    if hit:
        return hit[0], sub_for(session, hit[0], note, month, hit[1])
    return None


def learn(session, note, category_id, subcategory_id):
    """Remember this note's keyword for the category that was picked (the caller commits)."""
    word = keyword_of(note)
    if not word:
        return
    k = session.query(TelegramKeyword).filter(TelegramKeyword.keyword == word).first()
    if k:
        k.category_id, k.subcategory_id = category_id, subcategory_id
    else:
        session.add(TelegramKeyword(keyword=word, category_id=category_id, subcategory_id=subcategory_id))
