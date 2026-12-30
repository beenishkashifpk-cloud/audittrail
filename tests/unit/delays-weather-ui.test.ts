import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetUserProjectMemberships = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getUserProjectMemberships: (...args: unknown[]) =>
    mockGetUserProjectMemberships(...args),
  verifyProjectRole: vi.fn(),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

import {
  classifyManagerDecisionDisplay,
  formatNotificationActivityMessage,
  formatRecipientDisplayLabel,
  sanitizeCustomerNotificationText,
} from "@/lib/domain/manager-labels";
import { getManagerPenaltiesOverview } from "@/lib/server/penalties";

const QA_PROJECT_ID = "55181ae9-bc66-49fa-bb18-15edd448ef8d";
const SUNGRID_PROJECT_ID = "11111111-1111-4111-8111-111111111111";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function makeQueryChain(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.in = () => chain;
  chain.eq = () => chain;
  chain.order = () => chain;
  chain.limit = () => chain;
  chain.then = (
    onFulfilled: (value: { data: unknown; error: unknown }) => unknown,
    onRejected?: (reason: unknown) => unknown
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return chain;
}

describe("Delays & Weather customer-friendly UI, project isolation, and label regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_DEMO_OVERRIDE_TO;
  });

  it("uses dynamic Project Settings links and never hardcodes SunGrid ID or env var names", () => {
    const client = readRepoFile("components/manager/penalties-client.tsx");
    const page = readRepoFile("app/manager/penalties/page.tsx");
    const notifications = readRepoFile("lib/server/notifications.ts");

    expect(client).toContain("href={`/manager/projects/${effectiveProjectId}#settings`}");
    expect(client).toContain("href={`/manager/projects/${activeProject.id}#settings`}");
    expect(client).not.toContain(SUNGRID_PROJECT_ID);
    expect(client).not.toContain("RESEND_API_KEY");
    expect(client).not.toContain("EMAIL_DEMO_OVERRIDE_TO");
    expect(client).not.toContain("(Rules Off)");
    expect(client).not.toContain("(Rules On)");

    // Server page must scope initial SSR load strictly to the selected/first project
    expect(page).toContain("defaultToFirstProject: true");

    // Notification server copy must not leak env var names to customers
    expect(notifications).not.toContain(
      "Configure a live server RESEND_API_KEY (and verified domain or EMAIL_DEMO_OVERRIDE_TO)"
    );
    expect(notifications).not.toContain("Resend API key not configured;");
  });

  it("displays accurate approved labels, statuses, and disclaimers in Delays & Weather", () => {
    const client = readRepoFile("components/manager/penalties-client.tsx");

    expect(client).toContain("Delays &amp; Weather");
    expect(client).toContain(
      "Review rainfall information and understand whether weather may have"
    );
    expect(client).toContain("Refresh Data");
    expect(client).toContain("Check Weather");
    expect(client).toContain("Late Fees Are Off");
    expect(client).toContain(
      "You can still check rainfall and record weather-related"
    );
    expect(client).toContain("Delay Assessments (");
    expect(client).toContain("Weather History (");
    expect(client).toContain("Manager Decisions (");
    expect(client).toContain("Notifications (");
    expect(client).toContain("Rainfall Above Threshold");
    expect(client).toContain("Rainfall Below Threshold");
    expect(client).toContain("Weather Data Unavailable");
    expect(client).toContain("Awaiting Manager Review");
    expect(client).toContain("Email updates are not set up yet.");
    expect(client).toContain("Your team can still see updates in AuditTrail.");
    expect(client).toContain("In-app only");
    expect(client).toContain(
      "Weather data is a model estimate for the site area and supporting evidence, not an exact on-site measurement."
    );
    expect(client).not.toMatch(
      /variant="secondary"[\s\S]{0,300}bg-\[#102A43\]/
    );
  });

  it("labels informational weather decisions distinctly from genuine financial adjustments", () => {
    const accepted = classifyManagerDecisionDisplay({
      eventType: "overridden",
      reason:
        "Weather delay accepted (no deduction): Reviewed Open-Meteo ERA5 estimate for 2026-12-05 (18.8 mm >= 10 mm threshold). Accepted informational weather delay.",
      previousAmount: 23,
      newAmount: 0,
      enforcementEnabled: false,
    });
    expect(accepted.label).toBe("Weather Delay Accepted — No Deduction");
    expect(accepted.isInformational).toBe(true);
    expect(accepted.weatherDate).toBe("2026-12-05");
    expect(accepted.rainfallText).toBe("18.8 mm");
    expect(accepted.thresholdText).toBe("10 mm/day");
    expect(accepted.explanation).not.toMatch(/^Weather delay accepted/i);

    const denied = classifyManagerDecisionDisplay({
      eventType: "overridden",
      reason:
        "Weather delay not accepted (informational review): Light rain did not stop indoor work on 2026-12-08 (2.1 mm < 10 mm threshold).",
      previousAmount: 0,
      newAmount: 0,
      enforcementEnabled: false,
    });
    expect(denied.label).toBe("Weather Delay Not Accepted — No Deduction");
    expect(denied.isInformational).toBe(true);

    const genuine = classifyManagerDecisionDisplay({
      eventType: "overridden",
      reason: "Contractual partial waiver approved",
      previousAmount: null,
      newAmount: 23,
      enforcementEnabled: true,
    });
    expect(genuine.label).toBe("Amount Adjusted");
    expect(genuine.isInformational).toBe(false);
  });

  it("formats customer-friendly notification updates, recipients, and sanitized errors", () => {
    expect(
      formatNotificationActivityMessage({
        eventType: "evidence_rejected",
        milestoneTitle: "PV Module Array Placement",
      })
    ).toBe("Evidence rejected: PV Module Array Placement");

    expect(
      formatNotificationActivityMessage({
        eventType: "evidence_approved",
        milestoneTitle: "Mounting Rail Anchoring",
      })
    ).toBe("Evidence approved: Mounting Rail Anchoring");

    expect(
      formatNotificationActivityMessage({
        eventType: "evidence_submitted",
        milestoneTitle: "PV Module Array Placement",
      })
    ).toBe("New evidence submitted: PV Module Array Placement");

    expect(
      formatRecipientDisplayLabel({
        recipientName: "worker.demo",
        recipientEmail: "worker.demo@audittrail.example",
        eventType: "evidence_approved",
      })
    ).toBe("Field Worker");
    expect(
      formatRecipientDisplayLabel({
        recipientName: "Amina Khan",
        recipientEmail: "amina@company.com",
        eventType: "evidence_approved",
      })
    ).toBe("Amina Khan");

    expect(
      sanitizeCustomerNotificationText(
        "Resend API key not configured; delivered in-app via AuditTrail Notification Center."
      )
    ).toBe(
      "Email updates are not set up yet. Your team can still see updates in AuditTrail."
    );
    expect(
      sanitizeCustomerNotificationText(
        "Configure RESEND_API_KEY and EMAIL_DEMO_OVERRIDE_TO."
      )
    ).toBe(
      "Email updates are not set up yet. Your team can still see updates in AuditTrail."
    );
  });

  it("scopes overview counts to the selected project and avoids fake zeros when weather queries fail", async () => {
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: QA_PROJECT_ID, role: "manager" },
      { project_id: SUNGRID_PROJECT_ID, role: "manager" },
    ]);

    const queriedTables: Array<{ table: string; filter?: unknown }> = [];
    const createMockClient = (weatherError: unknown) => ({
      rpc: vi.fn(async () => ({ data: [], error: null })),
      from: (table: string) => {
        const record = { table };
        queriedTables.push(record);
        if (table === "projects") {
          return makeQueryChain({
            data: [
              { id: QA_PROJECT_ID, name: "QA Closure Test", code: "QAC-1" },
              {
                id: SUNGRID_PROJECT_ID,
                name: "SunGrid Commercial Rooftop 250kW (Demo)",
                code: "SG-1",
              },
            ],
            error: null,
          });
        }
        if (table === "project_policies") {
          return makeQueryChain({
            data: [
              {
                project_id: QA_PROJECT_ID,
                penalty_enforcement_enabled: false,
                rain_weather_variable: "precipitation_sum",
                rain_threshold_mm: 10,
                grace_period_hours: 12,
                penalty_currency: null,
                penalty_rate_per_day: null,
                deadline_day_mode: "calendar_days",
                resubmission_clock_policy: "final_approved_submission",
                weather_archive_lag_policy: "manual_review",
              },
              {
                project_id: SUNGRID_PROJECT_ID,
                penalty_enforcement_enabled: false,
                rain_weather_variable: "precipitation_sum",
                rain_threshold_mm: 10,
                grace_period_hours: 12,
                penalty_currency: "USD",
                penalty_rate_per_day: 90,
                deadline_day_mode: "calendar_days",
                resubmission_clock_policy: "final_approved_submission",
                weather_archive_lag_policy: "manual_review",
              },
            ],
            error: null,
          });
        }
        if (table === "sites") {
          return makeQueryChain({
            data: [
              {
                id: "site-qa",
                project_id: QA_PROJECT_ID,
                name: "QA Test Site A",
                timezone: "Asia/Karachi",
              },
            ],
            error: null,
          });
        }
        if (table === "milestones") {
          return makeQueryChain({
            data: [
              {
                id: "ms-qa",
                project_id: QA_PROJECT_ID,
                site_id: "site-qa",
                title: "QA Test Photo Verification",
                due_at: "2027-01-05T07:00:00Z",
                status: "approved",
              },
            ],
            error: null,
          });
        }
        if (table === "weather_records") {
          return makeQueryChain({
            data: weatherError
              ? null
              : [
                  {
                    id: "w-1",
                    site_id: "site-qa",
                    local_date: "2026-12-26",
                    timezone: "Asia/Karachi",
                    provider: "open-meteo",
                    data_source: "era5_archive",
                    weather_variable: "precipitation_sum",
                    rainfall_mm: 21.2,
                    fetch_status: "success",
                    raw_metadata: { precipitationHours: 20 },
                    fetched_at: "2026-12-29T17:38:46Z",
                  },
                  {
                    id: "w-2",
                    site_id: "site-qa",
                    local_date: "2026-12-05",
                    timezone: "Asia/Karachi",
                    provider: "open-meteo",
                    data_source: "era5_archive",
                    weather_variable: "precipitation_sum",
                    rainfall_mm: 18.8,
                    fetch_status: "success",
                    raw_metadata: { precipitationHours: 9 },
                    fetched_at: "2026-12-29T17:39:15Z",
                  },
                  {
                    id: "w-fail",
                    site_id: "site-qa",
                    local_date: "2026-12-04",
                    timezone: "Asia/Karachi",
                    provider: "open-meteo",
                    data_source: "unavailable",
                    weather_variable: "precipitation_sum",
                    rainfall_mm: null,
                    fetch_status: "failed",
                    raw_metadata: {},
                    fetched_at: "2026-12-29T17:40:00Z",
                  },
                ],
            error: weatherError,
          });
        }
        if (table === "notifications") {
          return makeQueryChain({
            data: [
              {
                id: "n-1",
                project_id: QA_PROJECT_ID,
                milestone_id: "ms-qa",
                event_type: "evidence_approved",
                recipient_user_id: "u-worker",
                recipient_email: "worker.demo@audittrail.example",
                subject: "Milestone Approved: QA Test Photo Verification",
                payload: {
                  milestoneTitle: "QA Test Photo Verification",
                  recipientName: "worker.demo",
                },
                delivery_status: "skipped_demo",
                attempt_count: 0,
                provider_message_id: null,
                last_error:
                  "Resend API key not configured; delivered in-app via AuditTrail Notification Center.",
                last_attempt_at: null,
                read_at: null,
                created_at: "2026-12-29T17:56:26Z",
              },
            ],
            error: null,
          });
        }
        if (table === "penalty_assessments") {
          return makeQueryChain({
            data: [
              {
                id: "a-1",
                project_id: QA_PROJECT_ID,
                milestone_id: "ms-qa",
                enforcement_enabled: false,
                status: "overridden",
                total_late_days: 0,
                rain_exempt_days: 0,
                manual_review_days: 0,
                chargeable_days: 0,
                rate_per_day_snapshot: null,
                currency_snapshot: null,
                computed_amount: null,
                override_amount: 0,
                override_reason: "Weather delay accepted (no deduction): Test",
                overridden_by: null,
                overridden_at: "2026-12-29T17:40:49Z",
                breakdown: [],
                calculated_at: "2026-12-29T17:31:14Z",
                updated_at: "2026-12-29T17:40:49Z",
              },
            ],
            error: null,
          });
        }
        return makeQueryChain({ data: [], error: null });
      },
    });

    // Case 1: Healthy load -> strictly selects first project; failed weather row is NOT counted as completed check or delay day
    mockCreateServerSupabaseClient.mockReturnValue(createMockClient(null));
    const okRes = await getManagerPenaltiesOverview("mgr-1", undefined, {
      defaultToFirstProject: true,
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.selectedProjectId).toBe(QA_PROJECT_ID);
      expect(okRes.data.counts.weatherChecksCompleted).toBe(2); // excludes failed row
      expect(okRes.data.counts.totalRainExemptDays).toBe(0); // never counts weather_records as accepted delay days
      expect(okRes.data.emailDeliveryConfigured).toBe(false);
      expect(okRes.data.notifications[0].recipient_label).toBe("Field Worker");
      expect(okRes.data.notifications[0].last_error).toBe(
        "Email updates are not set up yet. Your team can still see updates in AuditTrail."
      );
    }

    // Case 2: Weather query failure -> null instead of fake 0, loadErrors.weather populated
    mockCreateServerSupabaseClient.mockReturnValue(
      createMockClient({ message: "connection timeout" })
    );
    const errRes = await getManagerPenaltiesOverview("mgr-1", undefined, {
      defaultToFirstProject: true,
    });
    expect(errRes.ok).toBe(true);
    if (errRes.ok) {
      expect(errRes.data.counts.weatherChecksCompleted).toBeNull();
      expect(errRes.data.loadErrors.weather).toBeTruthy();
    }
  });
});
