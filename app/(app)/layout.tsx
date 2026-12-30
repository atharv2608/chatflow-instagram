import { eq } from "drizzle-orm";
import Link from "next/link";
import type { ReactNode } from "react";
import { settings } from "@/lib/schema";
import { currentAccount, db, listAccounts, requireOwner } from "@/lib/server";
import { AuthButton } from "../auth-button";
import { Icon, Logo } from "../icons";
import { AccountSwitcher } from "./account-switcher";
import { Nav } from "./nav";

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireOwner();
  const { id } = await currentAccount();
  const accounts = await listAccounts();
  const [s] = await db.select({ paused: settings.paused }).from(settings).where(eq(settings.accountId, id));
  const stopped = accounts.filter((a) => a.stopped && a.id !== id);
  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[224px_minmax(0,1fr)]">
      <a href="#main" className="btn sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50">
        Skip to content
      </a>
      <aside className="flex items-center justify-between gap-3 border-b bg-surface px-4 py-2 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:justify-start md:gap-0 md:border-r md:border-b-0 md:px-3 md:py-4">
        <Link href="/" translate="no" className="flex items-center gap-2.5 text-base font-semibold md:mb-5 md:px-2">
          <Logo />ChatFlow
        </Link>
        {accounts.length > 1 && <AccountSwitcher accounts={accounts} current={id} />}
        <Nav />
        <div className="mt-auto hidden md:block">
          <AuthButton action="signOut" className="btn btn-quiet text-muted hover:text-ink" />
        </div>
      </aside>
      <div className="min-w-0">
        {stopped.length > 0 && (
          <p className="flex items-start gap-2.5 border-b bg-bad-soft px-4 py-2.5 text-sm md:px-8">
            <span className="text-bad"><Icon name="warning" /></span>
            <span><strong className="font-semibold">ChatFlow stopped sending for {stopped.map((a) => a.label).join(", ")}.</strong> Switch account to see why.</span>
          </p>
        )}
        {(s?.paused ?? true) && (
          <p className="flex items-start gap-2.5 border-b bg-warn-soft px-4 py-2.5 text-sm md:px-8">
            <span className="text-warn"><Icon name="warning" /></span>
            <span><strong className="font-semibold">Sending is paused.</strong> Nothing goes out until you turn it on in <Link href="/settings" className="underline underline-offset-2">Settings</Link>.</span>
          </p>
        )}
        <main id="main" className="mx-auto max-w-6xl px-4 pt-6 pb-28 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
