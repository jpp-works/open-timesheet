import { describe, expect, it } from "vitest";
import { ipGroup, ipLimitKey } from "./ip-key";

const SECRET = "segredo-de-teste-0123456789abcdef";
const from = (ip: string) => new Headers({ "x-real-ip": ip });

describe("key of the limits per IP", () => {
  it("the same IP always gives the same digest, and the digest does not contain the IP", () => {
    const key = ipLimitKey(from("198.51.100.23"), SECRET);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(ipLimitKey(from("198.51.100.23"), SECRET)).toBe(key);
    expect(ipLimitKey(from("198.51.100.24"), SECRET)).not.toBe(key);
    expect(key).not.toContain("198");
    // With another secret, the digest is different: without the secret, there is no way back to the
    // IP.
    expect(ipLimitKey(from("198.51.100.23"), `${SECRET}-outro`)).not.toBe(key);
  });

  it("IPv6 addresses from the same /64 network count as one; from another /64 they count separately", () => {
    const key = (ip: string) => ipLimitKey(from(ip), SECRET);
    const home = key("2001:db8:aa:bb::1");
    expect(key("2001:db8:aa:bb:ffff:1:2:3")).toBe(home);
    // The same network written in other ways: upper case, leading zeros, "::" elsewhere.
    expect(key("2001:0DB8:00aa:00BB:0:0:0:9")).toBe(home);
    expect(key("2001:db8:aa:bb:1::")).toBe(home);
    expect(key("2001:db8:aa:bc::1")).not.toBe(home);
    expect(ipGroup("2001:db8:aa:bb::1")).toBe("2001:db8:aa:bb::/64");
  });

  it("IPv4 written as IPv6 counts as the IPv4", () => {
    expect(ipGroup("::ffff:198.51.100.23")).toBe("198.51.100.23");
    expect(ipGroup("::FFFF:c633:6417")).toBe("198.51.100.23");
    expect(ipLimitKey(from("::ffff:198.51.100.23"), SECRET)).toBe(
      ipLimitKey(from("198.51.100.23"), SECRET),
    );
  });

  it("a value that is not an IP counts by its text as it comes", () => {
    expect(ipGroup("não-é-um-ip")).toBe("não-é-um-ip");
  });

  it("without headers or without an IP, there is no key", () => {
    expect(ipLimitKey(undefined, SECRET)).toBeNull();
    expect(ipLimitKey(new Headers(), SECRET)).toBeNull();
  });
});
