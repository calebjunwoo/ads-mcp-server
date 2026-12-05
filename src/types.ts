export type Channel = "google" | "meta";

/** One campaign on one day, the same shape for every provider. */
export interface Row {
  date: string; // YYYY-MM-DD
  channel: Channel;
  account_id: string;
  campaign_id: string;
  campaign_name: string;
  currency: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversion_value: number;
}

export interface Totals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversion_value: number;
}

export interface Derived {
  ctr: number | null;
  cpc: number | null;
  cpa: number | null;
  roas: number | null;
}

export type AnomalyMetric = "spend" | "cpa" | "roas" | "ctr";
