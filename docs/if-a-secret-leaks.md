# If a secret leaks

Do these in order. Steps 1 to 3 stop the damage, so do them first and fast.

| # | Do this | Where |
|---|---|---|
| 1 | Press **Pause Everything**. With several accounts, do it for each | ChatFlow > Settings |
| 2 | Revoke the token: remove the system user's token, then create a new one for each account, with only the permissions in [meta-setup.md](meta-setup.md) | Meta Business Settings > System users |
| 3 | Reset the **App secret** | Meta app > App settings > Basic |
| 4 | Check that the callback URL is still `https://your-app.vercel.app/api/webhooks/instagram`, with only `comments`, `messages` and `messaging_postbacks` | Meta app > Webhooks |
| 5 | Set the new `IG_ACCESS_TOKEN` (and `_2`, `_3`… if you have more accounts) and `META_APP_SECRET`, and raise `IG_TOKEN_VERSION` by one | Vercel > Settings > Environment Variables |
| 6 | Set a new `BETTER_AUTH_SECRET` (`openssl rand -base64 32`). This signs everyone out | Same page |
| 7 | Redeploy, then delete older deployments, because they keep the old secrets | Vercel > Deployments |
| 8 | Sign in, look through **Activity** for anything you don't recognize, then turn sending on | ChatFlow |

If the database password leaked, also reset it in Supabase (Project settings > Database) and update `DATABASE_URL`. If the Google client secret leaked, add a new one in Google Cloud > Clients, update it in Vercel and delete the old one.

## Why each step works

- **Raising the version** stops older deployments: a worker with a lower version than the database has seen refuses to run.
- **A new app secret** makes Meta's old signatures invalid, and every Instagram call needs a proof made with it.
- **A new sign-in secret** makes every existing session cookie invalid.

## Practice

Practised on 30 December 2026 against a production build with a test database: pausing, a new sign-in secret (old cookies refused), a new app secret (old signatures refused) and a raised token version (old worker refused). Revoking the real token in Meta wasn't practised, because that would have disconnected Instagram.
