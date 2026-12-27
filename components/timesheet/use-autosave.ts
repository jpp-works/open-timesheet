"use client";

import { useEffect, useRef, useState } from "react";

// Grid autosave (DESIGN.md 9.4): each cell saves 800 ms after the person stops typing (or at once
// on leaving it). While there are saves in progress, "A guardar…"; at the end, "Guardado", which
// disappears after 2 s.

const DELAY_MS = 800;
const SAVED_MS = 2_000;

export type SaveStatus = "idle" | "saving" | "saved";

export function useAutosave<T>(save: (key: string, payload: T) => Promise<void>) {
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<string, T>());
  const inflight = useRef(0);
  const running = useRef(new Set<Promise<void>>());
  const saveRef = useRef(save);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const hideSaved = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    saveRef.current = save;
  });

  const settle = () => {
    if (timers.current.size > 0 || inflight.current > 0) return;
    setStatus("saved");
    clearTimeout(hideSaved.current);
    hideSaved.current = setTimeout(() => setStatus("idle"), SAVED_MS);
  };

  const flush = (key: string) => {
    clearTimeout(timers.current.get(key));
    timers.current.delete(key);
    if (!pending.current.has(key)) return;
    const payload = pending.current.get(key)!;
    pending.current.delete(key);
    inflight.current += 1;
    const done = saveRef.current(key, payload).finally(() => {
      inflight.current -= 1;
      running.current.delete(done);
      settle();
    });
    running.current.add(done);
  };

  /** Saves everything that was waiting right now and waits for the saves in progress (submit). */
  const flushAll = async () => {
    for (const key of [...timers.current.keys()]) flush(key);
    await Promise.all([...running.current]);
  };

  const schedule = (key: string, payload: T) => {
    clearTimeout(timers.current.get(key));
    pending.current.set(key, payload);
    timers.current.set(
      key,
      setTimeout(() => flush(key), DELAY_MS),
    );
    clearTimeout(hideSaved.current);
    setStatus("saving");
  };

  /** Drops a save that has not started yet (the cell became invalid). */
  const cancel = (key: string) => {
    clearTimeout(timers.current.get(key));
    timers.current.delete(key);
    pending.current.delete(key);
    settle();
  };

  // On leaving the page, saves whatever was left unsaved.
  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const key of [...all.keys()]) flush(key);
      clearTimeout(hideSaved.current);
    };
    // flush only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { status, schedule, flush, flushAll, cancel };
}
