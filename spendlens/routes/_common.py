"""Shared by the routes/*_routes.py modules."""
import re

from fastapi import HTTPException

from db.base import row_dict  # noqa: F401  (re-exported: routes import it from here)

ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def bad(detail, status=400):
    """Stop the request with an error the UI shows as is."""
    raise HTTPException(status_code=status, detail=detail)


def split_csv(text):
    """"a,b" -> ["a", "b"]: lists kept in one text column."""
    return [x for x in (text or "").split(",") if x]


def csv_cell(value):
    """A value as a spreadsheet will read it safely: text that starts like a formula (= + - @, tab, CR) gets a
    leading apostrophe so Excel / Sheets show it instead of running it. Numbers stay numbers (a loss is -1234)."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return "" if value is None else value
