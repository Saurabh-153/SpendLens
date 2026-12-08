"""The Telegram expense bot (telegram_bot.py) against a fake Telegram and a fake safety net: nothing here touches
the network. Messages are dated in 2017 so they never land in a month another test looks at."""
import itertools
import json
from datetime import datetime

import pytest

API = "/spendlens/api"
ME = 777001
_uid = itertools.count(5_000_000)
_word = itertools.count(1)


def stamp(day, hour=12):
    return int(datetime(*map(int, day.split("-")), hour, 0).timestamp())


def message(text, day="2017-03-05", sender=ME, uid=None):
    uid = uid or next(_uid)
    return {"update_id": uid, "message": {"message_id": uid % 100000, "date": stamp(day), "text": text,
                                          "from": {"id": sender}, "chat": {"id": sender}}}


def tap(data, sender=ME, on_message=4242):
    return {"update_id": next(_uid), "callback_query": {"id": "cb", "data": data, "from": {"id": sender},
                                                        "message": {"message_id": on_message, "chat": {"id": sender}}}}


class FakeTelegram:
    """Stands in for telegram_bot.tg: records what the bot sends and hands out queued updates like getUpdates."""

    def __init__(self):
        self.calls, self.queue, self.on_get = [], [], None

    def __call__(self, method, _timeout=15, **params):
        self.calls.append((method, params))
        if method == "getUpdates":
            if self.on_get:
                self.on_get(params)
            if "offset" in params:
                self.queue = [u for u in self.queue if u["update_id"] >= params["offset"]]
            return list(self.queue)
        return {"message_id": 4242}

    def texts(self, method="sendMessage"):
        return [p["text"] for m, p in self.calls if m == method]

    def last(self, *methods):
        return [p for m, p in self.calls if m in (methods or ("sendMessage", "editMessageText"))][-1]

    def buttons(self):
        return [b["callback_data"] for row in self.last()["reply_markup"]["inline_keyboard"] for b in row]


