# VerifyFlow supplier status register

This file is the source of truth for supplier integrations. Do not reintroduce a retired supplier, restore its catalogue, or enable its API flags unless the owner explicitly approves it again.

Last updated: 2026-11-25

## Active supplier integrations

| Supplier | Current use | Notes |
|---|---|---|
| FiveSIM | SMS OTP | Customer-facing OTP supplier. Shared pricing lives in `lib/otp-pricing.js`; it must not depend on another supplier's adapter. |
| VoidMob | Long-term SMS rentals and dedicated SMS numbers | Customer catalogue and fulfilment routes remain separate from OTP. |
| Proxy-Cheap | Mobile proxies | Supplier-specific product and plan names are redacted from the customer storefront. |
| Cloudzy | VPS, Windows RDP, Linux VPS and One-Click Apps | One unified API and one server-creation workflow. Use `CLOUDZY_TOKEN`; do not split products into separate integrations. |
| JustAnotherPanel | Social-media marketing services | Optional supplier; customer products are owner-published and priced. |
| NameSilo | Domain registration, transfer and renewal | Domain extension support is determined by the live supported catalogue. |
| Openprovider | Business Email | Current mailbox provisioning integration. |

## Retired or inactive suppliers / product listings

| Name | Status | Required handling |
|---|---|---|
| Bitcall | **Cancelled by owner on 2026-11-25** | Do not use as an OTP, eSIM or HLR supplier. The active adapter, admin supplier connection, launch checks, and Bitcall checkout path have been removed. Historical Bitcall order records may remain for audit; they must be sent to manual reconciliation only. Never call Bitcall, auto-retry, or auto-refund them based solely on supplier retirement. |
| Peakerr | **Retired** | Migration `015_retire_peakerr_catalogue.sql` retires its published catalogue and supplier funding settings. Do not restore its catalogue or supplier integration. |
| HeroSMS | **Legacy / inactive identifier** | Appears only in historical database constraint values; it is not in the current active supplier catalogue or fulfilment registry. Do not reactivate without explicit owner approval. |
| GrizzlySMS | **Legacy / inactive identifier** | Appears only in historical database constraint values; it is not in the current active supplier catalogue or fulfilment registry. Do not reactivate without explicit owner approval. |
| Titan Business Email listing | **Old listing retired / replaced** | The old Titan-branded request card is not an active supplier route. Current Business Email provisioning is through Openprovider. |

## Payment providers (not suppliers)

| Provider | Status |
|---|---|
| Squad | Current checkout/payment integration. Treat existing configured secrets as sensitive and do not replace them without owner instruction. |
| NOWPayments | Current payment integration for supported payment flows. |
| Monnify | Legacy payment-schema identifier only; not an active supplier. Do not reintroduce it as a checkout provider without explicit owner approval. |

## Database and schema compatibility

Old migrations and stored order rows may retain historical provider strings so existing data remains readable. A provider name in a migration, constraint, old order, or historical test is not evidence that the provider is active. For retired-provider orders, preserve the audit record and route uncertain cases to manual review rather than contacting a retired API or issuing an automatic refund.

## Rules for future changes

1. Check this register before adding or restoring any supplier.
2. Keep shared pricing utilities supplier-neutral.
3. A retired provider must not appear in customer catalogues, admin supplier controls, launch-readiness requirements, or automatic fulfilment switches.
4. Preserve historical records where required, but do not make new purchases or automatic retry attempts against retired suppliers.
5. Ask the owner before changing any retired status.
