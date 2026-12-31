"use client";

import { useState } from "react";
import { Icon } from "../icons";

/** A Reel's cover. Instagram's image links expire, so a missing one shows an icon instead of a broken picture. */
export function Thumb({ src, className = "" }: { src: string | null | undefined; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className={`grid grid-rows-1 place-items-center overflow-hidden bg-raised text-muted ${className}`}>
      {src && broken !== src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={180} height={320} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} className="size-full object-cover" />
      ) : (
        <Icon name="image" />
      )}
    </span>
  );
}
