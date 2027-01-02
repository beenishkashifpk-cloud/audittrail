import { z } from "zod";
import {
  evaluatePasswordPolicy,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "./password-policy";

export const strongPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, "Password must be at least 8 characters.")
  .max(PASSWORD_MAX_LENGTH, "Password must be 128 characters or fewer.")
  .superRefine((val, ctx) => {
    const result = evaluatePasswordPolicy(val);
    if (!result.valid && result.firstFailureMessage) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: result.firstFailureMessage,
      });
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

export const resetRequestSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

export const signUpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(1, "Enter your full name.")
    .max(100, "Full name is too long."),
  email: z.string().trim().email("Enter a valid email address."),
  password: strongPasswordSchema,
});

export const signUpWithConfirmSchema = signUpSchema
  .extend({
    confirmPassword: z.string().min(1, "Please confirm your password."),
  })
  .superRefine((val, ctx) => {
    if (val.password !== val.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

export const updatePasswordSchema = z
  .object({
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password."),
  })
  .superRefine((val, ctx) => {
    if (val.newPassword !== val.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Project name must be at least 2 characters.")
    .max(120, "Project name is too long."),
  code: z
    .string()
    .trim()
    .max(32, "Project code must be 32 characters or fewer.")
    .optional()
    .nullable(),
  description: z
    .string()
    .trim()
    .max(1000, "Description must be 1000 characters or fewer.")
    .optional()
    .nullable(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  code: z.string().trim().max(32).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(["active", "completed", "archived"]).optional(),
});

export const addProjectMemberSchema = z.object({
  email: z.string().trim().email("Enter the user's registered email address."),
  role: z.enum(["manager", "worker", "client"]),
});

export const updateProjectPolicySchema = z.object({
  penalty_enforcement_enabled: z.boolean().optional(),
  penalty_currency: z.string().trim().min(1).max(10).nullable().optional(),
  penalty_rate_per_day: z.number().min(0).max(1_000_000).nullable().optional(),
  penalty_max_cap: z.number().min(0).max(100_000_000).nullable().optional(),
  penalty_binding: z.boolean().optional(),
  rain_weather_variable: z
    .enum(["precipitation_sum", "rain_sum"])
    .nullable()
    .optional(),
  rain_threshold_mm: z.number().min(0).max(1000).nullable().optional(),
  weather_archive_lag_policy: z
    .enum(["manual_review", "provisional_forecast"])
    .optional(),
  deadline_day_mode: z
    .enum(["calendar_days", "working_days"])
    .nullable()
    .optional(),
  grace_period_hours: z.number().int().min(0).max(720).nullable().optional(),
  resubmission_clock_policy: z
    .enum(["first_submission", "final_approved_submission"])
    .nullable()
    .optional(),
  max_resubmissions: z.number().int().min(0).max(50).nullable().optional(),
  max_photos_per_submission: z.number().int().min(1).max(10).optional(),
  default_site_radius_meters: z.number().positive().max(50000).nullable().optional(),
  max_acceptable_gps_accuracy_meters: z
    .number()
    .positive()
    .max(5000)
    .nullable()
    .optional(),
  gps_borderline_band_meters: z.number().min(0).max(5000).nullable().optional(),
  duplicate_check_scope: z.enum(["project", "global"]).optional(),
  phash_hamming_threshold: z.number().int().min(0).max(64).nullable().optional(),
  allow_manager_self_approval: z.boolean().optional(),
  client_can_view_gps: z.boolean().optional(),
  client_can_view_duplicate_flags: z.boolean().optional(),
  client_can_view_penalties: z.boolean().optional(),
  client_can_comment: z.boolean().optional(),
  retention_days: z.number().int().positive().max(3650).nullable().optional(),
});

export const assignWorkerSchema = z.object({
  workerId: z.string().uuid("Invalid worker user ID."),
});

export const createSiteSchema = z.object({
  projectId: z.string().uuid("Invalid project ID."),
  name: z.string().trim().min(2, "Site name must be at least 2 characters.").max(120),
  address: z.string().trim().max(250).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  latitude: z.number().min(-90, "Latitude must be >= -90.").max(90, "Latitude must be <= 90."),
  longitude: z
    .number()
    .min(-180, "Longitude must be >= -180.")
    .max(180, "Longitude must be <= 180."),
  radiusMeters: z
    .number()
    .positive("Allowed geofence radius must be greater than 0 meters.")
    .max(50000, "Allowed geofence radius cannot exceed 50,000 meters."),
  timezone: z.string().trim().min(3, "Select a valid IANA timezone.").max(64),
});

export const createMilestoneSchema = z.object({
  projectId: z.string().uuid("Invalid project ID."),
  siteId: z.string().uuid("Invalid site ID."),
  title: z.string().trim().min(2, "Milestone title must be at least 2 characters.").max(160),
  description: z.string().trim().max(2000).optional().nullable(),
  dueAt: z.string().datetime({ offset: true, message: "Provide a valid ISO timestamp with timezone." }),
});

export const reviewDecisionSchema = z
  .object({
    milestoneId: z.string().uuid("Invalid milestone ID."),
    submissionId: z.string().uuid("Invalid submission ID."),
    decision: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(1000).optional().default(""),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Idempotency key must be at least 8 characters.")
      .max(128),
  })
  .superRefine((val, ctx) => {
    if (val.decision === "rejected" && val.reason.trim().length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "A rejection reason (at least 3 characters) is required.",
      });
    }
  });

export const submissionDecisionSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(1000).optional().default(""),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Idempotency key must be at least 8 characters.")
      .max(128),
    milestoneId: z.string().uuid("Invalid milestone ID.").optional(),
  })
  .superRefine((val, ctx) => {
    if (val.decision === "rejected" && val.reason.trim().length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "A rejection reason (at least 3 characters) is required.",
      });
    }
  });

