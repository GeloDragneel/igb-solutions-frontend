import { useCallback, useEffect, useMemo, useState } from "react";
import SearchCard from "../../../components/SearchCard";
import DataTable from "../../../components/DataTable";
import Badge from "../../../components/Badge";
import Modal, { Field } from "../../../components/Modal";
import SearchSelect from "../../../components/SearchSelect";
import ConfirmDialog from "../../../components/ConfirmDialog";
import { useToast } from "../../../components/Toast";
import { BANKING_TABS } from "./bankingShared";
import { apiFetch } from "../../../context/AuthContext";
import { usePeriod } from "../../../context/PeriodContext";
import "./Memos.css";
import PageTour, { useTour, byText } from "../../../components/PageTour";

// Credit / Debit Memo tour (parts that are not on the screen are skipped)
const memoTour = (type, title) => [
    { target: '[data-tour="memo-top"] input', title: "Search", text: `Type a ${type} no, a customer${type === "DM" ? " / supplier" : ""}, an invoice no or a reason.` },
    { target: byText('[data-tour="memo-top"] button', "Refresh"), title: "Refresh", text: "Loads the list again from the server." },
    {
        target: byText('[data-tour="memo-top"] button', `Add ${title}`), title: `Add ${title}`,
        text: type === "CM"
            ? "Customer return or discount: pick the customer and the sales invoice, then type the qty per line. It lowers AR and Output VAT; returned goods go back into stock."
            : "For a customer (extra charge, raises AR) or a supplier (return / deduction on a bill, lowers AP). Pick the name and the invoice or bill, then the lines.",
    },
    { target: '[data-tour="memo-table"] thead', title: "Columns", text: "Net, VAT and Total of each memo. The declared month is the memo date's month." },
    { target: '[data-tour="memo-table"] tbody tr', title: "Journal", text: "Click a row to see its journal entry (and the stock it moved)." },
    { target: () => document.querySelector('[data-tour="memo-table"] tbody tr td:last-child button'), title: "More", text: "The ⋮ menu has the Journal and Void (the invoice balance and the stock go back)." },
];

/* Banking → Credit Memo / Debit Memo
     CM  customer   return / discount on a sales invoice        (lowers AR + Output VAT, returned goods back in stock)
     DM  customer   extra charge (delivery, interest, …)        (raises AR + Output VAT)
     DM  supplier   return / deduction on a vendor bill         (lowers AP + Input VAT, returned goods out of stock) */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TABLE_HEIGHT = "calc(100vh - 330px)";
const fmtDay = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return `${MONTHS[m - 1]} ${String(d).padStart(2, "0")} ${y}`;
};
const fmt2 = (n) => Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numOnly = (v) => String(v).replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
const today = () => new Date().toISOString().slice(0, 10);
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

const VAT_TYPES = [
    { value: "vatable", label: "VATable (12%)" },
    { value: "exempt", label: "VAT-exempt" },
    { value: "zero", label: "Zero-rated" },
    { value: "nonvat", label: "Non-VAT" },
];
const REASONS = {
    CM: ["Sales return", "Discount", "Price adjustment", "Over-billing", "Damaged goods", "Other"],
    DMcustomer: ["Under-billing", "Delivery charge", "Interest / penalty", "Bounced check", "Other"],
    DMsupplier: ["Purchase return", "Damaged goods", "Short delivery", "Price adjustment", "Other"],
};

// VAT-inclusive amount → { net, vat }
const split = (amount, vatType) => {
    const a = Number(amount || 0);
    if (vatType !== "vatable") return { net: a, vat: 0 };
    const vat = Math.round(((a * 12) / 112) * 10000) / 10000;
    return { net: a - vat, vat };
};

export function CreditMemo() {
    return <Memos type="CM" />;
}
export function DebitMemo() {
    return <Memos type="DM" />;
}

