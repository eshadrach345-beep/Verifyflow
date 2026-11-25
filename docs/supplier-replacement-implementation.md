# VerifyFlow supplier replacement implementation

Status: preparation only; no production supplier calls or live fulfilment are enabled by this work.

## Approved scope
- Replace the new NameSilo domain catalogue, search, registration, transfer and renewal paths with Dynadot REST API v2. Keep NameSilo's existing customer-domain management and records intact.
- Replace manually listed hosting and SSL products with ResellersPanel catalogue and ordering.
- Replace new Cloudzy VPS catalogue and ordering with ResellersPanel.
- Integrate an RDP supplier for RDP products only. RDP Monster is pending confirmation of API access and documentation; do not select a substitute without explicit user approval.
- Hide NameSilo and Cloudzy from new customer catalogues while retaining their existing service records and management paths.
- Preserve VerifyFlow markup, wallet-only customer checkout, idempotency, fulfilment queue protections, and existing categories.
- Bitcall is excluded. Do not re-enable its catalogue, use its API, or alter its existing client/credentials.

## Provider boundaries
- Dynadot: new domain availability, pricing, registration, transfer, renewal and registrar webhook events.
- ResellersPanel: shared hosting, SSL certificates, and VPS only. It is not an approved domain provider.
- RDP provider: RDP products only; it must not be used for generic VPS.
- NameSilo and Cloudzy: legacy service management only for previously purchased customer resources until those resources are safely migrated or expire.

## Integration design requirements
1. Add a dedicated ResellersPanel API client. Use the documented API authentication and response format; parse serialized responses safely without eval or dynamic code execution.
2. Keep all supplier credentials in Vercel encrypted environment variables. Never log credentials or raw authentication payloads.
3. Build catalogues from live supplier data. Validate required IDs, currency, billing terms, stock/availability and supplier cost before displaying an orderable item.
4. Apply VerifyFlow's existing retail-pricing/markup function to supplier cost. Do not trust client-submitted prices; re-quote server-side before creating an order.
5. Create supplier orders only after a successful atomic VerifyFlow wallet payment. Store supplier request identifiers and idempotency metadata. Treat timeouts after mutations as unknown outcomes and reconcile before retrying to avoid duplicate purchases.
6. Keep preview/test mode non-fulfilling. Production fulfilment must require explicit environment gates and verified supplier account readiness.
7. Keep legacy NameSilo/Cloudzy credentials and existing order/service lifecycle handlers until existing customer resources no longer depend on them.
8. Do not add or change database migrations until the required lifecycle and reconciliation fields have been mapped against the current Supabase schema.

## Dynadot integration requirements
- Use the current RESTful API v2 at `https://api.dynadot.com/`; do not use the legacy `/api3.xml` API.
- Use API key + API secret. Send `Authorization: Bearer`, and sign sensitive/transactional requests with HMAC-SHA256 using the exact path/query, request ID and exact serialized request body.
- Support the Dynadot Sandbox base URL `https://api-sandbox.dynadot.com/` and sandbox credentials for non-production tests. Never use live keys for test orders.
- Implement and verify availability/search, TLD pricing, registration, transfer-in, renewal, transfer status and order reconciliation before enabling live checkout.
- Implement webhook authentication using the configured webhook key and HMAC signature; verify the raw request body and exact request path before accepting events. Process event IDs idempotently and never treat an unsigned webhook as authoritative.
- Dynadot documentation labels the REST API beta; pin to v2 and isolate provider response parsing so future API changes do not affect wallet/order logic.

## Dynadot credentials required in Vercel
- `DYNADOT_API_KEY`
- `DYNADOT_API_SECRET`
- `DYNADOT_API_BASE_URL` (sandbox during integration tests; production only for approved live rollout)
- `DYNADOT_WEBHOOK_KEY`
- `DYNADOT_WEBHOOK_SECRET`

## ResellersPanel access gates
- User has applied for API access; credentials and Advanced Mode approval have not yet been received.
- Do not make authenticated calls or enable order creation until the user configures credentials and confirms the account's own-billing / Advanced Mode option.
- ResellersPanel documentation describes a reseller wallet that pays wholesale costs when VerifyFlow uses its own billing system. Confirm that account mode and available wallet funds before enabling fulfilment.
- Use the documented test mode for integration tests only; never send test-mode requests to live customer checkout.

## RDP supplier gate
- RDP Monster API access is not confirmed. Wait for the user's findings and official API documentation/sandbox details.
- If RDP Monster requires an application or cannot provide a usable API, present an alternative supplier for user approval before implementation.

## Release gate
- No deployment, production environment changes, live catalogue switch, or live fulfilment enablement until all approved integrations are implemented and tested end-to-end.
- Run syntax/unit tests, mocked supplier contract tests, catalogue/quote/order tests, wallet/idempotency tests, error/timeout/reconciliation tests, and regression tests for existing categories and legacy service management.
- Prepare one complete release. Do not deploy intermediate work.
