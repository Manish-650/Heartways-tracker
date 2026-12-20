import "server-only";

export interface FxQuote {
  rate: string; // INR per 1 USD
  date: string; // the date the rate is for
  source: string;
}

const cache = new Map<string, { quote: FxQuote; at: number }>();

/**
 * USD→INR reference rate from Frankfurter (free, no key; central-bank reference rates).
 * It's a starting value only: the person can always type their own rate, and should enter the rupees
 * their bank actually charged when they know it.
 */
export async function getUsdInr(date?: string): Promise<FxQuote> {
  const key = date ?? "latest";
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (date ? 24 : 1) * 3600_000) return hit.quote;

  const url = new URL("https://api.frankfurter.dev/v2/rate/usd/inr");
  if (date) url.searchParams.set("date", date);
  const res = await fetch(url, { signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!res.ok) throw new Error(`Rate service answered ${res.status}`);
  const j = (await res.json()) as Record<string, unknown>;
  // Accept both the v2 single-rate shape ({ rate, date }) and the classic ({ rates: { INR }, date }).
  const raw = (j.rate ?? (j.rates as Record<string, unknown> | undefined)?.INR) as number | string | undefined;
  const rate = Number(raw);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("Rate service returned no USD→INR rate");
  const quote: FxQuote = { rate: rate.toFixed(4), date: String(j.date ?? date ?? ""), source: "frankfurter" };
  cache.set(key, { quote, at: Date.now() });
  return quote;
}
