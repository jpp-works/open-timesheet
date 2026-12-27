import { render } from "@react-email/render";
import { createTranslator } from "next-intl";
import { routing, type AppLocale } from "@/i18n/routing";
import { intlLocale } from "@/lib/format/locale";
import en from "@/messages/en.json";
import pt from "@/messages/pt.json";
import { CodeBlock, EmailLayout, LinkFallback, Paragraph, PrimaryButton } from "./layout";
import type { OutgoingEmail } from "./send";

// Emails in the recipient's language (messages/*.json, Emails section). The HTML and plain text
// versions come from the same sentences, so they never say different things.

const messages = { pt, en } as const;

export function toLocale(value: string | null | undefined): AppLocale {
  return routing.locales.includes(value as AppLocale)
    ? (value as AppLocale)
    : routing.defaultLocale;
}

function translator(locale: AppLocale) {
  return createTranslator({ locale, messages: messages[locale], namespace: "Emails" });
}

const plain = (...parts: string[]) => parts.filter(Boolean).join("\n\n");

export async function verificationCodeEmail(
  to: string,
  locale: AppLocale,
  code: string,
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "verificationCode" as const;
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`, { code })}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`)}</Paragraph>
      <CodeBlock spaced>{code}</CodeBlock>
      <Paragraph>{t(`${k}.validity`)}</Paragraph>
      <Paragraph muted>{t(`${k}.ignore`)}</Paragraph>
    </EmailLayout>,
  );
  return {
    kind: "verificationCode",
    to,
    subject: t(`${k}.subject`, { code }),
    text: plain(t(`${k}.intro`), code, t(`${k}.validity`), t(`${k}.ignore`), t("footer")),
    html,
  };
}

/** Code to confirm suspending, reactivating or closing a company (developer panel). */
export async function actionCodeEmail(
  to: string,
  locale: AppLocale,
  code: string,
  { action, company }: { action: "suspend" | "reactivate" | "close"; company: string },
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "actionCode" as const;
  const values = { code, action, company };
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`, values)}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`, values)}</Paragraph>
      <CodeBlock spaced>{code}</CodeBlock>
      <Paragraph>{t(`${k}.validity`)}</Paragraph>
      <Paragraph muted>{t(`${k}.ignore`)}</Paragraph>
    </EmailLayout>,
  );
  return {
    kind: "actionCode",
    to,
    subject: t(`${k}.subject`, values),
    text: plain(t(`${k}.intro`, values), code, t(`${k}.validity`), t(`${k}.ignore`), t("footer")),
    html,
  };
}

export async function resetPasswordEmail(
  to: string,
  locale: AppLocale,
  url: string,
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "resetPassword" as const;
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`)}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`)}</Paragraph>
      <PrimaryButton href={url}>{t(`${k}.button`)}</PrimaryButton>
      <Paragraph>{t(`${k}.validity`)}</Paragraph>
      <LinkFallback label={t("linkFallback")} href={url} />
      <Paragraph muted>{t(`${k}.ignore`)}</Paragraph>
    </EmailLayout>,
  );
  return {
    kind: "resetPassword",
    to,
    subject: t(`${k}.subject`),
    text: plain(t(`${k}.intro`), url, t(`${k}.validity`), t(`${k}.ignore`), t("footer")),
    html,
  };
}

/**
 * Invitation with a temporary password (used in Management, Phase 6, and in the developer panel,
 * Phase 8).
 */
export async function invitationEmail(
  to: string,
  locale: AppLocale,
  data: { company: string; inviter: string; temporaryPassword: string; signInUrl: string },
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "invitation" as const;
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`)}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`, { inviter: data.inviter, company: data.company })}</Paragraph>
      <Paragraph>{t(`${k}.credentials`, { email: to })}</Paragraph>
      <CodeBlock>{data.temporaryPassword}</CodeBlock>
      <PrimaryButton href={data.signInUrl}>{t(`${k}.button`)}</PrimaryButton>
      <Paragraph muted>{t(`${k}.next`)}</Paragraph>
      <LinkFallback label={t("linkFallback")} href={data.signInUrl} />
    </EmailLayout>,
  );
  return {
    kind: "invitation",
    to,
    subject: t(`${k}.subject`, { company: data.company }),
    text: plain(
      t(`${k}.intro`, { inviter: data.inviter, company: data.company }),
      t(`${k}.credentials`, { email: to }),
      data.temporaryPassword,
      data.signInUrl,
      t(`${k}.next`),
      t("footer"),
    ),
    html,
  };
}

