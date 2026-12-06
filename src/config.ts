import { normalizeAccountId } from "./validate.js";

export interface GoogleCreds {
  developerToken?: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  loginCustomerId?: string;
}

export interface MetaCreds {
  accessToken: string;
  appSecret: string;
  conversionAction: string;
}

export interface Config {
  provider: "synthetic" | "live";
  google?: GoogleCreds;
  meta?: MetaCreds;
  /** Channels that live mode leaves off because their variables are not set. */
  disabled: Array<"google" | "meta">;
}

type Env = Record<string, string | undefined>;

const GOOGLE_VARS = ["GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"] as const;
const META_VARS = ["META_ACCESS_TOKEN", "META_APP_SECRET"] as const;

const present = (env: Env, name: string): string | undefined => (env[name] && env[name]!.trim() ? env[name]!.trim() : undefined);

/** Errors name variables, never their values. */
function requireGroup(env: Env, names: readonly string[], label: string): Record<string, string> | undefined {
  const set = names.filter((n) => present(env, n));
  if (set.length === 0) return undefined;
  const missing = names.filter((n) => !present(env, n));
  if (missing.length > 0) throw new Error(`${label} is partly configured. Missing: ${missing.join(", ")}.`);
  return Object.fromEntries(names.map((n) => [n, present(env, n)!]));
}

export function loadConfig(env: Env): Config {
  const mode = present(env, "ADS_PROVIDER") ?? "synthetic";
  if (mode !== "synthetic" && mode !== "live") throw new Error(`ADS_PROVIDER must be "synthetic" or "live".`);
  if (mode === "synthetic") return { provider: "synthetic", disabled: [] };

  const g = requireGroup(env, GOOGLE_VARS, "Google Ads");
  const m = requireGroup(env, META_VARS, "Meta Ads");
  if (!g && !m) {
    throw new Error(`ADS_PROVIDER=live needs credentials: set ${GOOGLE_VARS.join(", ")} for Google Ads and/or ${META_VARS.join(", ")} for Meta Ads.`);
  }
  const login = present(env, "GOOGLE_ADS_LOGIN_CUSTOMER_ID");
  const developerToken = present(env, "GOOGLE_ADS_DEVELOPER_TOKEN");
  const disabled: Config["disabled"] = [];
  if (!g) disabled.push("google");
  if (!m) disabled.push("meta");
  return {
    provider: "live",
    disabled,
    ...(g && {
      google: {
        ...(developerToken && { developerToken }), clientId: g.GOOGLE_ADS_CLIENT_ID!,
        clientSecret: g.GOOGLE_ADS_CLIENT_SECRET!, refreshToken: g.GOOGLE_ADS_REFRESH_TOKEN!,
        ...(login && { loginCustomerId: normalizeAccountId("google", login) }),
      },
    }),
    ...(m && {
      meta: { accessToken: m.META_ACCESS_TOKEN!, appSecret: m.META_APP_SECRET!, conversionAction: present(env, "META_CONVERSION_ACTION") ?? "purchase" },
    }),
  };
}
