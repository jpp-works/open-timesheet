"use client";

import type { ComponentProps, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

// New row (DESIGN.md 9.2): enters with a fade and height from 0 to its final value in `base` (180
// ms, ease-out) and leaves the opposite way in 150 ms (ease-in). Inside an AnimatePresence with
// initial={false}, only animates what enters or leaves after the screen opens. With "reduce motion"
// it is instant.

const ENTER = { duration: 0.18, ease: [0.2, 0, 0, 1] as const };
const EXIT = { duration: 0.15, ease: [0.4, 0, 1, 1] as const };

/** Cards and list items: fade + height. */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      style={{ overflow: "hidden" }}
      initial={reduce ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto", transition: ENTER }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0 } }
          : { opacity: 0, height: 0, transition: EXIT }
      }
    >
      {children}
    </motion.div>
  );
}

/** Table rows: fade only (a table row does not animate its height). */
export function RevealRow(props: ComponentProps<typeof motion.tr>) {
  const reduce = useReducedMotion();
  return (
    <motion.tr
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1, transition: ENTER }}
      exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, transition: EXIT }}
      {...props}
    />
  );
}

/** List items (li): fade + height, like the cards. */
export function RevealItem(props: ComponentProps<typeof motion.li>) {
  const reduce = useReducedMotion();
  return (
    <motion.li
      style={{ overflow: "hidden" }}
      initial={reduce ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto", transition: ENTER }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0 } }
          : { opacity: 0, height: 0, transition: EXIT }
      }
      {...props}
    />
  );
}
