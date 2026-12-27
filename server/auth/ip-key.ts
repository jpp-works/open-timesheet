import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { clientIp } from "@/server/demo/rate-limit";

// Key for the per-IP limits. The requester's IP comes from the X-Real-IP written by Railway's
// proxy: the 22 Nov 2026 trial showed that it cannot be forged and that different people arrive
// with different IPs.
//
// The IP is never stored: the key is a digest made with a key derived from the Better Auth secret,
// fixed between deployments (so the counters survive) and impossible to reverse without it.

/**
 * The "network" that counts as a single person: IPv4 as it comes; IPv6 by its first 64 bits (each
 * home or company gets a whole /64, with endless addresses); an IPv4 written as IPv6
 * (::ffff:a.b.c.d) counts as the IPv4. A value that is not an IP stays as it comes.
 */
export function ipGroup(ip: string): string {
  const kind = isIP(ip);
  if (kind !== 6) return ip;
  const groups = expandIpv6(ip);
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped) {
    const [high, low] = [groups[6]!, groups[7]!];
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** The 8 groups of 16 bits of a valid IPv6 (already checked with isIP). */
function expandIpv6(ip: string): number[] {
  let text = ip.split("%")[0]!.toLowerCase();
  // IPv4 at the end (e.g. ::ffff:198.51.100.23): becomes two groups.
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    text = `${text.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", tail] = text.split("::");
  const parse = (part: string) => (part ? part.split(":").map((g) => parseInt(g, 16)) : []);
  if (tail === undefined) return parse(head);
  const left = parse(head);
  const right = parse(tail);
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}

/**
 * Digest of the requester's IP, for the per-IP counters; null without headers or without an IP
 * (then only the per-email and per-person limits apply: people without an IP do not all share one
 * counter).
 */
export function ipLimitKey(headers: Headers | undefined, secret: string): string | null {
  if (!headers) return null;
  const ip = clientIp(headers);
  if (ip === "unknown") return null;
  const key = createHmac("sha256", secret).update("rate-limit-ip").digest();
  return createHmac("sha256", key).update(ipGroup(ip)).digest("hex").slice(0, 32);
}
