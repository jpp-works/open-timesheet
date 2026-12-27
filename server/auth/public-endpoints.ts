// Better Auth addresses that stay open under /api/auth. Everything else (sign in, code, recover,
// change the password, sign out) runs in Server Actions, which call Better Auth directly and do not
// go through here. An allow list: addresses that future versions of Better Auth bring stay closed
// without anyone having to remember.

const BASE_PATH = "/api/auth";

/** The recovery link token: letters and digits (Better Auth's generateId). */
const RESET_LINK = /^\/reset-password\/[A-Za-z0-9]+$/;

/**
 * Whether the request may go on to Better Auth. Only two, both GET:
 * - `/get-session`: proxy.ts asks whether there is a session;
 * - `/reset-password/<token>`: the link in the recovery email.
 *
 * Takes the full URL and reads the path the way Better Auth does (`new URL().pathname`, with the
 * `..` already resolved), so that a disguised path cannot pass for another.
 */
export function isPublicAuthEndpoint(method: string, url: string): boolean {
  if (method !== "GET") return false;
  const { pathname } = new URL(url);
  if (!pathname.startsWith(`${BASE_PATH}/`)) return false;
  const path = pathname.slice(BASE_PATH.length);
  return path === "/get-session" || RESET_LINK.test(path);
}