export default function Memos({ type = "CM" }) {
    const { from, to } = usePeriod();
    const notify = useToast();
    const fromMonth = from.slice(0, 7);
    const toMonth = to.slice(0, 7);
    const title = type === "CM" ? "Credit Memo" : "Debit Memo";

    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [form, setForm] = useState(false);
    const [journalFor, setJournalFor] = useState(null);
    const [voiding, setVoiding] = useState(null);
    const [loadedOnce, setLoadedOnce] = useState(false);
    // starts on load (after the list is in) · skipped / closed → not again for 1 day · the Tour button shows it again
    const tour = useTour(type === "CM" ? "banking-credit-memo" : "banking-debit-memo", { auto: loadedOnce });
    const tourSteps = useMemo(() => memoTour(type, title), [type, title]);

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            setRows(await apiFetch(`/banking/memos?type=${type}&from=${fromMonth}&to=${toMonth}`));
        } catch (e) {
            setError(e.message || "Could not load the memos.");
        } finally {
            setLoading(false);
            setLoadedOnce(true);
        }
    }, [type, fromMonth, toMonth]);
    useEffect(() => { load(); }, [load]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter((r) =>
            [r.memo_no, r.party, r.ref_document_no, r.ref_invoice_no, r.document_no, r.reason, r.remarks].some((v) => String(v || "").toLowerCase().includes(q)));
    }, [rows, query]);

    const doVoid = async () => {
        const no = voiding;
        try {
            const res = await apiFetch(`/banking/memos/${encodeURIComponent(no)}/void`, { method: "POST" });
            notify(res?.message || `${no} voided`, "success");
            setVoiding(null);
            load();
        } catch (e) {
            notify(e.message || "Could not void.", "error");
        }
    };

    const columns = [
        { key: "memo_no", label: `${type} No`, render: (r) => <span className="strong">{r.memo_no}</span> },
        { key: "date", label: "Date", render: (r) => fmtDay(r.date) },
        // { key: "declared_month", label: "Declared" },   // hidden – same month as the date
        ...(type === "DM" ? [{ key: "side", label: "For", render: (r) => (r.side === "supplier" ? "Supplier" : "Customer") }] : []),
        { key: "party", label: type === "CM" ? "Customer" : "Customer / Supplier", render: (r) => <span className="strong">{r.party}</span> },
        { key: "ref_document_no", label: "Invoice", render: (r) => r.ref_document_no || r.ref_invoice_no || "—" },
        { key: "document_no", label: "Document No", render: (r) => r.document_no || "—" },
        { key: "reason", label: "Reason", render: (r) => r.reason || "—" },
        { key: "net_amount", label: "Net", align: "right", value: (r) => Number(r.net_amount), render: (r) => <span className="mono">{fmt2(r.net_amount)}</span> },
        { key: "vat_amount", label: "VAT", align: "right", value: (r) => Number(r.vat_amount), render: (r) => <span className="mono">{fmt2(r.vat_amount)}</span> },
        { key: "total", label: "Total", align: "right", value: (r) => Number(r.total), render: (r) => <span className="mono strong">{fmt2(r.total)}</span> },
        { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "void" ? "gray" : "green"}>{r.status === "void" ? "VOID" : "POSTED"}</Badge> },
    ];

    const rowActions = (r) => [
        { label: "Journal", onClick: () => setJournalFor(r.memo_no) },
        ...(r.status !== "void" ? [{ label: "Void", onClick: () => setVoiding(r.memo_no) }] : []),
    ];

    const actions = [
        { label: "Tour", onClick: tour.start },
        { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
        { label: `Add ${title}`, icon: "plus", variant: "primary", onClick: () => setForm(true) },
    ];

    return (
        <>
            <div data-tour="memo-top" style={{ display: "contents" }}>
                <SearchCard query={query} setQuery={setQuery} placeholder={`Search ${title.toLowerCase()}, customer, invoice...`}
                    navTabs={BANKING_TABS} actions={actions} sticky />
            </div>

            {error && (
                <div className="alert-error" role="alert">
                    {error} <button className="btn btn-sm" onClick={load}>Try again</button>
                </div>
            )}

            <div className="sales-table" data-tour="memo-table">
                <DataTable
                    bodyHeight={TABLE_HEIGHT}
                    columns={columns}
                    rows={filtered}
                    rowKey="id"
                    loading={loading}
                    exportName={`${type === "CM" ? "credit" : "debit"}-memos-${fromMonth}-to-${toMonth}`}
                    showToolbar={false}
                    emptyText={`No ${title.toLowerCase()}s for this period.`}
                    onRowClick={(r) => setJournalFor(r.memo_no)}
                    rowActions={rowActions}
                />
            </div>

            {form && <MemoForm type={type} onClose={() => setForm(false)} onSaved={() => { setForm(false); load(); }} />}
            {journalFor && <MemoJournal no={journalFor} onClose={() => setJournalFor(null)} />}
            <PageTour open={tour.open} onClose={tour.close} steps={tourSteps} />
            {voiding && (
                <ConfirmDialog
                    title={`Void ${voiding}?`}
                    message="The invoice balance goes back, and returned goods go back to how stock was."
                    confirmLabel="Void"
                    onConfirm={doVoid}
                    onCancel={() => setVoiding(null)}
                />
            )}
        </>
    );
}

