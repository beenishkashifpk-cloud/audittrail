"use client";

import * as React from "react";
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

function subscribeMedia(query: MediaQueryList, cb: () => void): () => void {
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", cb);
    return () => query.removeEventListener("change", cb);
  }
  query.addListener(cb);
  return () => query.removeListener(cb);
}

/**
 * Tracks subtle scroll elevation on `.landing-theme` so the Navy header gains
 * a crisp shadow once the user scrolls, without modifying PublicHeader.
 */
export function useLandingScrollFlag(
  containerRef: React.RefObject<HTMLElement | null>
) {
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let raf = 0;
    const sync = () => {
      raf = 0;
      el.setAttribute("data-scrolled", window.scrollY > 12 ? "true" : "false");
    };

    sync();
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(sync);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [containerRef]);
}

/**
 * Lightweight desktop-only soft radial cursor glow.
 * Reacts dynamically to viewport width, pointer capability, and reduced-motion changes.
 * Never intercepts pointer events or hides the native cursor.
 */
export function LandingCursorGlow() {
  const glowRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const glow = glowRef.current;
    if (!glow) return;

    const desktopMq = window.matchMedia(DESKTOP_CURSOR_QUERY);
    const motionMq = window.matchMedia(REDUCED_MOTION_QUERY);

    let activeCleanup: (() => void) | null = null;

    const stop = () => {
      if (activeCleanup) {
        activeCleanup();
        activeCleanup = null;
      }
      glow.style.opacity = "0";
      glow.style.transform = "";
    };

    const start = () => {
      stop();
      if (!desktopMq.matches || motionMq.matches) return;

      let raf = 0;
      let targetX = -200;
      let targetY = -200;
      let currentX = -200;
      let currentY = -200;
      let visible = false;

      const tick = () => {
        currentX += (targetX - currentX) * 0.16;
        currentY += (targetY - currentY) * 0.16;
        glow.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;

        if (
          Math.abs(targetX - currentX) > 0.3 ||
          Math.abs(targetY - currentY) > 0.3
        ) {
          raf = window.requestAnimationFrame(tick);
        } else {
          raf = 0;
        }
      };

      const onMove = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        targetX = event.clientX;
        targetY = event.clientY;
        if (!visible) {
          visible = true;
          currentX = targetX;
          currentY = targetY;
          glow.style.opacity = "1";
        }
        if (!raf) raf = window.requestAnimationFrame(tick);
      };

      const onLeave = () => {
        visible = false;
        glow.style.opacity = "0";
      };

      window.addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("pointerleave", onLeave);
      window.addEventListener("blur", onLeave);

      activeCleanup = () => {
        window.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerleave", onLeave);
        window.removeEventListener("blur", onLeave);
        if (raf) window.cancelAnimationFrame(raf);
      };
    };

    start();
    const unsubDesktop = subscribeMedia(desktopMq, start);
    const unsubMotion = subscribeMedia(motionMq, start);

    return () => {
      unsubDesktop();
      unsubMotion();
      stop();
    };
  }, []);

  return <div ref={glowRef} className="lt-cursor-glow" aria-hidden="true" />;
}

interface TiltCardProps extends React.HTMLAttributes<HTMLDivElement> {
  maxTilt?: number;
  children: React.ReactNode;
}

/**
 * Subtle CSS-variable-driven 3D tilt + soft pointer sheen for selected desktop cards.
 * Caches DOMRect on pointerenter to avoid layout reads on every pointermove frame.
 */
