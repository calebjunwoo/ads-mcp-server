import type { Account, Provider, RowQuery } from "./provider.js";
import type { AnomalyMetric, Channel, Row } from "./types.js";
import { eachDate } from "./validate.js";

interface CampaignDef {
  id: string;
  name: string;
  spend: number; // typical daily spend in account currency
  cpm: number; // cost per 1000 impressions
  ctr: number;
  cvr: number; // conversions per click
  aov: number; // conversion value per conversion
}

interface AccountDef extends Account {
  campaigns: CampaignDef[];
}

const ACCOUNTS: AccountDef[] = [
  {
    channel: "google", id: "1112223330", name: "Demo Google Account (USD)", currency: "USD",
    campaigns: [
      { id: "G1-brand", name: "Brand Search", spend: 180, cpm: 18, ctr: 0.065, cvr: 0.12, aov: 85 },
      { id: "G1-generic", name: "Generic Search", spend: 520, cpm: 12, ctr: 0.022, cvr: 0.035, aov: 85 },
      { id: "G1-shop", name: "Shopping", spend: 410, cpm: 9, ctr: 0.014, cvr: 0.03, aov: 70 },
      { id: "G1-pmax", name: "Performance Max", spend: 360, cpm: 8, ctr: 0.011, cvr: 0.025, aov: 75 },
    ],
  },
  {
    channel: "google", id: "1112223331", name: "Demo Google Account (EUR)", currency: "EUR",
    campaigns: [
      { id: "G2-brand", name: "Brand Search", spend: 120, cpm: 15, ctr: 0.06, cvr: 0.11, aov: 70 },
      { id: "G2-generic", name: "Generic Search", spend: 340, cpm: 11, ctr: 0.02, cvr: 0.033, aov: 70 },
      { id: "G2-pmax", name: "Performance Max", spend: 250, cpm: 7, ctr: 0.011, cvr: 0.024, aov: 65 },
    ],
  },
  {
    channel: "meta", id: "2223334440", name: "Demo Meta Account (USD)", currency: "USD",
    campaigns: [
      { id: "M1-prospect", name: "Prospecting Lookalike", spend: 600, cpm: 11, ctr: 0.012, cvr: 0.02, aov: 80 },
      { id: "M1-retarget", name: "Retargeting", spend: 240, cpm: 14, ctr: 0.02, cvr: 0.05, aov: 80 },
      { id: "M1-catalog", name: "Advantage Catalog", spend: 450, cpm: 10, ctr: 0.013, cvr: 0.028, aov: 75 },
    ],
  },
  {
    channel: "meta", id: "2223334441", name: "Demo Meta Account (EUR)", currency: "EUR",
    campaigns: [
      { id: "M2-prospect", name: "Prospecting Broad", spend: 380, cpm: 9, ctr: 0.011, cvr: 0.02, aov: 65 },
      { id: "M2-retarget", name: "Retargeting", spend: 160, cpm: 12, ctr: 0.019, cvr: 0.048, aov: 65 },
    ],
  },
];

export interface SyntheticAnomaly {
  channel: Channel;
  account_id: string;
  campaign_id: string;
  date: string;
  metric: AnomalyMetric;
}

/** Injected on purpose, so tools have something real to find. Same for every seed. */
export const SYNTHETIC_ANOMALIES: SyntheticAnomaly[] = [
  { channel: "google", account_id: "1112223330", campaign_id: "G1-generic", date: "2026-11-10", metric: "spend" },
  { channel: "meta", account_id: "2223334440", campaign_id: "M1-prospect", date: "2026-11-18", metric: "cpa" },
  { channel: "google", account_id: "1112223330", campaign_id: "G1-shop", date: "2026-11-24", metric: "ctr" },
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const jitter = (rand: () => number, spread: number) => 1 + (rand() * 2 - 1) * spread;

function makeRow(seed: number, acc: AccountDef, c: CampaignDef, date: string): Row {
  const rand = mulberry32(hash(`${seed}|${c.id}|${date}`)); // per campaign-day: independent of the range asked for
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const season = weekday === 0 || weekday === 6 ? 0.85 : 1;
  let spend = c.spend * season * jitter(rand, 0.1);
  const impressions = (spend / c.cpm) * 1000 * jitter(rand, 0.08);
  let clicks = impressions * c.ctr * jitter(rand, 0.1);
  let conversions = clicks * c.cvr * jitter(rand, 0.12);

  for (const an of SYNTHETIC_ANOMALIES) {
    if (an.campaign_id !== c.id || an.date !== date) continue;
    if (an.metric === "spend") spend *= 5;
    if (an.metric === "cpa") conversions *= 0.05;
    if (an.metric === "ctr") clicks *= 0.25;
  }
  conversions = Math.round(conversions);
  return {
    date, channel: acc.channel, account_id: acc.id, campaign_id: c.id, campaign_name: c.name, currency: acc.currency,
    spend: Math.round(spend * 100) / 100,
    impressions: Math.round(impressions),
    clicks: Math.round(clicks),
    conversions,
    conversion_value: Math.round(conversions * c.aov * jitter(rand, 0.1) * 100) / 100,
  };
}

export function createSyntheticProvider(seed = 7): Provider {
  return {
    async listAccounts(channel) {
      return ACCOUNTS.filter((a) => !channel || a.channel === channel).map(({ campaigns: _campaigns, ...account }) => {
        void _campaigns;
        return account;
      });
    },
    async fetchRows(q: RowQuery) {
      const acc = ACCOUNTS.find((a) => a.channel === q.channel && a.id === q.accountId);
      if (!acc) throw new Error(`Unknown ${q.channel} account ${q.accountId}. Call list_accounts to see what is available.`);
      const rows: Row[] = [];
      for (const date of eachDate(q.startDate, q.endDate)) for (const c of acc.campaigns) rows.push(makeRow(seed, acc, c, date));
      return rows;
    },
  };
}
