"""Payment claims: money the desk was told about but can't see land.

A guest pays by telebirr or bank transfer and shows the SMS or a receipt.
That is a claim, not money in the account - a screenshot can be old,
edited or shown twice. So the desk records a Payment Claim (mode,
provider or bank, the transaction reference, the amount and, for a bank
transfer, a photo of the receipt). It does not touch the folio.

Finance checks it against the bank or wallet statement and approves or
rejects it. Approval posts an ordinary Folio Payment through
api.post_folio_payment, so the folio, the ledger and every report see
exactly what they see for any other payment - once. Nothing else writes a
claim's status.

Which modes need this is the country's call: a pack lists them in
VERIFIED_MODES (see kamra.localization.claim_modes). Where a pack lists
none, nothing here is reachable and every mode posts as before.

Two rules are deliberate:
- the person who recorded a claim can't approve it (four eyes on money
  nobody counted), and
- a reference can be claimed once per provider while a claim on it is
  unverified or approved, so the same SMS can't pay two bills.
"""

import frappe
from frappe.utils import flt, now_datetime

from kamra.authz import require_roles

RECEIPT_REQUIRED = ("Bank Transfer",)
KINDS = ("Payment", "Advance")
FIELDS = ["name", "property", "folio", "reservation", "guest_name", "payment_kind",
          "status", "mode", "provider", "reference", "amount", "currency",
          "receipt", "entered_by", "entered_at", "reviewed_by", "reviewed_at",
          "review_note"]


def _modes(property: str) -> dict[str, list[str]]:
	from kamra.localization import claim_modes, pack_for
	return claim_modes(pack_for(property), property)


def refuse_unverified_mode(property: str, mode: str) -> None:
	"""Stop a mode that must be verified from posting straight to a folio."""
	if mode in _modes(property):
		frappe.throw(f"{mode} payments are held until Finance verifies them. "
		             "Record it under \"Mobile money / bank transfer\" on the "
		             "folio instead.")


def _clean_reference(reference) -> str:
	return " ".join(str(reference or "").split())


def _row(name: str) -> dict:
	row = frappe.db.get_value("Payment Claim", name, FIELDS, as_dict=True)
	row["has_receipt"] = bool(row.pop("receipt"))
	return row


@frappe.whitelist(methods=["POST"])
@require_roles("Front Desk", "Finance")
def record_claim(folio: str, mode: str, provider: str, reference: str,
                 amount: float, kind: str = "Payment", receipt: str | None = None):
	"""The desk says a guest paid by mobile money or bank transfer. Held as
	Unverified; the folio balance does not move until it is approved.
	`receipt` is a photo as a data URL, stored privately."""
	doc = frappe.get_doc("Folio", folio)
	if doc.status == "Closed":
		frappe.throw("This folio is closed.")
	modes = _modes(doc.property)
	if mode not in modes:
		frappe.throw(f"{mode} is not recorded as a claim here.")
	if provider not in modes[mode]:
		frappe.throw(f"Pick the {'bank' if mode == 'Bank Transfer' else 'provider'} "
		             "from the list.")
	reference = _clean_reference(reference)
	if len(reference) < 4:
		frappe.throw("Enter the transaction reference from the SMS or receipt.")
	amount = flt(amount, 2)
	if amount <= 0:
		frappe.throw("Amount must be positive.")
	if kind not in KINDS:
		frappe.throw("kind must be Payment or Advance.")
	if mode in RECEIPT_REQUIRED and not receipt:
		frappe.throw("Attach a photo of the transfer receipt.")
	taken = frappe.db.get_value("Payment Claim", {
		"property": doc.property, "mode": mode, "provider": provider,
		"reference": reference, "status": ["!=", "Rejected"],
	}, ["name", "folio"], as_dict=True)
	if taken:
		frappe.throw(f"Reference {reference} from {provider} is already claimed "
		             f"({taken.name}, folio {taken.folio}).")
	claim = frappe.get_doc({
		"doctype": "Payment Claim",
		"property": doc.property,
		"folio": doc.name,
		"reservation": doc.reservation,
		"guest_name": doc.guest_name,
		"payment_kind": kind,
		"status": "Unverified",
		"mode": mode,
		"provider": provider,
		"reference": reference,
		"amount": amount,
		"currency": frappe.get_cached_value("Property", doc.property, "currency"),
		"entered_by": frappe.session.user,
		"entered_at": now_datetime(),
	}).insert(ignore_permissions=True)
	if receipt:
		_store_receipt(claim, receipt)
	from kamra.localization import money_text
	from kamra.savings import log_action
	log_action("payment_claim", "Folio", doc.name, doc.property,
	           rationale=f"{mode} {money_text(doc.property, amount)} from "
	                     f"{provider} ({reference}) recorded, awaiting verification")
	return _row(claim.name)


