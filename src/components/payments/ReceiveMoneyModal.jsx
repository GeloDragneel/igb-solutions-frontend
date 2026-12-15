// Sales → RECEIVE MONEY  (writes t_rvoucher_master / t_rvoucher_detail)
import { useCallback, useEffect, useState } from "react";
import Modal, { Field } from "../Modal";
import ConfirmDialog from "../ConfirmDialog";
import SearchSelect from "../SearchSelect";
import { useToast } from "../Toast";
import { apiFetch, apiForm, apiBlob } from "../../context/AuthContext";
import { n2, cleanNum, today, fmtDay, cashAccountOptions, toForm, FILE_ACCEPT, MAX_FILE_MB } from "./paymentUtils";
import "./payments.css";
import "./paymentsLayout.css";

// cash and bank accounts only (cash on hand, cash in bank, petty cash, savings / checking, e-wallets);
// the one already picked always stays in the list · none found → every account, so it never ends up empty
const CASH_BANK = /\b(cash|bank|petty|savings?|checking|current account|fund|gcash|maya|paymaya|e-?wallet)\b/i;
const cashBankOnly = (opts, current) => {
  // cash / bank = asset accounts (code 1xxxx) with cash / bank in the name · never Cash Sales, Credit Sales, Bank Charges, …
  const NOT_CASH = /\b(sales|revenue|income|charges?|expenses?|fees?|interest|discount|payable|receivable)\b/i;
  const only = opts.filter((o) => !o.value || String(o.value) === String(current) ||
    (/^1/.test(String(o.value)) && CASH_BANK.test(o.label || "") && !NOT_CASH.test(o.label || "")));
  return only.some((o) => o.value) ? only : opts;
};

