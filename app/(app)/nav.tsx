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
  return (
    <nav aria-label="Main" className="grid grid-cols-4 gap-1 md:flex md:flex-col">
      {LINKS.map(({ href, label, icon }) => {
        const current = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            prefetch // the whole page, so the first click is instant too
            aria-current={current ? "page" : undefined}
            className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-xs font-medium md:flex-row md:gap-2.5 md:px-3 md:text-sm ${current ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-raised hover:text-ink"}`}
          >
            <Icon name={icon} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
