"use client";

import { Icon } from "../icons";
import { switchAccount } from "./actions";
import { Thumb } from "./thumb";

type Account = { id: string; label: string; pictureUrl: string | null; stopped: boolean };
const Face = ({ account }: { account: Account }) => (
  <><Thumb src={account.pictureUrl} className="size-6 shrink-0 rounded-full" /><span translate="no" className="min-w-0 flex-1 truncate text-left">{account.label}</span></>
);

export function AccountSwitcher({ accounts, current }: { accounts: Account[]; current: string }) {
  const chosen = accounts.find((a) => a.id === current)!;
  return (
    <div className="min-w-0 md:mb-4">
      <button type="button" popoverTarget="accounts" aria-label={`Instagram account: ${chosen.label}. Switch account`} className="flex min-h-10 max-w-[50vw] min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-sm font-medium hover:bg-raised md:w-full md:max-w-none" style={{ anchorName: "--accounts" } as React.CSSProperties}>
        <Face account={chosen} />
        <Icon name="down" size={16} />
      </button>
      <form action={switchAccount} id="accounts" popover="auto" className="menu fixed inset-auto top-[calc(anchor(bottom)_+_6px)] right-[anchor(right)] min-w-[max(anchor-size(width),13rem)] [position-anchor:--accounts] md:right-auto md:left-[anchor(left)]">
        {accounts.map((a) => (
          <button key={a.id} name="account" value={a.id} aria-current={a.id === current || undefined} onClick={(e) => e.currentTarget.form?.hidePopover()} className="menu-item">
            <Face account={a} />
            {a.stopped && <span className="badge text-bad">Stopped</span>}
            {a.id === current && <Icon name="check" size={16} />}
          </button>
        ))}
      </form>
    </div>
  );
}
