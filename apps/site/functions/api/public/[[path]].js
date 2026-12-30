/**
 * Cloudflare Pages Function: forwards the public waitlist endpoint (/api/public/*) from the landing page to the API on Fly, so the browser only ever
 * talks to our own domain (cookies stay first-party, no CORS).
 * - Adds x-proxy-secret: the API refuses requests without it (no bypassing this proxy).
 * - Sets x-forwarded-for to the real visitor IP from Cloudflare, overwriting anything the
 *   client sent, so audit-log IPs and rate limits can't be spoofed.
 * Pages env vars: API_ORIGIN (e.g. https://crewline-api.fly.dev), PROXY_SECRET.
 */
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, env.API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-proxy-secret", env.PROXY_SECRET);
  headers.set("x-forwarded-for", request.headers.get("cf-connecting-ip") ?? "");
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");
  const hasBody = !["GET", "HEAD"].includes(request.method);
  return fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: "manual",
  });
}
