import { ukQaAccount, ukQaPrice, ukAgreement } from "./uk-founding-qa";

export const liveVersion = "founding-five-gbp-v1";
export function liveBilling() {
  const env = process.env;
  return env.VERCEL_ENV === "production" &&
    env.NEXT_PUBLIC_APP_URL === "https://www.getstayguide.com" &&
    env.STRIPE_EXPECTED_ACCOUNT_ID === ukQaAccount &&
    /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? "") &&
    /^whsec_.+/.test(env.STRIPE_WEBHOOK_SECRET ?? "") &&
    /^price_[A-Za-z0-9]+$/.test(env.STRIPE_FOUNDING_FIVE_PRICE_ID ?? "") &&
    env.STRIPE_FOUNDING_FIVE_PRICE_ID !== ukQaPrice;
}

// Sales can be paused without stopping signed events, refunds or fulfilment.
export function salesOpen() {
  return liveBilling() && process.env.FOUNDING_FIVE_LIVE_ENABLED === "true" &&
    process.env.FOUNDING_FIVE_TERMS_VERSION === liveVersion &&
    Boolean(process.env.FOUNDING_FIVE_TERMS_TEXT?.trim() && process.env.DATABASE_URL &&
      process.env.RESEND_API_KEY && (process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || process.env.RESEND_FROM));
}
export function offer(live: boolean) {
  return live ? { price: process.env.STRIPE_FOUNDING_FIVE_PRICE_ID!, agreement: liveVersion, qa: "false" }
    : { price: ukQaPrice, agreement: ukAgreement, qa: "true" };
}
type Item = { livemode: boolean; active: boolean; metadata: Record<string,string> };
export function matchesOffer(price: Item & { currency: string; unit_amount: number | null; recurring: unknown }, product: Item, live: boolean) {
  if (price.livemode !== live || product.livemode !== live || !product.active || !price.active ||
      price.currency !== "gbp" || price.unit_amount !== 4900 || price.recurring) return false;
  return live ? [price, product].every(item => item.metadata?.offer === liveVersion && item.metadata?.qa_only !== "true")
    : price.metadata?.qa_only === "true" && product.metadata?.qa_only === "true" && product.metadata?.environment === "test_mode_only";
}

// Enabling the UK offer must not enable unrelated live products.
export function foundingOnly() {
  return /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? "") &&
    Boolean(process.env.STRIPE_FOUNDING_FIVE_PRICE_ID);
}