export const reviewQueueFilterSchema = z.object({
  projectId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
  milestoneId: z.string().uuid().optional(),
  reviewStatus: z
    .enum(["all", "pending_review", "approved", "rejected", "superseded"])
    .optional()
    .default("all"),
  verificationStatus: z
    .enum(["all", "pending", "passed", "needs_review", "failed"])
    .optional()
    .default("all"),
  duplicateStatus: z
    .enum(["all", "none", "exact_match", "similar_match"])
    .optional()
    .default("all"),
});

export const evaluatePenaltiesSchema = z.object({
  projectId: z.string().uuid("Invalid project ID."),
  milestoneId: z.string().uuid("Invalid milestone ID.").optional(),
  preserveOverride: z.boolean().optional().default(true),
});

export const overridePenaltySchema = z.object({
  overrideAmount: z
    .number({ message: "Override amount must be a valid number." })
    .min(0, "Override amount cannot be negative.")
    .max(100_000_000, "Override amount exceeds maximum allowed value."),
  overrideReason: z
    .string()
    .trim()
    .min(5, "Provide a clear override reason (at least 5 characters).")
    .max(1000, "Override reason must be 1000 characters or fewer."),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key must be at least 8 characters.")
    .max(128),
});

/**
 * Admin Console schemas.
 * SECURITY: None of these schemas accept `accountRole` or `account_role` from the client.
 * New/invited accounts are ALWAYS created as global `member`.
 */
export const adminCreateUserSchema = z
  .object({
    mode: z.enum(["create", "invite"]),
    fullName: z
      .string()
      .trim()
      .min(1, "Enter the user's full name.")
      .max(100, "Full name is too long."),
    email: z.string().trim().email("Enter a valid email address."),
    password: z.string().optional(),
    confirmPassword: z.string().optional(),
    emailConfirmed: z.boolean().optional().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "create") {
      const pwResult = strongPasswordSchema.safeParse(val.password ?? "");
      if (!pwResult.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["password"],
          message:
            pwResult.error.issues[0]?.message ??
            "Password does not meet security requirements.",
        });
      }
      if (!val.confirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["confirmPassword"],
          message: "Please confirm the password.",
        });
      } else if (val.password !== val.confirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["confirmPassword"],
          message: "Passwords do not match.",
        });
      }
    }
  });

export const adminUserStatusSchema = z.object({
  action: z.enum(["suspend", "activate"]),
  reason: z.string().trim().max(500, "Reason must be 500 characters or fewer.").optional().default(""),
});

export const adminAssignMembershipSchema = z.object({
  projectId: z.string().uuid("Invalid project ID."),
  userId: z.string().uuid("Invalid user ID."),
  role: z.enum(["manager", "worker", "client"]),
});

export const adminRemoveMembershipSchema = z.object({
  projectId: z.string().uuid("Invalid project ID."),
  userId: z.string().uuid("Invalid user ID."),
});
