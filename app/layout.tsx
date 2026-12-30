import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";

const text = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-text" });

export const metadata: Metadata = { title: { default: "ChatFlow", template: "%s · ChatFlow" } };
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0d0f" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // The security policy's nonce needs every page rendered per request.
  return (
    <html lang="en" className={text.variable}>
      <body className="min-h-dvh bg-page font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
