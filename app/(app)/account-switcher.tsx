"use client";

import { switchAccount } from "./actions";

export function AccountSwitcher({ accounts, current }: { accounts: { id: string; label: string }[]; current: string }) {
  return (
    <form action={switchAccount} className="mb-3 px-3 md:mb-5 md:px-0">
      <select key={current} name="account" defaultValue={current} aria-label="Instagram account" translate="no" className="field font-medium" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
    </form>
  );
}
