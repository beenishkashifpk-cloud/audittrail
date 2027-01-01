import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  formatCustomerNotificationBody,
  formatCustomerNotificationSubject,
  formatFriendlyTimezone,
  formatHumanDistanceAway,
  formatPlainDistance,
  formatWorkerDistanceSummary,
  formatWorkerHistoryCheckLine,
  sanitizeUserFacingDescription,
  sanitizeWorkerRetakeNote,
} from "@/lib/domain/display-text";
import { formatWorkerLocationLabel } from "@/lib/domain/worker-labels";
import { formatMilestoneStatusLabel } from "@/lib/domain/manager-labels";
import {
  DuplicateStatusPill,
  LocationStatusPill,
  MilestoneStatusPill,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
} from "@/components/ui/badge";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Batch 1 display text helpers, status standardization, and Client/Worker guards", () => {
  describe("sanitizeWorkerRetakeNote", () => {
    it("strips internal marker prefixes while preserving meaningful manager feedback", () => {
      expect(
        sanitizeWorkerRetakeNote("INTERNAL_REJECT_SECRET_NOTE: Recapture full array")
      ).toBe("Recapture full array");
      expect(sanitizeWorkerRetakeNote("QA_NOTE: Retake in brighter daylight.")).toBe(
        "Retake in brighter daylight."
      );
      expect(sanitizeWorkerRetakeNote("[INTERNAL] Hold phone steady.")).toBe(
        "Hold phone steady."
      );
      expect(sanitizeWorkerRetakeNote("Please recapture full array.")).toBe(
        "Please recapture full array."
      );
    });

    it("returns null for empty or internal-marker-only strings", () => {
      expect(sanitizeWorkerRetakeNote(null)).toBeNull();
      expect(sanitizeWorkerRetakeNote("   ")).toBeNull();
      expect(sanitizeWorkerRetakeNote("INTERNAL_REJECT_SECRET_NOTE:")).toBeNull();
      expect(sanitizeWorkerRetakeNote("[QA]")).toBeNull();
    });
  });

  describe("sanitizeUserFacingDescription", () => {
    it("removes internal QA edit prefixes while keeping real instructions", () => {
      expect(
        sanitizeUserFacingDescription(
          "Updated via Edit Milestone UI: confirm cable labels are clear."
        )
      ).toBe("Confirm cable labels are clear.");
      expect(
        sanitizeUserFacingDescription(
          "Close-up of DC isolator labeling and copper earthing busbar connection."
        )
      ).toBe(
        "Close-up of DC isolator labeling and copper earthing busbar connection."
      );
    });

    it("hides purely internal QA and synthetic boilerplate descriptions", () => {
      expect(
        sanitizeUserFacingDescription("Isolated Staging QA lifecycle test project.")
      ).toBeNull();
      expect(
        sanitizeUserFacingDescription(
          "Isolated Staging QA rejection and resubmission test project."
        )
      ).toBeNull();
      expect(
        sanitizeUserFacingDescription("Isolated reversible QA verification project")
      ).toBeNull();
      expect(
        sanitizeUserFacingDescription(
          "Synthetic demonstration project for solar panel installation milestone verification."
        )
      ).toBeNull();
      expect(
        sanitizeUserFacingDescription("Upload a test photo for isolated closure QA")
      ).toBeNull();
      expect(
        sanitizeUserFacingDescription("Take a live photo for full lifecycle QA.")
      ).toBeNull();
      expect(
        sanitizeUserFacingDescription(
          "Take a live photo for rejection and resubmission QA."
        )
      ).toBeNull();
    });
  });

  describe("plain-English distances & locations", () => {
    it("formats distances cleanly without raw enum strings or cluttered decimals", () => {
      expect(formatPlainDistance(45.2)).toBe("45 m");
      expect(formatPlainDistance(1420)).toBe("1.4 km");
      expect(formatPlainDistance(272340)).toBe("272 km");

      expect(formatHumanDistanceAway(272340, 150)).toBe("272 km away (limit 150 m)");
      expect(formatHumanDistanceAway(80, 150)).toBe("80 m from site (limit 150 m)");
      expect(formatHumanDistanceAway(null, 150)).toBe("Location not captured");

      expect(formatWorkerDistanceSummary(272340, 150, "outside")).toBe(
        "Too far from site (272 km)"
      );
      expect(formatWorkerDistanceSummary(null, 150, "unavailable")).toBe(
        "Location not captured"
      );
      expect(formatWorkerDistanceSummary(45, 150, "inside")).toBe("At site (45 m)");
      expect(formatWorkerDistanceSummary(45, 150, "poor_accuracy")).toBe(
        "Weak location signal"
      );

      expect(
        formatWorkerHistoryCheckLine({
          locationStatus: "outside",
          distanceMeters: 272340,
          radiusMeters: 150,
          duplicateStatus: "similar_match",
        })
      ).toBe("Too far from site (272 km) · Looks like an earlier photo");
      expect(
        formatWorkerHistoryCheckLine({
          locationStatus: "unavailable",
          distanceMeters: null,
          duplicateStatus: "none",
        })
      ).toBe("Location not captured");

      expect(formatWorkerLocationLabel("unavailable")).toBe("Location not captured");
      expect(formatWorkerLocationLabel("inside")).toBe("At site");
      expect(formatFriendlyTimezone("Asia/Karachi")).toBe("Pakistan time");
    });
  });

  describe("notification sanitization", () => {
    it("maps legacy DB subjects and strips internal markers without DB edits", () => {
      expect(
        formatCustomerNotificationSubject(
          "[Demo -> qa] New Evidence Submitted: Inverter Photo",
          "evidence_submitted"
        )
      ).toBe("New photo: Inverter Photo");
      expect(
        formatCustomerNotificationSubject(
          "Resubmission Required: PV Module Array Placement",
          "evidence_rejected"
        )
      ).toBe("Please redo: PV Module Array Placement");
      expect(
        formatCustomerNotificationBody(
          "Manager says: INTERNAL_REJECT_SECRET_NOTE: Recapture full array"
        )
      ).toBe("Manager says: Recapture full array");
    });
  });

  describe("standardized status badges & labels", () => {
    it("uses approved simple-English status labels while keeping semantic tones", () => {
      expect(
        renderToStaticMarkup(React.createElement(MilestoneStatusPill, { status: "pending" }))
      ).toContain("To do");
      expect(
        renderToStaticMarkup(React.createElement(MilestoneStatusPill, { status: "submitted" }))
      ).toContain("Waiting for approval");
      expect(
        renderToStaticMarkup(React.createElement(MilestoneStatusPill, { status: "rejected" }))
      ).toContain("Needs retake");
      expect(
        renderToStaticMarkup(
          React.createElement(SubmissionReviewStatusPill, { status: "superseded" })
        )
      ).toContain("Older photo");
      expect(
        renderToStaticMarkup(React.createElement(LocationStatusPill, { status: "inside" }))
      ).toContain("At site");
      expect(
        renderToStaticMarkup(React.createElement(LocationStatusPill, { status: "outside" }))
      ).toContain("Away from site");
      expect(
        renderToStaticMarkup(React.createElement(LocationStatusPill, { status: "poor_accuracy" }))
      ).toContain("Weak location signal");
      expect(
        renderToStaticMarkup(React.createElement(LocationStatusPill, { status: "unavailable" }))
      ).toContain("Location needs checking");
      expect(
        renderToStaticMarkup(React.createElement(DuplicateStatusPill, { status: "exact_match" }))
      ).toContain("Same photo used before");
      expect(
        renderToStaticMarkup(React.createElement(DuplicateStatusPill, { status: "similar_match" }))
      ).toContain("Looks like an earlier photo");
      expect(
        renderToStaticMarkup(React.createElement(DuplicateStatusPill, { status: "none" }))
      ).toContain("No repeat found");
      expect(
        renderToStaticMarkup(
          React.createElement(SystemVerificationPill, { status: "needs_review" })
        )
      ).toContain("Needs check");

      expect(formatMilestoneStatusLabel("pending")).toBe("To do");
      expect(formatMilestoneStatusLabel("submitted")).toBe("Waiting for approval");
      expect(formatMilestoneStatusLabel("rejected")).toBe("Needs retake");
    });
  });

  describe("Client All Projects header & Worker/Notification integration guards", () => {
    it("prevents Client All Projects view from rendering an unrelated project status or code", () => {
      const clientDash = readRepoFile("components/client/client-dashboard-client.tsx");
      expect(clientDash).toContain("const isSingleProjectFocused =");
      expect(clientDash).toContain("{isSingleProjectFocused && focusedProject && (");
      expect(clientDash).toContain("{isSingleProjectFocused && focusedProject?.code && (");
      expect(clientDash).toContain("sanitizeUserFacingDescription(p.description)");
      expect(clientDash).not.toContain("Approved Work Only");
    });

    it("wires display sanitization into Worker dashboard, Capture, History, Client Detail, and NotificationBell", () => {
      const workerDash = readRepoFile("components/worker/worker-dashboard-client.tsx");
      const workerCapture = readRepoFile("components/worker/evidence-capture-client.tsx");
      const workerHistory = readRepoFile("app/worker/submissions/page.tsx");
      const clientDetail = readRepoFile("components/client/client-evidence-detail-client.tsx");
      const bell = readRepoFile("components/layout/notification-bell.tsx");
      const queue = readRepoFile("components/manager/review-queue-client.tsx");

      expect(workerDash).toContain("sanitizeWorkerRetakeNote(m.review_notes)");
      expect(workerDash).toContain("Manager says:");
      expect(workerDash).toContain("history.slice(0, 3)");

      expect(workerCapture).toContain("sanitizeWorkerRetakeNote(selectedMilestone.review_notes)");
      expect(workerCapture).toContain("sanitizeUserFacingDescription(selectedMilestone.description)");
      expect(workerCapture).not.toContain("{m.title} ({m.site_name})");

      expect(workerHistory).toContain("formatWorkerHistoryCheckLine");
      expect(workerHistory).not.toContain(': "Unavailable"');
      expect(workerHistory).toContain("<details");

      expect(clientDetail).toContain("sanitizeUserFacingDescription(");
      expect(clientDetail).toContain("formatFriendlyTimezone(");

      expect(bell).toContain("formatCustomerNotificationSubject(");
      expect(bell).toContain("formatCustomerNotificationBody(");
      expect(bell).toContain("Nothing new.");

      expect(queue).toContain("formatHumanDistanceAway(");
      expect(queue).toContain("formatWorkerLocationLabel(item.locationStatus)");
      expect(queue).not.toContain(": item.locationStatus;");
    });
  });
});
