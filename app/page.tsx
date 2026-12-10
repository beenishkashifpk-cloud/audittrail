import type { Metadata } from "next";
import { LandingPage } from "@/components/marketing/landing-page";

export const metadata: Metadata = {
  title: "AuditTrail — Milestone Evidence Verification Platform",
  description:
    "Role-based construction and solar milestone verification featuring GPS geofencing, SHA-256 and pHash duplicate triage, locked Manager reviews, weather-aware penalties, and read-only Client portals.",
};

export default function Home() {
  return <LandingPage />;
}
