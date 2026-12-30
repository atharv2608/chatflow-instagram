import { and, desc, eq, gt } from "drizzle-orm";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDateTime, formatNumber, formatTime } from "@/lib/format";
import { getHealth } from "@/lib/insights";
import { KEEP_DAYS } from "@/lib/privacy";
import { explain } from "@/lib/reasons";
import { session as sessions } from "@/lib/schema";
import { currentAccount, db, instagram, listAccounts, requireOwner } from "@/lib/server";
import { AuthButton } from "../../auth-button";
import { ActionButton } from "../action-button";
import { Refresh } from "../refresh";
import { DeletePerson } from "./delete-person";
import { resume, setForceAsk, setPaused, signOutOthers } from "./actions";

export const metadata = { title: "Settings" };

const LANES = { first: "First DMs", answers: "Replies to taps", public: "Public replies" };

const Row = ({ title, text, children }: { title: string; text: ReactNode; children?: ReactNode }) => (
  <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5">
    <div className="min-w-0 flex-1 basis-64"><h3 className="text-sm font-medium">{title}</h3><div className="mt-0.5 text-sm text-muted">{text}</div></div>
    {children}
  </div>
);
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-6"><h2 className="mb-2 text-sm font-medium text-muted">{title}</h2><div className="card divide-y">{children}</div></section>
);

/** "Chrome on Mac". Good enough to recognize your own devices. */
function device(agent: string | null) {
  const find = (names: [RegExp, string][]) => names.find(([r]) => r.test(agent ?? ""))?.[1];
  const browser = find([[/Edg/, "Edge"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome or Brave"], [/Safari/, "Safari"]]);
  const system = find([[/iPhone|iPad/, "iPhone or iPad"], [/Android/, "Android"], [/Mac/, "Mac"], [/Windows/, "Windows"], [/Linux/, "Linux"]]);
  return `${browser ?? "Unknown browser"} on ${system ?? "an unknown device"}`;
}

export default async function SettingsPage() {
  const { session: current, user } = await requireOwner();
  const now = new Date();
  const { id } = await currentAccount();
  const accounts = await listAccounts();
  const label = accounts.find((a) => a.id === id)?.label;
  const many = accounts.length > 1;
  const h = await getHealth(db, id, now);
  const devices = await db
    .select({ id: sessions.id, agent: sessions.userAgent, ip: sessions.ipAddress, at: sessions.createdAt })
    .from(sessions)
    .where(and(eq(sessions.userId, current.userId), gt(sessions.expiresAt, now)))
    .orderBy(desc(sessions.createdAt));
  const waiting = h.waiting.first + h.waiting.answers + h.waiting.public;
  const queue = waiting ? `${formatNumber(waiting)} messages are waiting.` : "Nothing is waiting.";

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">Settings</h1><Refresh at={formatTime(now)} /></div>

      <Group title={many ? `Sending for ${label}` : "Sending"}>
        <Row title={h.paused ? many ? "This account is paused" : "Everything is paused" : "Sending is on"} text={<>{h.pauseReason && <>{explain(h.pauseReason)} </>}{queue} {!h.paused ? many ? "Pausing stops all of this account’s automations at once." : "Pausing stops every automation at once." : instagram ? "Comments are still collected while paused." : "You can turn this on once Instagram is connected."}</>}>
          {h.paused ? (
            <ActionButton action={setPaused.bind(null, id, false)} disabled={!instagram} className="btn btn-primary" ask={`Turn sending on${many ? ` for ${label}` : ""}? ${queue}`}>Turn Sending On</ActionButton>
          ) : (
            <ActionButton action={setPaused.bind(null, id, true)}>{many ? "Pause This Account" : "Pause Everything"}</ActionButton>
          )}
        </Row>
        {h.blocked.map((b) => (
          <Row key={b.name} title={`${LANES[b.name]} are on hold`} text={b.needsOwner ? explain(b.reason) : `${explain(b.reason)} They continue at ${formatDateTime(b.until)}.`}>
            {b.needsOwner && <ActionButton action={resume.bind(null, id, b.name)} ask={`Resume ${LANES[b.name].toLowerCase()}?`}>Resume</ActionButton>}
          </Row>
        ))}
        <Row title="Never require a follow" text={h.forceAsk ? "On. Automations set to “Require” deliver first, then ask." : "Off. Turn it on if Instagram warns you: “Require” then acts like “Ask” in all of this account’s automations."}>
          <ActionButton action={setForceAsk.bind(null, id, !h.forceAsk)}>{h.forceAsk ? "Turn Off" : "Turn On"}</ActionButton>
        </Row>
      </Group>

      <Group title="Instagram">
        <Row
          title={instagram ? `Connected${label ? `: ${label}` : ""}` : "Not connected yet"}
          text={instagram ? (h.lastEventAt ? `Last heard from Instagram: ${formatDateTime(h.lastEventAt)}` : "Nothing has arrived from Instagram yet.") : "Until its values are added, nothing can be received or sent. The README explains how."}
        />
      </Group>

      <Group title="New automations">
        <Row title="Default texts" text="The replies under comments, first DM and follow step that every new automation starts with, in all your accounts.">
          <Link href="/settings/defaults" className="btn">Edit</Link>
        </Row>
      </Group>

      <Group title="Data">
        <Row title="Export everything" text="Automations, people and results of every account in one file. The free database plan has no backups, so save a copy now and then. It contains people’s usernames, so keep it private, and delete old copies when someone asks for their data to be deleted.">
          <a href="/settings/export" download className="btn">Download</a>
        </Row>
        <Row
          title="Delete a person’s data"
          text={<>For when someone asks. This covers every account here. Usernames and IDs are also removed automatically {KEEP_DAYS} days after a person’s last activity. See the <Link href="/privacy" className="underline underline-offset-2">privacy policy</Link>.<DeletePerson /></>}
        />
      </Group>

      <Group title="Signed-in devices">
        {devices.map((d) => (
          <Row key={d.id} title={device(d.agent) + (d.id === current.id ? " (this one)" : "")} text={`Signed in ${formatDateTime(d.at)}${d.ip ? ` from ${d.ip}` : ""}`} />
        ))}
        <div className="flex flex-wrap gap-3 p-5">
          <AuthButton action="signOut" />
          {devices.length > 1 && <ActionButton action={signOutOthers}>Sign Out Other Devices</ActionButton>}
        </div>
      </Group>
      <p className="mt-4 text-sm text-muted">Signed in as {user.email}. Sign-ins end after 7 days.</p>
    </div>
  );
}
