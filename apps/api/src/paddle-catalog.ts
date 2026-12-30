import { findPrice } from "@proofcore/billing";

export type PaddleCatalogPeriod = "monthly" | "yearly";

export interface PaddleCatalogPrice {
  priceId: string;
  planKey: string;
  period: PaddleCatalogPeriod;
  currency: string;
  /** USD base amount in minor units, for Paddle-managed billing summaries. */
  amountMinor?: string;
}

/**
 * The single price list sold through Paddle.
 *
 * Card and PayPal purchases use the same plans, periods and USD amounts as the plan
 * table's featured USD column — there is no second grid. Only the identifiers differ,
 * because Paddle prices live in Paddle. Every entry is checked against the catalogue
 * at import time, so a Paddle price can never drift from the plan table.
 */
const PADDLE_PRICE_IDS: Record<string, Record<PaddleCatalogPeriod, string>> = {
  starter: {
    monthly: "pri_01mb34wq5cppvdj8f110a23hs7",
    yearly: "pri_01mb34wqexj9ydbqa99etggfwb",
  },
  developer: {
    monthly: "pri_01mb34wr24emdhf9c30dw1yxy6",
    yearly: "pri_01mb34wrjgztk44b3h017gnbhe",
  },
  team: {
    monthly: "pri_01mb34ws7ya56q0tjscfxfgd04",
    yearly: "pri_01mb34wsh0hqjvtjtgjrfmf1n8",
  },
  agency: {
    monthly: "pri_01mb34wta2jja35jf0s5mshqrd",
    yearly: "pri_01mb34wtjvfba0z2hhe8f2r97j",
  },
};

export const PADDLE_CATALOG_PRICES: readonly PaddleCatalogPrice[] = Object.entries(
  PADDLE_PRICE_IDS
).flatMap(([planKey, periods]) =>
  (Object.entries(periods) as [PaddleCatalogPeriod, string][]).map(([period, priceId]) => {
    const price = findPrice(planKey, "USD", period);
    if (!price) {
      throw new Error(
        `Paddle catalogue price ${planKey}/${period} has no USD price in the plan table.`
      );
    }
    return {
      priceId,
      planKey,
      period,
      currency: price.currency,
      amountMinor: price.minor.toString(),
    };
  })
);

const BY_ID = new Map(PADDLE_CATALOG_PRICES.map((price) => [price.priceId, price]));
const BY_PLAN = new Map(
  PADDLE_CATALOG_PRICES.map((price) => [`${price.planKey}:${price.period}`, price])
);

export function paddlePriceById(priceId: string): PaddleCatalogPrice | null {
  return BY_ID.get(priceId) ?? null;
}

export function paddlePriceFor(
  planKey: string,
  period: PaddleCatalogPeriod
): PaddleCatalogPrice | null {
  return BY_PLAN.get(`${planKey}:${period}`) ?? null;
}

/** Price identifiers by plan, for the billing page. No price ID is hardcoded in the web app. */
export function paddlePricesForDisplay(): Record<string, Record<PaddleCatalogPeriod, string>> {
  const out: Record<string, Record<PaddleCatalogPeriod, string>> = {};
  for (const price of PADDLE_CATALOG_PRICES) {
    let entry = out[price.planKey];
    if (!entry) {
      entry = { monthly: "", yearly: "" };
      out[price.planKey] = entry;
    }
    entry[price.period] = price.priceId;
  }
  return out;
}
