import { plans } from "@stayguide/shared";

// Same plan limits as createProperty. Keep the oldest slots on downgrade,
// including drafts. The AI trial does not increase the property limit.
// Caller aliases the property as p. Never trust client-supplied plan or dates.
export const canPublish = `(
  EXISTS (
    SELECT 1 FROM users u WHERE u.id=p.owner_id
    AND (SELECT count(*) FROM properties earlier
         WHERE earlier.owner_id=p.owner_id AND (earlier.created_at, earlier.id)<(p.created_at,p.id))
       < CASE u.plan
         WHEN 'free' THEN ${plans.free.properties}
         WHEN 'starter' THEN ${plans.starter.properties}
         WHEN 'pro' THEN ${plans.pro.properties}
         WHEN 'manager' THEN ${plans.manager.properties}
         WHEN 'hotel' THEN ${plans.hotel.properties}
         ELSE 0 END
  ) OR EXISTS (
    SELECT 1 FROM commissioned_guide_hosting h
    WHERE h.owner_id=p.owner_id AND h.property_id=p.id AND h.status='active'
      AND h.starts_at<=now() AND now()<h.ends_at
  ) OR EXISTS (
    -- Only a signed, newly paid order can bridge publication to activation.
    SELECT 1 FROM commissioned_guide_orders o
    WHERE o.owner_id=p.owner_id AND o.property_id=p.id AND o.status='paid'
      AND o.payment_reference IS NOT NULL AND o.created_at<=now()
      AND now()<o.created_at + interval '12 months'
  )
)`;

// Scope all reconciliation to the requested slug, host or payment.
export const draftUncovered = `UPDATE properties p SET status='draft',
  data=jsonb_set(p.data,'{status}','"draft"'::jsonb), updated_at=now()
  WHERE p.status='published' AND NOT ${canPublish} AND `;
