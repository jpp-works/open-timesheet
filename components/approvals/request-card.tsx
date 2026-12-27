"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { SubmitButton } from "@/components/auth/auth-card";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { initials } from "@/lib/format/initials";
import { firstName } from "@/lib/flash";
import type { DecisionResult } from "@/server/actions/approvals";

type Toast = { title: string; description: string };

// Request card (Aprovacoes.dc.html: unlocks, vacation and absences): who, what and the details;
// "Recusar" (refuse) opens the mandatory reason below, which is sent to the requester; the main
// button approves. Once decided, the card leaves and the counters follow.
export function RequestCard({
  name,
  title,
  children,
  approveLabel,
  approvingLabel,
  approve,
  reject,
  approvedToast,
  onDone,
  onUndo,
}: {
  name: string;
  title: string;
  /** Details below the title (period, reason, overlaps). */
  children: React.ReactNode;
  approveLabel: string;
  approvingLabel: string;
  approve: () => Promise<DecisionResult>;
  reject: (note: string) => Promise<DecisionResult>;
  approvedToast: Toast;
  onDone: () => void;
  /** The server refused: the card comes back. */
  onUndo: () => void;
}) {
  const t = useTranslations("Approvals.decide");
  const router = useRouter();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [action, setAction] = useState<"approve" | "reject" | null>(null);
  const [pending, startTransition] = useTransition();
  const first = firstName(name);
  const noteId = `note-${title.replace(/\W+/g, "-")}`;

  // Optimistic (DESIGN.md 9.4): the card leaves at once; if the server refuses, it comes back with
  // the error.
  const run = (kind: "approve" | "reject", call: () => Promise<DecisionResult>, toast: Toast) => {
    setAction(kind);
    onDone();
    startTransition(async () => {
      const result = await call().catch(() => null);
      if (!result?.ok) {
        onUndo();
        showToast(
          "error",
          t("errorTitle"),
          result?.error === "notFound" ? t("errorNotFound") : t("errorGeneric"),
        );
        // Someone else decided first: shows the current state right away.
        if (result?.error === "notFound") router.refresh();
        return;
      }
      showToast(kind === "approve" ? "success" : "info", toast.title, toast.description);
      router.refresh();
    });
  };

  return (
    <section
      aria-label={title}
      className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card px-5 py-4 max-md:px-4"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
        >
          {initials(name)}
        </span>
        <div>
          <div className="font-semibold">{title}</div>
          {children}
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-10 px-3.5"
          disabled={rejecting || pending}
          onClick={() => {
            setRejecting(true);
            setNote("");
          }}
        >
          {t("refuse")}
        </Button>
        <SubmitButton
          type="button"
          onClick={() => run("approve", approve, approvedToast)}
          pending={pending && action === "approve"}
          pendingLabel={approvingLabel}
          disabled={pending}
          className="h-10 w-auto px-4.5"
        >
          {approveLabel}
        </SubmitButton>
      </div>
      {rejecting && (
        <div className="flex basis-full flex-col gap-2 rounded-md border bg-background p-3">
          <label htmlFor={noteId} className="text-sm font-medium">
            {t("refuseReasonLabel")}{" "}
            <span className="font-normal text-muted-foreground">
              {t("reasonHint", { name: first })}
            </span>
          </label>
          <Textarea
            id={noteId}
            rows={2}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-16"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-9 px-3.5"
              onClick={() => setRejecting(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              className="h-9 bg-destructive px-3.5 text-card hover:bg-destructive/90"
              disabled={note.trim().length === 0 || pending}
              onClick={() =>
                run("reject", () => reject(note), {
                  title: t("refused.title"),
                  description: t("refused.description", { name }),
                })
              }
            >
              {pending && action === "reject" ? t("refusing") : t("confirmRefuse")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
