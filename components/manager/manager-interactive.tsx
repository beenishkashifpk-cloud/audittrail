"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";

const DESKTOP_CURSOR_QUERY =
  "(min-width: 1024px) and (pointer: fine) and (hover: hover)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function isDesktopFinePointer(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(DESKTOP_CURSOR_QUERY).matches;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/**
 * Pure helper computing bounded magnetic pointer pull in pixels (clamped <= 4px).
 */
export function computeManagerMagneticOffset(params: {
  clientX: number;
  clientY: number;
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">;
  maxDistance: number;
}): { x: number; y: number } {
  const { clientX, clientY, rect, maxDistance } = params;
  const boundedMax = Math.max(0, Math.min(4, maxDistance));
  if (rect.width <= 0 || rect.height <= 0 || boundedMax <= 0) {
    return { x: 0, y: 0 };
  }
  const relX = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
  const relY = (clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
  const clampedX = Math.max(-1, Math.min(1, relX));
  const clampedY = Math.max(-1, Math.min(1, relY));
  return {
    x: Number((clampedX * boundedMax).toFixed(2)),
    y: Number((clampedY * boundedMax).toFixed(2)),
  };
}

export interface ManagerMagneticProps
  extends React.HTMLAttributes<HTMLDivElement> {
  maxDistance?: number;
  disabled?: boolean;
  children: React.ReactNode;
}

/**
 * Subtle desktop fine-pointer magnetic interaction (2–4px max).
 * Automatically disabled on touch, small screens, reduced motion, or disabled state.
 * Never shifts surrounding DOM layout.
 */
export function ManagerMagnetic({
  maxDistance = 3,
  disabled = false,
  className,
  children,
  ...rest
}: ManagerMagneticProps) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const rectRef = React.useRef<DOMRect | null>(null);
  const rafRef = React.useRef<number>(0);

  React.useEffect(() => {
    const clearRect = () => {
      rectRef.current = null;
    };
    window.addEventListener("resize", clearRect, { passive: true });
    window.addEventListener("scroll", clearRect, { passive: true });
    return () => {
      window.removeEventListener("resize", clearRect);
      window.removeEventListener("scroll", clearRect);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const resetPosition = React.useCallback(() => {
    const node = hostRef.current;
    rectRef.current = null;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (!node) return;
    node.setAttribute("data-magnetic-active", "false");
    node.style.setProperty("--mag-x", "0px");
    node.style.setProperty("--mag-y", "0px");
  }, []);

  React.useEffect(() => {
    if (disabled) resetPosition();
  }, [disabled, resetPosition]);

  const handlePointerEnter = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      disabled ||
      event.pointerType !== "mouse" ||
      !isDesktopFinePointer() ||
      prefersReducedMotion()
    ) {
      rectRef.current = null;
      return;
    }
    rectRef.current = hostRef.current?.getBoundingClientRect() ?? null;
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      disabled ||
      event.pointerType !== "mouse" ||
      !isDesktopFinePointer() ||
      prefersReducedMotion()
    ) {
      return;
    }
    const node = hostRef.current;
    if (!node) return;

    const clientX = event.clientX;
    const clientY = event.clientY;
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const rect = rectRef.current ?? node.getBoundingClientRect();
      rectRef.current = rect;
      const { x, y } = computeManagerMagneticOffset({
        clientX,
        clientY,
        rect,
        maxDistance,
      });
      node.setAttribute("data-magnetic-active", "true");
      node.style.setProperty("--mag-x", `${x}px`);
      node.style.setProperty("--mag-y", `${y}px`);
    });
  };

  return (
    <div
      ref={hostRef}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetPosition}
      onBlur={resetPosition}
      className={cn("manager-magnetic inline-flex", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * Manages a temporary verified emerald checkmark after a confirmed async action.
 * Never triggers on validation failure or API error.
 */
export function useTransientSuccess(durationMs = 1700) {
  const [succeeded, setSucceeded] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetSuccess = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSucceeded(false);
  }, []);

  const markSuccess = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    setSucceeded(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setSucceeded(false);
    }, durationMs);
  }, [durationMs]);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { succeeded, markSuccess, resetSuccess };
}

export type ManagerButtonTone =
  | "amber"
  | "navy"
  | "teal"
  | "secondary"
  | "glass"
  | "glass-dark"
  | "danger"
  | "danger-outline";

export type ManagerButtonSize = "xs" | "sm" | "md" | "lg";

const managerToneClasses: Record<ManagerButtonTone, string> = {
  amber: "manager-btn-amber",
  navy: "manager-btn-navy",
  teal: "manager-btn-teal",
  secondary: "manager-btn-secondary",
  glass: "manager-btn-glass backdrop-blur-[8px]",
  "glass-dark": "manager-btn-glass-dark backdrop-blur-[8px]",
  danger: "manager-btn-danger",
  "danger-outline": "manager-btn-danger-outline",
};

const managerSizeClasses: Record<ManagerButtonSize, string> = {
  xs: "min-h-[34px] px-2.5 py-1 text-xs gap-1.5 rounded-lg",
  sm: "min-h-[38px] px-3.5 py-1.5 text-xs gap-1.5 rounded-lg",
  md: "min-h-[40px] px-4 py-2 text-sm gap-2 rounded-lg",
  lg: "min-h-[44px] px-5 py-2.5 text-sm gap-2 rounded-lg",
};

