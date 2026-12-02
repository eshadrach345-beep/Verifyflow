# VerifyFlow

VerifyFlow is a customer-facing digital-services marketplace deployed at **https://www.verifyflow.live**.

This README describes the current implementation. Historical providers and database migrations may still appear in source history; they are not active launch integrations.

## Current architecture

- **Runtime:** Node.js 22 on Vercel; one API router at `api/index.js`.
- **Database:** Supabase PostgreSQL. Neon is not used. The application prefers `SUPABASE_DATABASE_URL`, then `SUPABASE_POSTGRES_URL_NON_POOLING`, followed by legacy PostgreSQL fallbacks. Keep the Production values pointed at the VerifyFlow Supabase project.
- **Customer orders:** paid from the customer's VerifyFlow USD wallet. Supplier orders are created only after the wallet payment is committed and the supplier-specific purchase gates pass.
- **Wallet funding:** Squad and NOWPayments. Monnify is retired and is not an active payment provider.
- **Domain registrar:** NameSilo. Dynadot is retired.
- **Core service suppliers:** FiveSIM (SMS OTP), VoidMob (long-term and dedicated numbers), Proxy-Cheap (mobile proxies), and JustAnotherPanel (social media services).
- **Optional Business Email:** Openprovider, with NameSilo DNS support. Checkout remains disabled until the branded mailbox/webmail flow is verified and deliberately enabled.
- **Manual services:** hosting and SSL orders, where enabled, are routed to the VerifyFlow admin fulfilment queue rather than automatically purchased from an unconfigured supplier.
- **Retired / disabled integrations:** Bitcall is not used for new products or purchases. Cloudzy RDP is disabled. eSIM and HLR checkout are unavailable. Keep historical migrations for auditability; do not re-enable a retired provider by restoring an old environment variable.

## Local validation

Install dependencies and run the full project validation:

```bash
npm install
npm run check
```

The production migration command is run by the Vercel install hook only when `VERCEL_ENV=production`. To apply migrations manually against the intended Supabase database:

```bash
npm run db:migrate
```

Migrations are tracked in `vf_schema_migrations` and applied transactionally. Do not point the migrator at Neon or another database. Preview deployments intentionally skip production database migrations.

## Payments and webhooks

Wallet top-ups are initiated through the selected payment provider:

- **Squad webhook:** `https://www.verifyflow.live/api/payments/squad-webhook`
- **NOWPayments IPN:** `https://www.verifyflow.live/api/webhooks/nowpayments`

Squad webhook requests are verified using the `x-squad-encrypted-body` signature header. NOWPayments IPNs are verified using `x-nowpayments-sig` and the configured IPN secret. The handlers check the payment reference, currency and amount against the saved transaction before crediting a wallet or marking an order paid. Duplicate events are protected by database uniqueness/idempotency controls.

Orders themselves are wallet-only; customers must fund their wallet before checkout. Do not configure Monnify callbacks or treat Monnify credentials as part of the active payment path.

## Supplier integrations

All supplier credentials must remain server-side in Vercel environment variables. Never place them in browser assets, commit them to source control, or send them in chat.

### NameSilo

NameSilo is the only active domain registrar. The app uses `NAMESILO_API_KEY` for the domain catalogue, availability lookup, registration, transfer, renewal and DNS operations that are enabled in the relevant flow. Catalogue and availability have been exercised as read-only checks; a paid domain transaction has not been used as a deployment test.

### Proxy-Cheap

The Proxy-Cheap REST client uses `PROXYCHEAP_API_KEY` and `PROXYCHEAP_API_SECRET` in the documented `X-Api-Key` and `X-Api-Secret` request headers. It loads services and plans, retrieves setup fields, obtains a fresh price, and submits an order only after the Production purchase gate passes.

The Production purchase flags are `PROXYCHEAP_FULFILMENT_ENABLED` and `PROXYCHEAP_AUTOBUY_CONFIRMED`. Both must remain deliberately enabled for this supplier; the global `VERIFYFLOW_LIVE_ORDERS_ENABLED` gate and `SQUAD_ENVIRONMENT=LIVE` are also required. The checkout handler obtains a fresh supplier quote before debiting a customer's wallet.

Proxy-Cheap status can be refreshed by the customer through the supplier REST API. Signed webhooks at `https://www.verifyflow.live/api/webhooks/proxycheap` are an optional push-update enhancement for maintenance, status and bandwidth events; they are not required for the basic customer status-refresh path. When enabled, configure `PROXYCHEAP_WEBHOOK_SECRET` and the supported events. The webhook handler validates the event name, event ID, raw-body signature and duplicate event ID before updating stored proxy status.

### Other active service suppliers

- **FiveSIM:** `FIVESIM_API_KEY`; automatic fulfilment uses `FIVESIM_FULFILMENT_ENABLED=true` and `FIVESIM_AUTOBUY_CONFIRMED=true` after the provider account, pricing, funding and OTP lifecycle are checked.
- **VoidMob:** `VOIDMOB_API_KEY`; automatic fulfilment uses `VOIDMOB_FULFILMENT_ENABLED=true` and `VOIDMOB_AUTOBUY_CONFIRMED=true` for supported long-term and dedicated number products.
- **JustAnotherPanel:** `JUSTANOTHERPANEL_API_KEY`; product listings are managed from the protected Admin product manager. Auto-fulfilment uses its two supplier-specific fulfilment confirmation flags.

Supplier balances must be funded and monitored separately from customer wallet balances. Do not send a second purchase when the supplier result is unknown; reconcile the original request first.

