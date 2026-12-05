import { redact } from "./redact.js";

export type FetchLike = typeof fetch;
export const REQUEST_TIMEOUT_MS = 15_000;

/** One request with a timeout. Failures become readable errors with secrets removed. */
export async function request(
  doFetch: FetchLike, label: string, url: string, init: RequestInit, secrets: ReadonlyArray<string | undefined>,
): Promise<unknown> {
  let res: Response;
  try {
    res = await doFetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "could not be reached";
    throw new Error(`${label} request ${reason}.`, { cause: error });
  }
  const raw = await res.text();
  if (!res.ok) {
    let detail = raw.slice(0, 300);
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } | string };
      const msg = typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
      if (msg) detail = msg.slice(0, 300);
    } catch {
      /* body was not JSON: keep the raw slice */
    }
    throw new Error(`${label} returned HTTP ${res.status}: ${redact(detail, secrets)}`);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${label} returned a response that is not JSON.`);
  }
}
