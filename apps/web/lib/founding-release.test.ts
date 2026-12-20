import { afterEach, expect, it, vi } from "vitest";
import { salesOpen, liveBilling, liveVersion, foundingOnly } from "./founding-live";
import { POST } from "../app/api/walkthrough/route";
const db = vi.hoisted(() => vi.fn());
const mail = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ query: db }));
vi.mock("@/lib/repo", () => ({ consumeRateLimit: async () => true }));
vi.mock("@/lib/mailer", () => ({ mailerConfigured: () => true, sendEmail: mail, supportEmail: "admin@example.test" }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

function configure() {
  for (const [key,value] of Object.entries({
    VERCEL_ENV:"production", NEXT_PUBLIC_APP_URL:"https://www.getstayguide.com",
    STRIPE_EXPECTED_ACCOUNT_ID:"acct_1Rdzf0G3wnn7CPRM", STRIPE_SECRET_KEY:"sk_live_mock",
    STRIPE_WEBHOOK_SECRET:"whsec_mock", STRIPE_FOUNDING_FIVE_PRICE_ID:"price_mockUSD",
    FOUNDING_FIVE_LIVE_ENABLED:"true", FOUNDING_FIVE_TERMS_VERSION:liveVersion,
    FOUNDING_FIVE_TERMS_TEXT:"Mock agreement", AUTH_SECRET:"mock", DATABASE_URL:"mock",
    RESEND_API_KEY:"mock", EMAIL_FROM:"mock@example.test"
  })) vi.stubEnv(key,value);
}

it("pauses new sales independently of fulfilment and rejects a QA price", () => {
  configure();
  expect(salesOpen()).toBe(true);
  expect(foundingOnly()).toBe(true);
  vi.stubEnv("FOUNDING_FIVE_TERMS_TEXT"," ");
  expect(salesOpen()).toBe(false);
  expect(liveBilling()).toBe(true);
  vi.stubEnv("STRIPE_FOUNDING_FIVE_PRICE_ID","price_1UoMP7G3wnn7CPRMdKlnVKVF");
  expect(liveBilling()).toBe(false);
});

it("accepts samples only on the configured production origin with explicit opt-in", async () => {
  configure();
  const req = () => new Request("https://www.getstayguide.com/api/walkthrough", {
    method:"POST", headers:{origin:"https://www.getstayguide.com"},
    body: JSON.stringify({name:"Test Host",email:"host@example.test",propertyName:"Test House",propertyUrl:"https://example.test/house"})
  });
  vi.stubEnv("WALKTHROUGH_ENQUIRIES_ENABLED","false");
  expect((await POST(req())).status).toBe(503);
  vi.stubEnv("WALKTHROUGH_ENQUIRIES_ENABLED","true");
  vi.stubEnv("NEXT_PUBLIC_APP_URL","https://wrong.example.test");
  expect((await POST(req())).status).toBe(503);
  expect(db).not.toHaveBeenCalled();
  vi.stubEnv("NEXT_PUBLIC_APP_URL","https://www.getstayguide.com");
  db.mockResolvedValueOnce([]).mockResolvedValueOnce([{id:"sample"}]).mockResolvedValueOnce([]);
  expect((await POST(req())).status).toBe(201);
  expect(mail).toHaveBeenCalledTimes(2);
});
