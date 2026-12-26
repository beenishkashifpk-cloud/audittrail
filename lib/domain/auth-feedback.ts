export type AuthMode = "login" | "signup" | "reset";

export type AuthErrorContext = "login" | "signup" | "reset" | "resend";

export type AuthErrorKind =
  | "email_not_confirmed"
  | "invalid_credentials"
  | "rate_limited"
  | "weak_password"
  | "user_already_exists"
  | "signup_disabled"
  | "network"
  | "generic";

export interface MappedAuthFeedback {
  kind: AuthErrorKind;
  title: string;
  message: string;
  showResendVerification: boolean;
}

export interface CallbackErrorFeedback {
  suggestedMode: AuthMode;
  title: string;
  message: string;
  showResendVerification: boolean;
}

export function mapAuthError(
  error: { message?: string; code?: string; status?: number } | null | undefined,
  context: AuthErrorContext
): MappedAuthFeedback {
  const code = typeof error?.code === "string" ? error.code.toLowerCase() : "";
  const status = typeof error?.status === "number" ? error.status : undefined;
  const msg = typeof error?.message === "string" ? error.message.toLowerCase() : "";

  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
    return {
      kind: "email_not_confirmed",
      title: "Email Verification Required",
      message:
        "Your email address is not verified yet. Open the verification link sent to your inbox, or request a new link below before signing in.",
      showResendVerification: true,
    };
  }

  if (
    status === 429 ||
    code.includes("rate_limit") ||
    code.includes("over_email_send_rate_limit") ||
    msg.includes("rate limit") ||
    msg.includes("only request this after") ||
    msg.includes("too many requests")
  ) {
    return {
      kind: "rate_limited",
      title: "Please Wait Before Retrying",
      message:
        "Too many authentication or email requests were sent recently. Wait a minute before trying again. If verification emails are not arriving, custom SMTP may still need to be configured for this environment.",
      showResendVerification: false,
    };
  }

  if (
    context === "login" &&
    (code === "invalid_credentials" ||
      msg.includes("invalid login credentials") ||
      msg.includes("invalid credentials"))
  ) {
    return {
      kind: "invalid_credentials",
      title: "Unable to Sign In",
      message:
        "The email address or password does not match an active account. Check your details or use Forgot password.",
      showResendVerification: false,
    };
  }

  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    msg.includes("already registered") ||
    msg.includes("already exists")
  ) {
    return {
      kind: "user_already_exists",
      title: "Account Already Registered",
      message:
        "An account with this email already exists. Sign in instead, or reset your password if you need access.",
      showResendVerification: false,
    };
  }

  if (
    code === "weak_password" ||
    msg.includes("password should be") ||
    msg.includes("weak password")
  ) {
    return {
      kind: "weak_password",
      title: "Choose a Stronger Password",
      message: "Use at least 8 characters with a mix of letters and numbers.",
      showResendVerification: false,
    };
  }

  if (code === "signup_disabled" || msg.includes("signups not allowed")) {
    return {
      kind: "signup_disabled",
      title: "Registration Unavailable",
      message:
        "New account registration is currently paused for this workspace. Contact your project Manager for access.",
      showResendVerification: false,
    };
  }

  if (
    code === "network_error" ||
    msg.includes("failed to fetch") ||
    msg.includes("networkerror")
  ) {
    return {
      kind: "network",
      title: "Connection Issue",
      message:
        "Unable to reach the authentication service. Check your connection and try again.",
      showResendVerification: false,
    };
  }

  const genericMessages: Record<AuthErrorContext, string> = {
    login: "Unable to sign in right now. Please try again.",
    signup: "Unable to create your account right now. Please try again.",
    reset: "Unable to process your reset request right now. Please try again.",
    resend:
      "Unable to send a new verification link right now. Please wait a moment and try again.",
  };

  return {
    kind: "generic",
    title:
      context === "login"
        ? "Unable to Sign In"
        : context === "signup"
        ? "Unable to Create Account"
        : context === "reset"
        ? "Unable to Reset Password"
        : "Verification Request Failed",
    message: genericMessages[context],
    showResendVerification: false,
  };
}

export function mapCallbackError(
  errorParam: string | null
): CallbackErrorFeedback | null {
  if (!errorParam) return null;

  switch (errorParam) {
    case "recovery_link_expired":
    case "recovery_link_invalid":
      return {
        suggestedMode: "reset",
        title: "Reset Link Expired or Invalid",
        message:
          "This password reset link has expired or was already used. Enter your email below to request a new link.",
        showResendVerification: false,
      };
    case "confirmation_link_expired":
    case "confirmation_link_invalid":
      return {
        suggestedMode: "login",
        title: "Verification Link Expired or Invalid",
        message:
          "This email verification link has expired or was already used. Enter your email below to request a new verification link.",
        showResendVerification: true,
      };
    case "auth_callback_failed":
      return {
        suggestedMode: "login",
        title: "Verification Link Could Not Be Completed",
        message:
          "The sign-in or verification link is invalid, expired, or was opened in a different browser. Request a fresh link or try signing in again.",
        showResendVerification: true,
      };
    default:
      return null;
  }
}

export function buildSignUpConfirmationFeedback(email: string): {
  title: string;
  message: string;
  detail: string;
} {
  return {
    title: "Verify Your Email to Activate Sign-In",
    message: `Your registration request for ${email} was received. Email verification is required before you can sign in.`,
    detail:
      "If this email is new and email delivery is configured for this environment, a verification link will arrive shortly. Check your inbox and spam folder, then open the link to continue. New accounts stay private until a Project Manager or workspace administrator assigns your email to a project.",
  };
}
