# Kamra PMS – Ethiopia Localization Plan

You are working on a fork of **Kamra PMS** (https://github.com/Kamra-PMS/kamra-pms), an AGPL-3.0 hotel PMS built on **Frappe v16** (Python) with a **React + Vite** front end. The goal is to make Kamra production-ready for hotels in **Ethiopia**.

Read this whole document before writing code. Work phase by phase. Do not start a phase until the previous phase's "Done when" checks pass.

---

## 1. Context you need

### What Kamra already has (do not rebuild these)
- **Front desk.** Today board, tape chart, reservations, check-in/out, guest registration card (GRC).
- **Booking engine.** At `/book`.
- **Housekeeping app.** At `/hk`.
- **Folios and billing.** Split/group billing, deposits, city ledger, cashier till, End of Day (night audit).
- **Other modules.** Restaurant POS, kitchen display, laundry, banquets.
- **Revenue.** Seasons, rate plans, guardrails, cancellation and no-show policies.
- **Messaging.** WhatsApp via the Meta Cloud API.
- **Access control.** Multi-property RBAC, audit log, REST API, MCP tool layer.
- **Country packs.** Each country's tax, invoice wording, ID types, payment modes and integrations live in a pack under `kamra/localization/` and load through the `kamra_localization` hook. Existing packs: India, Saudi, UAE, Malaysia, Thailand, Indonesia, plus a `generic` flat-tax fallback.
- **Evaluation harness.** `kamra/scripts/eval_harness.py` runs real hotel-flow checks in CI.

### Key repo paths
| Path | Purpose |
|---|---|
| `kamra/` | Frappe app: doctypes, `api.py`, domain modules (folio, pricing, cashier, POS, housekeeping…) |
| `kamra/localization/` | Country packs (`india/`, `saudi.py`, `uae.py`, `generic`…) |
| `kamra/zatca/` | Saudi e-invoicing. A reference if Ethiopia needs e-invoicing |
| `kamra/scripts/` | Eval harness, demo seed, migrations |
| `frontend/` | React SPA. The build is committed to `kamra/public/frontend` |
| `CONTRIBUTING.md` | Has a **Country packs** section. Follow it |

### Project rules (non-negotiable)
1. **Country-specific code goes in the Ethiopia pack, not the core.** Touch core only to add a generic extension point, and keep those core changes small and upstreamable.
2. **Money is deterministic.** Use Python `Decimal` and the existing pricing/tax engines. Never compute amounts in the front end, and never trust an amount sent from the browser.
3. **Every tax rate, fee and threshold is configurable data, not a hard-coded constant.** Seed sensible defaults, and let the operator change them per property or room type.
4. **Every behaviour change gets an eval check** in `eval_harness.py`, following the existing style.
5. **Branch from `develop` and use Conventional Commits** (`feat:`, `fix:`, `docs:`).
6. **If you change the UI**, run `npm run build` and commit `kamra/public/frontend`.
7. **Keep upstream merges cheap.** Prefer additive changes. Pull from upstream `develop` regularly. Aim to contribute the Ethiopia pack upstream eventually; that is easier under AGPL than maintaining a divergent fork.
8. **Log business decisions as questions; do not guess them.** When something is a business, legal or tax decision rather than a technical one, add it to `docs/ethiopia/OPEN_QUESTIONS.md` and pick a safe configurable default.

### Priorities (from the product owner)
| Area | Priority |
|---|---|
| Payments | **Top** |
| Tax & invoicing | Needed |
| Pricing | Needed |
| Operations | Needed |
| Language (Amharic) | Nice to have, last |
| Ethiopian calendar | **Out of scope.** Do not build |

---

## Phase 0 – Set up and investigate

**Goal:** a running dev environment and a written understanding of the extension points.

Steps:
1. Set up a dev bench, following the README's "Quickstart (development)" section:
   ```bash
   bench init --frappe-branch v16.25.0 frappe-bench && cd frappe-bench
   bench get-app payments
   bench get-app kamra <OUR_FORK_URL>
   bench new-site kamra.localhost --admin-password admin
   bench --site kamra.localhost install-app kamra
   bench --site kamra.localhost execute kamra.scripts.seed_demo.execute
   ```
2. Run the eval harness and record the baseline result.
3. Read and summarize the following. For each, list the files and functions you will reuse:
   - `CONTRIBUTING.md`, especially the Country packs section
   - the `kamra_localization` hook: what a pack can override (tax, invoice text, ID types, payment modes, privacy notice, integrations)
   - `kamra/localization/generic`, `saudi.py`, `uae.py` (VAT-style packs are the closest model) and `india/` (it has payment gateways)
   - **how the India pack wires Razorpay and Cashfree payment links into folios and the booking engine. This is the template for Chapa.**
   - how the Frappe `payments` app is used
   - how deposits, advance payments, refunds and city-ledger payments post to the folio
   - how currency is handled: single company currency or multi-currency
   - how the Arabic UI translation is done in both Frappe and React (needed for Amharic later)
   - how WhatsApp messaging is structured (needed for the SMS/Telegram adapters)

**Deliverable:** `docs/ethiopia/RECON.md` containing the extension-point map, the gaps found, and any changes to this plan.

**Done when:** the dev site runs, the baseline evals pass, and `RECON.md` exists.

---

## Phase 1 – Ethiopia country pack skeleton

**Goal:** an `ethiopia` pack that is selected when a property's country is Ethiopia.

1. Create `kamra/localization/ethiopia/` (or `ethiopia.py`, matching the pattern the repo uses) and register it.
2. Base settings:
   - **Currency:** ETB (Br), with 2 decimals.
   - **Time zone default:** `Africa/Addis_Ababa`.
   - **Phone:** +251 dial code, validated for mobile numbers (`9xxxxxxxx` and `7xxxxxxxx`).
   - **ID types:** Fayda National ID, Kebele ID, Passport, Residence Permit, Driving Licence. Make the list editable.
3. Seed demo data for a sample Addis Ababa hotel that uses this pack.

**Done when:** a new property with country Ethiopia picks up the pack, quotes in ETB, and the new pack evals pass.

---

## Phase 2 – Payments (TOP PRIORITY)

**Goal:** guests and front desk can take Ethiopian payments, and every payment posts correctly to the folio.

### 2.1 Chapa gateway (build first)
Chapa aggregates telebirr, CBE Birr, M-Pesa, eBirr, cards and bank payments, so one integration covers most of the market. API docs: https://developer.chapa.co

- **Settings doctype** (per property): public key, secret key, webhook secret, test/live mode. Store secrets in Password fields.
- **Initialize:** server-side `initialize` call. The amount is taken from the folio or booking deposit on the server, never from the client. Generate a unique `tx_ref` per attempt.
- **Redirect:** send the guest to the hosted checkout. Add a return URL page.
- **Webhook endpoint:** verify the signature using Chapa's documented HMAC header and the webhook secret. Reject anything that fails verification. Process idempotently by `tx_ref`. On success, post the payment to the folio and log it in the audit trail.
- **Verify fallback:** call the server-side `verify` endpoint on return and from a scheduled job that sweeps pending transactions, so a missed webhook never loses a payment.
- **Refunds:** via the Chapa refund API. Note that Chapa refunds by *its* reference ID, not our `tx_ref`, so store both.
- **Where it is used:**
  1. booking engine deposit or full prepayment
  2. a "payment link" sent from the folio (WhatsApp/SMS/email), mirroring the India payment-link flow
  3. front-desk "send link to guest's phone"
- **States:** pending, success, failed, expired and refunded, all visible on the folio.

### 2.2 Manual / offline payment modes
These are very common in Ethiopia and needed from day one:
- **Cash (ETB).** Through the existing cashier till.
- **Cash (USD and other foreign currency).** Record the currency, amount and rate applied, and post the ETB equivalent. See Phase 3.
- **Bank transfer with receipt upload.** The guest or staff enters the bank name (CBE, Awash, Dashen, Abyssinia, etc. — make the list configurable), the transaction reference and an attached receipt image. The payment is held as *unverified* until a user with the right role approves it. Add an "unverified payments" queue.
- **POS card terminal.** Record a manual card payment with its reference.
- **Corporate/NGO billing to city ledger.** Already exists; confirm it works with the ETB pack.

### 2.3 Telebirr direct (later, optional)
Only if the business wants lower fees than Chapa. Put it behind the same gateway interface as Chapa so it is pluggable. Log the decision in `OPEN_QUESTIONS.md` and do not build it in the first pass.

### 2.4 Reconciliation
- **Daily payments report.** Per mode and per gateway, matching gateway settlements to folio postings.
- **End of Day.** The night-audit checklist should flag pending or unverified payments.

**Done when:** in Chapa **test mode**, a booking-engine deposit and a folio payment link both complete end to end. Duplicate webhooks don't double-post. A tampered webhook is rejected. A refund works. Receipt-upload payments go through the approval queue. All of this is covered by evals, with the Chapa HTTP calls mocked.

---

## Phase 3 – Pricing

**Goal:** pricing that matches how Ethiopian hotels actually sell.

1. **Resident and non-resident rates.** Many hotels charge Ethiopians/residents in ETB and foreigners in USD or at a higher rate. First check whether Kamra's rate plans can already express this; if so, configure rather than code. The rate selected should follow the guest's nationality or ID type, with a manual override at the front desk that is logged.
2. **Dual-currency display.**
   - Rates can be defined in ETB or USD.
   - Show both currencies on quotes, the booking engine and invoices.
   - **Settle and record in ETB.**
   - Lock the exchange rate at booking or payment time and store it on the transaction.
3. **Exchange rate table.**
   - A doctype holding a daily USD/ETB rate (and EUR), with manual entry by an authorized user.
   - Optionally, a scheduled fetch from a configurable source. Log in `OPEN_QUESTIONS.md` which source the business wants (NBE or a specific bank).
   - Warn when the rate is stale.
4. **Negotiated rates.** Corporate, NGO/embassy and tour-operator contract rates, for markets important in Addis. Reuse the existing travel-agent and corporate features.
5. **Holiday and event pricing.** Use the existing seasons and peak-date rules. Seed examples (Meskel, Timket, Genna/Christmas, Enkutatash/New Year) as Gregorian date ranges. The operator edits these yearly.

**Done when:** a non-resident USD-rated booking quotes correctly in both currencies, settles in ETB at the locked rate, and the folio, invoice and reports agree to the cent. Covered by evals.

---

## Phase 4 – Tax & invoicing

**Goal:** invoices and tax reports an Ethiopian accountant will accept.

> ⚠️ **Verify all rules below with a licensed Ethiopian accountant before go-live.** Implement them as configurable defaults and record every assumption in `OPEN_QUESTIONS.md`.

1. **Tax engine (in the pack):**
   - **VAT** at 15% (default) on rooms, F&B and services, configurable per item group.
   - **Service charge** at 10% (default) as its own line. It must be configurable whether VAT applies on top of the service charge. Hotels commonly compute VAT on (price + service charge); confirm this.
   - **TOT** (Turnover Tax) mode for small, non-VAT-registered properties, as a per-property switch: either VAT-registered or TOT.
   - **Tax-inclusive vs exclusive pricing.** Configurable per property.
   - **Withholding tax.** When a corporate client withholds tax, record the withholding receipt against the payment so the folio still balances.
   - **Tax exemptions.** Embassies, diplomatic missions and some NGOs: zero-rated with a reason and a reference document number.
2. **Invoice format:**
   - Seller TIN, VAT registration number, buyer TIN (required for business guests).
   - Sequential, gap-free invoice numbering per property.
   - Credit notes for corrections; never edit or delete an issued invoice.
   - "Tax Invoice" wording, ETB totals, and the USD equivalent when relevant.
   - Amount in words.
   - Printable A4 and thermal formats.
3. **Fiscal compliance research (investigation task, no code yet):** research and document in `docs/ethiopia/TAX_COMPLIANCE.md`:
   - the current Ministry of Revenue rules for hotels
   - sales register / fiscal machine requirements
   - any e-invoicing system and its API

   If an integration is required, design it on the `kamra/zatca/` pattern: a separate module with a settings doctype, a submission queue, retries and an audit trail.
4. **Reports:**
   - monthly VAT sales report (output VAT by rate)
   - service charge collected
   - withholding received
   - an invoice register that can be exported to Excel/CSV for the accountant

**Done when:** sample folios with rooms, F&B and service charge, an exempt guest, a credit note, a TOT property and a withholding payment all produce correct invoices and reports. Covered by evals.

---

## Phase 5 – Operations

**Goal:** front-desk and back-office workflows that fit Ethiopian hotels.

1. **Guest registration:**
   - Ethiopian ID types from Phase 1, plus nationality.
   - Foreign guests: passport number, visa type/number and entry date fields.
   - A **guest register report** (daily list of in-house guests, foreign guests flagged) for any police/immigration reporting the hotel must do. Log in `OPEN_QUESTIONS.md` the exact legal requirement and format.
2. **Notifications.** Add channels next to WhatsApp, behind one notification interface. Reuse the WhatsApp structure from Phase 0.
   - **SMS** through a pluggable provider adapter. Ethiopian SMS gateways include Ethio telecom bulk SMS, AfroMessage and GeezSMS; log the provider choice.
   - **Telegram bot.** Booking confirmations, payment links, and staff alerts (new booking, unverified payment).
   - Templates for: booking confirmation, payment link, payment received, pre-arrival, checkout invoice.
3. **Connectivity resilience:**
   - Audit how the front desk behaves on slow or dropped internet. Make sure actions are not double-submitted on retry. Kamra already guards against this in places; confirm it does so everywhere money moves.
   - Document a **local (on-premise) deployment option** with a nightly off-site backup, for hotels with poor connectivity.
4. **Data protection.** Review Kamra's existing privacy features against Ethiopia's Personal Data Protection Proclamation. Write `docs/ethiopia/PRIVACY.md` covering any required changes (retention periods, consent text). Ask before changing behaviour.

**Done when:** a full stay works on the demo hotel — booking, Chapa deposit, check-in with Fayda ID, F&B charges, checkout, VAT invoice, SMS/Telegram confirmation. The guest register report is correct.

---

## Phase 6 – Amharic (nice to have, do last)

1. Follow the same mechanism used for the Arabic UI (found in Phase 0) to add **Amharic (`am`)** for:
   - the front-desk SPA
   - the booking engine
   - the housekeeping app
   - invoices
   - notification templates
2. Housekeeping staff benefit most, so translate `/hk` first.
3. Check that Ethiopic script renders correctly in the UI and in printed PDFs. Bundle a font such as Noto Sans Ethiopic.
4. Add an Amharic guest privacy notice.
5. Prepare a translation file for human review. Do not ship machine translation unreviewed.
6. Optional later: Afaan Oromo, Tigrinya.

---

## Phase 7 – Pilot readiness

- Deployment guide for Ethiopia: VPS vs local server, backups, SSL, updates (`deploy/` scripts).
- Go-live checklist, adapted from Kamra's go-live docs. Include: Chapa live keys, the tax settings an accountant has signed off, the exchange rate source, and the SMS provider.
- Data import template for hotels migrating from Excel or another PMS.
- Run the full eval suite plus a manual end-to-end test on a staging site with a pilot hotel's real room types and rates.

---

## Working method for the agent

- Keep a task list per phase, and update `docs/ethiopia/PROGRESS.md` at the end of each session.
- Make small PRs, one feature each, with evals.
- Before any change that touches money, tax or payments, write the test or eval first.
- When the upstream Kamra code already does something, configure it instead of rewriting it.
- Stop and ask the product owner when:
  - a decision affects legal or tax compliance
  - a core (non-pack) change is larger than a small extension point
  - an upstream merge conflict touches billing or pricing

## Open questions to start `OPEN_QUESTIONS.md` with
1. Is Chapa the only gateway at launch, or Chapa + Telebirr direct?
2. Which exchange-rate source: NBE, CBE, or manual daily entry?
3. VAT on top of service charge? Is the service charge 10% everywhere?
4. Which properties are VAT-registered and which are TOT?
5. What exact Ministry of Revenue fiscal/e-invoice requirements apply to our pilot hotels?
6. What are the guest/foreigner registration reporting requirements and format?
7. Which SMS provider? Do we want a Telegram bot at launch?
8. Hosting: cloud (where?) or on-premise per hotel?
9. Do we contribute the Ethiopia pack upstream to Kamra?
