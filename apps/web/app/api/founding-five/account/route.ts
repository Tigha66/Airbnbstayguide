import { salesOpen, liveVersion } from "@/lib/founding-live";
import { requireHost } from "@/lib/session";
import { ukQaConfigured } from "@/lib/uk-founding-qa";
import { NextResponse } from "next/server";
import { assertStripeAccountIdentity, StripeAccountIdentityError } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/** SSO-protected, read-only check for the isolated Founding Five Preview Stripe account. */
export async function GET() {
  if (!ukQaConfigured() && !salesOpen())
    return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (salesOpen()) {
    const host = await requireHost();
    if ("response" in host) return host.response;
  }
  try {
    const account = await assertStripeAccountIdentity();
    return NextResponse.json(
      { verified: true, livemode: account.livemode, ...(account.livemode ? { agreement: liveVersion, terms: process.env.FOUNDING_FIVE_TERMS_TEXT } : { accountId: account.id }) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const diagnosticCode = error instanceof StripeAccountIdentityError
      ? error.code
      : "unexpected_identity_check_failure";
    const stripeStatus = error instanceof StripeAccountIdentityError
      ? error.stripeStatus
      : undefined;
    const responseContentType = error instanceof StripeAccountIdentityError
      ? error.responseContentType
      : undefined;
    const responseHasId = error instanceof StripeAccountIdentityError
      ? error.responseHasId
      : undefined;
    // Log only response metadata; never log keys, account payloads or Stripe response bodies.
    console.error("[stripe] account identity check failed", {
      diagnosticCode,
      stripeStatus,
      responseContentType,
      responseHasId,
    });
    return NextResponse.json(
      { verified: false, error: "Stripe account identity verification failed", diagnosticCode },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
