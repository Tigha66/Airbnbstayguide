/** Public Stripe identifiers for the isolated USD QA offer. No live fallback. */
export const ukQaAccount = "acct_1Rdzf0G3wnn7CPRM";
export const ukQaPrice = "price_1UoMP7G3wnn7CPRMdKlnVKVF";
export const ukAgreement = "founding-five-qa-usd-v2";

export function ukQaConfigured() {
  return process.env.VERCEL_ENV === "preview" &&
    process.env.FOUNDING_FIVE_QA_ENABLED === "true" &&
    process.env.STRIPE_EXPECTED_ACCOUNT_ID === ukQaAccount &&
    process.env.STRIPE_FOUNDING_FIVE_QA_PRICE_ID === ukQaPrice &&
    Boolean(process.env.STRIPE_WEBHOOK_SECRET);
}
