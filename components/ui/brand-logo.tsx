import { cn } from "@/lib/utils/cn";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
  className?: string;
}

export function BrandLogo({
  size = "md",
  showSubtitle = false,
  className,
}: BrandLogoProps) {
  const iconSizes = {
    sm: "h-7 w-7",
    md: "h-8 w-8",
    lg: "h-10 w-10",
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
          "relative inline-flex items-center justify-center rounded-lg bg-brand text-white shadow-xs",
          iconSizes[size]
        )}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="h-5 w-5"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M12 2.75L4.5 6.25V11.9C4.5 16.55 7.66 20.52 12 21.75C16.34 20.52 19.5 16.55 19.5 11.9V6.25L12 2.75Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="11.25" r="2.25" fill="#F59E0B" />
          <path
            d="M9.25 15.75L11.2 17.5L15.25 13.4"
            stroke="#F59E0B"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span className={cn("font-semibold tracking-tight text-ink", textSizes[size])}>
          Audit<span className="text-accent">Trail</span>
        </span>
        {showSubtitle && (
          <span className="mt-0.5 text-[11px] font-medium tracking-wide text-ink-muted uppercase">
            Field Verification
          </span>
        )}
      </span>
    </span>
  );
}
