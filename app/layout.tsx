import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import {
  Instrument_Sans,
  Red_Hat_Mono,
  Red_Hat_Text,
} from "next/font/google";
import "./globals.css";

const redHatText = Red_Hat_Text({
  variable: "--font-red-hat-text",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const redHatMono = Red_Hat_Mono({
  variable: "--font-red-hat-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "AuditTrail — Construction & Solar Milestone Verification",
    template: "%s | AuditTrail",
  },
  description:
    "High-trust milestone evidence verification with live camera capture, site boundary checks, duplicate photo triage, locked manager sign-off, and weather-aware delay accountability.",
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${redHatText.variable} ${instrumentSans.variable} ${redHatMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-canvas text-ink font-sans">
        {children}
      </body>
    </html>
  );
}
