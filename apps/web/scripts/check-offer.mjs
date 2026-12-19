// An enabled production offer must pass read-only checks before Vercel can promote it.
// Preview, CI and paused builds do not contact external services.
if (process.env.VERCEL_ENV === "production" && process.env.FOUNDING_FIVE_LIVE_ENABLED === "true") {
  let step = "configuration";
  try {
    const env = process.env;
    const version = "founding-five-usd-v1";
    if (env.NEXT_PUBLIC_APP_URL !== "https://www.getstayguide.com" ||
        env.STRIPE_EXPECTED_ACCOUNT_ID !== "acct_1Rdzf0G3wnn7CPRM" ||
        !/^(rk|sk)_live_/.test(env.STRIPE_SECRET_KEY || "") ||
        !/^whsec_.+/.test(env.STRIPE_WEBHOOK_SECRET || "") ||
        env.FOUNDING_FIVE_TERMS_VERSION !== version ||
        !env.FOUNDING_FIVE_TERMS_TEXT?.trim() || !env.AUTH_SECRET ||
        !env.RESEND_API_KEY || !(env.EMAIL_FROM || env.RESEND_FROM_EMAIL || env.RESEND_FROM) ||
        env.WALKTHROUGH_ENQUIRIES_ENABLED !== "true") throw new Error();
    step = "Stripe account";
    const { default: Stripe } = await import("stripe");
    const stripe = new Stripe(env.STRIPE_SECRET_KEY, { timeout: 10000, maxNetworkRetries: 1 });
    const account = await stripe.accounts.retrieve();
    if (account.id !== env.STRIPE_EXPECTED_ACCOUNT_ID || !account.charges_enabled) throw new Error();
    step = "live one-time USD price and product";
    const price = await stripe.prices.retrieve(env.STRIPE_FOUNDING_FIVE_PRICE_ID, { expand: ["product"] });
    if (price.currency !== "usd" || price.unit_amount !== 4900 || price.type !== "one_time" ||
        ![price, price.product].every(x => x.livemode && x.active && x.metadata?.offer === version &&
          x.metadata?.qa_only !== "true")) throw new Error();
    step = "database schema and offer capacity";
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(env.DATABASE_URL);
    const [row] = await sql.query("SELECT max_customers FROM founding_five_offer_capacity WHERE id=1");
    if (row?.max_customers !== 5) throw new Error();
    await sql.query("SELECT p.published_at,o.confirmation_email_sent_at,h.ends_at,r.status,e.id,s.id FROM properties p, commissioned_guide_orders o, commissioned_guide_hosting h, founding_five_offer_reservations r, property_walkthrough_enquiries e, property_sample_previews s LIMIT 0");
    console.log("Founding Five production checks passed.");
  } catch {
    console.error("Founding Five deployment stopped at " + step + ".");
    process.exit(1);
  }
}
