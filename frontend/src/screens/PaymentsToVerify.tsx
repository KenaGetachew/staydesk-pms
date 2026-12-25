/*  Payments to verify: mobile money and bank transfers the desk recorded,
    waiting for Finance to check them against the wallet or bank statement.
    Oldest first, so nothing waits forever. Approving posts the payment to
    the folio (kamra.payment_claims.approve_claim); rejecting posts nothing.
    Recorded and reviewed claims stay visible under the other tabs. */

import { useCallback, useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"
import { call, getCurrentProperty } from "../lib/api"
import { cur, useLocale } from "../lib/money"
import { serverError } from "../lib/resource"
import { useT } from "../lib/i18n"
import { Button } from "../components/ui/button"
import { ClaimLine, ClaimReview, money, useCanApprove, type Claim } from "../components/PaymentClaims"

const TABS = ["Unverified", "Approved", "Rejected"] as const

export default function PaymentsToVerify() {
  const { t } = useT()
  const canApprove = useCanApprove()
  const modes = Object.keys(useLocale().claim_modes ?? {})
  const [tab, setTab] = useState<(typeof TABS)[number]>("Unverified")
  const [rows, setRows] = useState<Claim[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    setErr(null)
    try {
      setRows(await call<Claim[]>("kamra.payment_claims.list_claims",
        { property: getCurrentProperty(), status: tab }))
    } catch (e) {
      setErr(serverError(e))
      setRows([])
    }
  }, [tab])

  useEffect(() => { void load() }, [load])

  const total = (rows ?? []).reduce((s, r) => s + Number(r.amount || 0), 0)
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">{t("Payments to verify")}</h1>
          <p className="text-sm text-zinc-500">
            {t("Mobile money and bank transfers recorded at the desk. Check each one on the statement, then approve it to post it to the guest's bill.")}
          </p>
        </div>
        <Button variant="outline" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-4 w-4" /> {t("Refresh")}
        </Button>
      </div>
      {!modes.length && (
        <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">
          {t("This property posts every payment straight to the bill, so nothing waits here.")}
        </p>
      )}
      <div className="flex gap-1 border-b border-zinc-200">
        {TABS.map((s) => (
          <button key={s} onClick={() => setTab(s)}
            className={"-mb-px border-b-2 px-3 py-1.5 text-sm " +
              (tab === s ? "border-brand-600 font-medium text-brand-700" : "border-transparent text-zinc-500")}>
            {t(s)}
          </button>
        ))}
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {rows && (
        <p className="text-sm text-zinc-600">
          {rows.length} · {cur()}{money(total)}
          {tab !== "Unverified" && <span className="text-zinc-400"> · {t("latest first")}</span>}
        </p>
      )}
      {rows?.length === 0 && tab === "Unverified" && (
        <p className="text-sm text-zinc-500">{t("Nothing waiting. Every recorded payment has been checked.")}</p>
      )}
      <ul className="divide-y divide-zinc-100 text-sm">
        {(rows ?? []).map((c) => (
          <li key={c.name} className="py-2">
            <ClaimLine claim={c} showFolio />
            {c.status === "Unverified" && canApprove && <ClaimReview claim={c} onDone={() => void load()} />}
          </li>
        ))}
      </ul>
    </div>
  )
}
