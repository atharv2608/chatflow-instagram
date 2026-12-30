"use client";

import { Icon } from "../icons";
import { switchAccount } from "./actions";
import { Thumb } from "./thumb";

type Account = { id: string; label: string; pictureUrl: string | null };
const Face = ({ account }: { account: Account }) => (
  <><Thumb src={account.pictureUrl} className="size-7 shrink-0 rounded-full" /><span translate="no" className="min-w-0 flex-1 truncate text-left">{account.label}</span></>
);

export function AccountSwitcher({ accounts, current }: { accounts: Account[]; current: string }) {
  const chosen = accounts.find((a) => a.id === current)!;
  return (
    <div className="mb-3 md:mb-5">
      <button type="button" popoverTarget="accounts" aria-label={`Instagram account: ${chosen.label}. Switch account`} className="btn w-full px-2" style={{ anchorName: "--accounts" } as React.CSSProperties}>
        <Face account={chosen} />
        <Icon name="down" size={16} />
      </button>
      <form action={switchAccount} id="accounts" popover="auto" className="card fixed inset-auto m-0 p-1 text-ink shadow-lg" style={{ positionAnchor: "--accounts", top: "calc(anchor(bottom) + 4px)", left: "anchor(left)", minWidth: "anchor-size(width)" } as React.CSSProperties}>
        {accounts.map((a) => (
          <button key={a.id} name="account" value={a.id} aria-current={a.id === current || undefined} onClick={(e) => e.currentTarget.form?.hidePopover()} className="flex w-full items-center gap-2 rounded-md px-1 py-2 text-sm font-medium hover:bg-raised">
            <Face account={a} />
            {a.id === current && <Icon name="check" size={16} />}
          </button>
        ))}
      </form>
    </div>
  );
}
