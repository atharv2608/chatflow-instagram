import type { NextConfig } from "next";

// The Content Security Policy is set in proxy.ts, because it needs a new nonce per request.
const config: NextConfig = {
  poweredByHeader: false,
  // Pages stay in the browser's memory for 5 minutes, so going back to one is instant. The Refresh button, a full
  // reload and every Server Action that calls revalidatePath clear them.
  experimental: { staleTimes: { dynamic: 300, static: 300 } },
  // The test server's old address, so Meta's callback URL can stay as it is until launch.
  rewrites: async () =>
    process.env.NODE_ENV === "development" ? [{ source: "/webhooks/instagram", destination: "/api/webhooks/instagram" }] : [],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    },
  ],
};

export default config;
