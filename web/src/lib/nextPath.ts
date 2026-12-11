/** Where to go after the login. Only pages of this app, never another site:
 * "//evil.example" and "/\evil.example" are addresses of other sites too. */
export function safeNext(raw: string | null): string {
  if (!raw?.startsWith("/")) return "/";
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}
