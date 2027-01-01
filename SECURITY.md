# Security

## Report a problem privately

Please **don't open a public issue** for a security problem. Use [Report a vulnerability](https://github.com/atharv2608/chatflow-instagram/security/advisories/new) instead. Only the maintainer can see it.

Say what you found, how to repeat it, and what someone could do with it. Leave out real tokens, passwords and other people's data.

One person maintains this in their spare time. Expect a first answer within about a week. Once it's fixed, you get credit in the advisory if you want it.

## What's supported

Only the newest version on `main`. Fixes aren't made for older ones.

## What counts

Anything that lets someone other than the owner:

- sign in, or see or change automations, people or settings
- make a copy of ChatFlow send messages, for example with a forged webhook
- get content or a link without passing the follow step
- read tokens, keys or people's data, including in logs

Problems in Instagram, Vercel, Supabase or Google belong with them.

## If your own copy's keys got out

Follow [docs/if-a-secret-leaks.md](docs/if-a-secret-leaks.md), starting with the pause button.
