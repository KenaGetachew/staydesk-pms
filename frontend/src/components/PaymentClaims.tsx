import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { call } from "../lib/api"
import { useAuth } from "../lib/auth"
import { cur, moneyLocale, useLocale } from "../lib/money"
import { serverError } from "../lib/resource"
import { useT } from "../lib/i18n"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"

/** Mobile money and bank transfers the desk was told about but can't see
 *  land (kamra.payment_claims). The desk records the reference and, for a
 *  transfer, a photo of the receipt; nothing reaches the folio until
 *  Finance approves it. Which modes work this way, and the providers and
 *  banks offered, come from the country pack. */

export type Claim = {
  name: string
  folio: string
  guest_name: string | null
  payment_kind: string
  status: "Unverified" | "Approved" | "Rejected"
  mode: string
  provider: string
  reference: string
  amount: number
  has_receipt: boolean
  entered_by: string
  entered_at: string
  reviewed_by: string | null
  review_note: string | null
}

const TONE = { Unverified: "amber", Approved: "green", Rejected: "rose" } as const
const APPROVERS = ["Finance", "Hotel Admin", "System Manager", "Administrator"]
const inputCls =
  "rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm " +
  "focus:outline-2 focus:outline-offset-1 focus:outline-brand-600"

export const money = (n: number) =>
  Number(n || 0).toLocaleString(moneyLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function useCanApprove() {
  const { roles } = useAuth()
  return roles.some((r) => APPROVERS.includes(r))
}

/** Phone photos are large; the server re-encodes anyway, this only keeps
 *  the upload small on hotel wifi. */
async function receiptDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL("image/jpeg", 0.8)
}

/** Approve / reject one claim, and show its receipt. */
export function ClaimReview({ claim, onDone }: { claim: Claim; onDone: () => void }) {
  const { t } = useT()
  const [reject, setReject] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await fn(); onDone() } catch (e) { setErr(serverError(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mt-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {claim.has_receipt && (
          <button className="text-xs font-medium text-brand-700 hover:underline"
            onClick={() => receipt ? setReceipt(null)
              : call<string>("kamra.payment_claims.claim_receipt", { claim: claim.name })
                .then(setReceipt).catch((e) => setErr(serverError(e)))}>
            {receipt ? t("Hide receipt") : t("View receipt")}
          </button>
        )}
        {reject === null && (
          <>
            <Button disabled={busy} onClick={() => run(() =>
              call("kamra.payment_claims.approve_claim", { claim: claim.name }))}>
              {t("Approve")}
            </Button>
            <Button variant="outline" className="text-rose-600" disabled={busy}
              onClick={() => setReject("")}>
              {t("Reject")}
            </Button>
          </>
        )}
      </div>
      {reject !== null && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2">
          <input className={`${inputCls} min-w-48 flex-1`} autoFocus
            placeholder={t("Why? (e.g. not on the bank statement)")}
            value={reject} onChange={(e) => setReject(e.target.value)} />
          <Button variant="outline" className="text-rose-600"
            disabled={busy || reject.trim().length < 3}
            onClick={() => run(() =>
              call("kamra.payment_claims.reject_claim", { claim: claim.name, reason: reject }))}>
            {t("Reject")}
          </Button>
          <Button variant="ghost" onClick={() => setReject(null)}>✕</Button>
        </div>
      )}
      {receipt && <img src={receipt} alt={t("Receipt")} className="max-h-96 rounded-lg border border-zinc-200" />}
      {err && <p className="text-xs text-rose-600">{err}</p>}
    </div>
  )
}

export function ClaimLine({ claim, showFolio }: { claim: Claim; showFolio?: boolean }) {
  const { t } = useT()
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="min-w-0">
        {claim.entered_at.slice(0, 16)} · {t(claim.mode)} · {claim.provider}
        <Badge tone={TONE[claim.status]} className="ml-1.5">{t(claim.status)}</Badge>
        {claim.payment_kind !== "Payment" && <span className="text-zinc-500"> · {t(claim.payment_kind)}</span>}
        <span className="block truncate text-xs text-zinc-400">
          {t("Ref")} {claim.reference}
          {showFolio && <> · <Link className="text-brand-700 hover:underline" to={`/billing/${claim.folio}`}>
            {claim.guest_name || claim.folio}</Link></>}
          {" · "}{t("recorded by")} {claim.entered_by}
          {claim.reviewed_by ? ` · ${t(claim.status)} ${t("by")} ${claim.reviewed_by}` : ""}
          {claim.review_note ? ` · ${claim.review_note}` : ""}
        </span>
      </span>
      <span className="shrink-0 tabular-nums">{cur()}{money(claim.amount)}</span>
    </div>
  )
}

