import { afterAll, expect, test, vi } from "vitest";
import { FIRST_PER_HOUR, tick } from "../lib/worker";
import { addAutomation, HOUR, ME, REAL_DB, setup } from "./helpers";

afterAll(() => vi.unstubAllGlobals());

// A viral Reel: 20,000 matching comments, half of them in the first six hours. The clock is simulated.
test.runIf(REAL_DB)("20,000 comments: nobody missed, nobody messaged twice, limit never passed", { timeout: 240_000 }, async () => {
  const t = await setup();
  await addAutomation(t.db);
  const TOTAL = 20_000;
  const start = t.clock.now.getTime();
  // Exponential decay with a half-life of six hours, cut off at 48.
  const arrivals = Array.from({ length: TOTAL }, (_, i) => start - Math.log2(1 - (i / TOTAL) * (1 - 2 ** -8)) * 6 * HOUR);

  let next = 0;
  let busiest = 0;
  let receiving = 0;
  const step = 10 * 60_000;
  while (next < TOTAL || t.ig.sent.length < TOTAL) {
    // Ten minutes at a time. Meta delivers in batches of up to 1,000, and here every batch arrives twice.
    const until = t.clock.now.getTime() + step;
    const due = [];
    for (; next < TOTAL && arrivals[next]! <= until; next++) due.push(next);
    for (let i = 0; i < due.length; i += 1000) {
      const entry = due.slice(i, i + 1000).map((n) => ({
        id: ME,
        time: Math.floor(arrivals[n]! / 1000),
        changes: [{ field: "comments", value: { id: `c${n}`, text: "tools", from: { id: `p${n}`, username: "x" }, media: { id: "REEL" } } }],
      }));
      const began = performance.now();
      await t.receiveAll(entry);
      const took = performance.now() - began;
      busiest = Math.max(busiest, took);
      receiving += took;
      await t.receiveAll(entry);
    }
    // One batch of five every five seconds, as in production.
    while (t.clock.now.getTime() < until) {
      const at = await tick(t.deps, "first");
      t.pass(at === 0 ? 5000 : Math.max(1000, Math.min(until, at) - t.clock.now.getTime()));
    }
  }

  expect(t.ig.sent).toHaveLength(TOTAL);
  expect(new Set(t.ig.sent.map((m) => m.to)).size).toBe(TOTAL);

  const times = t.ig.calls.map((c) => c.at); // already in order
  let most = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (times[i]! - times[j]! >= HOUR) j++;
    most = Math.max(most, i - j + 1);
  }
  expect(most).toBeLessThanOrEqual(FIRST_PER_HOUR);

  const waits = t.ig.sent.map((m) => m.at - arrivals[Number(m.to.slice("person-of-c".length))]!).sort((a, b) => a - b);
  const minutes = (ms: number) => Math.round(ms / 60_000);
  console.log({
    busiestHour: most,
    within10Minutes: `${Math.round((100 * waits.filter((w) => w <= step).length) / TOTAL)}%`,
    medianWaitMinutes: minutes(waits[TOTAL / 2]!),
    longestWaitHours: +(waits.at(-1)! / HOUR).toFixed(1),
    slowestWebhookMs: Math.round(busiest),
    receivingMsPerComment: +(receiving / TOTAL).toFixed(2),
  });
  await t.close();
});
