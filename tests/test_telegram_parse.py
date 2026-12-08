"""Reading a Telegram message as amount + date + note (telegram_parse.parse): no database, no network."""
from datetime import datetime

import pytest

SENT = datetime(2026, 11, 14, 21, 30)   # a Saturday evening


def parse(text, sent=SENT):
    import telegram_parse as tp
    return tp.parse(text, sent)


@pytest.mark.parametrize("text,amount,note", [
    ("450 swiggy dinner", 450, "swiggy dinner"),
    ("1,250.50 petrol", 1250.5, "petrol"),
    ("₹450 milk", 450, "milk"),
    ("rs 300 auto", 300, "auto"),
    ("Rs.300 auto", 300, "auto"),
    ("1.2k groceries", 1200, "groceries"),
    ("2k school fees", 2000, "school fees"),
    ("swiggy 450", 450, "swiggy"),
    ("450", 450, ""),
    ("450/- chai", 450, "chai"),
    ("  99   ice   cream  ", 99, "ice cream"),
    ("120 2 coffees", 120, "2 coffees"),          # the first number is the amount
])
def test_amount_and_note(text, amount, note):
    p = parse(text)
    assert (p.amount, p.note, p.date) == (amount, note, "2026-11-14")


@pytest.mark.parametrize("text,day", [
    ("300 milk #yesterday", "2026-11-13"),
    ("300 milk #YDAY", "2026-11-13"),
    ("300 milk #today", "2026-11-14"),
    ("300 milk #05/11", "2026-11-05"),
    ("300 milk #5-11", "2026-11-05"),
    ("300 milk #05/11/2025", "2025-11-05"),
    ("300 milk #05/11/25", "2025-11-05"),
    ("#12/11 300 milk", "2026-11-12"),             # the tag's digits are never read as the amount
])
def test_date_tags(text, day):
    p = parse(text)
    assert (p.amount, p.note, p.date) == (300, "milk", day)


def test_the_date_is_when_it_was_sent_not_when_it_is_read():
    assert parse("450 lunch", datetime(2026, 11, 10, 23, 59)).date == "2026-11-10"
    assert parse("450 lunch #yesterday", datetime(2026, 11, 1, 0, 5)).date == "2026-10-31"


def test_a_day_month_tag_just_after_new_year_means_last_year():
    assert parse("900 gift #28/12", datetime(2027, 1, 2, 9, 0)).date == "2026-12-28"
    assert parse("900 gift #03/01", datetime(2027, 1, 2, 9, 0)).date == "2027-01-03"   # tomorrow is allowed


@pytest.mark.parametrize("text", ["hello", "", "milk and eggs", "450kg rice", "0 nothing", "9876543210 call", "300 milk #45/13"])
def test_unreadable_messages_say_why(text):
    import telegram_parse as tp
    with pytest.raises(tp.ParseError) as e:
        parse(text)
    assert str(e.value)


def test_keyword_is_the_first_real_word():
    import telegram_parse as tp
    assert tp.keyword_of("swiggy dinner") == "swiggy"
    assert tp.keyword_of("2 coffees at xyz") == "coffees"
    assert tp.keyword_of("") is None
