# Contributing

Bug reports, fixes and clearer docs are welcome. By contributing, you agree that your work is shared under the [MIT licence](LICENSE), and to follow the [code of conduct](CODE_OF_CONDUCT.md).

**Found a security problem?** Don't open an issue. See [SECURITY.md](SECURITY.md).

## Before you start

- **Bug:** open an issue with the steps that cause it.
- **New feature:** open an issue first, so you don't build something that won't be merged. ChatFlow stays small on purpose: one owner per copy, and only Meta's official API.
- **Small fix:** go straight to a pull request.

Never put tokens, keys, `.env.local`, or names and IDs of real people in an issue, a test or a screenshot.

## Run it

You need Node.js 22.

```bash
npm ci
npm test
npm run typecheck
```

The tests need no accounts and no database: they use a fake Google, a fake Instagram and an in-memory Postgres. Nothing real is ever sent. To see the app itself, follow steps 1 to 3 of the [README](README.md#set-up-your-own-copy). Instagram isn't needed for that.

## Rules the code depends on

- Every page, query and Server Action calls `requireOwner()` first.
- The text of comments and DMs is never stored or logged. Log errors with `safeError()`.
- Anything that sends goes through `lib/worker.ts`, which keeps to Instagram's limits.
- Don't edit an existing file in `drizzle/`. Change `lib/schema.ts` and run `npm run db:generate`.
- New behaviour in sending, sign-in or saving comes with a test.
- Add a package only if there's no reasonable way without it.

## Pull requests

Keep each one to a single change, and say what you tested. GitHub runs the types, tests and build. For outside contributors, that starts once the maintainer approves it.
