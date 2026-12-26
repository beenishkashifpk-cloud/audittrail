export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_EXAMPLE_PLACEHOLDER = "AuditTrail@26";

export type PasswordRuleId =
  | "minLength"
  | "hasLetter"
  | "hasNumber"
  | "hasSpecial";

export interface PasswordRuleResult {
  id: PasswordRuleId;
  label: string;
  passed: boolean;
}

export interface PasswordPolicyEvaluation {
  valid: boolean;
  rules: PasswordRuleResult[];
  firstFailureMessage: string | null;
}

export function evaluatePasswordPolicy(
  password: string
): PasswordPolicyEvaluation {
  const minLengthPassed =
    password.length >= PASSWORD_MIN_LENGTH &&
    password.trim().length >= PASSWORD_MIN_LENGTH;
  const maxLengthPassed = password.length <= PASSWORD_MAX_LENGTH;
  const hasLetterPassed = /[A-Za-z]/.test(password);
  const hasNumberPassed = /\d/.test(password);
  const hasSpecialPassed = /[^A-Za-z0-9\s]/.test(password);

  const rules: PasswordRuleResult[] = [
    {
      id: "minLength",
      label: "At least 8 characters",
      passed: minLengthPassed,
    },
    {
      id: "hasLetter",
      label: "At least one letter",
      passed: hasLetterPassed,
    },
    {
      id: "hasNumber",
      label: "At least one number",
      passed: hasNumberPassed,
    },
    {
      id: "hasSpecial",
      label: "At least one special character",
      passed: hasSpecialPassed,
    },
  ];

  let firstFailureMessage: string | null = null;
  if (!minLengthPassed) {
    firstFailureMessage =
      password.length >= PASSWORD_MIN_LENGTH
        ? "Password cannot consist only of whitespace."
        : "Password must be at least 8 characters.";
  } else if (!maxLengthPassed) {
    firstFailureMessage = "Password must be 128 characters or fewer.";
  } else if (!hasLetterPassed) {
    firstFailureMessage = "Password must include at least one letter.";
  } else if (!hasNumberPassed) {
    firstFailureMessage = "Password must include at least one number.";
  } else if (!hasSpecialPassed) {
    firstFailureMessage =
      "Password must include at least one special character.";
  }

  return {
    valid: firstFailureMessage === null,
    rules,
    firstFailureMessage,
  };
}
