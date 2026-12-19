import { it, expect, vi } from "vitest";
import { getPublishedProperty, getOwnedProperty, updateProperty } from "./repo";
import Stripe from "stripe";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { setQueryOverride, query, splitStatements } from "./db";
import { POST as checkout } from "../app/api/founding-five/checkout/route";
import { POST as hook } from "../app/api/stripe/webhook/route";
import { POST as fulfill } from "../app/api/founding-five/fulfill/route";
const state = vi.hoisted(() => ({
  live: false,
  owner: crypto.randomUUID(),
  count: 0,
  session: {} as Record<string, unknown>,
  pi: {} as Record<string, unknown>,
  mail: vi.fn(),
  price: {
    id: "price_1UoMP7G3wnn7CPRMdKlnVKVF",
    active: true,
    livemode: false,
    currency: "usd",
    unit_amount: 4900,
    recurring: null,
    product: "prod_Vq2UwT1uWDxxCl",
    metadata: { qa_only: "true" },
  },
  product: {
    id: "prod_Vq2UwT1uWDxxCl",
    active: true,
    livemode: false,
    metadata: { environment: "test_mode_only", qa_only: "true" },
  },
}));
vi.mock("@/lib/session", () => ({
  requireHost: async () => ({
    user: { id: state.owner, email: "qa@example.test", emailVerified: true },
  }),
}));
vi.mock("@/lib/mailer", () => ({ sendEmail: state.mail }));
vi.mock("@/lib/stripe", async (importOriginal) => {
  const real = await importOriginal<typeof import("./stripe")>();
  const sdk = await import("stripe");
  return {
    ...real,
    stripeConfigured: () => true,
    stripeLiveMode: () => state.live,
    assertStripeAccountIdentity: async () => ({
      id: "acct_1Rdzf0G3wnn7CPRM",
      livemode: state.live,
    }),
    appUrl: () => "https://qa.example.test",
    stripeClient: () => ({
      webhooks: sdk.default.webhooks,
      prices: { retrieve: async () => state.price },
      products: { retrieve: async () => state.product },
      paymentIntents: { retrieve: async () => state.pi },
      checkout: {
        sessions: {
          create: async (o: {
            payment_intent_data: { metadata: Record<string, string> };
          }) => {
            state.count++;
            state.pi = {
              id: "pi_test_uk" + state.count,
              status: "succeeded",
              metadata: o.payment_intent_data.metadata,
              amount_received: 4900,
              currency: "usd",
              livemode: state.live,
            };
            return (state.session = {
              ...o,
              livemode: state.live,
              url: "https://qa.example.test/checkout",
              status: "open",
              id: "cs_test_uk_123456789" + state.count,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            });
          },
          retrieve: async () => state.session,
          listLineItems: async () => ({
            data: [
              {
                price: state.price,
                quantity: 1,
                amount_total: 4900,
                currency: "usd",
              },
            ],
          }),
        },
      },
    }),
  };
});
it.each([false, true])("USD checkout with mocked Stripe live=%s, signed webhook, 12-month grant and full refund", async (live) => {
  state.live = live;
  state.count = 0;
  state.mail.mockClear();
  state.price.livemode = state.product.livemode = live;
  const agreement = "founding-five-usd-v1";
  state.price.id = live ? "price_mockProduction" : "price_1UoMP7G3wnn7CPRMdKlnVKVF";
  Object.assign(state.price.metadata, { offer: agreement, qa_only: String(!live) });
  Object.assign(state.product.metadata, { offer: agreement, qa_only: String(!live), environment: live ? "production" : "test_mode_only" });
  const pg = new PGlite();
  setQueryOverride(
    async (sql, p) =>
      (await pg.query(sql, p)).rows as Record<string, unknown>[],
  );
  for (const sql of splitStatements(
    readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"),
  ))
    await pg.exec(sql);
  await query(
    "insert into users(id,email,plan) values($1,'qa@example.test','free')",
    [state.owner],
  );
  await query(
    "insert into properties(id,owner_id,slug,status,data,published_at) values('ukqa',$1,'ukqa','published','{}','2026-12-12T00:00:00Z')",
    [state.owner],
  );
  const secret = "whsec_" + crypto.randomUUID();
  const config = {
    VERCEL_ENV: live ? "production" : "preview",
    NEXT_PUBLIC_APP_URL: "https://www.getstayguide.com",
    STRIPE_SECRET_KEY: live ? "sk_live_fake" : "sk_test_fake",
    STRIPE_FOUNDING_FIVE_PRICE_ID: state.price.id,
    FOUNDING_FIVE_TERMS_VERSION: agreement,
    FOUNDING_FIVE_TERMS_TEXT: "Mock terms",
    FOUNDING_FIVE_LIVE_ENABLED: String(live),
    RESEND_API_KEY: "mock",
    EMAIL_FROM: "mock@example.test",
    DATABASE_URL: "mock",
    FOUNDING_FIVE_QA_ENABLED: "true",
    STRIPE_WEBHOOK_SECRET: secret,
    STRIPE_EXPECTED_ACCOUNT_ID: "acct_1Rdzf0G3wnn7CPRM",
    STRIPE_FOUNDING_FIVE_QA_PRICE_ID: state.price.id,
  };
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
  const req = (obj: unknown) =>
    new Request("https://qa.example.test/", {
      method: "POST",
      body: JSON.stringify(obj),
    });
  const start = () =>
    checkout(req({ propertyId: "ukqa", ...(live ? {acceptedVersion: agreement} : {qaAgreementAccepted: true}) }));
  vi.stubEnv("STRIPE_EXPECTED_ACCOUNT_ID", "wrong");
  expect((await start()).status).toBe(503);
  vi.stubEnv("STRIPE_EXPECTED_ACCOUNT_ID", config.STRIPE_EXPECTED_ACCOUNT_ID);
  vi.stubEnv("VERCEL_ENV", live ? "preview" : "production");
  expect((await start()).status).toBe(503);
  vi.stubEnv("VERCEL_ENV", config.VERCEL_ENV);
  if (live) {
    expect((await checkout(req({propertyId:"ukqa", qaAgreementAccepted:true}))).status).toBe(400);
    vi.stubEnv("FOUNDING_FIVE_LIVE_ENABLED","false");
    expect((await start()).status).toBe(503);
    vi.stubEnv("FOUNDING_FIVE_LIVE_ENABLED","true");
  }
  state.price.currency = "gbp";
  expect((await start()).status).toBe(503);
  state.price.currency = "usd";
  const first = await start();
  expect(first.status, await first.text()).toBe(200);
  expect(state.session.mode).toBe("payment");
  expect(state.session.adaptive_pricing).toEqual({enabled:false});
  expect(state.session.allowed_payment_method_types).toEqual(["card"]);
  expect(state.session.line_items).toEqual([
    { price: state.price.id, quantity: 1 },
  ]);
  expect((await (await start()).json()).reused).toBe(true);
  expect(state.count).toBe(1);
  Object.assign(state.session, {
    payment_intent: state.pi.id,
    status: "complete",
    payment_status: "paid",
    amount_total: 4900,
    currency: "usd",
  });
  const activate = () =>
    fulfill(req({ sessionId: state.session.id, locale: "en" }));
  expect((await start()).status).toBe(409);
  expect((await activate()).status).toBe(409);
  const send = (id: string, type: string, object: unknown, valid = true) => {
    const payload = JSON.stringify({
      id,
      type,
      created: 1797076800,
      livemode: state.live,
      data: { object },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret: valid ? secret : "wrong",
    });
    return hook(
      new Request("https://qa.example.test/", {
        method: "POST",
        body: payload,
        headers: { "stripe-signature": signature },
      }),
    );
  };
  const paid = (valid = true) =>
    send("evt_paid", "checkout.session.completed", state.session, valid);
  expect((await paid(false)).status).toBe(400);
  expect((await (await paid()).json()).result).toBe(
    "commissioned_hosting:paid",
  );
  expect((await (await paid()).json()).result).toBe("duplicate");
  expect((await start()).status).toBe(409);
  const active = await activate();
  expect(await active.json()).toMatchObject({ activated: true });
  expect(
    await query(
      "select ends_at=starts_at + interval '12 months' as full_term from commissioned_guide_hosting",
    ),
  ).toEqual([{ full_term: true }]);
  expect((await (await activate()).json()).idempotent).toBe(true);
  expect(state.mail).toHaveBeenCalledTimes(1);
  expect(state.mail.mock.calls[0][0].text).toContain("$49 USD");
  expect(await query("select plan,stripe_subscription_id from users")).toEqual([
    { plan: "free", stripe_subscription_id: null },
  ]);
  expect(
    (
      await send("evt_refund", "charge.refunded", {
        id: "ch_test",
        refunded: true,
        payment_intent: state.pi.id,
        amount: 4900,
        amount_refunded: 4900,
      })
    ).status,
  ).toBe(200);
  for (const table of [
    "commissioned_guide_orders",
    "commissioned_guide_hosting",
    "founding_five_offer_reservations",
  ])
    expect(await query("select status from " + table)).toEqual([
      { status: "refunded" },
    ]);
  expect((await activate()).status).toBe(409);
  // Return the purchased guide to draft even if a Free slot exists.
  expect(await getPublishedProperty("ukqa")).toBeNull();
  expect((await getOwnedProperty(state.owner, "ukqa"))?.status).toBe("draft");
  await query(
    "insert into properties(id,owner_id,slug,status,data,created_at) values('first',$1,'first','published','{}',now()-interval '1 day')",
    [state.owner],
  );
  expect(await getPublishedProperty("ukqa")).toBeNull();
  const draft = await getOwnedProperty(state.owner, "ukqa");
  expect(draft?.status).toBe("draft");
  const publish = () =>
    updateProperty(state.owner, "ukqa", { ...draft!, status: "published" });
  expect(await publish()).toBeNull();
  expect(await getPublishedProperty("first")).not.toBeNull();
  // A different valid purchase can replace the refunded grant.
  expect((await start()).status).toBe(200);
  Object.assign(state.session, {
    payment_intent: state.pi.id,
    status: "complete",
    payment_status: "paid",
    amount_total: 4900,
    currency: "usd",
  });
  expect(
    (await send("evt_second", "checkout.session.completed", state.session))
      .status,
  ).toBe(200);
  expect(await publish()).not.toBeNull();
  expect((await activate()).status).toBe(200);
  expect(await getPublishedProperty("ukqa")).not.toBeNull();
  await send("evt_partial", "charge.refunded", {
    id: "ch_second",
    refunded: false,
    payment_intent: state.pi.id,
  });
  expect(await getPublishedProperty("ukqa")).not.toBeNull();
  await send("evt_second_refund", "charge.refunded", {
    id: "ch_second",
    refunded: true,
    payment_intent: state.pi.id,
  });
  expect(await query("select status from properties where id='ukqa'")).toEqual([
    { status: "draft" },
  ]);
  expect(await getPublishedProperty("ukqa")).toBeNull();
  setQueryOverride(null);
  vi.unstubAllEnvs();
  await pg.close();
});