export default function ReceiveMoneyModal({ invoiceNo, accounts = [], atc = [], declaredMonth, onClose, onDone }) {
  const notify = useToast();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [toVoid, setToVoid] = useState(null);
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);
  const [f, setF] = useState({
    rv_date: today(), declared_month: declaredMonth || today().slice(0, 7), document_no: "", bank: "", amount: "",
    atc_vt_id: "", vt: "", atc_it_id: "", it: "",
  });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const load = useCallback(() => {
    apiFetch(`/sales/invoice/${encodeURIComponent(invoiceNo)}/collections`)
      .then((d) => { setInfo(d); setF((x) => ({ ...x, amount: x.amount === "" ? String(Math.max(0, d.balance)) : x.amount })); })
      .catch((e) => setError(e.message || "Couldn't load the invoice."));
  }, [invoiceNo]);
  useEffect(() => { load(); }, [load]);

  const accOpts = cashBankOnly(cashAccountOptions(accounts), f.bank);
  // same list as the invoice form: "WC158 (1%)"
  const pct = (a) => { const r = Number(a.rate ?? a.percent ?? 0); return (r > 1 ? r : r * 100).toFixed(2).replace(/\.00$/, ""); };
  const atcList = [{ value: "", label: "None" }, ...atc.map((a) => ({ value: String(a.id), label: `${a.name || a.atc || a.id} (${pct(a)}%)` }))];
  const atcOpts = () => atcList;

  const applied = (Number(f.amount) || 0) + (Number(f.vt) || 0) + (Number(f.it) || 0);
  const over = info && applied > info.balance + 0.01;

  const save = async () => {
    setError("");
    if (!f.bank) return setError("Pick the cash / bank account the money goes to.");
    if (!(applied > 0)) return setError("Enter the amount received.");
    if (over) return setError(`More than the balance (${n2(info.balance)}).`);
    if (Number(f.vt) > 0 && !f.atc_vt_id) return setError("Pick the ATC for 2307 (VT/PT).");
    if (Number(f.it) > 0 && !f.atc_it_id) return setError("Pick the ATC for 2307 (IT).");
    setSaving(true);
    try {
      const res = await apiForm(`/sales/invoice/${encodeURIComponent(invoiceNo)}/collections`, toForm({
        rv_date: f.rv_date, declared_month: f.declared_month, document_no: f.document_no, bank: f.bank,
        amount: Number(f.amount) || 0,
        atc_vt_id: f.atc_vt_id, "2307_vt": Number(f.vt) || 0, vt_month: f.declared_month,
        atc_it_id: f.atc_it_id, "2307_it": Number(f.it) || 0, it_month: f.declared_month,
      }, file));
      notify(res.message);
      onDone?.();
      if (res.balance <= 0.009) onClose();
      else { setF((x) => ({ ...x, amount: String(res.balance), vt: "", it: "", document_no: "" })); setFile(null); setFileKey((k) => k + 1); load(); }
    } catch (e) {
      setError(e.message || "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  const voidIt = async () => {
    const r = toVoid;
    setToVoid(null);
    try {
      const res = await apiFetch(`/sales/collections/${encodeURIComponent(r.rvoucher_no)}`, { method: "DELETE" });
      notify(res.message);
      onDone?.();
      load();
    } catch (e) {
      notify(e.message || "Couldn't remove.", "error");
    }
  };

  const pickFile = (e) => {
    const fl = e.target.files?.[0] || null;
    if (fl && fl.size > MAX_FILE_MB * 1024 * 1024) { setError(`Attachment is too big (${MAX_FILE_MB} MB max).`); e.target.value = ""; return; }
    setError("");
    setFile(fl);
  };

  const viewFile = async (r) => {
    try {
      const blob = await apiBlob(`/sales/collections/${encodeURIComponent(r.rvoucher_no)}/attachment`);
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    } catch (e) {
      notify(e.message || "Couldn't open the file.", "error");
    }
  };

  const done = info && info.balance <= 0.009;

  return (
    <Modal
      title={`Receive Money · ${info?.document_no || invoiceNo}`}
      onClose={() => !saving && onClose()}
      size="lg"
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={saving}>Close</button>
          {!done && <button className="btn btn-primary" onClick={save} disabled={saving || !info}>{saving ? "Saving…" : `Receive ${n2(applied)}`}</button>}
        </>
      }
    >
      {error && <div className="alert-error" role="alert">{error}</div>}
      {!info && !error && <span className="sk" />}

      {info && (
        <>
          <div className="pay-summary">
            <div><span>Invoice total</span><b>{n2(info.grand_total)}</b></div>
            <div><span>Collected</span><b>{n2(info.collected)}</b></div>
            <div className={done ? "is-done" : "is-balance"}><span>{done ? "Fully paid" : "Balance"}</span><b>{n2(info.balance)}</b></div>
          </div>

          {!done && (
            <>
              {/* ---------- payment ---------- */}
              <section className="pm-sec">
                <h4 className="pm-sec-h">Payment</h4>
                <div className="pm-grid">
                  <Field label="Date *"><input type="date" className="input" value={f.rv_date} onChange={(e) => set("rv_date", e.target.value)} /></Field>
                  <Field label="Declared month *"><input type="month" className="input" value={f.declared_month} onChange={(e) => set("declared_month", e.target.value)} /></Field>
                  <Field label="OR / reference no."><input className="input" value={f.document_no} onChange={(e) => set("document_no", e.target.value)} /></Field>
                  <div className="field span-2">
                    <span className="field-label">Deposit to (cash / bank) *</span>
                    <SearchSelect value={f.bank} onChange={(v) => set("bank", v)} options={accOpts} searchPlaceholder="Search cash / bank..." aria-label="Deposit to" />
                  </div>
                  <div className="field pm-amount">
                    <span className="field-label">Amount received *</span>
                    <input className="input ta-right" inputMode="decimal" value={f.amount} onChange={(e) => set("amount", cleanNum(e.target.value))} />
                  </div>
                  <div className="field span-3">
                    <span className="field-label">Attachment <small className="muted">(OR, deposit slip, 2307…)</small></span>
                    <div className="pm-file">
                      <label className="btn btn-sm">Choose file<input key={fileKey} type="file" hidden accept={FILE_ACCEPT} onChange={pickFile} /></label>
                      <span className={file ? "has" : ""}>{file ? file.name : "No file chosen"}</span>
                      {file && <button type="button" className="btn btn-sm" onClick={() => { setFile(null); setFileKey((k) => k + 1); }}>Remove</button>}
                    </div>
                  </div>
                </div>
              </section>

              {/* ---------- 2307 (optional, opens when there is an amount) ---------- */}
              <details className="pm-sec pm-wht" open={!!(Number(f.vt) || Number(f.it) || f.atc_vt_id || f.atc_it_id) || undefined}>
                <summary>Withheld by the customer (BIR 2307) <small>optional</small>{(Number(f.vt) || Number(f.it)) ? <b>{n2((Number(f.vt) || 0) + (Number(f.it) || 0))}</b> : null}</summary>
                <div className="pm-wht-body">
                  <div className="field">
                    <span className="field-label">ATC (VT/PT)</span>
                    <SearchSelect value={f.atc_vt_id} onChange={(v) => set("atc_vt_id", v)} options={atcOpts("vt")} aria-label="ATC VT" />
                  </div>
                  <Field label="2307 (VT/PT)"><input className="input ta-right" inputMode="decimal" value={f.vt} onChange={(e) => set("vt", cleanNum(e.target.value))} placeholder="0.00" /></Field>
                  <div className="field">
                    <span className="field-label">ATC (IT)</span>
                    <SearchSelect value={f.atc_it_id} onChange={(v) => set("atc_it_id", v)} options={atcOpts("it")} aria-label="ATC IT" />
                  </div>
                  <Field label="2307 (IT)"><input className="input ta-right" inputMode="decimal" value={f.it} onChange={(e) => set("it", cleanNum(e.target.value))} placeholder="0.00" /></Field>
                </div>
              </details>

              <p className={`pm-applied${over ? " is-over" : ""}`}>
                <span>Applied to this invoice</span>
                <small>cash {n2(Number(f.amount) || 0)} + 2307 {n2((Number(f.vt) || 0) + (Number(f.it) || 0))}{over ? ` · more than the balance ${n2(info.balance)}` : ""}</small>
                <b>{n2(applied)}</b>
              </p>
            </>
          )}

          <section className="pay-history">
            <h4>Collections</h4>
            <table>
              <thead><tr><th>Receipt #</th><th>Date</th><th>OR / Ref</th><th className="n">Cash</th><th className="n">2307</th><th className="n">Applied</th><th>File</th><th /></tr></thead>
              <tbody>
                {info.receipts.length === 0 && <tr><td colSpan={8} className="empty">Nothing collected yet.</td></tr>}
                {info.receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.rvoucher_no}</td>
                    <td>{fmtDay(r.date)}</td>
                    <td>{r.document_no || "—"}</td>
                    <td className="n">{n2(r.cash)}</td>
                    <td className="n">{r.withholding ? n2(r.withholding) : ""}</td>
                    <td className="n"><b>{n2(r.applied)}</b></td>
                    <td>{r.attachment ? <button className="btn btn-sm" onClick={() => viewFile(r)} title={r.attachment}>View</button> : <span className="muted">—</span>}</td>
                    <td className="n"><button className="btn btn-sm" onClick={() => setToVoid(r)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {toVoid && (
        <ConfirmDialog title={`Remove ${toVoid.rvoucher_no}?`} message={`${n2(toVoid.applied)} goes back to the invoice balance.`}
          confirmLabel="Remove" onCancel={() => setToVoid(null)} onConfirm={voidIt} />
      )}
    </Modal>
  );
}