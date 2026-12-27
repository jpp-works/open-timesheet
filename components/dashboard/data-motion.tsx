"use client";

import { useLayoutEffect, useRef } from "react";
import { animate, motion, useReducedMotion } from "motion/react";
import { useLocale } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import type { TrafficLight } from "@/lib/calc";
import { intlLocale } from "@/lib/format/locale";
import { cn } from "@/lib/utils";
import { LIGHT_DOT } from "./light";

// Live dashboard data (DESIGN.md 9.5; Phase 7 decisions). With "reduce motion" everything is
// instant (9.6). Durations come from the tokens: `data` 600 ms, `base` 180 ms.

export const DATA_SECONDS = 0.6;
export const BASE_SECONDS = 0.18;
export const EASE_OUT = [0.2, 0, 0, 1] as const;

const COUNTED_KEY = "timesheet:kpi-counted";
const LIGHTS_KEY = "timesheet:lights";

function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // No storage (private browsing): the numbers count up again; no harm done.
  }
}

/** The first number in the text ("168 400 €", "−32 h", "36 dias"), without the separators. */
const NUMBER = /[−-]?\d[\d\s  .,]*\d|[−-]?\d/;

/**
 * KPI: the number counts from 0 to its value only the first time a dashboard opens in the browser
 * session; after that, when the view changes, the new value comes in with a cross-fade.
 */
export function CountUp({ text }: { text: string }) {
  const locale = useLocale() as AppLocale;
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);

  // Before painting, and directly on the element (no state): the initial "0" or the cross-fade
  // appear at once, without flicker. Each new value mounts a new CountUp (key on the text).
  useLayoutEffect(() => {
    const el = ref.current;
    const match = text.match(NUMBER);
    if (!el || reduce || !match) return;
    if (readSession(COUNTED_KEY) !== null) {
      const fade = animate(el, { opacity: [0, 1] }, { duration: BASE_SECONDS, ease: EASE_OUT });
      return () => fade.stop();
    }
    // Marks it now, so that the other KPIs on the same screen also count and the next ones do not.
    queueMicrotask(() => writeSession(COUNTED_KEY, "1"));
    const target = Number(match[0].replace(/[^\d−-]/g, "").replace("−", "-"));
    const format = new Intl.NumberFormat(intlLocale[locale], { useGrouping: "always" });
    const count = animate(0, target, {
      duration: DATA_SECONDS,
      ease: EASE_OUT,
      onUpdate: (v) => {
        el.textContent = text.replace(match[0], format.format(Math.round(v)).replace("-", "−"));
      },
      onComplete: () => {
        el.textContent = text;
      },
    });
    return () => {
      count.stop();
      el.textContent = text;
    };
  }, [text, reduce, locale]);

  return <span ref={ref}>{text}</span>;
}

/** Usage bar: grows from 0 to its value, 40 ms apart between rows (up to 8 rows). */
export function GrowBar({
  pct,
  index,
  className,
}: {
  pct: number;
  index: number;
  className: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { width: 0 }}
      animate={{ width: `${pct}%` }}
      transition={{ duration: DATA_SECONDS, ease: EASE_OUT, delay: Math.min(index, 8) * 0.04 }}
    />
  );
}

/**
 * Traffic-light dot: if a project's colour changed since this browser last saw it in this session,
 * the colour goes from old to new in 300 ms and the dot pulses once (a ring that grows and vanishes
 * in 1 s).
 */
export function LightDot({ id, light }: { id?: string; light: TrafficLight }) {
  const reduce = useReducedMotion();
  const dot = useRef<HTMLSpanElement>(null);
  const ring = useRef<HTMLSpanElement>(null);

  // Directly on the elements, before painting: the old colour appears and turns into the new one.
  useLayoutEffect(() => {
    if (!id || !dot.current || !ring.current) return;
    let seen: Partial<Record<string, TrafficLight>> = {};
    try {
      seen = JSON.parse(readSession(LIGHTS_KEY) ?? "{}");
    } catch {
      seen = {};
    }
    const before = seen[id];
    writeSession(LIGHTS_KEY, JSON.stringify({ ...seen, [id]: light }));
    if (!before || before === light || reduce) return;
    const el = dot.current;
    el.style.backgroundColor = LIGHT_COLOR[before];
    const frame = requestAnimationFrame(() => {
      el.style.backgroundColor = "";
    });
    const pulse = animate(
      ring.current,
      { scale: [1, 3], opacity: [0.6, 0] },
      { duration: 1, ease: EASE_OUT },
    );
    return () => {
      cancelAnimationFrame(frame);
      pulse.stop();
    };
  }, [id, light, reduce]);

  return (
    <span aria-hidden className="relative inline-flex size-2">
      <span
        ref={ring}
        data-testid="light-pulse"
        className={cn("absolute inset-0 rounded-full opacity-0", LIGHT_DOT[light])}
      />
      <span
        ref={dot}
        className={cn(
          "relative size-2 rounded-full transition-colors duration-300",
          LIGHT_DOT[light],
        )}
      />
    </span>
  );
}

/** The colour of each state as a CSS variable (for the change from old to new colour). */
const LIGHT_COLOR: Record<TrafficLight, string> = {
  green: "var(--success)",
  amber: "var(--warning)",
  red: "var(--destructive)",
};
