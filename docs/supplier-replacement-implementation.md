# VerifyFlow supplier scope

Status: Dynadot domain integration work in progress. No production deployment or live supplier orders are enabled by this work.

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
- Keep domain purchase, transfer and renewal checkout disabled until the Dynadot order lifecycle and webhook reconciliation are implemented and tested. Never fall back to NameSilo.

## Other service categories
- RDP, hosting and VPS are manual fulfilment. Use the existing manual-service/order workflow and admin controls; do not create ResellersPanel or Cloudzy supplier calls.
- Openprovider and JAP remain the only other approved supplier integrations. Keep their existing customer/service records and working flows intact while completing their approved integrations.
- Do not use Bitcall or alter its API client or credentials unless the user explicitly requests it.

## Safety and release
- Keep all supplier credentials server-side in environment variables. Never log secrets or raw authentication payloads.
- Do not place real supplier orders, debit customer wallets, or run destructive database changes during tests.
- Preserve existing customer records and service history. Cancelling a supplier means stopping new supplier calls/orders; it does not authorize deleting customer data.
- No intermediate production deployment. Complete the approved work, run the full regression suite, and prepare one final production release.
