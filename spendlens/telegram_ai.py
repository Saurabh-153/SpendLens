"""Optional: ask Google's Gemini which category a Telegram expense belongs to, for the notes the rules in
telegram_parse.py can't place. Off unless GEMINI_API_KEY is set (a free key from aistudio.google.com).

What is sent: the note text and the names of your categories and sub-categories. Nothing else (no amounts, no
dates, no other expenses). On Google's free tier that content may be used to improve their products.
Any failure, a slow answer or an unsure one returns None, and the bot asks you instead.
"""
import json
import os
import urllib.request

DEFAULT_MODEL = "gemini-3.1-flash-lite"
URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
TIMEOUT_S = 12

_SCHEMA = {
    "type": "object",
    "properties": {"category_id": {"type": "integer"}, "subcategory_id": {"type": ["integer", "null"]},
                   "confident": {"type": "boolean"}},
    "required": ["category_id", "confident"],
}


def available():
    return bool(os.environ.get("GEMINI_API_KEY"))


def _prompt(note, categories, subcategories):
    lines = []
    for c in categories:
        subs = [f"{s['id']}={s['name']}" for s in subcategories if s["category_id"] == c["id"]]
        lines.append(f"{c['id']}={c['name']}" + (f"  (sub-categories: {'; '.join(subs)})" if subs else ""))
    return ("Classify one personal expense note from India into the user's own budget categories.\n"
            "Categories, as id=name:\n" + "\n".join(lines) + "\n\n"
            f"Expense note: {json.dumps(note)}\n\n"
            "Answer with the category_id, a subcategory_id of that category (or null when none fits), and "
            "confident=true only when the note clearly belongs there. If it could be several categories or you are "
            "guessing, set confident=false.")


def _complete(prompt):
    """The model's JSON text for a prompt. Tests replace this."""
    model = os.environ.get("GEMINI_MODEL") or DEFAULT_MODEL
    body = {"contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "responseJsonSchema": _SCHEMA}}
    req = urllib.request.Request(URL.format(model=model), data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "x-goog-api-key": os.environ["GEMINI_API_KEY"]})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
        data = json.loads(r.read().decode("utf-8"))
    return data["candidates"][0]["content"]["parts"][0]["text"]


def suggest(note, categories, subcategories):
    """(category id, sub-category id or None) for a note, or None. `categories` and `subcategories` are the dicts
    open that month; an answer naming anything else is thrown away."""
    if not available() or not note.strip() or not categories:
        return None
    try:
        answer = json.loads(_complete(_prompt(note, categories, subcategories)))
        if answer.get("confident") is not True:
            return None
        cid, sid = answer.get("category_id"), answer.get("subcategory_id")
    except Exception as e:  # network, quota, a malformed answer: the bot asks instead
        print("telegram ai:", type(e).__name__, e)
        return None
    if cid not in {c["id"] for c in categories}:
        return None
    if sid not in {s["id"] for s in subcategories if s["category_id"] == cid}:
        sid = None
    return cid, sid
