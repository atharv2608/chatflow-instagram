import { and, eq, exists, inArray, isNull } from "drizzle-orm";
import { automationVersions, messages, runs } from "@/lib/schema";
import { db } from "@/lib/server";
import { linksOf } from "@/lib/worker";

const BOT = /bot|crawl|spider|preview|facebookexternalhit|meta-external/i;

/** A link button in a DM: ?n=1 is the second, ?n=2 the third. Counts the first click, then sends the person on. */
export async function GET(request: Request, { params }: RouteContext<"/l/[id]">) {
  const { id } = await params;
  const [run] = /^[\w-]{22}$/.test(id)
    ? await db
        .select({ linkUrl: automationVersions.linkUrl, linkLabel: automationVersions.linkLabel, moreLinks: automationVersions.moreLinks })
        .from(runs)
        .innerJoin(automationVersions, eq(automationVersions.id, runs.versionId))
        .where(
          and(
            eq(runs.id, id),
            // The ID is also in the first button, so on its own it doesn't prove the follow step was passed.
            exists(
              db
                .select({ id: messages.id })
                .from(messages)
                .where(and(eq(messages.runId, runs.id), eq(messages.kind, "content"), inArray(messages.status, ["sending", "sent", "unknown"]))),
            ),
          ),
        )
    : [];
  const url = run && linksOf(run)[Number(new URL(request.url).searchParams.get("n"))]?.url;
  if (!url?.startsWith("https://")) return new Response("This link isn't available.", { status: 404 });

  if (request.method === "GET" && !BOT.test(request.headers.get("user-agent") ?? ""))
    await db.update(runs).set({ clickedAt: new Date() }).where(and(eq(runs.id, id), isNull(runs.clickedAt)));
  return new Response(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
