"use client";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/**
 * Fades content up as it scrolls into view. Pure CSS (scroll-driven animation), so the
 * content is always visible without JavaScript or in browsers without support.
 */
export function Reveal({ children, className = "" }: { children: ReactNode; delay?: number; className?: string; y?: number }) {
  return <div className={`reveal ${className}`}>{children}</div>;
}

/** Gentle hover lift + tilt for cards. */
export function Tilt({ children, className, rotate = 0 }: { children: ReactNode; className?: string; rotate?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      style={{ rotate }}
      whileHover={reduce ? undefined : { rotate: 0, y: -8, scale: 1.02 }}
      transition={{ type: "spring", stiffness: 260, damping: 20 }}
    >
      {children}
    </motion.div>
  );
}
