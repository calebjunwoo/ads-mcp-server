import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("defaults to synthetic with no environment", () => {
    expect(loadConfig({})).toMatchObject({ provider: "synthetic", disabled: [] });
  });

  it("live with only Meta variables enables Meta and reports Google as disabled", () => {
    const c = loadConfig({ ADS_PROVIDER: "live", META_ACCESS_TOKEN: "t", META_APP_SECRET: "s" });
    expect(c.provider).toBe("live");
    expect(c.meta).toEqual({ accessToken: "t", appSecret: "s", conversionAction: "purchase" });
    expect(c.google).toBeUndefined();
    expect(c.disabled).toEqual(["google"]);
  });

  it("live with a complete Google set enables Google, with optional login customer", () => {
    const c = loadConfig({
      ADS_PROVIDER: "live", GOOGLE_ADS_DEVELOPER_TOKEN: "d", GOOGLE_ADS_CLIENT_ID: "i", GOOGLE_ADS_CLIENT_SECRET: "s",
      GOOGLE_ADS_REFRESH_TOKEN: "r", GOOGLE_ADS_LOGIN_CUSTOMER_ID: "123-456-7890", META_CONVERSION_ACTION: "lead",
    });
    expect(c.google).toEqual({ developerToken: "d", clientId: "i", clientSecret: "s", refreshToken: "r", loginCustomerId: "1234567890" });
    expect(c.disabled).toEqual(["meta"]);
  });

  it("live with Google credentials but no developer token still enables Google", () => {
    const c = loadConfig({ ADS_PROVIDER: "live", GOOGLE_ADS_CLIENT_ID: "i", GOOGLE_ADS_CLIENT_SECRET: "s", GOOGLE_ADS_REFRESH_TOKEN: "r" });
    expect(c.google).toEqual({ clientId: "i", clientSecret: "s", refreshToken: "r" });
    expect(c.disabled).toEqual(["meta"]);
  });

  it("live with a partial Google set names the missing variables without echoing values", () => {
    expect(() => loadConfig({ ADS_PROVIDER: "live", GOOGLE_ADS_CLIENT_SECRET: "secret-value" })).toThrow(/GOOGLE_ADS_CLIENT_ID/);
    try {
      loadConfig({ ADS_PROVIDER: "live", GOOGLE_ADS_CLIENT_SECRET: "secret-value" });
    } catch (e) {
      expect(String(e)).not.toContain("secret-value");
    }
  });

  it("live with nothing configured is an error, and an unknown provider is rejected", () => {
    expect(() => loadConfig({ ADS_PROVIDER: "live" })).toThrow(/GOOGLE_ADS|META_ACCESS_TOKEN/);
    expect(() => loadConfig({ ADS_PROVIDER: "bogus" })).toThrow(/ADS_PROVIDER/);
  });
});