@pytest.fixture
def bot(seeded_db, monkeypatch):
    import telegram_ai
    import telegram_bot
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "test-token")
    monkeypatch.setenv("TELEGRAM_USER_ID", str(ME))
    monkeypatch.delenv("TELEGRAM_RELAY_URL", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    fake = FakeTelegram()
    monkeypatch.setattr(telegram_bot, "tg", fake)
    monkeypatch.setattr(telegram_ai, "_complete", lambda prompt: pytest.fail("the AI was called"))
    telegram_bot.cycle.last_ping = 0.0
    telegram_bot.fake = fake
    return telegram_bot


def run(bot, *updates, summary=False):
    """Receive updates and work through the inbox, as one round of the loop does."""
    with bot._session() as s:
        new = bot.receive(s, list(updates))
        counts = bot.work(s, summary=summary)
    return new, counts


def inbox_row(bot, update):
    from db.models import TelegramInbox
    with bot._session() as s:
        return s.query(TelegramInbox).filter(TelegramInbox.update_id == update["update_id"]).first()


def expense_of(bot, update):
    from db.models import Expense
    row = inbox_row(bot, update)
    with bot._session() as s:
        return s.get(Expense, row.expense_id) if row and row.expense_id else None


def category(bot, name):
    from db.models import Category
    with bot._session() as s:
        return s.query(Category).filter(Category.name == name).one()


def sub(bot, cat_name, name):
    from db.models import Subcategory
    cid = category(bot, cat_name).id
    with bot._session() as s:
        return s.query(Subcategory).filter(Subcategory.category_id == cid, Subcategory.name == name).one()


def test_a_message_becomes_an_expense_on_the_day_it_was_sent(bot):
    u = message("499 netflix", day="2017-03-05")
    assert run(bot, u) == (1, {"added": 1})
    e = expense_of(bot, u)
    assert (e.amount, e.date, e.note, e.user_id) == (499, "2017-03-05", "netflix", 1)
    assert e.category_id == category(bot, "Utilities").id
    assert e.subcategory_id == sub(bot, "Utilities", "OTT & Subscriptions").id   # the existing note rules
    reply = bot.fake.last()
    assert reply["text"].startswith("Added ₹499 · Utilities › OTT & Subscriptions · Sun 5 Mar")
    assert bot.fake.buttons() == [f"c:{inbox_row(bot, u).id}", f"u:{inbox_row(bot, u).id}"]


def test_the_category_can_be_named_outright(bot):
    u = message("1,250.50 groceries monthly shop")
    run(bot, u)
    e = expense_of(bot, u)
    assert e.category_id == category(bot, "Groceries").id and e.amount == 1250.5
    u2 = message("60 milk")          # also a rule under Groceries and Doctor; the category called Milk wins
    run(bot, u2)
    assert expense_of(bot, u2).category_id == category(bot, "Milk").id


def test_replaying_a_batch_adds_nothing_twice(bot):
    from db.models import Expense
    u = message("75 netflix replay", day="2017-04-01")
    run(bot, u)
    assert run(bot, u) == (0, {})
    with bot._session() as s:
        assert s.query(Expense).filter(Expense.note == "netflix replay").count() == 1


def test_telegram_is_told_to_forget_a_batch_only_after_it_is_saved(bot):
    u = message("80 netflix confirm", day="2017-04-02")
    seen = []
    bot.fake.queue = [u]
    bot.fake.on_get = lambda params: seen.append((params.get("offset"), inbox_row(bot, u) is not None))
    offset = bot.cycle(None, wait=0)
    assert offset == u["update_id"] + 1
    assert bot.cycle(offset, wait=0) == offset
    assert seen == [(None, False), (u["update_id"] + 1, True)]
    assert expense_of(bot, u).amount == 80


def test_the_same_message_from_telegram_and_the_safety_net_is_added_once(bot, monkeypatch):
    from db.models import Expense
    u = message("85 netflix rescued", day="2017-04-03")
    relayed = []

    def relay(action, **body):
        relayed.append((action, body, inbox_row(bot, u) is not None))
        return {"ok": True, "updates": [u] if action == "pull" else []}

    monkeypatch.setenv("TELEGRAM_RELAY_URL", "https://relay.invalid/exec")
    monkeypatch.setattr(bot, "relay", relay)
    bot.fake.queue = [u]
    bot.cycle(None, first=True, wait=0)
    assert relayed == [("pull", {}, False), ("ack", {"ids": [u["update_id"]]}, True)], "acknowledged only once saved"
    with bot._session() as s:
        assert s.query(Expense).filter(Expense.note == "netflix rescued").count() == 1
    assert "answerCallbackQuery" not in [m for m, _ in bot.fake.calls]


def test_a_safety_net_that_is_down_does_not_stop_telegram(bot, monkeypatch):
    def relay(action, **body):
        raise OSError("unreachable")

    monkeypatch.setenv("TELEGRAM_RELAY_URL", "https://relay.invalid/exec")
    monkeypatch.setattr(bot, "relay", relay)
    u = message("86 netflix direct", day="2017-04-04")
    bot.fake.queue = [u]
    bot.cycle(None, first=True, wait=0)
    assert expense_of(bot, u).amount == 86 and "unreachable" in bot.state["relay_error"]


def test_nothing_is_fetched_while_the_database_is_read_only(bot, monkeypatch):
    monkeypatch.setattr(bot.failover, "read_only", lambda: True)
    bot.fake.queue = [message("87 netflix waiting")]
    assert bot.cycle(11, wait=0) == 11
    assert bot.fake.calls == [] and "read-only" in bot.state["last_error"]


def test_an_unknown_word_is_held_until_a_category_is_picked_then_remembered(bot):
    word = f"zzqx{next(_word)}"
    u = message(f"200 {word} thing", day="2017-05-06")
    assert run(bot, u) == (1, {"needs_category": 1})
    row = inbox_row(bot, u)
    assert row.status == "needs_category" and expense_of(bot, u) is None
    assert "Which category?" in bot.fake.last()["text"]
    eat, delivery = category(bot, "Eat Out / Order"), sub(bot, "Eat Out / Order", "Food delivery")
    assert f"k:{row.id}:{eat.id}" in bot.fake.buttons()

    run(bot, tap(f"k:{row.id}:{eat.id}"))                      # the category: now its sub-categories are offered
    assert expense_of(bot, u) is None
    assert f"s:{row.id}:{eat.id}:{delivery.id}" in bot.fake.buttons() and f"s:{row.id}:{eat.id}:0" in bot.fake.buttons()

    run(bot, tap(f"s:{row.id}:{eat.id}:{delivery.id}"))
    e = expense_of(bot, u)
    assert (e.amount, e.date, e.category_id, e.subcategory_id) == (200, "2017-05-06", eat.id, delivery.id)
    assert bot.fake.last("editMessageText")["text"].startswith("Added ₹200 · Eat Out / Order › Food delivery")

    again = message(f"90 {word}", day="2017-05-07")           # the word is known now: no question
    assert run(bot, again) == (1, {"added": 1})
    e2 = expense_of(bot, again)
    assert (e2.category_id, e2.subcategory_id) == (eat.id, delivery.id)


def test_change_moves_the_expense_instead_of_adding_another(bot):
    from db.models import Expense
    note = f"prime change{next(_word)}"     # "prime" is a Utilities rule; the pick below teaches the bot otherwise
    u = message(f"310 {note}", day="2017-06-01")
    run(bot, u)
    row, first = inbox_row(bot, u), expense_of(bot, u)
    misc = category(bot, "Miscellaneous")
    run(bot, tap(f"c:{row.id}"))
    assert f"k:{row.id}:{misc.id}" in bot.fake.buttons()
    run(bot, tap(f"s:{row.id}:{misc.id}:0"))
    moved = expense_of(bot, u)
    assert moved.id == first.id and (moved.category_id, moved.subcategory_id) == (misc.id, None)
    with bot._session() as s:
        assert s.query(Expense).filter(Expense.note == note).count() == 1


def test_undo_by_button_and_by_command(bot):
    from db.models import Expense
    u = message("41 netflix undo-a", day="2017-06-02")
    run(bot, u)
    run(bot, tap(f"u:{inbox_row(bot, u).id}"))
    assert inbox_row(bot, u).status == "undone" and bot.fake.last()["text"].startswith("Removed ₹41")
    u2 = message("42 netflix undo-b", day="2017-06-02")
    run(bot, u2)
    run(bot, message("/undo"))
    assert inbox_row(bot, u2).status == "undone"
    with bot._session() as s:
        assert s.query(Expense).filter(Expense.note.in_(["netflix undo-a", "netflix undo-b"])).count() == 0
    run(bot, tap(f"c:{inbox_row(bot, u2).id}"))      # a stale button on a removed expense explains itself
    assert "removed" in bot.fake.last()["text"].lower() or "category" in bot.fake.last()["text"].lower()


def test_unreadable_messages_are_kept_as_failed_and_answered(bot):
    u = message("hello there")
    assert run(bot, u) == (1, {"failed": 1})
    assert inbox_row(bot, u).status == "failed" and "amount" in bot.fake.last()["text"]


def test_other_telegram_accounts_are_ignored(bot):
    u, t = message("500 netflix stranger", sender=999), tap("u:1", sender=999)
    assert run(bot, u, t) == (0, {})
    assert inbox_row(bot, u) is None and bot.fake.calls == []


def test_until_an_account_is_set_the_bot_only_says_your_id(bot, monkeypatch):
    monkeypatch.delenv("TELEGRAM_USER_ID")
    u = message("500 netflix nobody", sender=31337)
    assert run(bot, u) == (0, {})
    assert inbox_row(bot, u) is None and "TELEGRAM_USER_ID=31337" in bot.fake.last()["text"]


def test_a_catch_up_of_several_messages_ends_with_one_summary(bot):
    batch = [message("11 netflix s1"), message("12 netflix s2"), message("nonsense")]
    run(bot, *batch, summary=True)
    assert bot.fake.texts()[-1] == "Caught up on 3 messages: 2 added, 1 I couldn't read."


def test_commands_answer(bot):
    run(bot, message("/month"), message("/today"), message("/help@my_bot"))
    month, today, help_text = bot.fake.texts()[-3:]
    assert "spent ₹" in month and today.startswith("Today: ₹") and "450 swiggy dinner" in help_text


# ---------------------------------------------------------------- the AI fallback

def ai(bot, monkeypatch, answer):
    import telegram_ai
    prompts = []
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(telegram_ai, "_complete", lambda p: prompts.append(p) or (answer if isinstance(answer, str) else json.dumps(answer)))
    return prompts


def test_rules_win_and_the_ai_is_not_asked(bot, monkeypatch):
    prompts = ai(bot, monkeypatch, {"category_id": category(bot, "Miscellaneous").id, "confident": True})
    u = message("199 netflix rules-first")
    run(bot, u)
    assert prompts == [] and expense_of(bot, u).category_id == category(bot, "Utilities").id


def test_the_ai_places_what_the_rules_cannot(bot, monkeypatch):
    transport, cab = category(bot, "Transport"), sub(bot, "Transport", "Cab & Auto")
    prompts = ai(bot, monkeypatch, {"category_id": transport.id, "subcategory_id": cab.id, "confident": True})
    note = f"zzai{next(_word)} rapido ride"
    u = message(f"140 {note}")
    assert run(bot, u) == (1, {"added": 1})
    e = expense_of(bot, u)
    assert (e.category_id, e.subcategory_id) == (transport.id, cab.id)
    assert len(prompts) == 1 and note in prompts[0] and "140" not in prompts[0], "only the note and the names are sent"


@pytest.mark.parametrize("answer", [
    {"category_id": 987654, "confident": True},                 # not one of this user's categories
    {"category_id": 2, "confident": False},                     # unsure
    "not json",
])
def test_an_ai_answer_that_cannot_be_trusted_is_held(bot, monkeypatch, answer):
    ai(bot, monkeypatch, answer)
    u = message(f"150 zzai{next(_word)} mystery")
    assert run(bot, u) == (1, {"needs_category": 1})
    assert expense_of(bot, u) is None


def test_a_sub_category_of_another_category_is_dropped(bot, monkeypatch):
    ai(bot, monkeypatch, {"category_id": category(bot, "Transport").id, "confident": True,
                          "subcategory_id": sub(bot, "Utilities", "Electricity").id})
    u = message(f"160 zzai{next(_word)} odd")
    run(bot, u)
    assert expense_of(bot, u).subcategory_id is None


# ---------------------------------------------------------------- Admin > Telegram

def test_waiting_messages_can_be_resolved_or_dismissed_in_the_app(bot, client):
    held, junk = message(f"220 zzapp{next(_word)} held", day="2017-07-01"), message("just words")
    run(bot, held, junk)
    rows = {r["id"]: r for r in client.get(f"{API}/telegram/inbox").json()}
    h, j = inbox_row(bot, held), inbox_row(bot, junk)
    assert rows[h.id]["status"] == "needs_category" and (rows[h.id]["amount"], rows[h.id]["date"]) == (220, "2017-07-01")
    assert rows[j.id]["status"] == "failed" and rows[j.id]["amount"] is None and rows[j.id]["error"]

    misc = category(bot, "Miscellaneous")
    assert client.post(f"{API}/telegram/inbox/{h.id}/resolve", json={"category_id": 987654}).status_code == 400
    r = client.post(f"{API}/telegram/inbox/{h.id}/resolve", json={"category_id": misc.id})
    assert r.status_code == 200 and expense_of(bot, held).category_id == misc.id
    assert client.post(f"{API}/telegram/inbox/{h.id}/resolve", json={"category_id": misc.id}).status_code == 404
    assert client.delete(f"{API}/telegram/inbox/{j.id}").status_code == 200
    left = {r["id"] for r in client.get(f"{API}/telegram/inbox").json()}
    assert h.id not in left and j.id not in left


def test_status_reports_the_connection(bot, client):
    s = client.get(f"{API}/telegram/status").json()
    assert s["configured"] is True and s["user_set"] is True and s["safety_net"] is False and s["ai"] is False
    assert s["added"] >= 0 and s["needs_category"] >= 0


def test_the_telegram_screen_is_admin_only(bot, make_user):
    user, _ = make_user(modules=["expense"])
    assert user.get(f"{API}/telegram/status").status_code == 403
    assert user.get(f"{API}/telegram/inbox").status_code == 403
    assert user.post(f"{API}/telegram/inbox/1/resolve", json={"category_id": 1}).status_code == 403
    assert user.delete(f"{API}/telegram/inbox/1").status_code == 403


def test_the_bot_does_not_start_without_a_token(bot, monkeypatch):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN")
    assert bot.start() is False and bot.state["running"] is False
