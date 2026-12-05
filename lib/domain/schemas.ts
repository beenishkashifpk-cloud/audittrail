import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export const signUpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(100, "Full name is too long."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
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
