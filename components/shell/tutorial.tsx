"use client";

import { useCallback, useEffect, useRef } from "react";
import { driver, type Driver } from "driver.js";
import "driver.js/dist/driver.css";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { AppPathname } from "@/i18n/routing";
import { markTutorialSeenAction } from "@/server/actions/profile";
import { tourSteps, type TourRole } from "./tutorial-steps";

// Guided tutorial (SPECIFICATION.md, "Guided tutorial"; Phase 9 decisions): a single tour per role
// that changes screen by itself and carries on where it was. Shows once per person (on first
// access) and can be seen again through "Ver tutorial". Steps whose element is not on the screen
// are skipped. Driver.js highlights one element at a time.

const START_EVENT = "timesheet:tutorial";
const GOTO_EVENT = "timesheet:tutorial-goto";
/** Current step, to carry on after changing screen. */
const STEP_KEY = "timesheet:tutorial-step";

/** "Ver tutorial" in the avatar menu. */
export function startTutorial() {
  window.dispatchEvent(new Event(START_EVENT));
}

function readStep(): number | null {
  try {
    const value = sessionStorage.getItem(STEP_KEY);
    return value === null ? null : Number(value);
  } catch {
    return null;
  }
}

function writeStep(index: number | null) {
  try {
    if (index === null) sessionStorage.removeItem(STEP_KEY);
    else sessionStorage.setItem(STEP_KEY, String(index));
  } catch {
    // No storage: the tutorial does not carry on to another screen, but it does not fail.
  }
}

// Not offsetParent: it is null in the phone's tabs, which are fixed to the bottom of the screen.
const visible = (selector: string) =>
  [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length > 0);

/**
 * Waits for the element to appear: up to 1.5 s with the screen ready and, while there are skeletons
 * (the screen is still loading), up to 10 s.
 */
async function findElement(selector: string): Promise<Element | null> {
  const start = performance.now();
  for (;;) {
    const found = visible(selector);
    if (found) return found;
    const waited = performance.now() - start;
    const loading = visible('[data-slot="skeleton"]') !== undefined;
    if (waited >= (loading ? 10_000 : 1500)) return null;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export function Tutorial({ role, autoStart }: { role: TourRole; autoStart: boolean }) {
  const t = useTranslations("Tutorial");
  const pathname = usePathname();
  const router = useRouter();
  const steps = tourSteps(role);
  const active = useRef<Driver | null>(null);
  const started = useRef(false);

  /** Swaps the visible step; the previous one leaves without counting as "Saltar" (skip). */
  const replace = useCallback((next: Driver | null) => {
    const previous = active.current;
    active.current = next;
    previous?.destroy();
  }, []);

  const finish = useCallback(() => {
    writeStep(null);
    replace(null);
    void markTutorialSeenAction().catch(() => {});
  }, [replace]);

  /**
   * Shows step `index`; with no element on the screen (nor the step's fallback), skips in the
   * current direction.
   */
  const show = useCallback(
    async (index: number, direction: 1 | -1) => {
      let target = Math.max(0, index);
      let element: Element | null = null;
      while (!element) {
        if (target >= steps.length) return finish();
        const step = steps[target]!;
        writeStep(target);
        if (step.path !== pathname) {
          // Changes screen; the effect below carries on when the new screen opens.
          replace(null);
          router.push(step.path as AppPathname);
          return;
        }
        element =
          (await findElement(step.selector)) ??
          (step.fallback ? document.querySelector(step.fallback) : null);
        if (readStep() !== target) return; // meanwhile it was skipped or moved to another step
        if (!element) target = Math.max(0, target + direction);
        if (!element && target === 0 && direction === -1) direction = 1;
      }
      const at = target;
      const step = steps[at]!;
      const go = (next: number, dir: 1 | -1) =>
        window.dispatchEvent(new CustomEvent(GOTO_EVENT, { detail: { index: next, dir } }));

      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const overlay = getComputedStyle(document.documentElement).getPropertyValue("--overlay");
      const tour = driver({
        animate: !reduce,
        smoothScroll: !reduce,
        overlayColor: overlay.trim() || "rgb(15 20 32 / 0.4)",
        overlayOpacity: 1,
        stagePadding: 6,
        stageRadius: 12,
        popoverClass: "timesheet-tour",
        allowClose: true,
        showProgress: true,
        showButtons: ["previous", "next"],
        // Each balloon is a single-step Driver.js: the "next" button is the "done" one.
        nextBtnText: at === steps.length - 1 ? t("done") : t("next"),
        doneBtnText: at === steps.length - 1 ? t("done") : t("next"),
        prevBtnText: t("previous"),
        onPopoverRender: (popover) => {
          popover.progress.innerText = t("progress", { current: at + 1, total: steps.length });
          // In a single-step Driver.js "previous" comes disabled: only the first step really is.
          popover.previousButton.disabled = at === 0;
          popover.previousButton.classList.toggle("driver-popover-btn-disabled", at === 0);
          const skip = document.createElement("button");
          skip.type = "button";
          skip.className = "timesheet-tour-skip";
          skip.innerText = t("skip");
          skip.addEventListener("click", finish);
          popover.footer.prepend(skip);
        },
        onNextClick: () => go(at + 1, 1),
        onPrevClick: () => go(at - 1, -1),
        // Esc or a click outside closes it, like "Saltar".
        onDestroyStarted: () => {
          if (active.current === tour) finish();
          else tour.destroy();
        },
        steps: [
          {
            element,
            popover: {
              title: t(`steps.${step.key}.title`),
              description: t(`steps.${step.key}.description`),
              side: step.side,
            },
          },
        ],
      });
      replace(tour);
      tour.drive();
    },
    [steps, pathname, router, t, finish, replace],
  );

  // "Seguinte" and "Anterior" (next and previous; they come from the Driver.js balloon).
  useEffect(() => {
    const onGo = (event: Event) => {
      const { index, dir } = (event as CustomEvent<{ index: number; dir: 1 | -1 }>).detail;
      void show(index, dir);
    };
    window.addEventListener(GOTO_EVENT, onGo);
    return () => window.removeEventListener(GOTO_EVENT, onGo);
  }, [show]);

  // Carries on after changing screen.
  useEffect(() => {
    const index = readStep();
    if (index !== null && steps[index]?.path === pathname) void show(index, 1);
  }, [pathname, steps, show]);

  // First access and "Ver tutorial".
  useEffect(() => {
    const start = () => void show(0, 1);
    window.addEventListener(START_EVENT, start);
    if (autoStart && !started.current && readStep() === null) {
      started.current = true;
      start();
    }
    return () => window.removeEventListener(START_EVENT, start);
  }, [autoStart, show]);

  useEffect(() => () => active.current?.destroy(), []);

  return null;
}
