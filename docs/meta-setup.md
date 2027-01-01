# Meta setup

> This is step 4 of the [README](../README.md#4-connect-instagram-meta). When you have the token, go back there.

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
5. Save `https://localhost:3000/auth/callback` as the redirect URL. Meta asks for one, but ChatFlow doesn't use it.

## 3. Get the token

1. Under **2. Generate access tokens**, click **Add account**.
2. Choose **Instagram Tester**, not Tester, and enter the account's username.
3. On instagram.com, logged in as that account, accept the invite under **Settings > Website permissions > Apps and websites > Tester Invites**.
4. Back in Meta, refresh and click **Generate token**. Copy it immediately, because it is shown only once.

The configuration page listed this token type as never expiring, so protect it like a password.

## Not needed so far

Our test worked without **App Review**, **Business Verification** or **Become a Tech Provider**. Meta's docs suggest they may be required, so check again if something stops working.
