# Go-live checklist for a hotel

Walk through this list with the hotel. A box is ticked only when someone
has checked it on the real site, and their name and the date go next to it.
Server steps are in `DEPLOY.md`.

Hotel: ______________________ Site: https://______________________
Go-live date: ____________ StayDesk release: ____________

## 1. Two weeks before

- [ ] Server installed from a StayDesk **release tag**, HTTPS working (`DEPLOY.md` §2–3)
- [ ] Nightly off-site backup running, encrypted; **one restore tested** on staging (`DEPLOY.md` §5)
- [ ] Uptime check and the support phone set up (`DEPLOY.md` §7)
- [ ] Property created with country **Ethiopia**; name, address, TIN and VAT registration on the invoice
- [ ] Tax settings agreed with the hotel's accountant, in writing (VAT, service charge, TOT if any)
- [ ] Room types, rooms, rates and seasons entered (or imported at `/kamra/go-live`)
- [ ] Restaurant/bar outlets, menus and kitchen printers set up (if the hotel uses POS)
- [ ] Companies, NGOs and travel agents with credit terms imported
- [ ] Mobile money providers and banks the hotel uses checked on the Property
- [ ] Chapa: the hotel's own account, **live** key, webhook URL and secret set; one small real payment taken and refunded
- [ ] WhatsApp Business number connected (if used for payment links and confirmations)
- [ ] Outgoing email account working (test a password reset)

## 2. People

- [ ] One user per person, with the right role; nobody shares a login
- [ ] At least **two** people with the Finance role (whoever records a mobile money or bank transfer payment can't approve it)
- [ ] Cashier PINs set for everyone who takes money
- [ ] Demo accounts and test bookings removed
- [ ] Administrator password changed and stored in the password manager
- [ ] Training done, with sign-in on the real site:
  - [ ] Front desk: booking, check-in with ID, room move, checkout, taking cash/card, recording mobile money and transfers
  - [ ] Finance: Payments to Verify, Daily Payments report, refunds, closing the till
  - [ ] Night auditor: End of Day wizard
  - [ ] Housekeeping: `/kamra/hk` on their phones
  - [ ] Restaurant/bar: POS and charging to a room

## 3. The day before

- [ ] Opening balances entered: in-house guests' bills, advance deposits, company balances (`/kamra/go-live`)
- [ ] Future bookings entered and checked against the hotel's book
- [ ] Rooms' housekeeping status set
- [ ] Each cashier's till float agreed and entered when the till opens
- [ ] Paper/Excel kept running alongside for the first week (fallback)

## 4. Go-live day

- [ ] Someone from StayDesk on site (or on the phone) all day
- [ ] First check-in and first checkout done together with the desk
- [ ] First mobile money payment recorded and approved by Finance
- [ ] End of Day run that night; payments report checked the next morning

## 5. First week, and after

- [ ] Every morning: last night's End of Day finished, nothing left in Payments to Verify, the Daily Payments report matches the cash counted and the bank/wallet statements
- [ ] Backup log checked (`/var/log/staydesk-backup.log`)
- [ ] Review meeting with the hotel at **week 1**; list of issues opened as tasks
- [ ] Paper fallback stopped when the hotel agrees
- [ ] Review meeting at **week 4**