## Openprovider Business Email

The Openprovider API client uses the v1 base URL `https://api.openprovider.eu/v1`, obtains a short-lived bearer token through `POST /auth/login`, and uses that token for Mailcow API requests. The login request includes the documented `username`, `password` and `ip` fields.

Required server-side configuration includes:

- `OPENPROVIDER_API_URL`
- `OPENPROVIDER_USERNAME`
- `OPENPROVIDER_PASSWORD`
- `OPENPROVIDER_RESELLER_HANDLE`
- `BUSINESS_EMAIL_ENCRYPTION_KEY`
- `NEXT_PUBLIC_WEBMAIL_URL` set to the branded HTTPS webmail hostname
- `NAMESILO_API_KEY` for domain DNS work
- `OPENPROVIDER_MAILBOX_RETAIL_PRICE_MINOR`

The branded webmail hostname is `https://mail.verifyflow.us.ci`. The HTTPS certificate has been checked separately. The authenticated read-only admin probe is `GET /api/admin/openprovider-probe`; it checks the API login and mailbox-domain inventory without creating domains or mailboxes.

Business Email checkout is controlled by `VERIFYFLOW_BUSINESS_EMAIL_ENABLED` and must remain disabled until the API probe, actual mailbox creation/assignment, customer login, password delivery, and send/receive tests are complete. Quantity-based checkout supports separate mailbox prefixes for each purchased mailbox; do not re-use one address for multiple seats.

## Operations and admin probes

The protected admin readiness report is `GET /api/admin/readiness`. It checks the database connection, required migration versions and tables, admin allowlist, required environment-variable presence and owner confirmation flags. It does not return secret values and cannot independently prove external account permissions, wallet funding, a completed provider transaction, legal compliance or tax status.

Additional admin-only checks:

- `GET /api/admin/proxycheap-probe`: authenticated Proxy-Cheap catalogue/API check; a balance lookup is best-effort.
- `GET /api/admin/openprovider-probe`: authenticated, read-only Openprovider API and Mailcow inventory check.
- `POST /api/admin/telegram-test`: sends a fixed diagnostic Telegram message to the configured admin chat.

The production health and catalogue routes include `/api/health`, `/api/domains/catalog`, and `/api/proxies/catalog`.

## Fulfilment, exceptions and refunds

A supplier order is created only after a verified wallet payment, eligible order state, and supplier-specific purchase flags. The global final switch is `VERIFYFLOW_LIVE_ORDERS_ENABLED=true`; it is intentionally kept false during pre-deployment checks.

Supplier timeouts, network errors or unclear create responses are marked as **unknown** and held for reconciliation. Do not automatically retry an unknown supplier order: inspect the supplier dashboard first to avoid duplicate purchases. Terminal supplier failures can be credited back to the customer's VerifyFlow wallet through the order-linked ledger. This is a wallet credit, not an automatic refund to the original bank/card/crypto source. Orders with ambiguous supplier or payment outcomes require admin review.

Manual hosting and SSL fulfilment is admin-queued where the product flow is enabled. Keep the admin queue monitored and publish realistic service delivery times before accepting those orders.

## Customer account email and support

Transactional account email uses Resend with `RESEND_API_KEY` and `VERIFYFLOW_EMAIL_FROM` on a verified sending domain. `PUBLIC_APP_URL` should be `https://www.verifyflow.live`. Delivery is not proven by the presence of environment variables; a test message must reach an inbox.

Admin access uses `VERIFYFLOW_ADMIN_EMAILS`, containing the exact allowlisted VerifyFlow account email address or addresses. Customer support messages are handled through the protected admin support inbox.

## Launch checklist

Before enabling live orders:

1. Deploy the current reviewed `main` commit to Production and confirm the build and Production migrations complete.
2. Confirm Supabase connectivity, all required schema versions, customer registration/login and transactional email delivery.
3. Run the read-only NameSilo, Proxy-Cheap, Openprovider (if Business Email will be sold), Squad, NOWPayments and Telegram checks.
4. Verify the payment webhooks in the provider dashboards and run controlled payment tests that do not place paid supplier orders.
5. Confirm supplier balances, order pricing, customer credential delivery, failure handling, unknown-outcome reconciliation and wallet-credit refund handling.
6. Complete the actual business identity, support, legal/policy and tax/invoicing review for the markets in which VerifyFlow will sell.
7. Only after the above, enable the global live-order switch and the individual supplier fulfilment gates for the products that have passed their tests.

Do not set owner-confirmation flags to true just to make the readiness screen green. The flags record completed business checks; they are not a substitute for those checks.

## Hosting plan and deployment limits

VerifyFlow is a commercial storefront. **Vercel's current Hobby terms permit personal or non-commercial use only.** Vercel's Terms of Service (last updated October 19, 2026) reserve the right to disable Hobby deployments; Vercel's Fair Use Guidelines say commercial use requires Pro or Enterprise. Do not accept paid VerifyFlow orders on Hobby in violation of those terms. Confirm the hosting plan is permitted for the business before launch.

Vercel currently limits Hobby to 100 deployments created per day. A quota rejection is a platform limit, not a code/build failure. Do not attempt to bypass the limit with alternate deployment identities or temporary deployments.

## Validation and deployment

The GitHub check workflow runs `npm run check`. A passing GitHub validation does not mean a Vercel Production deployment has completed. After merge, verify the Production deployment, build logs, migrations and live health/catalogue endpoints before switching on customer ordering.
