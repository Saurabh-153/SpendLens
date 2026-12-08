"""DATABASE_URL (and friends) from the git-ignored .env.local in the project root, unless already set, so app.py and
the command-line tools use PostgreSQL when it is configured. No file: SQLite, exactly as before.
Must run before anything imports db.engine, which reads DATABASE_URL once."""
import os
from pathlib import Path


KEYS = ("DATABASE_URL", "SPENDLENS_MIRROR",
        # the Telegram expense bot (telegram_bot.py) and its optional helpers
        "TELEGRAM_BOT_TOKEN", "TELEGRAM_USER_ID", "TELEGRAM_RELAY_URL", "TELEGRAM_RELAY_SECRET",
        "GEMINI_API_KEY", "GEMINI_MODEL")


def load():
    env_file = Path(__file__).resolve().parent.parent / ".env.local"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.strip().partition("=")
        if sep and key in KEYS and key not in os.environ:
            os.environ[key] = value.strip()
