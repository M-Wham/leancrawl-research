const PROBE_ORIGIN = "http://same-site.invalid";

/**
 * Only same-site paths, so a crafted `next` cannot redirect off the site.
 * Parsed the way a browser would: URL parsing strips tabs and newlines and
 * treats backslashes as slashes, so `/\t/evil.example` becomes `//evil.example`.
 */
export function safeNextPath(next: string | null, fallback = "/protected"): string {
  if (!next || !next.startsWith("/")) return fallback;
  // Control characters and backslashes have no place in our paths.
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  try {
    const url = new URL(next, PROBE_ORIGIN);
    if (url.origin !== PROBE_ORIGIN) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
