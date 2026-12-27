/**
 * Masked email, shown without revealing all of it (Codigo.dc.html): "ana.ribeiro@empresa.example" →
 * "a•••@empresa.example".
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}
