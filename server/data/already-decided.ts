import "server-only";

/**
 * Someone else decided (or requested) first: thrown inside a transaction, it undoes everything
 * already saved in it, and the action returns `code`. Other errors are not caught: they remain
 * errors.
 */
export class AlreadyDecided extends Error {
  constructor(
    readonly code:
      "notFound" | "taken" | "exceedsBalance" | "notApproved" | "alreadyRequested" = "notFound",
  ) {
    super(code);
  }
}
