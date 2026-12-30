import { eq } from "drizzle-orm";
import Link from "next/link";
import type { ReactNode } from "react";
import { settings } from "@/lib/schema";
import { currentAccount, db, listAccounts, requireOwner } from "@/lib/server";
import { AuthButton } from "../auth-button";
import { Icon } from "../icons";
import { AccountSwitcher } from "./account-switcher";
import { Nav } from "./nav";

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireOwner();
  const { id } = await currentAccount();
  const accounts = await listAccounts();
  const [s] = await db.select({ paused: settings.paused }).from(settings).where(eq(settings.accountId, id));
  const stopped = accounts.filter((a) => a.stopped && a.id !== id);
  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[240px_minmax(0,1fr)]">
      <a href="#main" className="btn sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50">
        Skip to content
      </a>
      <aside className="border-b bg-surface px-3 py-3 md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:border-r md:border-b-0 md:py-5">
        <Link href="/" translate="no" className="mb-3 block px-3 text-lg font-semibold tracking-tight md:mb-6">
          ChatFlow
        </Link>
        {accounts.length > 1 && <AccountSwitcher accounts={accounts} current={id} />}
        <Nav />
        <div className="mt-auto hidden px-3 md:block">
          <AuthButton action="signOut" />
        </div>
      </aside>
      <div className="min-w-0">
        {stopped.length > 0 && (
          <p className="flex items-center gap-2 border-b bg-surface px-4 py-2.5 text-sm md:px-8">
            <span className="text-warn"><Icon name="warning" /></span>
            <span><strong className="font-medium">ChatFlow stopped sending for {stopped.map((a) => a.label).join(", ")}.</strong> Switch account to see why.</span>
          </p>
        )}
        {(s?.paused ?? true) && (
          <p className="flex items-center gap-2 border-b bg-surface px-4 py-2.5 text-sm md:px-8">
            <span className="text-warn"><Icon name="warning" /></span>
            <span><strong className="font-medium">Sending is paused.</strong> Nothing goes out until you turn it on in <Link href="/settings" className="underline underline-offset-2">Settings</Link>.</span>
          </p>
        )}
        <main id="main" className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