export interface ManagerActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ManagerButtonTone;
  size?: ManagerButtonSize;
  loading?: boolean;
  loadingLabel?: React.ReactNode;
  succeeded?: boolean;
  successLabel?: React.ReactNode;
  beam?: boolean;
  shimmer?: boolean;
  magnetic?: boolean;
  fullWidth?: boolean;
}

/**
 * Manager-scoped tactile button supporting genuine idle -> loading -> success morph,
 * optional priority border beam, hover/focus diagonal shimmer, and desktop magnetic pull.
 */
export const ManagerActionButton = React.forwardRef<
  HTMLButtonElement,
  ManagerActionButtonProps
>(function ManagerActionButton(
  {
    tone = "amber",
    size = "md",
    loading = false,
    loadingLabel,
    succeeded = false,
    successLabel,
    beam = false,
    shimmer = false,
    magnetic = false,
    fullWidth = false,
    disabled,
    type = "button",
    className,
    children,
    ...props
  },
  ref
) {
  const isBusy = Boolean(loading);
  const isSuccess = Boolean(succeeded && !isBusy);
  const isDisabled = Boolean(disabled || isBusy);

  const actionState: "idle" | "loading" | "success" = isBusy
    ? "loading"
    : isSuccess
    ? "success"
    : "idle";

  const buttonNode = (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={isBusy || undefined}
      data-action-state={actionState}
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap cursor-pointer",
        "disabled:cursor-not-allowed disabled:opacity-55",
        managerToneClasses[tone],
        managerSizeClasses[size],
        beam && !isDisabled && !isSuccess && "manager-btn-beam",
        shimmer && !isDisabled && !isSuccess && "manager-btn-shimmer",
        fullWidth && "w-full",
        className
      )}
      {...props}
    >
      {isBusy ? (
        <>
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          {loadingLabel ? <span>{loadingLabel}</span> : children}
        </>
      ) : isSuccess ? (
        <>
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{successLabel ?? children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );

  if (magnetic) {
    return (
      <ManagerMagnetic
        disabled={isDisabled || isSuccess}
        className={fullWidth ? "w-full" : undefined}
      >
        {buttonNode}
      </ManagerMagnetic>
    );
  }

  return buttonNode;
});

export interface ManagerSlidingTabOption<T extends string> {
  value: T;
  label: string;
  count?: number | string;
  badge?: number;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  id?: string;
  controlsId?: string;
}

export interface ManagerSlidingTabsProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: ReadonlyArray<ManagerSlidingTabOption<T>>;
  onChange: (next: T) => void;
  variant?: "compact" | "panel";
  className?: string;
}

/**
 * Accessible roving tablist with GPU-accelerated sliding active pill.
 * Supports wrapped mobile rows without React hydration mismatches.
 */
export function ManagerSlidingTabs<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  variant = "compact",
  className,
}: ManagerSlidingTabsProps<T>) {
  const listRef = React.useRef<HTMLDivElement>(null);
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillRect, setPillRect] = React.useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measure = React.useCallback(() => {
    const activeBtn = tabRefs.current[value];
    if (!activeBtn) {
      setPillRect(null);
      return;
    }
    if (activeBtn.offsetWidth === 0 || activeBtn.offsetHeight === 0) {
      return;
    }
    setPillRect({
      left: activeBtn.offsetLeft,
      top: activeBtn.offsetTop,
      width: activeBtn.offsetWidth,
      height: activeBtn.offsetHeight,
    });
  }, [value]);

  useIsomorphicLayoutEffect(() => {
    measure();
  }, [measure, options]);

  React.useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(list);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure, { passive: true });
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    if (options.length === 0) return;
    let nextIdx = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIdx = (index + 1) % options.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIdx = (index - 1 + options.length) % options.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = options.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const target = options[nextIdx];
    onChange(target.value);
    tabRefs.current[target.value]?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      data-pill-ready={pillRect ? "true" : "false"}
      className={cn(
        "manager-tablist flex flex-wrap items-center gap-1.5",
        variant === "panel" ? "gap-2" : "gap-1.5",
        className
      )}
    >
      {pillRect && (
        <span
          aria-hidden="true"
          className="manager-tab-pill"
          style={{
            width: `${pillRect.width}px`,
            height: `${pillRect.height}px`,
            transform: `translate3d(${pillRect.left}px, ${pillRect.top}px, 0)`,
          }}
        />
      )}

      {options.map((tab, idx) => {
        const Icon = tab.icon;
        const active = value === tab.value;
        return (
          <button
            key={tab.value}
            ref={(el) => {
              tabRefs.current[tab.value] = el;
            }}
            id={tab.id}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls={tab.controlsId}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            onClick={() => onChange(tab.value)}
            className={cn(
              "manager-tab-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer",
              variant === "panel" && "gap-2 px-3.5 py-2 text-sm",
              active
                ? "border-transparent text-white"
                : "border-[#CBD5E1] bg-white/85 text-[#334E68] hover:border-[#94A3B8] hover:bg-[#EDF2F7]/80 hover:text-[#102A43]"
            )}
          >
            {Icon && (
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  active ? "text-[#F4B740]" : "text-[#486581]"
                )}
                aria-hidden={true}
              />
            )}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={cn(
                  "telemetry rounded-full px-1.5 py-0.5 text-xs",
                  active
                    ? "bg-[#F4B740] text-[#102A43]"
                    : "bg-[#F1F5F9] text-[#486581]"
                )}
              >
                {tab.count}
              </span>
            )}
            {Boolean(tab.badge && tab.badge > 0) && (
              <span className="telemetry rounded-full bg-[#F4B740] px-1.5 py-0.5 text-xs font-bold text-[#102A43]">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
