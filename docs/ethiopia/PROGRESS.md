# StayDesk Ethiopia – progress

Plan: `kamra-ethiopia-plan.md` (this folder). Decisions: `OPEN_QUESTIONS.md`
(kept out of git). Tasks: GitHub project "StayDesk Ethiopia – Launch"
(https://github.com/orgs/Rago-Software/projects/2), field **Roadmap** = milestone.

## Done (all on `develop`)

| Work | Phase | Evals |
|---|---|---|
| Recon (`RECON.md`) | 0 | baseline 261/261 |
| Ethiopia pack (ETB, Addis TZ, IDs, +251 phones, demo) | 1 | 264/264 |
| StayDesk name, logo, teal/gold palette (user-facing only, Q11) | brand | 264/264 |
| Chapa gateway | 2.1 | 268/268 |

## Phase 2 – Payments

### 2.1 Chapa – done on `feat/chapa-gateway`
- Core, gateway-neutral (upstreamable):
  - `Payment Gateway Transaction` doctype, one per link attempt: pending /
    success / failed / expired / partly refunded / refunded; stores our
    `tx_ref` and the gateway's own reference.
  - `Payment Gateway Settings.gateway` is now Data, validated against the
    pack (no hard-coded list); new `link_expiry_hours` (default 24).
  - `kamra.payments`: `gateway_webhook?gateway=X` (signed),
    `gateway_callback?gateway=X` (unsigned ping → verify only),
    `check_transaction`, `sweep_pending_transactions` (every 15 min),
    `refund_gateway_payment` (folio refund + gateway refund atomically),
    `gateway_transactions`. Currency mismatch is never posted.
  - Optional provider capabilities in the seam: `is_sandbox`,
    `check_status`, `refund`.
  - `/pay?tx_ref=…` return page (verifies on load).
  - Folio view: "Online payments" panel with states and a refund action;
    settings help text comes from the provider.
- Pack: `kamra/localization/ethiopia/chapa.py` – initialize, verify,
  refund (by Chapa's reference), webhook HMAC check (`x-chapa-signature`)
  followed by a verify call; only Chapa's verified amount posts.
- Evals e4–e7 (Chapa HTTP mocked): server-side amount and fresh tx_ref,
  forged/tampered webhook refused, duplicate never double-posts,
  unverified "success" not posted, sweep recovers a missed webhook, stale
  links expire, late payment still posts, partial + full refund.

### Next
1. Booking-engine checkout (`/book` deposit → Chapa), gateway-neutral core
   change modelled on upstream `feat/online-advance-payments` (Q10);
   late payment after hold expiry must not confirm a released room.
2. Front-desk "send link to guest's phone" (WhatsApp now; SMS post-launch, Q7).
3. 2.2 manual modes: `Mobile Money` canonical mode (Q12), bank-transfer
   claims with receipt upload and an unverified-payments approval queue,
   configurable bank and mobile-money provider lists, foreign cash.
4. 2.4 reconciliation: daily payments report; night-audit check for
   pending / unverified payments.

### Notes
- Chapa sandbox = test keys (`CHASECK_TEST-…`) with test mode **off**;
  Kamra's test mode stays the offline simulator (no API call).
- Gateway refunds go through the till like other refunds (cashier PIN /
  open session rules apply).
- Chapa's second header, `chapa-signature`, is not accepted alone: its
  documented value does not bind the payload. Events without a valid
  `x-chapa-signature` are refused; the pending sweep still posts them.
