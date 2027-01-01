/** Only allow same-origin application paths, including after percent decoding. */
export function safeNext(value: unknown, fallback = "/account") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.startsWith("//") || (decoded.includes("\\") || [...decoded].some(c => c.charCodeAt(0) < 32))) return fallback;
    const base = "https://prospectssports.club";
    const url = new URL(value, base);
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch { return fallback; }
}

/** Verification does not sign a parent in. Route checkout/event flows through sign-in so parents resume authenticated. */
export function emailAuthCallback(next: unknown) {
  const destination = safeNext(next);
  const route = new URL(destination, "https://prospectssports.club");
  if (route.pathname !== "/pay" && route.pathname !== "/events") return destination;
  return "/login?" + new URLSearchParams({ next: destination, verified: "1" });
}
