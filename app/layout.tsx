import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = { title: { default: "ChatFlow", template: "%s · ChatFlow" } };
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9f9f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0b" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // The security policy's nonce needs every page rendered per request.
  return (
    <html lang="en">
      <body className="min-h-dvh bg-page text-ink antialiased">{children}</body>
    </html>
  );
}
