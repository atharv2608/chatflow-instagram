# Meta setup

> **30 December 2026:** the live app runs on Vercel, and its callback URL is `https://your-app.vercel.app/api/webhooks/instagram`. The ngrok steps are only for testing on your own computer. While the callback points at ngrok, the live site receives nothing.

How to connect an Instagram account to ChatFlow from scratch. The steps match Meta's dashboard as of 30 December 2026, and labels may change.

## Before you start

- An Instagram **Business or Creator** account that is **public**.
- A Facebook account registered at [developers.facebook.com](https://developers.facebook.com/).
- A second Instagram account for testing, with **no role** on the Meta app.

## 1. Create the app

1. Click **Create App** and enter a name and email.
2. Choose the use case **Manage messaging & content on Instagram**.
3. On the **Business** step, connect a business portfolio, or skip it and add one in the next section. This step lists portfolios, not Instagram accounts.
4. Finish and open the dashboard.

## 2. Set up Unified login

1. On the dashboard, open **Customize the Manage messaging & content on Instagram use case**.
2. Select **API setup with Unified login**. Don't use the Facebook login version.
3. If asked, connect a business portfolio. An unverified one was enough for our setup.
4. Under **1. Configure your app**, click **Create new configuration**. These permissions are needed:
   - `instagram_basic`
   - `instagram_manage_comments`
   - `instagram_manage_messages`

   Remove `ads_management`, `ads_read` and `instagram_content_publish` if you can. ChatFlow doesn't use them.
5. Save `https://localhost:3000/auth/callback` as the redirect URL. It is a placeholder until OAuth is built.

## 3. Get the token

1. Under **2. Generate access tokens**, click **Add account**.
2. Choose **Instagram Tester**, not Tester, and enter the account's username.
3. On instagram.com, logged in as that account, accept the invite under **Settings > Website permissions > Apps and websites > Tester Invites**.
4. Back in Meta, refresh and click **Generate token**. Copy it immediately, because it is shown only once.

The configuration page listed this token type as never expiring, so protect it like a password.

## 4. Fill in `.env`

Create `.env` in the project folder:

```env
IG_ACCESS_TOKEN=     # from step 3
META_APP_SECRET=     # App settings > Basic > App secret
WEBHOOK_VERIFY_TOKEN=
```

Generate the last value yourself:

```bash
openssl rand -hex 32
```

## 5. Start the server and tunnel

1. Create an ngrok account and install it with `brew install ngrok`.
2. Create an ngrok access token with only the **Tunnels: Write** scope and a short expiry.
3. Save the token, then start both programs:

```bash
ngrok config add-authtoken YOUR_NGROK_TOKEN
node --env-file=.env server.mjs     # terminal 1
ngrok http 127.0.0.1:3000           # terminal 2
```

Cloudflare quick tunnels failed twice for us: the tunnel connected, but its address never worked.

## 6. Connect the webhook

The server and ngrok must both be running.

1. Under **3. Configure webhooks**, enter:
   - **Callback URL:** `https://YOUR-NGROK-ADDRESS/webhooks/instagram`
   - **Verify token:** your `WEBHOOK_VERIFY_TOKEN`
2. Click **Verify and save**. The server should print `WEBHOOK VERIFY ok`.
3. Subscribe to `comments`, `messages` and `messaging_postbacks`. Leave the rest off, along with the client certificate option.
4. Under **2. Generate access tokens**, turn on **Webhook Subscription** for the account. Both switches are needed.

If the ngrok address changes, update the callback URL.

## 7. Choose the Reel

List your recent Reels and their IDs:

```bash
node --env-file=.env -e '
const get = async (p) => (await fetch("https://graph.facebook.com/v27.0/" + p, { headers: { Authorization: "Bearer " + process.env.IG_ACCESS_TOKEN } })).json();
(async () => {
  const [me] = (await get("me/assigned_instagram_accounts?fields=id")).data;
  console.table((await get(me.id + "/media?fields=id,media_product_type,permalink,timestamp&limit=10")).data);
})()'
```

Add the ID and your keyword to `.env`:

```env
TEST_MEDIA_ID=
TEST_KEYWORD=CFTEST
```

## 8. Test the flow

1. Restart the server and check the `Will reply to …` line.
2. From the second account, not following yours, comment the keyword on the Reel.
3. Open the DM, checking **Message requests** too, and tap the button. It should ask you to follow.
4. Follow, then tap **I'm following now**. The content should arrive.

## Not needed so far

Our test worked without **App Review**, **Business Verification** or **Become a Tech Provider**. Meta's docs suggest they may be required, so see the [remaining risks](../PRD.md#173-remaining-risks).
