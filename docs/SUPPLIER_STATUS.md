# VerifyFlow supplier status register

This file is the source of truth for the approved supplier scope. A legacy adapter, secret, migration, or historical order does not make a supplier active.

Last updated: 2026-11-25

## The four approved supplier integrations

| Supplier | Permitted services | Guardrails |
|---|---|---|
| Dynadot | Domain search, registration, transfers, renewals and domain management | Sole registrar for new domain orders |
| Openprovider | VerifyFlow Business Email and separate mailbox provisioning | No NameSilo dependency |
| JustAnotherPanel (JAP) | Only owner-approved, published social/marketing services returned by its catalogue | Customer prices and products are managed through the JAP catalogue |
| ProxyCheap | Mobile proxy packages | Fixed 80% markup; supplier identifiers and raw costs stay out of customer UI |

RDP, VPS, shared hosting and SSL are handled manually by VerifyFlow. No supplier API is used for these categories. RDP/VPS pricing must be explicitly configured before any paid self-service checkout is enabled.

## Retired / excluded from new purchases

- Cloudzy: no API calls, routes, catalogues, admin supplier cards, automatic provisioning or renewal jobs.
- Bitcall: no API calls, routes, WebCall configuration exposure, catalogues or new orders.
- FiveSIM and VoidMob: not part of the approved four-supplier set; do not query their catalogues, quote products, submit orders or refresh old supplier orders.
- NameSilo and ResellersPanel: cancelled for new orders. Dynadot is the only registrar for new domains.

Keep old adapter files, credentials, migrations and historical order records unless a separate explicit deletion request is given. Their existence is for audit/history only and must never make a retired provider reachable from a customer or admin flow.

## Telegram

Telegram has two separate uses:
1. Telegram SMS verification must be shown as **Not yet supported** unless one of the four approved suppliers explicitly offers the exact SMS product and the order can be fulfilled through that supplier. Do not route FiveSIM or VoidMob orders.
2. The VerifyFlow Telegram Bot (`TELEGRAM_BOT_TOKEN` and `TELEGRAM_ADMIN_CHAT_ID`) remains enabled for authorised admin notifications, including wallet deposits, supplier-order events and operational alerts. Never expose the bot token or chat ID to customers.

JAP may publish Telegram social/marketing services only where its own live catalogue confirms them. These are not SMS verification products.

## Historical data and fulfilment safety

Preserve historical orders, supplier references, payment records and customer account history. Retired-provider orders must be flagged for manual review and must not trigger API polling, automatic retries, additional charges or automatic refunds based on an unknown supplier outcome.

## Release rules

1. Only the four approved supplier names above may appear as active supplier connections or be used for new automated fulfilment.
2. Keep provider identity, supplier order IDs, raw supplier price and internal credentials server-side.
3. Keep unsupported products/extensions visibly labelled **Not yet supported** and make them unpurchasable.
4. Run CI and disposable PostgreSQL migration tests before any production schema change.
5. Never run checkout tests against the Preview environment while it shares Production Supabase credentials.
6. Keep all changes in one consolidated release; do not merge or deploy partial changes without the owner's final go-ahead.
