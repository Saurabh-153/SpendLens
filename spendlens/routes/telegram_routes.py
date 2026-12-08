"""Admin > Telegram: whether the expense bot is connected, and the messages it could not place on its own
(waiting for a category, or unreadable). The bot itself is telegram_bot.py; it serves the admin only."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import auth
import telegram_ai
import telegram_bot as bot
import telegram_parse as tp
from db.engine import get_session
from db.models import TelegramInbox

router = APIRouter(prefix="/spendlens/api/telegram", tags=["telegram"], dependencies=[Depends(auth.require_admin)])

OPEN = ("needs_category", "failed")


class Resolve(BaseModel):
    category_id: int
    subcategory_id: int | None = None


def _item(row):
    out = {"id": row.id, "sent_at": row.sent_at, "text": row.text, "status": row.status, "error": row.error,
           "amount": None, "date": None, "note": None}
    try:
        p = tp.parse(row.text, datetime.fromisoformat(row.sent_at))
        out.update(amount=p.amount, date=p.date, note=p.note)
    except tp.ParseError:
        pass
    return out


def _messages(session):
    return session.query(TelegramInbox).filter(TelegramInbox.kind == "message")


@router.get("/status")
def status(session=Depends(get_session)):
    counts = {s: _messages(session).filter(TelegramInbox.status == s).count() for s in ("added", *OPEN)}
    return {"configured": bot.configured(), "running": bot.state["running"], "user_set": bot.allowed_id() is not None,
            "safety_net": bool(bot.relay_url()), "ai": telegram_ai.available(),
            "last_sync": bot.state["last_sync"], "last_error": bot.state["last_error"],
            "safety_net_last_ok": bot.state["relay_last_ok"], "safety_net_error": bot.state["relay_error"],
            "added": counts["added"], "needs_category": counts["needs_category"], "failed": counts["failed"]}


@router.get("/inbox")
def inbox(session=Depends(get_session)):
    """Messages still waiting for you, oldest first."""
    rows = _messages(session).filter(TelegramInbox.status.in_(OPEN)).order_by(TelegramInbox.id).all()
    return [_item(r) for r in rows]


def _open_row(session, rid):
    row = session.get(TelegramInbox, rid)
    if row is None or row.kind != "message" or row.status not in OPEN:
        raise HTTPException(status_code=404, detail="That message is not waiting any more")
    return row


@router.post("/inbox/{rid}/resolve")
def resolve(rid: int, data: Resolve, session=Depends(get_session)):
    """Pick the category for a waiting message: adds the expense and remembers the word, as a tap in Telegram would."""
    row = _open_row(session, rid)
    try:
        exp = bot.place(session, row, data.category_id, data.subcategory_id, learn=True)
    except bot.Problem as e:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True, "expense_id": exp.id}


@router.delete("/inbox/{rid}")
def dismiss(rid: int, session=Depends(get_session)):
    """Drop a waiting message without adding anything."""
    row = _open_row(session, rid)
    row.status = "undone"
    session.commit()
    return {"ok": True}
