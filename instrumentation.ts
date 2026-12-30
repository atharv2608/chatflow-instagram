/** Runs once when a server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { safeLog } = await import("./lib/meta");
  for (const level of ["log", "warn", "error"] as const) {
    const write = console[level];
    console[level] = (...args) => write(...safeLog(args));
  }

  // On localhost, stand in for Vercel's schedule: look for waiting work now, then every 15 minutes.
  if (process.env.NODE_ENV !== "development") return;
  const { wake } = await import("./lib/server");
  await wake();
  setInterval(() => wake(), 15 * 60_000);
}
