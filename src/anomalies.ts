import { derive, sumRows } from "./metrics.js";
import type { AnomalyMetric, Row } from "./types.js";

export interface Anomaly {
  date: string;
  campaign_id: string;
  campaign_name: string;
  metric: AnomalyMetric;
  observed: number;
  expected: number;
  score: number;
}

export const DEFAULT_SENSITIVITY = 3.5;
export const WINDOW_DAYS = 14;
export const MIN_HISTORY_DAYS = 7;
/** Ad accounts swing with the weekday and with small-number noise, so the scale never drops below 10% of the baseline. */
export const MIN_RELATIVE_SCALE = 0.1;

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

function value(rows: Row[], metric: AnomalyMetric): number | null {
  const t = sumRows(rows);
  return metric === "spend" ? t.spend : derive(t)[metric];
}

export function findAnomalies(
  rows: Row[],
  opts: { metric: AnomalyMetric; sensitivity?: number },
): { anomalies: Anomaly[]; skipped: Array<{ campaign_id: string; reason: string }> } {
  const threshold = opts.sensitivity ?? DEFAULT_SENSITIVITY;
  const byCampaign = new Map<string, Row[]>();
  for (const r of rows) byCampaign.set(r.campaign_id, [...(byCampaign.get(r.campaign_id) ?? []), r]);

  const anomalies: Anomaly[] = [];
  const skipped: Array<{ campaign_id: string; reason: string }> = [];

  for (const [campaignId, campaignRows] of byCampaign) {
    const byDate = new Map<string, Row[]>();
    for (const r of campaignRows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    const days = [...byDate.keys()].sort().map((date) => ({ date, v: value(byDate.get(date)!, opts.metric), rows: byDate.get(date)! }));

    const defined = days.filter((d) => d.v !== null).length;
    if (defined <= MIN_HISTORY_DAYS) {
      skipped.push({
        campaign_id: campaignId,
        reason: `Needs at least ${MIN_HISTORY_DAYS} prior days with a defined ${opts.metric}; only ${defined} such days in ${days.length} days of data.`,
      });
      continue;
    }

    days.forEach((d, i) => {
      if (d.v === null) return; // undefined ratio (e.g. zero conversions): nothing to compare
      const cutoff = Date.parse(`${d.date}T00:00:00Z`) - WINDOW_DAYS * 86_400_000; // previous 14 calendar days
      const prior = days.slice(0, i).filter((x) => Date.parse(`${x.date}T00:00:00Z`) >= cutoff).map((x) => x.v).filter((v): v is number => v !== null);
      if (prior.length < MIN_HISTORY_DAYS) return;
      const med = median(prior);
      const mad = median(prior.map((v) => Math.abs(v - med)));
      const floor = med === 0 ? 1e-9 : Math.abs(med) * MIN_RELATIVE_SCALE;
      const scale = Math.max(1.4826 * mad, floor);
      const score = (d.v - med) / scale;
      if (Math.abs(score) >= threshold) {
        anomalies.push({
          date: d.date, campaign_id: campaignId, campaign_name: d.rows[0]!.campaign_name, metric: opts.metric,
          observed: round(d.v), expected: round(med), score: round(score),
        });
      }
    });
  }
  anomalies.sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  return { anomalies, skipped };
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;
