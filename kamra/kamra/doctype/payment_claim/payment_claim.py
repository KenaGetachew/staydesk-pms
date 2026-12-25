# Copyright (c) 2026, Kamra and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class PaymentClaim(Document):
	"""Money the desk says it received by a way it can't see land - mobile
	money or a bank transfer - held unverified until Finance checks it
	against the receipt. Never on the folio until approved; approval posts
	an ordinary Folio Payment. kamra.payment_claims owns every state change."""
	pass
