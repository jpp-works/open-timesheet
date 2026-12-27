import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { pickMessages } from "./pick-messages";

// Translations for one area's browser components. A provider inside another replaces the
// translations (it does not merge them), so each area lists everything its components use.

/** Used on every page (notices and language switcher). */
export const COMMON_CLIENT_MESSAGES = ["Toasts", "LocaleSwitcher"] as const;

/** Top bar, bell, avatar menu, change password panel and demo banner. */
export const SHELL_CLIENT_MESSAGES = [
  ...COMMON_CLIENT_MESSAGES,
  "Shell",
  "Auth.changePassword",
  "Auth.newPassword",
  "Auth.errors",
  "Tutorial",
  "Demo.banner",
] as const;

export async function ClientMessages({
  namespaces,
  children,
}: {
  namespaces: readonly string[];
  children: React.ReactNode;
}) {
  const messages = pickMessages(await getMessages(), namespaces);
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
