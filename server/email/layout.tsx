import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { emailTokens as t } from "./tokens";

// Shared email frame: app logo, outlined card, footer. Sober like the app (DESIGN.md): one accent
// colour, no images or shadows.

export function EmailLayout({
  lang,
  preview,
  heading,
  footer,
  children,
}: {
  lang: string;
  preview: string;
  heading: string;
  footer: string;
  children: React.ReactNode;
}) {
  return (
    <Html lang={lang}>
      <Head />
      <Preview>{preview}</Preview>
      <Body
        style={{
          margin: 0,
          padding: "32px 16px",
          backgroundColor: t.background,
          fontFamily: t.fontSans,
        }}
      >
        <Container style={{ maxWidth: "480px", margin: "0 auto" }}>
          <Text
            style={{
              margin: "0 0 24px",
              textAlign: "center",
              fontSize: "24px",
              lineHeight: "32px",
              fontWeight: 600,
              color: t.foreground,
            }}
          >
            Timesheet
          </Text>
          <Section
            style={{
              backgroundColor: t.card,
              border: `1px solid ${t.border}`,
              borderRadius: t.radiusLg,
              padding: "32px",
            }}
          >
            <Heading
              as="h1"
              style={{
                margin: "0 0 12px",
                fontSize: "18px",
                lineHeight: "26px",
                fontWeight: 600,
                color: t.foreground,
              }}
            >
              {heading}
            </Heading>
            {children}
          </Section>
          <Text
            style={{
              margin: "16px 0 0",
              textAlign: "center",
              fontSize: "12px",
              lineHeight: "16px",
              color: t.mutedForeground,
            }}
          >
            {footer}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export function Paragraph({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <Text
      style={{
        margin: "0 0 12px",
        fontSize: "14px",
        lineHeight: "20px",
        color: muted ? t.mutedForeground : t.foreground,
      }}
    >
      {children}
    </Text>
  );
}

/**
 * Highlighted code or temporary password, in mono. The wide spacing is only for the 6-digit code;
 * in a password it gets in the way of reading.
 */
export function CodeBlock({
  children,
  spaced = false,
}: {
  children: React.ReactNode;
  spaced?: boolean;
}) {
  return (
    <Text
      style={{
        margin: "8px 0 16px",
        padding: "12px",
        textAlign: "center",
        fontFamily: t.fontMono,
        fontSize: spaced ? "24px" : "18px",
        lineHeight: spaced ? "32px" : "26px",
        fontWeight: 500,
        letterSpacing: spaced ? "0.3em" : "0.02em",
        color: t.foreground,
        backgroundColor: t.muted,
        borderRadius: t.radiusMd,
      }}
    >
      {children}
    </Text>
  );
}

export function PrimaryButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Section style={{ margin: "8px 0 16px" }}>
      <Button
        href={href}
        style={{
          display: "block",
          padding: "12px 16px",
          textAlign: "center",
          fontSize: "14px",
          lineHeight: "20px",
          fontWeight: 500,
          color: t.primaryForeground,
          backgroundColor: t.primary,
          borderRadius: t.radiusMd,
          textDecoration: "none",
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

/** The address in full, for when the button does not work. */
export function LinkFallback({ label, href }: { label: string; href: string }) {
  return (
    <Text
      style={{
        margin: "0 0 12px",
        fontSize: "12px",
        lineHeight: "16px",
        color: t.mutedForeground,
        wordBreak: "break-all",
      }}
    >
      {label} {href}
    </Text>
  );
}