export function TiltCard({
  maxTilt = 3.5,
  className,
  children,
  ...rest
}: TiltCardProps) {
  const cardRef = React.useRef<HTMLDivElement>(null);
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

  const handlePointerEnter = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      event.pointerType !== "mouse" ||
      !isDesktopFinePointer() ||
      prefersReducedMotion()
    ) {
      rectRef.current = null;
      return;
    }
    rectRef.current = cardRef.current?.getBoundingClientRect() ?? null;
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      event.pointerType !== "mouse" ||
      !isDesktopFinePointer() ||
      prefersReducedMotion()
    ) {
      return;
    }

    const node = cardRef.current;
    if (!node) return;

    const clientX = event.clientX;
    const clientY = event.clientY;

    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const rect = rectRef.current ?? node.getBoundingClientRect();
      rectRef.current = rect;
      if (rect.width === 0 || rect.height === 0) return;

      const relX = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      const relY = Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1);
      const tiltY = (relX - 0.5) * maxTilt * 2;
      const tiltX = (0.5 - relY) * maxTilt * 2;

      node.setAttribute("data-tilting", "true");
      node.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
      node.style.setProperty("--tilt-y", `${tiltY.toFixed(2)}deg`);
      node.style.setProperty("--glow-x", `${(relX * 100).toFixed(1)}%`);
      node.style.setProperty("--glow-y", `${(relY * 100).toFixed(1)}%`);
      node.style.setProperty("--glow-opacity", "1");
    });
  };

  const handlePointerLeave = () => {
    const node = cardRef.current;
    rectRef.current = null;
    if (!node) return;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    node.setAttribute("data-tilting", "false");
    node.style.setProperty("--tilt-x", "0deg");
    node.style.setProperty("--tilt-y", "0deg");
    node.style.setProperty("--glow-opacity", "0");
  };

  return (
    <div
      ref={cardRef}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("lt-tilt-card", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/* ============================================================
 * Shared fail-open IntersectionObserver for all RevealOnScroll nodes.
 * Guarantees fast scrolling, End-key jumps, and anchor links NEVER
 * leave any element stuck at opacity: 0.
 * ============================================================ */
const pendingRevealNodes = new Set<HTMLElement>();
let sharedObserver: IntersectionObserver | null = null;
let fallbackListenersBound = false;
let sweepRaf = 0;

function markRevealed(node: HTMLElement) {
  node.setAttribute("data-revealed", "true");
  pendingRevealNodes.delete(node);
  sharedObserver?.unobserve(node);
  if (pendingRevealNodes.size === 0) {
    teardownRevealRuntime();
  }
}

function sweepVisibleOrPassedNodes() {
  sweepRaf = 0;
  const vh = window.innerHeight || document.documentElement.clientHeight || 800;
  for (const node of Array.from(pendingRevealNodes)) {
    const rect = node.getBoundingClientRect();
    // Reveal anything currently inside OR already scrolled past above the viewport.
    if (rect.top <= vh * 0.98) {
      markRevealed(node);
    }
  }
}

function scheduleRevealSweep() {
  if (sweepRaf || pendingRevealNodes.size === 0) return;
  sweepRaf = window.requestAnimationFrame(sweepVisibleOrPassedNodes);
}

function ensureRevealRuntime() {
  if (!sharedObserver && typeof IntersectionObserver !== "undefined") {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        const vh =
          window.innerHeight || document.documentElement.clientHeight || 800;
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= vh) {
            markRevealed(entry.target as HTMLElement);
          }
        }
      },
      { threshold: 0.01, rootMargin: "0px 0px 48px 0px" }
    );
  }

  if (!fallbackListenersBound && typeof window !== "undefined") {
    fallbackListenersBound = true;
    window.addEventListener("scroll", scheduleRevealSweep, { passive: true });
    window.addEventListener("resize", scheduleRevealSweep, { passive: true });
    window.addEventListener("hashchange", scheduleRevealSweep);
  }
}

function teardownRevealRuntime() {
  if (sharedObserver) {
    sharedObserver.disconnect();
    sharedObserver = null;
  }
  if (fallbackListenersBound && typeof window !== "undefined") {
    window.removeEventListener("scroll", scheduleRevealSweep);
    window.removeEventListener("resize", scheduleRevealSweep);
    window.removeEventListener("hashchange", scheduleRevealSweep);
    fallbackListenersBound = false;
  }
  if (sweepRaf && typeof window !== "undefined") {
    window.cancelAnimationFrame(sweepRaf);
    sweepRaf = 0;
  }
}

interface RevealOnScrollProps extends React.HTMLAttributes<HTMLDivElement> {
  delayMs?: number;
  children: React.ReactNode;
}

/**
 * One-shot shared-observer scroll reveal for below-the-fold sections.
 * Never used on the above-the-fold hero or Final CTA band so critical copy stays visible.
 */
export function RevealOnScroll({
  delayMs = 0,
  className,
  style,
  children,
  ...rest
}: RevealOnScrollProps) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (
      prefersReducedMotion() ||
      typeof IntersectionObserver === "undefined"
    ) {
      node.setAttribute("data-revealed", "true");
      return;
    }

    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const rect = node.getBoundingClientRect();
    // Already inside or scrolled past above viewport on mount — show immediately.
    if (rect.top <= vh * 0.98) {
      node.setAttribute("data-revealed", "true");
      return;
    }

    ensureRevealRuntime();
    pendingRevealNodes.add(node);
    sharedObserver?.observe(node);

    return () => {
      pendingRevealNodes.delete(node);
      sharedObserver?.unobserve(node);
      if (pendingRevealNodes.size === 0) {
        teardownRevealRuntime();
      }
    };
  }, []);

  return (
    <div
      ref={ref}
      data-revealed="false"
      style={
        {
          ...style,
          "--reveal-delay": `${delayMs}ms`,
        } as React.CSSProperties
      }
      className={cn("lt-reveal", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * Pure helper computing bounded magnetic pointer pull in pixels.
 * Exported so interaction bounds can be verified deterministically in tests.
 */
export function computeMagneticOffset(params: {
  clientX: number;
  clientY: number;
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">;
  maxDistance: number;
}): { x: number; y: number } {
  const { clientX, clientY, rect, maxDistance } = params;
  if (rect.width <= 0 || rect.height <= 0 || maxDistance <= 0) {
    return { x: 0, y: 0 };
  }
  const relX = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
  const relY = (clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
  const clampedX = Math.max(-1, Math.min(1, relX));
  const clampedY = Math.max(-1, Math.min(1, relY));
  return {
    x: Number((clampedX * maxDistance).toFixed(2)),
    y: Number((clampedY * maxDistance).toFixed(2)),
  };
}

interface MagneticControlProps extends React.HTMLAttributes<HTMLDivElement> {
  maxDistance?: number;
  children?: React.ReactNode;
}

/**
 * Desktop-only subtle magnetic cursor pull for hero CTAs.
 * Translates only the visual wrapper via CSS variables so surrounding layout never shifts.
 */
export function MagneticControl({
  maxDistance = 5,
  className,
  children,
  ...rest
}: MagneticControlProps) {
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

  const handlePointerEnter = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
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
      const { x, y } = computeMagneticOffset({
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
      className={cn("lt-magnetic inline-flex", className)}
      {...rest}
    >
      {children}
    </div>
  );
}
