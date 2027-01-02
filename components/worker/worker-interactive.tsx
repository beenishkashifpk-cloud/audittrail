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
 * Computes bounded desktop pointer offset in pixels (strictly clamped <= 4px).
 * Returns { x: 0, y: 0 } when element dimensions or maxDistance are non-positive.
 */
export function computeWorkerMagneticOffset(params: {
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

export interface WorkerMagneticProps
  extends React.HTMLAttributes<HTMLDivElement> {
  maxDistance?: number;
  disabled?: boolean;
  children: React.ReactNode;
}

/**
 * Subtle desktop-only magnetic hover wrapper (3px default, clamped <= 4px).
 * Disabled automatically on touch devices, narrow viewports, reduced motion,
 * and disabled states. Never used around live camera capture controls.
 */
export function WorkerMagnetic({
  maxDistance = 3,
  disabled = false,
  className,
  children,
  ...rest
}: WorkerMagneticProps) {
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
      const { x, y } = computeWorkerMagneticOffset({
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
      className={cn("worker-magnetic inline-flex", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * Tracks a temporary emerald checkmark state after a confirmed API/server response.
 * Never triggered optimistically or on failed/blocked calls.
 */
export function useWorkerActionSuccess(durationMs = 1800) {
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

export type WorkerButtonTone =
  | "amber"
  | "navy"
  | "teal"
  | "teal-soft"
  | "glass"
  | "glass-dark";

export type WorkerButtonSize = "sm" | "md" | "lg" | "field";

const workerToneClasses: Record<WorkerButtonTone, string> = {
  amber: "worker-btn-amber",
  navy: "worker-btn-navy",
  teal: "worker-btn-teal",
  "teal-soft": "worker-btn-teal-soft",
  glass: "worker-btn-glass backdrop-blur-[8px]",
  "glass-dark": "worker-btn-glass-dark backdrop-blur-[8px]",
};

const workerSizeClasses: Record<WorkerButtonSize, string> = {
  sm: "min-h-[44px] px-3.5 py-2 text-xs gap-1.5 rounded-xl",
  md: "min-h-[44px] px-4 py-2 text-sm gap-2 rounded-xl",
  lg: "min-h-[44px] px-5 py-2.5 text-sm gap-2 rounded-xl",
  field: "min-h-[48px] px-5 py-3 text-base gap-2 rounded-xl",
};

export interface WorkerActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: WorkerButtonTone;
  size?: WorkerButtonSize;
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
 * Worker-scoped outdoor-readable tactile button supporting `idle -> loading -> success`
 * morph on confirmed success, controlled rotating beam, shimmer, and 44px+ targets.
 */
export const WorkerActionButton = React.forwardRef<
  HTMLButtonElement,
  WorkerActionButtonProps
>(function WorkerActionButton(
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
        workerToneClasses[tone],
        workerSizeClasses[size],
        beam && !isDisabled && !isSuccess && "worker-btn-beam",
        shimmer && !isDisabled && !isSuccess && "worker-btn-shimmer",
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
      <WorkerMagnetic
        disabled={isDisabled || isSuccess}
        className={fullWidth ? "w-full" : undefined}
      >
        {buttonNode}
      </WorkerMagnetic>
    );
  }

  return buttonNode;
});

export interface WorkerSlidingTabOption<T extends string> {
  value: T;
  label: string;
  countNode?: React.ReactNode;
  badgeTone?: "navy" | "amber" | "danger" | "teal";
  positiveCount?: boolean;
  id?: string;
  controlsId?: string;
}

export interface WorkerSlidingTabsProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: ReadonlyArray<WorkerSlidingTabOption<T>>;
  onChange: (next: T) => void;
  className?: string;
}

/**
 * Mobile-first horizontally scrollable Worker tablist with GPU-sliding navy active
 * pill and accessible roving keyboard support (ArrowLeft/Right/Home/End).
 */
export function WorkerSlidingTabs<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  className,
}: WorkerSlidingTabsProps<T>) {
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
    const btn = tabRefs.current[target.value];
    btn?.focus();
    btn?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      data-pill-ready={pillRect ? "true" : "false"}
      className={cn(
        "worker-tablist flex items-center gap-2 overflow-x-auto pb-1",
        className
      )}
    >
      {pillRect && (
        <span
          aria-hidden="true"
          className="worker-tab-pill"
          style={{
            width: `${pillRect.width}px`,
            height: `${pillRect.height}px`,
            transform: `translate3d(${pillRect.left}px, ${pillRect.top}px, 0)`,
          }}
        />
      )}

      {options.map((tab, idx) => {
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
              "worker-tab-btn inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold whitespace-nowrap cursor-pointer",
              active
                ? "border-transparent text-white"
                : "border-[#D9E2EC] bg-white text-[#102A43] hover:border-[#102A43]"
            )}
          >
            <span>{tab.label}</span>
            {tab.countNode !== undefined && (
              <span
                className={cn(
                  "telemetry rounded-full px-2 py-0.5 text-xs font-bold",
                  active
                    ? "bg-[#F4B740] text-[#102A43]"
                    : tab.badgeTone === "danger" && tab.positiveCount
                    ? "bg-[#FEECEB] text-[#8A1B12]"
                    : tab.badgeTone === "teal" && tab.positiveCount
                    ? "bg-[#E6F4F2] text-[#0B5F59]"
                    : "bg-[#EDF2F7] text-[#334E68]"
                )}
              >
                {tab.countNode}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