/* ---------------------------------------------------------------- add memo */
function MemoForm({ type, onClose, onSaved }) {
    const notify = useToast();
    const [side, setSide] = useState("customer");                 // DM can be for a supplier
    const [look, setLook] = useState(null);
    const [invoices, setInvoices] = useState([]);
    const [inv, setInv] = useState(null);                         // { invoice, lines }
    const [f, setF] = useState({ party_id: "", ref_invoice_no: "", memo_date: today(), declared_month: today().slice(0, 7), document_no: "", reason: "", remarks: "", account_code: "", return_stock: true });
    const [picked, setPicked] = useState({});                     // invoice line id → { quantity, unit_price }
    const [free, setFree] = useState([]);                         // extra-charge lines (DM customer)
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState("");
    const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

    const lessens = !(type === "DM" && side === "customer");      // CM / DM supplier work on invoice lines
    const reasonKey = type === "CM" ? "CM" : side === "customer" ? "DMcustomer" : "DMsupplier";

    // lookups per side
    useEffect(() => {
        let alive = true;
        setLook(null);
        apiFetch(`/banking/memos/lookups?side=${side}`).then((d) => alive && setLook(d)).catch((e) => alive && setErr(e.message));
        setF((p) => ({ ...p, party_id: "", ref_invoice_no: "", reason: "" }));
        setInv(null); setInvoices([]); setPicked({});
        setFree(type === "DM" && side === "customer" ? [newLine()] : []);
        return () => { alive = false; };
    }, [side, type]);

    useEffect(() => {
        if (look && !f.account_code) set("account_code", side === "customer" ? look.default_ar || "" : look.default_ap || "");
    }, [look]); // eslint-disable-line react-hooks/exhaustive-deps

    // invoices of the customer / supplier
    useEffect(() => {
        setInv(null); setPicked({}); set("ref_invoice_no", "");
        if (!f.party_id) return setInvoices([]);
        let alive = true;
        apiFetch(`/banking/memos/invoices?side=${side}&party_id=${f.party_id}`).then((d) => alive && setInvoices(d || [])).catch((e) => alive && setErr(e.message));
        return () => { alive = false; };
    }, [f.party_id, side]);

    // lines of the invoice
    useEffect(() => {
        setInv(null); setPicked({});
        if (!f.ref_invoice_no || !lessens) return;
        let alive = true;
        apiFetch(`/banking/memos/invoice-lines?side=${side}&invoice_no=${encodeURIComponent(f.ref_invoice_no)}`)
            .then((d) => alive && setInv(d)).catch((e) => alive && setErr(e.message));
        return () => { alive = false; };
    }, [f.ref_invoice_no, side, lessens]);

    function newLine() {
        return { key: Math.random().toString(36).slice(2), item_id: "", description: "", account_code: "", quantity: "1", unit_price: "", vat_type: "vatable" };
    }

    const partyOpts = useMemo(() => [{ value: "", label: "— Select —" }, ...(look?.parties || []).map((p) => ({ value: String(p.id), label: p.tin ? `${p.name} · ${p.tin}` : p.name }))], [look]);
    const invOpts = useMemo(() => [{ value: "", label: lessens ? "— Select —" : "— None —" }, ...invoices.map((i) => ({
        value: i.invoice_no,
        label: `${i.document_no || i.invoice_no} · ${fmtDay(i.date)} · ${fmt2(i.total)}${i.status ? ` · ${i.status}` : ""}${i.credited ? ` · less ${fmt2(i.credited)}` : ""}`,
    }))], [invoices, lessens]);
    const accOpts = useMemo(() => [{ value: "", label: "— Select —" }, ...(look?.accounts || []).map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` }))], [look]);
    const arapOpts = useMemo(() => accOpts.filter((a) => !a.value || /receivable|payable|cash|bank/i.test(a.label)), [accOpts]);
    const itemOpts = useMemo(() => [{ value: "", label: "— None —" }, ...(look?.items || []).map((i) => ({ value: String(i.id), label: i.item_code ? `${i.item_code} · ${i.description}` : i.description }))], [look]);
    const accName = useMemo(() => Object.fromEntries((look?.accounts || []).map((a) => [String(a.account_code), a.account_name])), [look]);
    const acctLabel = (code) => (code ? (accName[code] ? `${code} - ${accName[code]}` : code) : "—");
    const itemsById = useMemo(() => Object.fromEntries((look?.items || []).map((i) => [String(i.id), i])), [look]);

    // what gets saved
    const lines = useMemo(() => {
        const fromInv = (inv?.lines || []).filter((l) => picked[l.ref_line_id] && Number(picked[l.ref_line_id].quantity) > 0).map((l) => ({
            ref_line_id: l.ref_line_id, item_id: l.item_id, unit_type_id: l.unit_type_id, description: l.description,
            account_code: l.account_code, vat_type: l.vat_type, is_stock: l.is_stock,
            quantity: Number(picked[l.ref_line_id].quantity), unit_price: Number(picked[l.ref_line_id].unit_price || 0),
        }));
        const extra = free.filter((l) => Number(l.quantity) > 0 && Number(l.unit_price) > 0).map((l) => ({
            item_id: l.item_id ? Number(l.item_id) : null, description: l.description, account_code: l.account_code,
            vat_type: l.vat_type, quantity: Number(l.quantity), unit_price: Number(l.unit_price), is_stock: false,
        }));
        return [...fromInv, ...extra];
    }, [inv, picked, free]);

    const totals = useMemo(() => lines.reduce((t, l) => {
        const a = l.quantity * l.unit_price;
        const s = split(a, l.vat_type);
        return { net: t.net + s.net, vat: t.vat + s.vat, total: t.total + a };
    }, { net: 0, vat: 0, total: 0 }), [lines]);
    const hasStock = lines.some((l) => l.is_stock);

    // typing a qty puts the line on the memo (price starts at the invoice price)
    const setPick = (l, k, v) => setPicked((p) => ({
        ...p,
        [l.ref_line_id]: { quantity: "", unit_price: String(l.unit_price), ...p[l.ref_line_id], [k]: numOnly(v) },
    }));

    // Excel keys: Enter / ↓ next row (free lines: adds one at the end) · ↑ row above · ← → next cell
    const focusCell = (g, r, c) => setTimeout(() => {
        const el = document.querySelector(`[data-g="${g}"][data-r="${r}"][data-c="${c}"]`);
        if (el) { el.focus(); el.select?.(); }
    }, 0);
    const cellKey = (e, g, r, c, rows, cols, addRow) => {
        if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            if (r < rows - 1) focusCell(g, r + 1, c);
            else if (addRow) { addRow(); focusCell(g, r + 1, c); }
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (r > 0) focusCell(g, r - 1, c);
        } else if (e.key === "ArrowRight" && e.target.selectionStart === e.target.value.length && c < cols - 1) {
            e.preventDefault();
            focusCell(g, r, c + 1);
        } else if (e.key === "ArrowLeft" && e.target.selectionStart === 0 && c > 0) {
            e.preventDefault();
            focusCell(g, r, c - 1);
        }
    };
    const addFree = () => setFree((ls) => [...ls, newLine()]);
    const setFreeLine = (key, k, v) => setFree((ls) => ls.map((l) => {
        if (l.key !== key) return l;
        const n = { ...l, [k]: v };
        if (k === "item_id" && v) {                                  // an item fills its sales account + price
            const it = itemsById[v];
            if (it) { n.description = it.description; if (it.gl_sales_account) n.account_code = it.gl_sales_account; if (!l.unit_price && it.price) n.unit_price = String(it.price); }
        }
        return n;
    }));

    const save = async () => {
        setErr("");
        if (!f.party_id) return setErr(`Pick the ${side === "customer" ? "customer" : "supplier"}.`);
        if (lessens && !f.ref_invoice_no) return setErr(`Pick the ${side === "customer" ? "invoice" : "bill"} this memo is for.`);
        if (!lines.length) return setErr(lessens ? "Enter the qty of at least one line." : "Add at least one line with an amount.");
        if (lines.some((l) => !l.account_code)) return setErr("Every line needs an account.");
        if (!lessens && !f.ref_invoice_no && !f.account_code) return setErr("Pick the Receivable account.");
        setSaving(true);
        try {
            const res = await apiFetch("/banking/memos", {
                method: "POST",
                body: JSON.stringify({
                    memo_type: type, side, memo_date: f.memo_date, declared_month: String(f.memo_date).slice(0, 7), party_id: Number(f.party_id),
                    ref_invoice_no: f.ref_invoice_no || null, document_no: f.document_no || null, reason: f.reason || null, remarks: f.remarks || null,
                    account_code: f.ref_invoice_no ? null : f.account_code || null, return_stock: lessens && hasStock && f.return_stock,
                    lines: lines.map(({ is_stock, ...l }) => l),
                }),
            });
            notify(res?.message || "Saved", "success");
            onSaved();
        } catch (e) {
            setErr(e.message || "Could not save.");
        } finally {
            setSaving(false);
        }
    };

    const title = type === "CM" ? "Add Credit Memo" : "Add Debit Memo";
    return (
        <Modal
            title={title}
            onClose={() => !saving && onClose()}
            size="xlg"
            footer={
                <>
                    <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
                    <button className="btn btn-primary" onClick={save} disabled={saving || !look}>{saving ? "SAVING…" : "SAVE"}</button>
                </>
            }
        >
            {err && <div className="alert-error" role="alert">{err}</div>}

            {type === "DM" && (
                <div className="memo-side" role="tablist" aria-label="Debit memo for">
                    <button type="button" className={side === "customer" ? "is-on" : ""} onClick={() => setSide("customer")}>
                        Customer <small>extra charge · raises AR</small>
                    </button>
                    <button type="button" className={side === "supplier" ? "is-on" : ""} onClick={() => setSide("supplier")}>
                        Supplier <small>return / deduction · lowers AP</small>
                    </button>
                </div>
            )}
            <p className="memo-hint">
                {type === "CM" && "Customer return or discount: lowers what the customer owes and the Output VAT in this declared month. Returned goods go back into stock."}
                {type === "DM" && side === "customer" && "Extra charge to the customer: raises what they owe and the Output VAT in this declared month."}
                {type === "DM" && side === "supplier" && "Return or deduction on a supplier's bill: lowers what you owe and the Input VAT in this declared month. Returned goods leave stock."}
            </p>

            <div className="memo-grid">
                <div className="field span-2">
                    <span className="field-label">{side === "customer" ? "Customer" : "Supplier"} *</span>
                    <SearchSelect value={f.party_id} onChange={(v) => set("party_id", v)} options={partyOpts} disabled={!look}
                        placeholder="— Select —" searchPlaceholder="Search name or TIN..." aria-label="Customer / supplier" />
                </div>
                <div className="field span-2">
                    <span className="field-label">{side === "customer" ? "Sales invoice" : "Bill (purchase / expense)"}{lessens ? " *" : " (optional)"}</span>
                    <SearchSelect value={f.ref_invoice_no} onChange={(v) => set("ref_invoice_no", v)} options={invOpts} disabled={!f.party_id}
                        placeholder={f.party_id ? "— Select —" : "Pick the name first"} searchPlaceholder="Search document no..." aria-label="Invoice" />
                </div>
                <Field label="Memo date *"><input type="date" className="input" value={f.memo_date} onChange={(e) => set("memo_date", e.target.value)} /></Field>
                {/* Declared month: hidden – it is the memo date's month
                <Field label="Declared month *"><input type="month" className="input" value={f.declared_month} onChange={(e) => set("declared_month", e.target.value)} /></Field> */}
                <Field label={`${type} document no.`}><input className="input" value={f.document_no} placeholder="Printed memo no." onChange={(e) => set("document_no", e.target.value)} /></Field>
                <div className={`field ${!lessens && !f.ref_invoice_no ? "" : "span-2"}`}>
                    <span className="field-label">Reason</span>
                    <select className="input" value={f.reason} onChange={(e) => set("reason", e.target.value)}>
                        <option value="">— Select —</option>
                        {REASONS[reasonKey].map((r) => <option key={r}>{r}</option>)}
                    </select>
                </div>
                {!lessens && !f.ref_invoice_no && (
                    <div className="field">
                        <span className="field-label">Receivable account *</span>
                        <SearchSelect value={f.account_code} onChange={(v) => set("account_code", v)} options={arapOpts}
                            placeholder="— Select —" searchPlaceholder="Search account..." aria-label="Receivable account" />
                    </div>
                )}
            </div>

            {/* invoice lines: type the qty returned / adjusted (spreadsheet) */}
            {lessens && f.ref_invoice_no && inv && (
                <div className="memo-sec">
                    <span className="memo-sec-title">{side === "customer" ? "Invoice lines" : "Bill lines"}</span>
                    <span className="memo-sec-info">
                        {inv.invoice.document_no || inv.invoice.invoice_no} · {fmtDay(inv.invoice.date)} · Total <b>{fmt2(inv.invoice.total)}</b>
                    </span>
                </div>
            )}
            {lessens && f.ref_invoice_no && (
                <div className="ms-sheet" role="grid" aria-label="Invoice lines">
                    <table className="ms-table">
                        <colgroup>
                            <col style={{ width: 40 }} /><col style={{ width: "22%" }} /><col /><col style={{ width: 80 }} /><col style={{ width: 70 }} />
                            <col style={{ width: 100 }} /><col style={{ width: 130 }} /><col style={{ width: 110 }} /><col style={{ width: 120 }} />
                        </colgroup>
                        <thead>
                            <tr>
                                <th className="ms-num">#</th>
                                <th>Item</th>
                                <th>Account</th>
                                <th className="ta-right">Inv. qty</th>
                                <th className="ta-right">Open</th>
                                <th className="ta-right">Qty</th>
                                <th className="ta-right">Price (VAT incl.)</th>
                                <th>VAT</th>
                                <th className="ta-right">Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!inv && <tr><td colSpan={9} className="ms-empty">Loading lines…</td></tr>}
                            {inv && inv.lines.length === 0 && <tr><td colSpan={9} className="ms-empty">This invoice has no lines.</td></tr>}
                            {inv?.lines.map((l, r) => {
                                const p = picked[l.ref_line_id];
                                const done = l.open_qty <= 0;
                                const on = p && Number(p.quantity) > 0;
                                return (
                                    <tr key={l.ref_line_id} className={done ? "is-done" : on ? "is-on" : ""}>
                                        <td className="ms-num">{r + 1}</td>
                                        <td className="ms-text" title={l.description}>
                                            {l.item_code ? <span className="muted">{l.item_code} · </span> : null}{l.description || "—"}
                                            {l.is_stock && <span className="ms-tag">stock</span>}
                                        </td>
                                        <td className="ms-text muted" title={acctLabel(l.account_code)}>{acctLabel(l.account_code)}</td>
                                        <td className="ms-text ta-right">{l.quantity}</td>
                                        <td className="ms-text ta-right">{done ? "—" : l.open_qty}</td>
                                        {["quantity", "unit_price"].map((k, c) => (
                                            <td key={k} className="ms-cell">
                                                <input className="ms-input" inputMode="decimal" disabled={done}
                                                    data-g="inv" data-r={r} data-c={c}
                                                    value={p?.[k] ?? (k === "unit_price" ? "" : "")}
                                                    placeholder={k === "quantity" ? (done ? "" : String(l.open_qty)) : String(l.unit_price)}
                                                    onFocus={(e) => e.target.select()}
                                                    onChange={(e) => setPick(l, k, e.target.value)}
                                                    onKeyDown={(e) => cellKey(e, "inv", r, c, inv.lines.length, 2)}
                                                    aria-label={`${k === "quantity" ? "Qty" : "Price"}, row ${r + 1}`} />
                                            </td>
                                        ))}
                                        <td className="ms-text muted">{VAT_TYPES.find((v) => v.value === l.vat_type)?.label}</td>
                                        <td className="ms-text ta-right strong">{on ? fmt2(r2(Number(p.quantity || 0) * Number(p.unit_price || 0))) : ""}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {lessens && f.ref_invoice_no && (
                <p className="field-hint ms-hint">
                    Type the qty in the lines on the memo; leave it empty to skip a line. <kbd>Enter</kbd> / <kbd>↓</kbd> next row · <kbd>↑</kbd> row above · <kbd>←</kbd> <kbd>→</kbd> next cell.
                </p>
            )}

            {/* extra-charge lines (DM customer) – spreadsheet */}
            {!lessens && (
                <>
                    <div className="memo-sec"><span className="memo-sec-title">Charges</span></div>
                    <div className="ms-sheet" role="grid" aria-label="Charges">
                        <table className="ms-table">
                            <colgroup>
                                <col style={{ width: 40 }} /><col style={{ width: "20%" }} /><col /><col style={{ width: "22%" }} />
                                <col style={{ width: 80 }} /><col style={{ width: 120 }} /><col style={{ width: 130 }} /><col style={{ width: 110 }} /><col style={{ width: 34 }} />
                            </colgroup>
                            <thead>
                                <tr>
                                    <th className="ms-num">#</th>
                                    <th>Item</th>
                                    <th>Description</th>
                                    <th>Income account *</th>
                                    <th className="ta-right">Qty</th>
                                    <th className="ta-right">Price (VAT incl.)</th>
                                    <th>VAT</th>
                                    <th className="ta-right">Amount</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {free.map((l, r) => (
                                    <tr key={l.key}>
                                        <td className="ms-num">{r + 1}</td>
                                        <td className="ms-cell ms-select">
                                            <SearchSelect value={l.item_id} onChange={(v) => setFreeLine(l.key, "item_id", v)} options={itemOpts}
                                                placeholder="— None —" searchPlaceholder="Search item..." aria-label={`Item, row ${r + 1}`} />
                                        </td>
                                        <td className="ms-cell">
                                            <input className="ms-input ta-left" data-g="free" data-r={r} data-c={0} value={l.description} placeholder="e.g. Delivery charge"
                                                onChange={(e) => setFreeLine(l.key, "description", e.target.value)}
                                                onKeyDown={(e) => cellKey(e, "free", r, 0, free.length, 3, addFree)} aria-label={`Description, row ${r + 1}`} />
                                        </td>
                                        <td className="ms-cell ms-select">
                                            <SearchSelect value={l.account_code} onChange={(v) => setFreeLine(l.key, "account_code", v)} options={accOpts}
                                                placeholder="— Select —" searchPlaceholder="Search account..." aria-label={`Account, row ${r + 1}`} />
                                        </td>
                                        {["quantity", "unit_price"].map((k, i) => (
                                            <td key={k} className="ms-cell">
                                                <input className="ms-input" inputMode="decimal" data-g="free" data-r={r} data-c={i + 1}
                                                    value={l[k]} placeholder={k === "quantity" ? "1" : "0.00"}
                                                    onFocus={(e) => e.target.select()}
                                                    onChange={(e) => setFreeLine(l.key, k, numOnly(e.target.value))}
                                                    onKeyDown={(e) => cellKey(e, "free", r, i + 1, free.length, 3, addFree)}
                                                    aria-label={`${k === "quantity" ? "Qty" : "Price"}, row ${r + 1}`} />
                                            </td>
                                        ))}
                                        <td className="ms-cell">
                                            <select className="ms-input ms-sel" value={l.vat_type} onChange={(e) => setFreeLine(l.key, "vat_type", e.target.value)} aria-label={`VAT, row ${r + 1}`}>
                                                {VAT_TYPES.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                                            </select>
                                        </td>
                                        <td className="ms-text ta-right strong">{fmt2(r2(Number(l.quantity || 0) * Number(l.unit_price || 0)))}</td>
                                        <td className="ms-cell ms-del">
                                            <button type="button" disabled={free.length === 1} onClick={() => setFree((ls) => ls.filter((x) => x.key !== l.key))}
                                                aria-label={`Remove row ${r + 1}`} title="Remove row">✕</button>
                                        </td>
                                    </tr>
                                ))}
                                <tr className="ms-new">
                                    <td className="ms-num">+</td>
                                    <td colSpan={8}><button type="button" className="ms-add" onClick={() => { addFree(); focusCell("free", free.length, 0); }}>Add line</button></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <p className="field-hint ms-hint">
                        <kbd>Enter</kbd> / <kbd>↓</kbd> next row (adds one at the end) · <kbd>↑</kbd> row above · <kbd>←</kbd> <kbd>→</kbd> next cell.
                    </p>
                </>
            )}

            <div className="memo-foot">
                <div className="memo-foot-left">
                    <label className="field">
                        <span className="field-label">Remarks</span>
                        <textarea className="input" rows={2} maxLength={1000} value={f.remarks} onChange={(e) => set("remarks", e.target.value)} />
                    </label>
                    {lessens && hasStock && (
                        <label className="memo-check">
                            <input type="checkbox" checked={f.return_stock} onChange={(e) => set("return_stock", e.target.checked)} />
                            {side === "customer" ? "Goods came back – add them to stock" : "Goods go back to the supplier – take them out of stock"}
                        </label>
                    )}
                </div>
                <dl className="memo-totals">
                    <dt>Net of VAT</dt><dd>{fmt2(totals.net)}</dd>
                    <dt>VAT</dt><dd>{fmt2(totals.vat)}</dd>
                    <dt className="strong">Total</dt><dd className="strong">{fmt2(totals.total)}</dd>
                </dl>
            </div>
        </Modal>
    );
}

/* ---------------------------------------------------------------- journal */
function MemoJournal({ no, onClose }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    useEffect(() => {
        apiFetch(`/banking/memos/${encodeURIComponent(no)}/journal`).then(setData).catch((e) => setError(e.message || "Could not load the journal."));
    }, [no]);
    const journal = data?.journal || [];
    const stock = data?.collection || [];
    const Row = ({ r }) => (
        <tr>
            <td>{r.account_code} - {r.account_name}</td>
            <td className="ta-right mono">{r.debit ? fmt2(r.debit) : ""}</td>
            <td className="ta-right mono">{r.credit ? fmt2(r.credit) : ""}</td>
        </tr>
    );
    return (
        <Modal title="Journal" onClose={onClose} size="lg">
            <p className="muted small" style={{ marginTop: 0 }}>{no}</p>
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="table-scroll">
                <table className="table journal-table">
                    <thead>
                        <tr><th>Account No</th><th className="ta-right">Debit</th><th className="ta-right">Credit</th></tr>
                    </thead>
                    <tbody>
                        {!data && !error && <tr><td colSpan={3} className="empty">Loading…</td></tr>}
                        {data && journal.length === 0 && <tr><td colSpan={3} className="empty">No journal entries (void).</td></tr>}
                        {journal.map((r, i) => <Row key={`j${i}`} r={r} />)}
                        {stock.length > 0 && (
                            <>
                                <tr className="journal-section"><td colSpan={3}>{data.collection_label}</td></tr>
                                {stock.map((r, i) => <Row key={`s${i}`} r={r} />)}
                            </>
                        )}
                    </tbody>
                </table>
            </div>
        </Modal>
    );
}