/**
 * First admin of a new company (developer panel › New company, or resend invitation). No "who
 * invited you": the account is created by the platform.
 */
export async function companyAdminEmail(
  to: string,
  locale: AppLocale,
  data: { company: string; temporaryPassword: string; signInUrl: string },
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "companyAdmin" as const;
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`)}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`, { company: data.company })}</Paragraph>
      <Paragraph>{t(`${k}.credentials`, { email: to })}</Paragraph>
      <CodeBlock>{data.temporaryPassword}</CodeBlock>
      <PrimaryButton href={data.signInUrl}>{t(`${k}.button`)}</PrimaryButton>
      <Paragraph muted>{t(`${k}.next`)}</Paragraph>
      <LinkFallback label={t("linkFallback")} href={data.signInUrl} />
    </EmailLayout>,
  );
  return {
    kind: "companyAdmin",
    to,
    subject: t(`${k}.subject`, { company: data.company }),
    text: plain(
      t(`${k}.intro`, { company: data.company }),
      t(`${k}.credentials`, { email: to }),
      data.temporaryPassword,
      data.signInUrl,
      t(`${k}.next`),
      t("footer"),
    ),
    html,
  };
}

/** Warning of new notifications, without details (can be turned off in the avatar menu). */
export async function notificationsEmail(
  to: string,
  locale: AppLocale,
  data: { count: number; url: string },
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "notifications" as const;
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`, { count: data.count })}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`, { count: data.count })}</Paragraph>
      <PrimaryButton href={data.url}>{t(`${k}.button`)}</PrimaryButton>
      <Paragraph muted>{t(`${k}.turnOff`)}</Paragraph>
      <LinkFallback label={t("linkFallback")} href={data.url} />
    </EmailLayout>,
  );
  return {
    kind: "notifications",
    to,
    subject: t(`${k}.subject`),
    text: plain(t(`${k}.intro`, { count: data.count }), data.url, t(`${k}.turnOff`), t("footer")),
    html,
  };
}

/** Password reset by the admin (Management › Users › Reset password). */
export async function temporaryPasswordEmail(
  to: string,
  locale: AppLocale,
  data: { inviter: string; temporaryPassword: string; signInUrl: string },
): Promise<OutgoingEmail> {
  const t = translator(locale);
  const k = "temporaryPassword" as const;
  const html = await render(
    <EmailLayout
      lang={intlLocale[locale]}
      preview={t(`${k}.preview`)}
      heading={t(`${k}.heading`)}
      footer={t("footer")}
    >
      <Paragraph>{t(`${k}.intro`, { inviter: data.inviter })}</Paragraph>
      <Paragraph>{t(`${k}.credentials`, { email: to })}</Paragraph>
      <CodeBlock>{data.temporaryPassword}</CodeBlock>
      <PrimaryButton href={data.signInUrl}>{t(`${k}.button`)}</PrimaryButton>
      <Paragraph muted>{t(`${k}.next`)}</Paragraph>
      <LinkFallback label={t("linkFallback")} href={data.signInUrl} />
    </EmailLayout>,
  );
  return {
    kind: "temporaryPassword",
    to,
    subject: t(`${k}.subject`),
    text: plain(
      t(`${k}.intro`, { inviter: data.inviter }),
      t(`${k}.credentials`, { email: to }),
      data.temporaryPassword,
      data.signInUrl,
      t(`${k}.next`),
      t("footer"),
    ),
    html,
  };
}
