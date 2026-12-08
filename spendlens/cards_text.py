"""Reading amounts and dates as card statements print them; shared by cards.py and the cards_<bank>.py parsers."""
from datetime import datetime


def money(s):
    """"1,23,456.78" -> 123456.78"""
    return float(s.replace(",", ""))


def long_date(s):
    """"05 Nov, 2026" or "05 Nov 2026" -> "2026-11-05"."""
    return datetime.strptime(s.replace(",", ""), "%d %b %Y").date().isoformat()
