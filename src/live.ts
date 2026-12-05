import type { Config } from "./config.js";
import { createGoogleProvider } from "./google.js";
import type { FetchLike } from "./http.js";
import { createMetaProvider } from "./meta.js";
import { redact } from "./redact.js";
import type { Account, Provider, RowQuery } from "./provider.js";
import type { Channel } from "./types.js";

const LABEL: Record<Channel, string> = { google: "Google Ads", meta: "Meta Ads" };

/** Combines the adapters that have credentials. A channel without credentials is off, and says so. */
export function createLiveProvider(config: Config, deps: { fetch?: FetchLike } = {}): Provider {
  const adapters: Partial<Record<Channel, Provider>> = {
    ...(config.google && { google: createGoogleProvider(config.google, deps) }),
    ...(config.meta && { meta: createMetaProvider(config.meta, deps) }),
  };
  if (!adapters.google && !adapters.meta) throw new Error("Live mode needs credentials for at least one channel.");

  const need = (channel: Channel): Provider => {
    const adapter = adapters[channel];
    if (!adapter) throw new Error(`${LABEL[channel]} is not configured. Set its environment variables to enable it.`);
    return adapter;
  };

  // Last line of defence: whatever an adapter or an upstream error says, no configured credential leaves this layer.
  const secrets = [
    config.google?.developerToken, config.google?.clientSecret, config.google?.refreshToken,
    config.meta?.accessToken, config.meta?.appSecret,
  ];
  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      // eslint-disable-next-line preserve-caught-error -- the original error may hold credentials, so it is deliberately not attached as a cause
      throw new Error(redact(error instanceof Error ? error.message : "Unexpected error.", secrets));
    }
  }

  return {
    disabled: config.disabled,
    listAccounts(channel?: Channel): Promise<Account[]> {
      return guarded(async () => {
        if (channel) return need(channel).listAccounts(channel);
        const lists = await Promise.all((Object.keys(adapters) as Channel[]).map((c) => need(c).listAccounts(c)));
        return lists.flat();
      });
    },
    fetchRows(query: RowQuery) {
      return guarded(() => need(query.channel).fetchRows(query));
    },
  };
}
