import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  tone?: "light" | "dark";
  showSubtitle?: boolean;
  className?: string;
}

export function BrandLogo({
  size = "md",
  tone = "light",
  showSubtitle = false,
  className,
}: BrandLogoProps) {
  const iconSizes = {
    sm: "h-7 w-7",
    md: "h-8 w-8",
    lg: "h-10 w-10",
  };

  const glyphSizes = {
    sm: "h-4 w-4",
    md: "h-[18px] w-[18px]",
    lg: "h-5 w-5",
  };

  const textSizes = {
    sm: "text-base",
    md: "text-lg",
    lg: "text-xl",
  };

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-lg bg-accent text-white shadow-xs",
          iconSizes[size]
        )}
        aria-hidden="true"
      >
        <ShieldCheck className={glyphSizes[size]} />
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            "font-headline font-semibold tracking-tight",
            tone === "dark" ? "text-on-navy" : "text-ink",
            textSizes[size]
          )}
        >
          AuditTrail
        </span>
        {showSubtitle && (
          <span
            className={cn(
              "mt-0.5 text-[10px] font-semibold tracking-wider uppercase",
              tone === "dark" ? "text-on-navy-surface/80" : "text-ink-muted"
            )}
          >
            Evidence Verification
          </span>
        )}
      </span>
    </span>
  );
}
