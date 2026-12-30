# ChatFlow

When someone comments a keyword on your Instagram Reel, ChatFlow DMs them a button, checks that they follow you, and sends them your content. It uses only Meta's official API.

**Status:** two things live here.

- **The test server** (`server.mjs`) handles one Reel and one keyword. The full flow ran live on 30 December 2026.
- **The web app** (`app/`, `lib/`) is being built to replace it. It has owner-only sign-in, the sending engine, and screens to build automations and see results. It isn't connected to Instagram yet, so it sends nothing.

| Doc | Read it for |
|---|---|
| [docs/meta-setup.md](docs/meta-setup.md) | Setting up the Meta app, token, tunnel and webhooks from scratch |
| [docs/meta-api-findings.md](docs/meta-api-findings.md) | What the API really does, request formats and limits |
| [PRD.md](PRD.md) | Product scope and roadmap |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | The approved plan for the hosted web app |

## Web app

Copy `.env.example` to `.env.local`, fill it in, then:

```bash
npm ci
npm run db:migrate    # creates the tables
npm run dev           # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm test` | Tests sign-in and the sending engine against a fake Google, a fake Instagram and an in-memory database |
| `npm run typecheck` | Checks types |
| `npm run db:generate` | Writes a new migration after a change to `lib/schema.ts` |

Set `TEST_DATABASE_URL` to an empty Postgres server to also run the two-worker and 20,000-comment tests, as CI does.

### How the engine works

```text
Webhook ──► lib/ingest.ts ──► runs + messages (Postgres) ──► queue message "wake" ──► lib/worker.ts ──► Meta
```

- **All state is in Postgres.** The queue only says "there may be work". A schedule says the same every 15 minutes, in case a wake-up is lost.
- **Each row in `messages` is one attempt.** The worker reserves a row before it calls Meta, and a retry adds a row.
- **A new database starts paused** (`settings.paused`). Nothing is sent until that's turned off.
- **Without the Instagram settings, it's off:** the webhook answers 404 and the worker does nothing.

Every page, query and Server Action must call `requireOwner()` from `lib/server.ts` first.

The test server also uses port 3000, so stop one before starting the other.

## Run the test server

You need Node.js 22.13 or later (tested on 22.17) and a completed [Meta setup](docs/meta-setup.md). It needs no packages.

```bash
node --env-file=.env server.mjs     # terminal 1
ngrok http 127.0.0.1:3000           # terminal 2
```

At startup it prints the connected account and what it will reply to. **It sends real DMs** once `TEST_MEDIA_ID` is set; without it, it only logs.

Restart the server after changing `.env` or `resource.txt`.

## Settings

| `.env` name | Required | Purpose |
|---|---|---|
| `IG_ACCESS_TOKEN` | Yes | Lets the server act for your Instagram account |
| `META_APP_SECRET` | Yes | Checks that events really come from Meta |
| `WEBHOOK_VERIFY_TOKEN` | Yes | Proves to Meta that you own the webhook URL |
| `TEST_MEDIA_ID` | No | The only Reel it replies on. Unset means log only |
| `TEST_KEYWORD` | No | One word that triggers a reply, in any letter case. Default `CFTEST` |
| `PORT` | No | Default `3000` |

The delivered message is the content of [resource.txt](resource.txt), up to 1,000 bytes. The server won't start if it is empty or longer.

## How it works

```text
Comment on the Reel
   │  comments webhook
   ▼
Check signature ► save event ► answer 200 ► right Reel, keyword, not handled before?
   │
   ▼
Private reply: "Tap below and I'll send you the list"  [Send me the list]
   │  messaging_postbacks webhook (or messages, if they type instead)
   ▼
Do they follow you?
   ├─ yes ──────────► send resource.txt, done
   ├─ no ───────────► "Follow me, then tap below"  [I'm following now] ──► check again
   └─ can't check ──► "Please reply YES and I'll try again" ─────────────► check again
```

- **Only commenters who got a private reply are ever answered.** Other DMs are ignored.
- **Duplicates are safe.** Meta can deliver an event twice, so each comment and message ID is handled once.
- **If Meta refuses the button,** the server sends a "Reply YES" text instead.

### Three secrets, three jobs

| Direction | Check |
|---|---|
| Meta verifies your URL, at setup | Meta sends `hub.verify_token` and a challenge. The server returns the challenge only if the token matches. |
| Meta sends you an event | The server computes an HMAC-SHA256 of the raw body with the app secret and compares it with `X-Hub-Signature-256`. A mismatch gets a 401. |
| You call Meta | The access token goes in the `Authorization` header. |

### Why ngrok

Meta needs a public HTTPS address, but the server listens only on your own machine. ngrok opens an outgoing connection and forwards requests back through it. It is for development only.

## Test the test server

```bash
node test.mjs
```

This runs the real server against a fake Meta API, so it never sends anything.

## Reading the log

| Line | Meaning |
|---|---|
| `WEBHOOK VERIFY ok` | Meta, or a manual check, passed the handshake |
| `COMMENT from …` | A comment arrived. A reply follows only if it matches |
| `PRIVATE REPLY ok` | The first DM was sent |
| `BUTTON REPLY refused, trying text` | Meta rejected the button, so text is being tried |
| `BUTTON TAP` / `DM` | The person responded |
| `FOLLOWER CHECK: true / false / unavailable` | Result of the follow check |
| `RESOURCE DELIVERED` | Finished |
| `REJECTED: bad signature` | The request wasn't signed with your app secret |
| `FAILED …` | A send or lookup failed and **won't be retried**. Answer that person by hand |

If no events arrive, check that ngrok is running, that the fields are subscribed, and that **Webhook Subscription** is on for your account.

## Current limits

- One Reel and one keyword at a time.
- Failed sends are not retried.
- An event saved just before a crash is not picked up again.
- It works only while your computer, the server and ngrok are running.

## Privacy

- `spike.db` stores every raw event, **including the text of all DMs sent to the account**, not just test messages. Delete it when you no longer need it. That also clears the record of who has been handled.
- `.env` and `spike.db` are listed in `.gitignore`. Never commit or share them.

## Files

| File | Purpose |
|---|---|
| `server.mjs` | The server |
| `test.mjs` | Self-check |
| `resource.txt` | The message people receive |
| `docs/PRD-v2.0-original.md` | The PRD before testing |
