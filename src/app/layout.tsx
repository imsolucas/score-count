import type { Metadata, Viewport } from "next";
import { Bangers, Geist_Mono, Nunito } from "next/font/google";
import "./globals.css";

// Rounded sans for everything small. A variable font, so every weight is real.
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Comic display face for titles, team names and scores. It has one weight and a built-in slant.
const bangers = Bangers({ variable: "--font-bangers", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: "Score Count",
  description: "Live event scoreboard",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#ffd60a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${nunito.variable} ${geistMono.variable} ${bangers.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
