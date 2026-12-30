import { formatTime } from "@/lib/format";
import { currentAccount, requireOwner } from "@/lib/server";
import { PageHead } from "../page-head";
import { People } from "../people";

export const metadata = { title: "Activity" };

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  await requireOwner();
  return (
    <>
      <PageHead title="Activity" at={formatTime(new Date())} />
      <p className="mb-6 max-w-2xl text-sm text-muted">Everyone who started an automation, newest first. “New follower” means they followed after your DM asked them to. Followers are checked again for 30 days.</p>
      <People scope={{ accountId: (await currentAccount()).id }} path="/activity" query={await searchParams} showAutomation />
    </>
  );
}
