# VerifyFlow supplier status register

This file is the source of truth for supplier integrations. Do not reintroduce a retired supplier, restore its catalogue, or enable its API flags unless the owner explicitly approves it again.

Last updated: 2026-12-17

## Active supplier integrations

| Supplier | Current use | Notes |
|---|---|---|
| HeroSMS | WhatsApp SMS OTP | Owner chose HeroSMS for WhatsApp numbers on 2026-12-17. `lib/herosms.js`; services set by `HEROSMS_OTP_SERVICES` (default `wa`). Sells only while `HEROSMS_FULFILMENT_ENABLED` and `HEROSMS_AUTOBUY_CONFIRMED` are both `true`; otherwise WhatsApp stays on FiveSIM. An order completes only when a code arrives; no code means HeroSMS cancels after 20 minutes and the wallet is refunded. |
| FiveSIM | SMS OTP | Customer-facing OTP supplier. Shared pricing lives in `lib/otp-pricing.js`; it must not depend on another supplier's adapter. |
| VoidMob | Long-term SMS rentals and dedicated SMS numbers | Customer catalogue and fulfilment routes remain separate from OTP. |
| Proxy-Cheap | Mobile proxies | Supplier-specific product and plan names are redacted from the customer storefront. |
| Cloudzy | VPS, Windows RDP, Linux VPS and One-Click Apps | One unified API and one server-creation workflow. Use `CLOUDZY_TOKEN`; do not split products into separate integrations. |
| JustAnotherPanel | Social-media marketing services | Optional supplier; customer products are owner-published and priced. |
| NameSilo | Domain registration, transfer and renewal | Domain extension support is determined by the live supported catalogue. |
| Openprovider | Business Email | Current mailbox provisioning integration. |

## Explicitly cancelled suppliers

| Supplier | Status | Required handling |
|---|---|---|
| Bitcall | **Removed from the customer product catalogue by owner on 2026-11-25** | Keep the Bitcall API adapter and existing `BITCALL_*` credentials available for the owner to remove later. Do not publish Bitcall OTP, eSIM or HLR products or route new customer orders to Bitcall. Keep WebPhone, HLR, eSIM and other future-service cards visible as Coming Soon. Historical Bitcall orders remain audit-only/manual-review; do not auto-retry. |

## Other historical integrations and catalogue changes

The following names occur in historical code, environment variables, migrations or old listings. Their presence there does **not** mean the owner explicitly cancelled the supplier. Do not infer a cancellation or reactivate an integration without checking the owner's latest decision.

| Name | What is known |
|---|---|
| Peakerr | A migration retires its published catalogue and funding settings. This is a catalogue/database change, not proof that the owner explicitly cancelled the supplier. |
| GrizzlySMS | Legacy supplier identifiers and environment variables remain in the project. Current active status requires confirmation; do not enable it automatically. |
| Titan Business Email listing | The old Titan-branded customer request card was replaced by the current Openprovider Business Email checkout. This records a product-listing replacement, not a confirmed cancellation of the underlying supplier account. |
| Monnify | Historical payment-provider configuration/schema remains. It is not an active supplier settlement route in the current supplier list. Do not infer a supplier cancellation from this. |

## Payment providers (not suppliers)

| Provider | Status |
|---|---|
| Squad | Current checkout/payment integration. Treat existing configured secrets as sensitive and do not replace them without owner instruction. |
| NOWPayments | Current payment integration for supported payment flows. |
| Monnify | Legacy payment-schema identifier only; not an active supplier. Do not reintroduce it as a checkout provider without explicit owner approval. |

## Database and schema compatibility

Old migrations and stored order rows may retain historical provider strings so existing data remains readable. A provider name in a migration, constraint, old order, or historical test is not evidence that the provider is active. For retired-provider orders, preserve the audit record and route uncertain cases to manual review rather than contacting a retired API or issuing an automatic refund.

## Rules for future changes

1. Check this register and the owner's latest explicit decisions before adding, restoring, or cancelling any supplier.
2. Keep shared pricing utilities supplier-neutral.
3. A retired provider must not appear in customer catalogues, admin supplier controls, launch-readiness requirements, or automatic fulfilment switches.
4. Preserve historical records where required, but do not make new purchases or automatic retry attempts against retired suppliers.
5. Ask the owner before changing any retired status.
