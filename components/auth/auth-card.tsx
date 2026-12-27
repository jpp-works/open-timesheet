import { CircleAlert, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Shared parts of the entry screens (Login, Codigo, NovaPassword and Recuperar .dc.html).

/** Card: 380 px, 32 px inner padding, outline, no shadow. */
export function AuthCard({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex w-full max-w-[380px] flex-col gap-5 rounded-lg border bg-card p-8",
        className,
      )}
      {...props}
    />
  );
}

export function AuthTitle({ className, ...props }: React.ComponentProps<"h1">) {
  return <h1 className={cn("text-lg font-semibold", className)} {...props} />;
}

/** Form error message: colour and icon together, read by screen readers. */
export function FormError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
      <span>{children}</span>
    </p>
  );
}

/**
 * Main button that waits for the server (DESIGN.md 9.3): 16 px spinner on the left, label in the
 * "-ing" form and disabled until done, without changing width.
 */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { pending: boolean; pendingLabel: string }) {
  return (
    <Button
      type="submit"
      disabled={pending || props.disabled}
      aria-busy={pending}
      className={cn("h-11 w-full text-sm", className)}
      {...props}
    >
      {/* DESIGN.md 9.3: both labels take up the same cell, so the width does not change when it
          becomes "A submeter…" (16 px spinner on the left). */}
      <span className="grid">
        <span
          className={cn(
            "col-start-1 row-start-1 inline-flex items-center justify-center gap-2",
            pending && "invisible",
          )}
        >
          {children}
        </span>
        <span
          aria-hidden={!pending}
          className={cn(
            "col-start-1 row-start-1 inline-flex items-center justify-center gap-2",
            !pending && "invisible",
          )}
        >
          <LoaderCircle aria-hidden className="size-4 animate-spin" strokeWidth={1.5} />
          {pendingLabel}
        </span>
      </span>
    </Button>
  );
}
