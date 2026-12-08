# Plan: log expenses from Telegram, queued while the server is off

## Context
You want to send short messages like `450 swiggy dinner` to a Telegram chat and have them land in the Expense sheet.
SpendLens runs on your PC and is often off, so every message must wait in a queue and be applied when the server starts.

Decisions made:
- **Telegram's own queue is the main path.** It holds unread bot messages for 24 hours; SpendLens reads it directly.
- **Google Apps Script is the safety net**, and it stays idle unless SpendLens has been silent for about 12 hours.
  Then it copies waiting messages into a private Google Sheet before Telegram drops them.
- **Category: rules, then free AI, with a Change button.** Learned words, category names and your existing note rules
  place it when they can; otherwise Gemini (free tier) picks category + sub-category from your lists.
- Every "Added" reply has a **Change** button: category list, then sub-category list.
- **AI unsure or not set up: hold and ask** with the same lists. Nothing is added until you pick.
- **Admin only.** One allowed Telegram ID; everything goes to user 1.

`plan/telegram-expense-bot-plan.md` is the older draft (pre-Alembic, pre-auth). I'll overwrite it with this plan at the end.

## How it works

```
PC on:   Phone -> Telegram <--long poll-- SpendLens thread -> telegram_inbox -> expenses -> reply "Added ₹450 · ..."
                                              | ping every 30 min
PC off:  Phone -> Telegram (holds 24h)        v
                      ^--- hourly timer: Apps Script, only if no ping for 12h -> Google Sheet, reply "Saved for later"
Start:   SpendLens pings, collects the Sheet rows, then reads Telegram, then processes everything oldest first
```

### 1. Schema (via `/new-migration`, one revision, SQLite + PostgreSQL)
- `telegram_inbox`: `id`, `user_id`, `update_id` (unique, so nothing is ever added twice), `chat_id`, `message_id`,
  `sent_at`, `text`, `status` (`pending` / `added` / `needs_category` / `failed` / `undone`), `expense_id`, `error`,
  `created_at`. Model in `spendlens/db/models/telegram.py`.
- `telegram_keywords`: `id`, `user_id`, `keyword`, `category_id`. Words learned from your button picks.
- Both carry `user_id`, so `db/scope.py` covers them; extend `tests/test_isolation.py`.

### 2. `spendlens/telegram_parse.py` (new, pure functions)
- Amount: first number (`450`, `1,250.50`, `₹450`, `1.2k`).
- Date: the time you **sent** the message (local time), never the processing time. `#yesterday` and `#dd/mm` override.
- Category, in order: learned keyword, then category name (prefix match on `categories_for_month`), then the existing
  note rules across all categories (`load_rules` / `match_rules` in `spendlens/subcategories.py`; a single clear
  winner only), then AI, else `needs_category`.
- Sub-category: `match_rules(load_rules(session, category_id), note)`, else the AI's pick, else none.

### 2b. `spendlens/telegram_ai.py` (new, small)
- `suggest(text, categories, subcategories)`: one Gemini call over `urllib.request`, asking for JSON
  `{category_id, subcategory_id, confident}`. Sends only the message text and your category / sub-category names.
- The answer is checked against the real ids for that month; unknown ids, `confident: false`, errors, timeouts or a
  missing `GEMINI_API_KEY` all fall through to hold-and-ask. Tests replace this function, as they do `_llm_complete`.
- The model name is a setting (`GEMINI_MODEL`); I'll pick the current free one from Google's docs during the build.

### 3. `spendlens/telegram_bot.py` (new)
- `start()`: daemon thread started from `spendlens/app.py` beside `start_scheduler`, only when `TELEGRAM_BOT_TOKEN`
  is set. On start: ping the safety net, collect its rows, then loop on Telegram `getUpdates` (25-second long poll,
  so replies are instant while the PC is on). Ping again every 30 minutes.
- Every batch: insert `telegram_inbox` rows and commit **before** confirming to Telegram or the Sheet, then process
  `pending` rows oldest first. A crash between steps loses nothing and adds nothing twice.
- Skips everything while `failover.read_only()`; messages simply wait.
- Uses `SessionLocal()` with `session.info["user_id"] = 1`. Messages from any other Telegram ID are ignored.
- Adds through the existing `create_expense(ExpenseCreate(...), session)` in `spendlens/routes/expense_routes.py`,
  so the closed-category and sub-category checks apply; an `HTTPException` becomes a reply and `failed`.
- HTTP with `urllib.request` (as `prices.py` does), so no new dependency. A catch-up of several messages gets one
  summary reply instead of one each.
