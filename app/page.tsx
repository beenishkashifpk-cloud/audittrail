import type { Metadata } from "next";
import { LandingPage } from "@/components/marketing/landing-page";

const appUrl =
  process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://audittrail-one.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: "AuditTrail — Construction & Solar Milestone Evidence Verification",
  description:
    "Capture site photos against project milestones, review location and photo-check signals, and share only approved progress with clients.",
  openGraph: {
    type: "website",
    siteName: "AuditTrail",
    title: "Proof of work you can actually audit.",
    description:
      "Capture site photos against project milestones, review location and photo-check signals, and share only approved progress with clients.",
    images: [
      {
        url: "/images/og-audittrail.jpg",
        width: 1200,
        height: 630,
        alt: "AuditTrail — Proof of work you can actually audit, with commercial solar inspection photo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Proof of work you can actually audit.",
    description:
      "Capture site photos against project milestones, review location and photo-check signals, and share only approved progress with clients.",
    images: ["/images/og-audittrail.jpg"],
  },
};

export default function Home() {
  return <LandingPage />;
}