/** The folio's panel: record a claim, see where each one stands. */
export default function PaymentClaims({ folio, open, version, onChange }: {
  folio: string
  open: boolean
  /** changes whenever the folio reloads, so the list follows it */
  version: string
  /** an approval moves the folio balance - reload it */
  onChange: () => void
}) {
  const { t } = useT()
  const modes = useLocale().claim_modes ?? {}
  const modeNames = Object.keys(modes)
  const canApprove = useCanApprove()
  const [rows, setRows] = useState<Claim[]>([])
  const [form, setForm] = useState<{ mode: string; provider: string; kind: string
    amount: string; reference: string; receipt: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const reload = () =>
    call<Claim[]>("kamra.payment_claims.folio_claims", { folio })
      .then(setRows).catch(() => setRows([]))
  useEffect(() => { void reload() }, [folio, version]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!modeNames.length && !rows.length) return null
  const start = (mode: string) =>
    setForm({ mode, provider: modes[mode]?.[0] ?? "", kind: "Payment", amount: "", reference: "", receipt: null })

  return (
    <div className="mt-6 text-sm print:hidden">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">
        {t("Mobile money and bank transfers")}
      </h3>
      {rows.length > 0 && (
        <ul className="divide-y divide-zinc-100">
          {rows.map((c) => (
            <li key={c.name} className="py-1.5">
              <ClaimLine claim={c} />
              {c.status === "Unverified" && canApprove && open && (
                <ClaimReview claim={c} onDone={() => { void reload(); onChange() }} />
              )}
            </li>
          ))}
        </ul>
      )}
      {open && modeNames.length > 0 && !form && (
        <div className="mt-1 flex flex-wrap gap-3">
          {modeNames.map((m) => (
            <button key={m} className="text-xs font-medium text-brand-700 hover:underline" onClick={() => start(m)}>
              + {t("Record {mode}", { mode: t(m) })}
            </button>
          ))}
        </div>
      )}
      {form && (
        <div className="mt-2 space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
          <p className="text-xs text-zinc-500">
            {t("Held as unverified: the bill does not change until Finance approves it against the statement.")}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <select className={inputCls} value={form.mode}
              onChange={(e) => setForm({ ...form, mode: e.target.value, provider: modes[e.target.value]?.[0] ?? "" })}>
              {modeNames.map((m) => <option key={m} value={m}>{t(m)}</option>)}
            </select>
            <select className={inputCls} value={form.provider} aria-label={t("Provider / Bank")}
              onChange={(e) => setForm({ ...form, provider: e.target.value })}>
              {(modes[form.mode] ?? []).map((p) => <option key={p}>{p}</option>)}
            </select>
            <select className={inputCls} value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              {["Payment", "Advance"].map((k) => <option key={k} value={k}>{t(k)}</option>)}
            </select>
            <input className={`${inputCls} w-28`} type="number" min={0} step="0.01" placeholder={cur()}
              value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            <input className={`${inputCls} min-w-40 flex-1`} placeholder={t("Transaction reference (from the SMS or receipt)")}
              value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-zinc-600">
              {form.mode === "Bank Transfer" ? t("Receipt photo (required)") : t("Receipt photo (optional)")}{" "}
              <input type="file" accept="image/*" capture="environment" className="text-xs"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  setForm({ ...form, receipt: f ? await receiptDataUrl(f) : null })
                }} />
            </label>
            <span className="flex-1" />
            <Button
              disabled={busy || !Number(form.amount) || form.reference.trim().length < 4 || !form.provider
                || (form.mode === "Bank Transfer" && !form.receipt)}
              onClick={async () => {
                setBusy(true); setErr(null)
                try {
                  await call("kamra.payment_claims.record_claim", {
                    folio, mode: form.mode, provider: form.provider, kind: form.kind,
                    amount: Number(form.amount), reference: form.reference,
                    receipt: form.receipt ?? undefined,
                  })
                  setForm(null)
                  void reload()
                } catch (e) {
                  setErr(serverError(e))
                } finally {
                  setBusy(false)
                }
              }}>
              {t("Record for verification")}
            </Button>
            <Button variant="ghost" onClick={() => { setForm(null); setErr(null) }}>✕</Button>
          </div>
          {err && <p className="text-xs text-rose-600">{err}</p>}
        </div>
      )}
      {!canApprove && rows.some((c) => c.status === "Unverified") && (
        <p className="mt-1 text-xs text-zinc-500">
          {t("Finance approves these from")}{" "}
          <Link className="text-brand-700 hover:underline" to="/cashier/verify">{t("Payments to verify")}</Link>.
        </p>
      )}
    </div>
  )
}
