import { SIGN_IN_AGAIN } from "@/lib/automations";
import { exportAll } from "@/lib/privacy";
import { db, requireOwner, signedInRecently } from "@/lib/server";

export async function GET() {
  if (!signedInRecently(await requireOwner())) return new Response(SIGN_IN_AGAIN, { status: 403 });
  const now = new Date();
  return new Response(JSON.stringify(await exportAll(db, now), null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="chatflow-${now.toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
