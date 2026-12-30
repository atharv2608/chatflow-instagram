import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as z from "zod";
import * as schema from "./schema";

export const authEnv = z.object({
  BETTER_AUTH_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  OWNER_EMAIL: z.email().toLowerCase(),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
});

const DAY = 60 * 60 * 24;

export function createAuth(db: Parameters<typeof drizzleAdapter>[0], env: z.infer<typeof authEnv>) {
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    telemetry: { enabled: false },
    onAPIError: { errorURL: `${env.BETTER_AUTH_URL}/login` },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
        disableIdTokenSignIn: true,
      },
    },
    user: {
      // Runs on every Google sign-in, not only the first one.
      validateUserInfo: ({ user, source }) => {
        const isOwner =
          source.oauth?.providerId === "google" &&
          user.emailVerified === true &&
          user.email?.toLowerCase() === env.OWNER_EMAIL;
        if (!isOwner) return { error: "not_owner" };
      },
    },
    account: {
      // Pins the owner to one Google account ID: after the first sign-in, another Google account
      // with the same email would need linking, which is off.
      accountLinking: { enabled: false },
      updateAccountOnSignIn: false,
    },
    databaseHooks: {
      account: {
        create: {
          // We only need to know who signed in, so don't keep Google's tokens.
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
      },
    },
    // Ends 7 days after sign-in, however much it's used.
    session: { expiresIn: 7 * DAY, disableSessionRefresh: true },
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      // Set explicitly: Better Auth turns both checks off by itself if NODE_ENV is "test" or TEST is set.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      // useSecureCookies would put "__Secure-" in front and break the "__Host-" prefix.
      useSecureCookies: false,
      cookiePrefix: "__Host-cf",
      defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: "lax", path: "/" },
    },
  });
}

// Everything else Better Auth serves is a 404, including routes added by future versions.
const ROUTES = new Set([
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/google",
  "POST /api/auth/sign-out",
]);

export function handleAuth(auth: { handler: (r: Request) => Promise<Response> }, request: Request) {
  const route = `${request.method} ${new URL(request.url).pathname}`;
  return ROUTES.has(route) ? auth.handler(request) : new Response("Not found", { status: 404 });
}
