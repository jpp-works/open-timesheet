"use client";

import { cn } from "@/lib/utils";

// Segmented button group (PT/EN switcher in the prototypes): secondary background, the chosen one
// in card. 30 px on the sign-in screen, 28 px inside menus.
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  size = "default",
  className,
}: {
  label: string;
  value: T | undefined;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: "default" | "sm";
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full bg-secondary p-[3px] max-md:h-[34px]",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => !active && onChange(option.value)}
            className={cn(
              "relative isolate min-w-10 rounded-full px-2.5 text-xs whitespace-nowrap font-semibold text-foreground transition-colors duration-(--duration-fast) ease-out",
              size === "sm" ? "h-7" : "h-[30px]",
              // On phones, 40 px to press and 28 px to the eye: the background is the ::before.
              "max-md:h-10 max-md:bg-transparent max-md:before:absolute max-md:before:inset-x-0 max-md:before:inset-y-1.5 max-md:before:-z-10 max-md:before:rounded-full",
              active ? "bg-card max-md:before:bg-card" : "bg-transparent hover:bg-card/60",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
