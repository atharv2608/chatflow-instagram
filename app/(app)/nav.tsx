"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "../icons";

const LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/automations", label: "Automations", icon: "flow" },
  { href: "/activity", label: "Activity", icon: "activity" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

export function Nav() {
  const path = usePathname();
  const editing = /\/(edit|new|defaults)$/.test(path); // on phones, the save buttons take this place
  return (
    <nav aria-label="Main" className={`grid grid-cols-4 gap-1 p-1.5 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:bg-surface md:flex md:flex-col md:p-0 ${editing ? "max-md:hidden" : ""}`}>
      {LINKS.map(({ href, label, icon }) => {
        const current = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            prefetch // the whole page, so the first click is instant too
            aria-current={current ? "page" : undefined}
            className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[12px] font-medium transition-colors duration-100 md:min-h-9 md:flex-row md:justify-start md:gap-2.5 md:px-2.5 md:text-sm ${current ? "text-ink md:bg-raised" : "text-muted hover:text-ink"}`}
          >
            <Icon name={icon} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
