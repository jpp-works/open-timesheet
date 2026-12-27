import { getActiveCtx } from "@/server/auth/session";
import { forCompany } from "@/server/data/db";
import { fileStorage } from "@/server/storage";

// Logo of the session's company (top bar). Only people in the company see it, and only the current
// logo: the key comes in the address for caching, but it has to be the company's own.
export async function GET(request: Request) {
  // With the temporary password still unchanged, same as no session (the proxy does not protect
  // /api).
  const ctx = await getActiveCtx();
  if (!ctx || ctx.kind !== "member") return new Response(null, { status: 401 });
  const key = new URL(request.url).searchParams.get("k");
  const company = await forCompany(ctx.companyId).company.findFirst({
    select: { logoKey: true },
  });
  if (!key || !company?.logoKey || key !== company.logoKey) {
    return new Response(null, { status: 404 });
  }
  const file = await fileStorage().get(key);
  if (!file) return new Response(null, { status: 404 });
  return new Response(Buffer.from(file.body), {
    headers: {
      "Content-Type": file.contentType,
      // Every new image has a different key: it can stay cached forever.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // An SVG opened directly does not run scripts.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
