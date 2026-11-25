# VerifyFlow supplier scope

Status: Dynadot REST client, guarded domain checkout handlers, webhook reconciliation and isolated PostgreSQL regression tests are implemented on the feature branch. No production migration, production deployment or live supplier order has been performed.

## Approved supplier boundaries
- **Dynadot:** the sole domain supplier for every domain operation: availability/search, pricing, registration, transfer-in, renewal, status and webhook reconciliation.
- **Openprovider:** approved Openprovider services only.
- **JAP (JustAnotherPanel):** approved SMM services only.
- **RDP, hosting and VPS:** manually sourced, fulfilled and managed by the user. Do not connect a third-party supplier or automatic supplier ordering for these categories.
- **ResellersPanel and NameSilo:** cancelled. Do not add, call, configure, or route new orders to either supplier.
- **RDP Monster, Cloudzy and Bitcall:** excluded from new supplier integrations. Do not enable or re-enable their new catalogues or ordering.

## Domain integration requirements
- Use Dynadot REST API v2 at `https://api.dynadot.com/`; do not use the legacy API.
- Use the API key and secret, Bearer authentication, and the documented HMAC-SHA256 request signature.
- Implement availability/search, TLD pricing, registration, transfer-in, renewal, transfer/order status and webhook reconciliation through Dynadot only.
- Verify supplier quotes server-side before checkout. Preserve atomic wallet debit, checkout idempotency, order state transitions and fulfilment protections.
- Persist Dynadot supplier order identifiers and reconcile webhook events idempotently against the matching local order. Never mark an order complete based only on a domain name or an unmatched event.
- Registration, transfer-in and renewal now route to dedicated Dynadot handlers only. Each requires both `DYNADOT_COMMERCE_ENABLED=true` and `VERIFYFLOW_LIVE_ORDERS_ENABLED=true`; Preview is always blocked. Do not set the production launch flags until Dynadot sandbox tests confirm each operation and webhook lifecycle end to end. Never fall back to NameSilo.
- The wallet debit, local order and wallet payment record are committed atomically before a single supplier submission. Clear supplier rejections are refunded idempotently; timeouts, network failures and ambiguous `409` conflicts remain processing for reconciliation and are not retried or refunded automatically.
- Customer order refresh polls the exact Dynadot supplier order ID, then reuses the same webhook reconciliation worker. It exposes registration/transfer/renewal results, checks the post-renewal expiration date, and keeps retired NameSilo order history without contacting NameSilo.
- Persist only the flag that registrant details were provided; do not put registrant contact PII or transfer authorization codes into checkout metadata.

## Other service categories
- RDP, hosting and VPS are manual fulfilment. Use the existing manual-service/order workflow and admin controls; do not create ResellersPanel or Cloudzy supplier calls.
- Openprovider and JAP remain the only other approved supplier integrations. Keep their existing customer/service records and working flows intact while completing their approved integrations.
- Do not use Bitcall or alter its API client or credentials unless the user explicitly requests it.

## Safety and release
- Keep all supplier credentials server-side in environment variables. Never log secrets or raw authentication payloads.
- GitHub Actions runs the migration and checkout regression tests against a disposable PostgreSQL 17 service. Tests mock Dynadot responses and cover wallet debits, same-domain idempotency, definite rejection/refund, ambiguous conflict, and timeout holds; they do not create real supplier orders or customer charges.
- Migrations 027-029 create webhook event storage, reconciliation fields, and preserve all existing approved order types while supporting Dynadot. Migration 026 already adds `wallet` as a payment provider; do not duplicate that migration.
- Preserve existing customer records and service history. Cancelling a supplier means stopping new supplier calls/orders; it does not authorize deleting customer data.
- No intermediate production deployment. Complete the approved work, run the full regression suite, and prepare one final production release.
