import type { Metadata } from "next";
import { LandingPage } from "@/components/marketing/landing-page";

export const metadata: Metadata = {
  title: "AuditTrail — Milestone Evidence Verification Platform",
  description:
    "Role-based construction and solar milestone verification featuring site location checks, duplicate photo alerts, locked Manager reviews, weather-aware delay tracking, and read-only Client portals.",
};

export default function Home() {
  return <LandingPage />;
}
