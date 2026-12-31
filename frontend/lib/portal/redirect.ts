import { resolveAppUrl } from "@/lib/url";

/**
 * Where a portal route sends the sponsor next, as an address on the PUBLIC domain.
 *
 * Behind Caddy or ngrok the app receives req.url with its internal address (https://localhost:3000/...), so building a
 * redirect from req.url sent sponsors who opened their login email to https://localhost:3000/portal, which cannot open.
 * resolveAppUrl() reads APP_URL first, then the proxy headers, and never req.url.
 */
export function portalUrl(req: Request, path: string): URL {
  return new URL(path, resolveAppUrl(req) + "/");
}
