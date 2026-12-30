import { formatTime } from "@/lib/format";
import { currentAccount, requireOwner } from "@/lib/server";
import { People } from "../people";
import { Refresh } from "../refresh";

export const metadata = { title: "Activity" };

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  await requireOwner();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">Activity</h1><Refresh at={formatTime(new Date())} /></div>
      <p className="mt-1 mb-6 text-sm text-muted">Everyone who started an automation, newest first. “New follower” means they followed after your DM asked them to. Followers are checked again for 30 days.</p>
      <People scope={{ accountId: (await currentAccount()).id }} path="/activity" query={await searchParams} showAutomation />
    </>
  );
}
