/** Address of the company logo; the key changes with each new image (endless cache). */
export const logoUrl = (key: string | null) =>
  key ? `/api/logo?k=${encodeURIComponent(key)}` : null;
