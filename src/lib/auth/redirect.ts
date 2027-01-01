/** Only allow same-origin application paths, including after percent decoding. */
export function safeNext(value: unknown, fallback = "/account") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.startsWith("//") || (decoded.includes("\\") || [...decoded].some(c => c.charCodeAt(0) < 32))) return fallback;
    const base = "https://prospectssports.club";
    const url = new URL(value, base);
    // URL parsing collapses dot segments, which can turn a local path into a protocol-relative one.
    const destination = `${url.pathname}${url.search}${url.hash}`;
    if (url.origin !== base || !url.pathname.startsWith("/") || url.pathname.startsWith("//") || destination.includes("\\")) return fallback;
    return destination;
  } catch { return fallback; }
}

/** Verification does not sign a parent in. Resume selected lessons at sign-in. */
export function emailAuthCallback(next: unknown) {
  const destination = safeNext(next);
  const route = new URL(destination, "https://prospectssports.club");
  if (route.pathname !== "/pay" || route.searchParams.get("kind") !== "lesson") return destination;
  return "/login?" + new URLSearchParams({ next: destination });
}
