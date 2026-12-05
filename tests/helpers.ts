import { readFileSync } from "node:fs";

export const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

export interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

export type Responder = (req: Recorded) => { status?: number; body: unknown } | undefined;

/** A fetch that records every request and answers from `responders` in order. Nothing leaves the process. */
export function fakeFetch(...responders: Responder[]): { fetch: typeof fetch; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
    const req: Recorded = {
      url: String(input),
      method: (init?.method ?? "GET").toUpperCase(),
      headers,
      body: typeof init?.body === "string" ? init.body : init?.body ? String(init.body) : undefined,
    };
    calls.push(req);
    for (const r of responders) {
      const out = r(req);
      if (out) return new Response(JSON.stringify(out.body), { status: out.status ?? 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: { message: `no fake route for ${req.method} ${req.url}` } }), { status: 599 });
  };
  return { fetch: impl as typeof fetch, calls };
}

export const oauthOk: Responder = (req) =>
  req.url.startsWith("https://oauth2.googleapis.com/token") ? { body: { access_token: "access-token-1", expires_in: 3600 } } : undefined;
