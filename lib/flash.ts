// A notice that has to survive a page change (sign in, sign out, switch language): the action
// leaves it in a short-lived cookie and the browser shows it on the next page, already in the right
// language. It is not httpOnly: it is the browser that reads and deletes it.

export const FLASH_COOKIE = "ts-flash";
export const FLASH_MAX_AGE = 60;

export type Flash =
  { kind: "signedIn"; name: string } | { kind: "signedOut" } | { kind: "localeChanged" };

/** Reads the cookie value (already URL-decoded); null if it is not a valid notice. */
export function parseFlash(value: string | undefined): Flash | null {
  if (!value) return null;
  try {
    const flash = JSON.parse(value) as Partial<Flash>;
    if (flash.kind === "signedIn" && typeof flash.name === "string") {
      return { kind: "signedIn", name: flash.name };
    }
    if (flash.kind === "signedOut" || flash.kind === "localeChanged") return { kind: flash.kind };
  } catch {
    // Broken value: ignored.
  }
  return null;
}

/** The first name, for "Olá, Ana." */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