def _store_receipt(claim, data: str) -> None:
	"""Same boundary as a guest ID scan: decode, re-encode as a plain JPEG
	(strips EXIF and anything appended), keep it private."""
	from frappe.utils.file_manager import save_file

	from kamra.id_documents import _decode, _sanitise
	f = save_file(
		fname=f"receipt-{claim.name}.jpg",
		content=_sanitise(_decode(data)),
		dt="Payment Claim",
		dn=claim.name,
		df="receipt",
		is_private=1,
		folder="Home/Attachments",
	)
	frappe.db.set_value("Payment Claim", claim.name, "receipt", f.file_url,
	                    update_modified=False)


def _locked(claim: str) -> dict:
	row = frappe.db.get_value("Payment Claim", claim, FIELDS, as_dict=True,
	                          for_update=True)
	if not row:
		frappe.throw("Payment claim not found.")
	if row.status != "Unverified":
		frappe.throw(f"This claim is already {row.status.lower()}.")
	return row


def _close(claim: str, status: str, note: str | None) -> None:
	frappe.db.set_value("Payment Claim", claim, {
		"status": status,
		"reviewed_by": frappe.session.user,
		"reviewed_at": now_datetime(),
		"review_note": (note or "").strip() or None,
	})


@frappe.whitelist(methods=["POST"])
@require_roles("Finance")
def approve_claim(claim: str, note: str | None = None):
	"""Finance saw the money arrive: post it to the folio, once."""
	row = _locked(claim)
	if row.entered_by == frappe.session.user:
		frappe.throw("Someone other than the person who recorded this payment "
		             "must approve it.")
	doc = frappe.get_doc("Folio", row.folio)
	if doc.status == "Closed":
		frappe.throw("The folio is closed - reject this claim and settle the "
		             "money from the city ledger or a new folio.")
	from kamra.api import post_folio_payment
	post_folio_payment(doc, row.mode, row.amount,
	                   f"{row.provider} {row.reference}"[:140], row.payment_kind,
	                   till=False)
	_close(claim, "Approved", note)
	from kamra.localization import money_text
	from kamra.savings import log_action
	log_action("payment_claim_approved", "Folio", doc.name, doc.property,
	           rationale=f"{row.mode} {money_text(doc.property, row.amount)} from "
	                     f"{row.provider} ({row.reference}) verified, {claim}")
	return _row(claim)


@frappe.whitelist(methods=["POST"])
@require_roles("Finance")
def reject_claim(claim: str, reason: str):
	"""The money did not arrive (or not this much). Nothing is posted."""
	if len((reason or "").strip()) < 3:
		frappe.throw("Say why the payment is rejected.")
	row = _locked(claim)
	_close(claim, "Rejected", reason)
	from kamra.savings import log_action
	log_action("payment_claim_rejected", "Folio", row.folio, row.property,
	           rationale=f"{row.mode} from {row.provider} ({row.reference}) "
	                     f"rejected: {reason.strip()}, {claim}")
	return _row(claim)


@frappe.whitelist()
@require_roles("Front Desk", "Finance")
def list_claims(property: str, status: str = "Unverified", limit: int = 200):
	"""The verification queue (oldest first, so nothing waits forever), or
	recent approved/rejected claims."""
	if status not in ("Unverified", "Approved", "Rejected"):
		frappe.throw("Unknown status.")
	names = frappe.get_all("Payment Claim",
	                       filters={"property": property, "status": status},
	                       order_by="creation asc" if status == "Unverified"
	                       else "creation desc",
	                       limit=min(int(limit or 200), 500), pluck="name",
	                       ignore_permissions=True)
	return [_row(n) for n in names]


@frappe.whitelist()
@require_roles("Front Desk", "Finance")
def folio_claims(folio: str):
	names = frappe.get_all("Payment Claim", filters={"folio": folio},
	                       order_by="creation desc", pluck="name",
	                       ignore_permissions=True)
	return [_row(n) for n in names]


@frappe.whitelist()
@require_roles("Front Desk", "Finance")
def pending_claims(property: str) -> dict:
	"""How many claims wait for Finance, and how much they add up to."""
	row = frappe.db.sql("""SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total
		FROM `tabPayment Claim` WHERE property = %s AND status = 'Unverified'""",
		property, as_dict=True)[0]
	return {"count": int(row.n), "total": flt(row.total, 2)}


@frappe.whitelist()
@require_roles("Front Desk", "Finance")
def claim_receipt(claim: str):
	"""The receipt photo as a data URL - served by role, like an ID scan
	(see api.id_document_image for why not a /private/files link)."""
	import base64

	name = frappe.db.get_value("File", {
		"attached_to_doctype": "Payment Claim", "attached_to_name": claim,
		"attached_to_field": "receipt"})
	if not name:
		frappe.throw("No receipt on this claim.")
	content = frappe.get_doc("File", name).get_content()
	return "data:image/jpeg;base64," + base64.b64encode(content).decode()
