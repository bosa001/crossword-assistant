import type { Metadata, Viewport } from "next";
import { Space_Grotesk } from "next/font/google";
import "./globals.css";
import { AppProviders } from "./components/providers/AppProviders";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7d155" },
    { media: "(prefers-color-scheme: dark)", color: "#1c190e" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Crossword-assistant — Bilingual Crossword Solver & Dictionary",
  description:
    "Solve clues, match patterns with ? and *, and explore Slovenian & English meanings in milliseconds.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Crossword",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

const SW_V1_RECOVERY_SCRIPT =
  '(function(){try{if(!("caches"in window))return;caches.delete("crossword-assistant-v1").then(function(deleted){if(deleted&&"serviceWorker"in navigator){navigator.serviceWorker.getRegistrations().then(function(regs){Promise.all(regs.map(function(r){return r.unregister();})).then(function(){if(!sessionStorage.getItem("ca-sw-healed")){sessionStorage.setItem("ca-sw-healed","1");window.location.reload();}});});}});}catch(e){}})();';

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} h-full antialiased`}
    >
      <head>
        <script>{SW_V1_RECOVERY_SCRIPT}</script>
      </head>
      <body className="min-h-full flex flex-col">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