- Each "Added ₹450 · Eat Out / Food delivery · 14 Nov" reply carries a **Change** button. It opens the category
  buttons, then that category's sub-category buttons (plus "None"), and updates the same expense row.
- `needs_category`: sends the same category → sub-category buttons; the expense is added once you pick.
- A pick or a change saves the note's first word to `telegram_keywords`, so next time it's placed without AI.
- Buttons can only be sent while the PC is on; for messages sent while it was off they appear at catch-up.
- Commands: `/today`, `/month`, `/undo` (deletes the last bot-added expense), `/help`.

### 4. Safety net: `relay/apps-script/Code.gs` (new, pasted into script.google.com)
- `rescue()` on an hourly timer: returns at once if the last ping is under 12 hours old. Otherwise it reads
  Telegram, appends each update to the Sheet, confirms them to Telegram, and replies "Saved for later ✓".
- `doPost()` web app, every call checked against a shared secret: `heartbeat`, `pull`, `ack` (deletes collected rows).
- `LockService` keeps the timer and a start-up pull from overlapping. If both sides read Telegram at the same
  moment Telegram rejects one, which SpendLens just retries.
- Token, secret and allowed ID live in Script Properties, not in the code. The feature works without the safety
  net if `TELEGRAM_RELAY_URL` is unset.

### 5. Settings
- `spendlens/envlocal.py`: allow `TELEGRAM_BOT_TOKEN`, `TELEGRAM_USER_ID`, `TELEGRAM_RELAY_URL`, `TELEGRAM_RELAY_SECRET`,
  `GEMINI_API_KEY`, `GEMINI_MODEL`.
- You add these to `.env.local` yourself; the repo's guard hook stops me from reading or writing that file.

### 6. App screen (via `/new-route`)
- `GET /telegram/status` (configured, last sync, counts), `GET /telegram/inbox`, `POST /telegram/inbox/{id}/resolve`
  (pick a category), `DELETE /telegram/inbox/{id}`. Add `"telegram": "expense"` to `auth.MODULE_OF_PATH`.
- `src/api.ts` client plus `components/admin/Telegram.tsx`, registered in `ADMIN_TOOLS` under Expense: connection
  status and the list of held or failed messages. Update `tests/test_api_shape.py`.

## One-time setup (we do this together, about 10 minutes)
1. In Telegram, message **@BotFather**, send `/newbot`, keep the token private.
2. Put the token in `.env.local`, start SpendLens, send the bot any message; it replies with your Telegram ID. Add that too.
3. Safety net: open script.google.com, paste `Code.gs`, fill in three Script Properties, add the hourly trigger,
   Deploy as a web app, and copy its URL and the secret into `.env.local`.
4. AI: create a free key at Google AI Studio (aistudio.google.com) and add it to `.env.local`. Optional; without it
   unmatched messages just show the lists.

## Order of work
Migration → parser + tests → bot thread + tests → Apps Script → routes and admin screen → isolation review →
`/check-all` → docs (`README.md`, `DATA_MODEL.md`, `CLAUDE.md`, `plan/telegram-expense-bot-plan.md`).

## Verification
- `tests/test_telegram_parse.py`: amounts, dates, category and sub-category matching, garbage input.
- `tests/test_telegram_bot.py` with fake Telegram and a fake safety net: date taken from the sent time, replaying a
  batch adds nothing twice, confirmation happens only after the local commit, the same update arriving from both
  sources is added once, nothing is processed while read-only, a held message is added after the button tap and the
  word is remembered, rules win over AI, an AI answer with an unknown id or low confidence is held, Change moves
  the existing row instead of adding another, other Telegram IDs are ignored, `/undo` works.
- Migration upgrade → downgrade → upgrade on scratch SQLite and the PG test database; isolation and shape tests.
- `pnpm run check`, then PostgreSQL tests.
- By hand: stop SpendLens, send `450 swiggy dinner` and `200 xyzabc`, start SpendLens; the first appears on the right
  day and category, the second asks for a category, and a restart adds no duplicates.
- Safety net by hand: run `rescue()` from the Apps Script editor with the 12-hour check temporarily at zero, see the
  row in the Sheet, start SpendLens, confirm the expense is added and the Sheet row is gone.

## Known limits
- While the PC is off you get no reply until the safety net runs (up to an hour after the 12-hour mark) or SpendLens starts.
- Rescued message text sits in a Google Sheet in your own account until SpendLens collects it.
- Messages the rules can't place are sent to Google's Gemini with your category names. Free-tier limits and
  data-use terms can change; I'll check both during the build and tell you before turning it on.
- Google's limits on free Apps Script timers are well above an hourly run; I'll confirm the current numbers during the build.
