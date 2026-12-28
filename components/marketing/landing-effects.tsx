"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isFinePointerDesktop(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(pointer: fine) and (hover: hover)").matches;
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
      const scrolled = window.scrollY > 12;
      el.setAttribute("data-scrolled", scrolled ? "true" : "false");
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
 * Never intercepts pointer events, never hides the native cursor,
 * and disables itself automatically on touch devices or reduced motion.
 */
export function LandingCursorGlow() {
  const glowRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const glow = glowRef.current;
    if (!glow || !isFinePointerDesktop() || prefersReducedMotion()) return;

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

      if (Math.abs(targetX - currentX) > 0.3 || Math.abs(targetY - currentY) > 0.3) {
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

    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      if (raf) window.cancelAnimationFrame(raf);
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
 * Disabled automatically on touch devices, non-mouse pointers, and reduced motion.
 */
export function TiltCard({
  maxTilt = 3.5,
  className,
  children,
  ...rest
}: TiltCardProps) {
  const cardRef = React.useRef<HTMLDivElement>(null);
  const rafRef = React.useRef<number>(0);

  React.useEffect(() => {
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      event.pointerType !== "mouse" ||
      !isFinePointerDesktop() ||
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
      const rect = node.getBoundingClientRect();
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
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("lt-tilt-card", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

interface RevealOnScrollProps extends React.HTMLAttributes<HTMLDivElement> {
  delayMs?: number;
  children: React.ReactNode;
}

/**
 * One-shot IntersectionObserver scroll reveal for below-the-fold sections.
 * Never used on the above-the-fold hero so LCP remains instant.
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

    const reveal = () => node.setAttribute("data-revealed", "true");

    if (
      prefersReducedMotion() ||
      typeof IntersectionObserver === "undefined"
    ) {
      reveal();
      return;
    }

    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96 && rect.bottom > 0) {
      reveal();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            reveal();
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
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
