# ChatFlow

When someone comments a keyword on your Instagram Reel, ChatFlow DMs them a button, checks that they follow you, and sends them your content. You build and track everything in a web app that you host yourself. It uses only Meta's official API.

![Home: people started, delivered, link clicks and new followers, with a chart per day](docs/home.png)

![The automation editor, with a preview of the whole conversation](docs/editor.png)

## What it does

- **Automations per Reel or post**, or one for all of them, started by keywords or by any comment
- **First DM** with a button, and optionally the Reel's cover and two link buttons
- **Follow step:** require a follow, ask for one afterwards, or leave it out
- **Public replies** under the comment, picked at random from your list
- **Numbers:** started, delivered, link clicks, new followers, who unfollowed, and a list of people
- **Catches missed comments:** Instagram doesn't report every comment, so it also looks for them itself
- **Stays within Instagram's limits:** it queues when a Reel takes off, and stops by itself when Instagram objects
- **Several accounts** of yours, each with its own automations and pause button
- **Privacy:** it never stores the text of comments or DMs, and can delete a person's data

Each copy serves **one owner**. It isn't a service that others can sign up to: everyone who wants to use it sets up their own copy.

## Before you use it

- **Follow Meta's rules.** You're responsible for what your copy sends, and Instagram can restrict an account. Requiring a follow may go against its spam policy; "Ask" is safer.
- **Access can change.** This worked without Meta's App Review when it was built, in December 2026, although Meta's docs suggest that one may be needed.
- ChatFlow is an independent project. It isn't affiliated with or endorsed by Meta or Instagram.

## Docs

| Doc | Read it for |
|---|---|
| [docs/meta-setup.md](docs/meta-setup.md) | Setting up the Meta app and token, with every click |
| [docs/if-a-secret-leaks.md](docs/if-a-secret-leaks.md) | What to do, in order, if a token or password gets out |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Reporting bugs and changing the code |
| [SECURITY.md](SECURITY.md) | Reporting a security problem privately |

## Set up your own copy

No code changes are needed if you're in India. Anywhere else, see [Outside India](#outside-india) before step 6.

**You need:**

