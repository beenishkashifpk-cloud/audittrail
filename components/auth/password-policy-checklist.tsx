"use client";

import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { evaluatePasswordPolicy } from "@/lib/domain/password-policy";
import { cn } from "@/lib/utils/cn";

export interface PasswordPolicyChecklistProps {
  id?: string;
  password: string;
  showErrors?: boolean;
  className?: string;
}

export function PasswordPolicyChecklist({
  id,
  password,
  showErrors = false,
  className,
}: PasswordPolicyChecklistProps) {
  const { rules } = evaluatePasswordPolicy(password);

  return (
    <ul
      id={id}
      aria-label="Password requirements"
      className={cn(
        "grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2",
        className
      )}
    >
      {rules.map((rule) => {
        const status = rule.passed
          ? "met"
          : showErrors
          ? "unmet"
          : "pending";
        return (
          <li
            key={rule.id}
            data-rule-id={rule.id}
            data-rule-status={status}
            className={cn(
              "inline-flex items-center gap-1.5 text-xs leading-tight",
              status === "met"
                ? "text-ink"
                : status === "unmet"
                ? "text-danger"
                : "text-ink-secondary"
            )}
          >
            {status === "met" ? (
              <CheckCircle2
                className="h-3.5 w-3.5 shrink-0 text-verified"
                aria-hidden="true"
              />
            ) : status === "unmet" ? (
              <XCircle
                className="h-3.5 w-3.5 shrink-0 text-danger"
                aria-hidden="true"
              />
            ) : (
              <Circle
                className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                aria-hidden="true"
              />
            )}
            <span>{rule.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
