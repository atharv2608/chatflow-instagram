import { and, eq, isNull } from "drizzle-orm";
import { automationVersions, runs } from "@/lib/schema";
import { db } from "@/lib/server";

const BOT = /bot|crawl|spider|preview|facebookexternalhit|meta-external/i;

/** The link button in a DM. Counts the first click, then sends the person on. */
export async function GET(request: Request, { params }: RouteContext<"/l/[id]">) {
  const { id } = await params;
  const [run] = /^[\w-]{22}$/.test(id)
    ? await db
        .select({ url: automationVersions.linkUrl })
        .from(runs)
        .innerJoin(automationVersions, eq(automationVersions.id, runs.versionId))
        .where(eq(runs.id, id))
    : [];
  if (!run?.url?.startsWith("https://")) return new Response("This link isn't available.", { status: 404 });

  if (request.method === "GET" && !BOT.test(request.headers.get("user-agent") ?? ""))
    await db.update(runs).set({ clickedAt: new Date() }).where(and(eq(runs.id, id), isNull(runs.clickedAt)));
  return new Response(null, {
    status: 302,
    headers: { Location: run.url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