- Node.js 22
- A public Instagram **Business or Creator** account, and a second account for testing
- Free accounts on [GitHub](https://github.com), [Supabase](https://supabase.com), [Google Cloud](https://console.cloud.google.com), [Meta for Developers](https://developers.facebook.com) and [Vercel](https://vercel.com). Turn on two-step verification for all of them

Vercel's free plan is for personal, non-commercial use only.

### 1. Get the code

Create an empty **private** repository on GitHub, without a README. Then:

```bash
git clone https://github.com/atharv2608/chatflow-instagram.git chatflow
cd chatflow
git remote rename origin upstream
git remote add origin https://github.com/YOUR-NAME/YOUR-REPOSITORY.git
git push -u origin main

npm ci
cp .env.example .env.local
openssl rand -base64 32      # paste the result into BETTER_AUTH_SECRET
```

Set `OWNER_EMAIL` to the Google account you'll sign in with. Nobody else can get in.

`.env.local` holds your secrets. Git ignores it. Never share it.

### 2. Create the database (Supabase)

1. Create a project. Choose the **Mumbai** region and turn **Data API** off.
2. Click **Connect** and copy the **Transaction pooler** address (port 6543) into `DATABASE_URL`. Replace `[YOUR-PASSWORD]` with your database password, **including the square brackets**.
3. Under **Database settings > SSL**, download the certificate. Open it as text and paste all of it between the quotes of `DATABASE_CA_CERT`.
4. Create the tables:

   ```bash
   npm run db:migrate
   ```

   It should end with `Migrations applied`.

### 3. Set up sign-in (Google)

1. In Google Cloud, create a project and fill in the consent screen. Choose **External**.
2. Under **Clients**, create a client of type **Web application** with these two redirect addresses. Use the address you want to have on Vercel:

   ```text
   http://localhost:3000/api/auth/callback/google
   https://YOUR-APP.vercel.app/api/auth/callback/google
   ```

3. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**Check:** run `npm run dev`, open http://localhost:3000 and sign in. You should see Home, with "Instagram isn't connected yet".

### 4. Connect Instagram (Meta)

This is the longest step.

1. Follow [docs/meta-setup.md](docs/meta-setup.md) to create the app and get a token.
2. In `.env.local`, remove the `#` in front of these four and fill them in:

   | Name | Value |
   |---|---|
   | `IG_ACCESS_TOKEN` | The token you just created |
   | `META_APP_SECRET` | Meta app > **App settings > Basic > App secret** |
   | `WEBHOOK_VERIFY_TOKEN` | Any random text: `openssl rand -hex 32` |
   | `IG_ACCOUNT_ID` | The `id` that this command prints: |

   ```bash
   node --env-file=.env.local -e 'fetch("https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?fields=id,username",{headers:{Authorization:"Bearer "+process.env.IG_ACCESS_TOKEN}}).then(r=>r.json()).then(j=>console.log(j.data??j.error.message))'
   ```

**Leave `IG_TOKEN_VERSION` out on your computer.** It's the switch that makes a copy receive and send. Only the live site should have it.

**Check:** restart `npm run dev` and open **Automations > New Automation**. Your real Reels should appear.

### 5. Put it online (Vercel)

1. In Vercel, import your GitHub repository. Before you deploy, open **Environment Variables** and add all 12 from [the list below](#environment-variables). You can paste the contents of `.env.local` in one go, then change or add these three:

   | Name | Value on Vercel |
   |---|---|
   | `BETTER_AUTH_URL` | `https://YOUR-APP.vercel.app`, with no slash at the end |
   | `BETTER_AUTH_SECRET` | A new one, not the one from your computer |
   | `IG_TOKEN_VERSION` | `1` |

2. Deploy.
3. Look up your real address under **Settings > Domains**. If it isn't the one you used, correct `BETTER_AUTH_URL` and Google's redirect address, then redeploy.

**Check:** open your address and sign in. **Settings** should say that Instagram is **Connected** and that everything is paused.

### 6. Point Instagram at your site (Meta)

1. In your Meta app, under **3. Configure webhooks**, enter:
   - **Callback URL:** `https://YOUR-APP.vercel.app/api/webhooks/instagram`
   - **Verify token:** your `WEBHOOK_VERIFY_TOKEN`
2. Click **Verify and save**, then subscribe to `comments`, `messages` and `messaging_postbacks`.
3. Under **2. Generate access tokens**, turn on **Webhook Subscription** for your account. Without it, nothing arrives.
4. Under **App settings > Basic**, set the privacy policy address to `https://YOUR-APP.vercel.app/privacy`. The page shows your Instagram username by itself. Read it once: it makes promises in your name.

### 7. Go live

1. Create an automation, choose a Reel and a keyword, and press **Go Live**.
2. In **Settings**, press **Turn Sending On**. **From now on, real people get real DMs.**
3. From your second account, which shouldn't follow you yet, comment the keyword. Look in **Message requests** too.
4. Watch it arrive in **Activity**.

To stop everything at any time: **Settings > Pause Everything**. With several accounts, each has its own pause button.

### Add another Instagram account

For accounts that belong to you. They share the site, the database, the Meta app and the sign-in. Automations, Reels, numbers, limits and the pause button are separate.

1. Make sure the account is public and a **Business or Creator** account.
2. In the same Meta app, repeat the Instagram Tester invite and the token from [docs/meta-setup.md](docs/meta-setup.md) for it, and turn on its **Webhook Subscription**.
3. Add two values on Vercel, and in `.env.local` if you also use your own computer. A third account uses `_3`, and so on:

   | Name | Value |
   |---|---|
   | `IG_ACCESS_TOKEN_2` | Its token |
   | `IG_ACCOUNT_ID_2` | Its ID. Use the command in step 4, with `IG_ACCESS_TOKEN_2` in place of `IG_ACCESS_TOKEN` |

4. Redeploy. An account switcher appears above the menu. The name and picture can take 15 minutes to show; until then it says "Account 2".
5. Switch to the new account, build an automation, and press **Settings > Turn Sending On**. A new account always starts paused.

The privacy page then names all your accounts, so anyone can see that they have the same owner.

### Update your copy

```bash
git pull upstream main
npm ci
npm run db:migrate     # adds new tables and columns to the database in .env.local
git push               # Vercel deploys it
```

Run the migration before you push, because new code can need the new columns. Save a copy of your database first: Supabase's free plan doesn't keep backups for you.

### Environment variables

| Name | What it is |
|---|---|
| `BETTER_AUTH_URL` | Address of the app. On your computer: `http://localhost:3000` |
| `BETTER_AUTH_SECRET` | Random, 32 characters or more. Different on your computer and on Vercel |
| `OWNER_EMAIL` | The only Google account that can sign in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google Cloud |
| `DATABASE_URL` | Supabase's transaction pooler address, port 6543 |
| `DATABASE_CA_CERT` | Supabase's SSL certificate, all of it |
| `IG_ACCESS_TOKEN` | Lets ChatFlow act for your Instagram account |
| `IG_ACCOUNT_ID` | Your Instagram account's ID, numbers only |
| `IG_ACCESS_TOKEN_2`, `IG_ACCOUNT_ID_2` | Only for a [second account](#add-another-instagram-account) |
| `IG_TOKEN_VERSION` | Start at `1` and raise it by one with every new token, whichever account it's for. Live site only |
| `META_APP_SECRET` | Proves that events come from Meta |
| `WEBHOOK_VERIFY_TOKEN` | Random, 16 characters or more. Meta needs the same one |

`APP_URL` is optional. It's only for sending from your own computer: the public address that link buttons in DMs should use.

### Outside India

- **Time zone:** change `TIME_ZONE` in `lib/format.ts` and `INDIA` in `lib/insights.ts`. The second is a fixed number of hours, so it isn't right for places with daylight saving time.
- **Region:** choose a Supabase region near you, and set `regions` in `vercel.json` to the [Vercel region](https://vercel.com/docs/regions) closest to it.

### If something doesn't work

| Problem | Likely cause |
|---|---|
| Google says `redirect_uri_mismatch` | The redirect address in Google differs from `BETTER_AUTH_URL` + `/api/auth/callback/google` |
| "You weren't signed in" | That Google account isn't the `OWNER_EMAIL` |
| Meta can't verify the callback URL | One of the five Instagram values is missing on Vercel, or you didn't redeploy after adding it |
| Comments don't show up in Activity | **Webhook Subscription** is off, the keyword or Reel doesn't match, or you commented from your own account |
| They show up, but no DM goes out | Sending is paused. Look at **Settings** and at **Needs attention** on Home |

## Develop

`npm run dev` starts the app at http://localhost:3000. It uses the database in `.env.local`, so if that's the live one, your changes are live too.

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
- **Missed comments are picked up.** Instagram doesn't send a notification for every comment. On the same schedule, `lib/sweep.ts` reads the comments on the posts your live automations use, and starts any that were missed since the automation went live, up to 7 days back.
- **Each row in `messages` is one attempt.** The worker reserves a row before it calls Meta, and a retry adds a row.
- **A new database starts paused** (`settings.paused`). Nothing is sent until that's turned off.
- **Without the Instagram settings, it's off:** the webhook answers 404 and the worker does nothing.

Every page, query and Server Action must call `requireOwner()` from `lib/server.ts` first.

## Licence

[MIT](LICENSE). Use it as you like, at your own risk.
