import { aiRequest, type Env } from "./api.ts";
// Replaced at build time by the static Vite output.
declare const SITE_ASSETS: Record<string, [string, string]>;
export default {
  async fetch(req: Request, env: Env) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith("/api/ai/"))
      return aiRequest(
        req,
        env,
        req.headers.get("oai-authenticated-user-id") ?? "",
      );
    const path = pathname === "/" ? "/index.html" : pathname;
    if (
      !Object.hasOwn(SITE_ASSETS, path) ||
      !["GET", "HEAD"].includes(req.method)
    )
      return new Response("Not found", { status: 404 });
    const [type, content] = SITE_ASSETS[path];
    const { origin } = new URL(req.url);
    // The sheet where a message is drawn: no network, no forms, an origin of
    // its own and one program, ours.
    const sheet = path === "/mail-frame.html";
    return new Response(
      req.method === "HEAD"
        ? null
        : Uint8Array.from(atob(content), (c) => c.charCodeAt(0)),
      {
        headers: {
          "content-type": type,
          "cache-control": path.startsWith("/assets/")
            ? "private,max-age=604800,immutable"
            : "private,no-cache",
          "x-content-type-options": "nosniff",
          "referrer-policy": "no-referrer",
          // The sheet has its own origin, so its fonts count as someone else's.
          ...(type.startsWith("font/")
            ? { "access-control-allow-origin": "*" }
            : {}),
          "content-security-policy": sheet
            ? `default-src 'none'; script-src ${origin}/mail-frame.js; style-src 'unsafe-inline'; img-src data:; font-src ${origin}/fonts/; form-action 'none'; base-uri 'none'; frame-ancestors ${origin}; sandbox allow-scripts`
            : "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'",
        },
      },
    );
  },
};
