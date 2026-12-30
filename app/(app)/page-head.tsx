import type { ReactNode } from "react";
import { Refresh } from "./refresh";

export const PageHead = ({ title, at, children }: { title: string; at: string; children?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-center gap-3">
    <h1 className="mr-auto text-2xl">{title}</h1>
    <Refresh at={at} />
    {children && <div className="max-sm:basis-full">{children}</div>}
  </div>
);
