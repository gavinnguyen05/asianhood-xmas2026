import type { Metadata, Viewport } from "next";
import { Comic_Neue } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const comicNeue = Comic_Neue({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-comic-neue",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Friendsmas 2026",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1e3b2b",
};

// Marks the intro as already seen before first paint, so it never flashes.
const introScript = `try{if(sessionStorage.getItem("friendsmas-intro-seen"))document.documentElement.dataset.intro="seen"}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // per-request nonce from proxy.ts, so this inline script is allowed by the CSP
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={comicNeue.variable} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: introScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
