// Task → Inventory → Variance (old Inventory_And_Services/Variance.php)
// List of inventory adjustments: Account · Item · Transaction Date · Declared Month · Qty · Reason
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SearchCard from "../../../components/SearchCard";
import DataTable from "../../../components/DataTable";
import Modal, { Field } from "../../../components/Modal";
import ConfirmDialog from "../../../components/ConfirmDialog";
import SearchSelect from "../../../components/SearchSelect";
import { useToast } from "../../../components/Toast";
import { useAuth, apiFetch } from "../../../context/AuthContext";
import { INVENTORY_TABS } from "./inventoryMeta";
import "./InventoryVariance.css";
import ReportsTab from "./ReportsTab";
import PageTour, { useTour, byText } from "../../../components/PageTour";

// Adjustment tour (parts that are not on the screen are skipped)
const ADJ_TOUR = [
    { target: '[data-tour="adj-top"] input', title: "Search", text: "Type an item, an account, a date or a reason." },
    { target: byText('[data-tour="adj-top"] button', "Refresh"), title: "Refresh", text: "Loads the list again from the server." },
    { target: byText('[data-tour="adj-top"] button', "Add New"), title: "Add New", text: "Adds or removes stock: pick the item, the qty (minus removes), the unit cost and the reason. The journal entry fills in by itself." },
    { target: '[data-tour="adj-table"] thead', title: "Columns", text: "Qty plus = gain, minus = loss. Debit / Credit are the accounts of its journal entry; Amount = qty × unit cost." },
    { target: '[data-tour="adj-table"] tbody tr', title: "Edit an adjustment", text: "Click a row to edit it or delete it." },
    { target: () => document.querySelector('[data-tour="adj-table"] tbody tr td:last-child button'), title: "More", text: "The ⋮ menu has Edit and the Journal entry." },
];

const API = "/inventory/stocks";
const TABLE_HEIGHT = "calc(100vh - 375px)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const today = () => new Date().toISOString().slice(0, 10);
const fmtDay = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return `${MONTHS[m - 1]} ${String(d).padStart(2, "0")} ${y}`;
};
const fmtMonth = (ym) => {
    if (!ym || !/^\d{4}-\d{2}/.test(ym)) return ym || "—";
    const [y, m] = ym.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
};
const n4 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function InventoryVariance() {
    const { user } = useAuth();
    const notify = useToast();

    const [rows, setRows] = useState([]);
    const [lk, setLk] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [edit, setEdit] = useState(null);
    const [journalFor, setJournalFor] = useState(null);
    const [loadedOnce, setLoadedOnce] = useState(false);
    // starts on load (after the list is in) · skipped / closed → not again for 1 day · the Tour button shows it again
    const tour = useTour("inventory-adjustment", { auto: loadedOnce });

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            setRows(await apiFetch(`${API}/adjustments`));
        } catch (e) {
            setError(e.message || "Couldn't load adjustments.");
            setRows([]);
        } finally {
            setLoading(false);
            setLoadedOnce(true);
        }
    }, []);

    useEffect(() => { load(); }, [load, user?.id, user?.caid]);
    useEffect(() => {
        apiFetch(`${API}/lookups`).then(setLk).catch(() => setLk({ items: [], reasons: [] }));
    }, [user?.id, user?.caid]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter((r) =>
            [r.account_code, r.account_name, r.debit_account, r.debit_name, r.credit_account, r.credit_name, r.item, r.item_code, r.transaction_date, r.declared_month, r.reason]
                .join(" ").toLowerCase().includes(q)
        );
    }, [rows, query]);

    const columns = [
        // { key: "account", label: "Account", value: (r) => `${r.account_code} - ${r.account_name}`, render: (r) => (r.account_code ? `${r.account_code} - ${r.account_name}` : "—") },
        { key: "item", label: "Item", render: (r) => <span className="strong">{r.item || "—"}</span> },
        { key: "transaction_date", label: "Transaction Date", render: (r) => fmtDay(r.transaction_date) },
        { key: "declared_month", label: "Declared Month", render: (r) => fmtMonth(r.declared_month) },
        { key: "qty", label: "Qty", align: "right", value: (r) => Number(r.qty), render: (r) => <span className="mono">{n2(r.qty)}</span> },
        { key: "reason", label: "Reason", render: (r) => r.reason || "—" },
        { key: "debit", label: "Debit", value: (r) => r.debit_account || "", render: (r) => (r.debit_account ? <span title={r.debit_name}>{r.debit_account} - {r.debit_name}</span> : <span className="muted">—</span>) },
        { key: "credit", label: "Credit", value: (r) => r.credit_account || "", render: (r) => (r.credit_account ? <span title={r.credit_name}>{r.credit_account} - {r.credit_name}</span> : <span className="muted">—</span>) },
        { key: "amount", label: "Amount", align: "right", value: (r) => Number(r.amount), render: (r) => <span className="mono strong">{r.amount ? n2(r.amount) : "—"}</span> },
    ];

    const openRow = (r) => setEdit({
        id: r.id, transaction_date: r.transaction_date, declared_month: (r.declared_month || "").slice(0, 7),
        item_id: String(r.item_id), qty: r.qty, reason_id: String(r.reason_id || ""),
        debit_account: r.debit_account || "", credit_account: r.credit_account || "", unit_cost: r.unit_cost ? String(r.unit_cost) : "",
    });
    const openNew = () => setEdit({
        id: null, transaction_date: today(), declared_month: today().slice(0, 7), item_id: "", qty: "", reason_id: "",
        debit_account: "", credit_account: "", unit_cost: "",
    });

    return (
        <>
            <div data-tour="adj-top" style={{ display: "contents" }}>
                <SearchCard
                    query={query}
                    setQuery={setQuery}
                    placeholder="Search account, item, date or reason..."
                    navTabs={INVENTORY_TABS}
                    actions={[
                        { label: "Tour", onClick: tour.start },
                        { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
                        { label: "Add New", icon: "plus", variant: "primary", onClick: openNew, disabled: !lk },
                    ]}
                    sticky
                />
            </div>
            <ReportsTab within='[data-tour="adj-top"]' />

            {error && (
                <div className="alert-error" role="alert">
                    {error} <button className="btn btn-sm" onClick={load}>Try again</button>
                </div>
            )}

            <div className="sales-table" data-tour="adj-table">
                <DataTable
                    bodyHeight={TABLE_HEIGHT}
                    columns={columns}
                    rows={loading ? [] : filtered}
                    rowKey="id"
                    exportName="inventory-variance"
                    showToolbar={false}
                    emptyText={loading ? "Loading…" : "No inventory adjustments yet."}
                    onRowClick={openRow}
                    rowActions={(r) => [{ label: "Edit", onClick: () => openRow(r) }, { label: "Journal", onClick: () => setJournalFor(r) }]}
                />
            </div>

            {edit && lk && (
                <AdjustmentModal
                    initial={edit}
                    lookups={lk}
                    onClose={() => setEdit(null)}
                    onSaved={(msg) => { setEdit(null); notify(msg); load(); }}
                />
            )}
            {journalFor && <AdjJournal row={journalFor} onClose={() => setJournalFor(null)} />}
            <PageTour open={tour.open} onClose={tour.close} steps={ADJ_TOUR} />
        </>
    );
}

/* ---------- Inventory Adjustment (old modal_Inventory_Adjustment) ---------- */
function AdjustmentModal({ initial, lookups, onClose, onSaved }) {
    const [f, setF] = useState(initial);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

    const itemOpts = [{ value: "", label: "— None —" }, ...lookups.items.map((i) => ({ value: String(i.id), label: i.description || i.item_code, hint: i.item_code }))];
    const reasonOpts = [{ value: "", label: "— None —" }, ...lookups.reasons.map((r) => ({ value: String(r.id), label: r.name }))];
    const item = lookups.items.find((i) => String(i.id) === String(f.item_id));
    const accounts = lookups.accounts || [];
    const accName = Object.fromEntries(accounts.map((a) => [String(a.account_code), a.account_name]));
    // accounts not in the Charts of Account yet: "new:Name" – added to the Charts of Account on Submit
    const isNew = (v) => String(v || "").startsWith("new:");
    const newNames = [...new Set([f.debit_account, f.credit_account].filter(isNew).map((v) => v.slice(4)))];
    const acctOpts = [
        { value: "", label: "— Select —" },
        ...newNames.map((n) => ({ value: `new:${n}`, label: `＋ ${n} (new – added on Submit)` })),
        ...accounts.map((a) => ({ value: String(a.account_code), label: `${a.account_code} - ${a.account_name}` })),
    ];
    const addAccount = (k) => (typed) => {
        const name = String(typed || "").trim();
        if (!name) return;
        const have = accounts.find((a) => a.account_name.trim().toLowerCase() === name.toLowerCase());
        set(k, have ? String(have.account_code) : `new:${name}`);
    };
    const qty = Number(f.qty) || 0;
    const gain = qty > 0;
    const cost = f.unit_cost !== "" ? Number(f.unit_cost) || 0 : Number(item?.last_unit_cost) || 0;
    const amount = Math.round(Math.abs(qty) * cost * 100) / 100;

    // fill in the entry from the item and the +/- of the qty (the inventory side is always the item's inventory account)
    //   gain  (+)  Dr Inventory          · Cr Inventory Gain / Other Income
    //   loss  (−)  Dr Inventory Loss/COS · Cr Inventory
    //   no such account yet → a new "Inventory Gain" / "Inventory Loss" account, made on Submit
    const otherSide = (isGain) => (isGain ? lookups.gain_account || "new:Inventory Gain" : lookups.loss_account || "new:Inventory Loss");
    // on a new item or when the qty turns from + to − (or back): fill both sides again; on open of a saved one keep its accounts
    const first = useRef(true);
    useEffect(() => {
        if (first.current && initial.id && initial.debit_account) { first.current = false; return; }
        first.current = false;
        if (!item || !qty) return;
        const inv = item.inventory_account || "";
        setF((x) => (gain
            ? { ...x, debit_account: inv, credit_account: otherSide(true) }
            : { ...x, debit_account: otherSide(false), credit_account: inv }));
    }, [f.item_id, gain, qty !== 0]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (item && !(initial.id && String(initial.item_id) === String(f.item_id))) setF((x) => ({ ...x, unit_cost: item.last_unit_cost ? String(item.last_unit_cost) : "" }));
    }, [f.item_id]); // eslint-disable-line react-hooks/exhaustive-deps

    const submit = async () => {
        if (!f.item_id) return setError("Item is required.");
        if (!item?.inventory_account || item.inventory_account === "0") return setError("The selected item has no inventory account (GL Inventory Account).");
        if (f.qty === "" || Number(f.qty) === 0) return setError("Qty is required.");
        if (!f.reason_id) return setError("Reason is required.");
        if (!f.debit_account || !f.credit_account) return setError("Pick the Debit and Credit accounts.");
        if (f.debit_account === f.credit_account) return setError("Debit and Credit must be different accounts.");
        setSaving(true);
        setError("");
        try {
            const res = await apiFetch(f.id ? `${API}/adjustments/${f.id}` : `${API}/adjustments`, {
                method: f.id ? "PUT" : "POST",
                body: JSON.stringify({
                    ...f, declared_month: String(f.transaction_date).slice(0, 7),            // declared month = the date's month
                    item_id: Number(f.item_id), qty: Number(f.qty), reason_id: Number(f.reason_id), unit_cost: cost,
                }),
            });
            onSaved(res.message || "Record successfully saved");
        } catch (e) {
            setError(e.message || "Couldn't save.");
            setSaving(false);
        }
    };

    const remove = async () => {
        try {
            const res = await apiFetch(`${API}/adjustments/${f.id}`, { method: "DELETE" });
            onSaved(res.message || "Adjustment deleted");
        } catch (e) {
            setError(e.message || "Couldn't delete.");
            setConfirmDelete(false);
        }
    };

    return (
        <Modal
            title={f.id ? "Edit Inventory Adjustment" : "Inventory Adjustment"}
            onClose={onClose}
            size="lg"
            footer={
                <>
                    {f.id && <button className="btn btn-danger" style={{ marginRight: "auto" }} onClick={() => setConfirmDelete(true)} disabled={saving}>Delete</button>}
                    <button className="btn" onClick={onClose} disabled={saving}>Close</button>
                    <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : "Submit"}</button>
                </>
            }
        >
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="adj-grid">
                <div className="field adj-span-2">
                    <span className="field-label">Item</span>
                    <SearchSelect value={String(f.item_id || "")} onChange={(v) => set("item_id", v)} options={itemOpts} searchPlaceholder="Search item..." aria-label="Item" />
                </div>
                <Field label="Date"><input type="date" className="input" value={f.transaction_date} onChange={(e) => set("transaction_date", e.target.value)} /></Field>
                {/* Declared Month: hidden – it is the date's month
        <Field label="Declared Month"><input type="month" className="input" value={f.declared_month} onChange={(e) => set("declared_month", e.target.value)} /></Field> */}
                <Field label="Qty (use minus to remove)">
                    <input className="input ta-right" inputMode="decimal" value={f.qty} onChange={(e) => set("qty", e.target.value.replace(/[^\d.-]/g, ""))} placeholder="e.g. 5 or -2" />
                </Field>
                <Field label="Unit cost">
                    <input className="input ta-right" inputMode="decimal" value={f.unit_cost} placeholder={item?.last_unit_cost ? String(item.last_unit_cost) : "0.00"}
                        onChange={(e) => set("unit_cost", e.target.value.replace(/[^\d.]/g, ""))} />
                </Field>
                <div className="field">
                    <span className="field-label">Amount</span>
                    <div className="adj-amount">{n2(amount)}</div>
                </div>
                <div className="field adj-span-2">
                    <span className="field-label">Remarks</span>
                    <SearchSelect value={String(f.reason_id || "")} onChange={(v) => set("reason_id", v)} options={reasonOpts} searchPlaceholder="Search reason..." aria-label="Reason" />
                </div>
            </div>

            <div className="adj-entry">
                <div className="adj-entry-head">
                    <span>Journal entry</span>
                    {qty !== 0 && <span className={`adj-kind ${gain ? "is-gain" : "is-loss"}`}>{gain ? "Gain · stock added" : "Loss · stock removed"}</span>}
                </div>
                <div className="adj-sheet" role="grid" aria-label="Journal entry">
                    <table className="adj-table">
                        <colgroup>
                            <col style={{ width: 40 }} /><col /><col style={{ width: 130 }} /><col style={{ width: 130 }} />
                        </colgroup>
                        <thead>
                            <tr><th className="adj-num">#</th><th>Account</th><th className="ta-right">Debit</th><th className="ta-right">Credit</th></tr>
                        </thead>
                        <tbody>
                            {[
                                { k: "debit_account", locked: !!item && qty > 0, dr: amount, cr: 0 },
                                { k: "credit_account", locked: !!item && qty < 0, dr: 0, cr: amount },
                            ].map((l, r) => (
                                <tr key={l.k} className={l.locked ? "is-locked" : ""}>
                                    <td className="adj-num">{r + 1}</td>
                                    <td className="adj-cell adj-acct" title={l.locked ? "The item's inventory account" : undefined}>
                                        <SearchSelect value={String(f[l.k] || "")} onChange={(v) => set(l.k, v)} options={acctOpts} disabled={l.locked}
                                            onAddNew={l.locked ? undefined : addAccount(l.k)} addNewLabel="Add new account"
                                            searchPlaceholder="Search or type a new account..." aria-label={r === 0 ? "Debit account" : "Credit account"} />
                                    </td>
                                    <td className="adj-cell adj-val">{l.dr ? n2(l.dr) : ""}</td>
                                    <td className="adj-cell adj-val">{l.cr ? n2(l.cr) : ""}</td>
                                </tr>
                            ))}
                            <tr className="adj-total">
                                <td className="adj-num" />
                                <td className="adj-cell adj-label">Total</td>
                                <td className="adj-cell adj-val">{amount ? n2(amount) : ""}</td>
                                <td className="adj-cell adj-val">{amount ? n2(amount) : ""}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="adj-hint">
                    {!item ? "Pick the item and qty first." : !qty ? "Enter the qty: plus adds stock (gain), minus removes it (loss)." :
                        gain ? `Debit is the item's inventory account (${item.inventory_account} - ${accName[item.inventory_account] || ""}). Pick where the gain goes.`
                            : `Credit is the item's inventory account (${item.inventory_account} - ${accName[item.inventory_account] || ""}). Pick where the loss goes.`}
                    {" "}Amount = qty × unit cost.
                    {newNames.length > 0 && <> <b>{newNames.join(", ")}</b> is not in your Charts of Account yet – it is added when you Submit.</>}
                </p>
            </div>
            {confirmDelete && (
                <ConfirmDialog
                    title="Delete this adjustment?"
                    message={`${n2(f.qty)} on ${f.transaction_date} will be removed from stock.`}
                    confirmLabel="Delete"
                    onCancel={() => setConfirmDelete(false)}
                    onConfirm={remove}
                />
            )}
        </Modal>
    );
}

/* ---------- Journal of one adjustment ---------- */
function AdjJournal({ row, onClose }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    useEffect(() => {
        apiFetch(`${API}/adjustments/${row.id}/journal`).then(setData).catch((e) => setError(e.message || "Couldn't load the journal."));
    }, [row.id]);
    const journal = data?.journal || [];
    return (
        <Modal title="Journal" onClose={onClose} size="lg">
            <p className="muted small" style={{ marginTop: 0 }}>{row.item} · {fmtDay(row.transaction_date)} · {n4(row.qty)} · {row.reason || ""}</p>
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="table-scroll">
                <table className="table journal-table">
                    <thead><tr><th>Account No</th><th className="ta-right">Debit</th><th className="ta-right">Credit</th></tr></thead>
                    <tbody>
                        {!data && !error && <tr><td colSpan={3} className="empty">Loading…</td></tr>}
                        {data && journal.length === 0 && <tr><td colSpan={3} className="empty">No entry yet – open it, pick the Debit / Credit accounts and Submit.</td></tr>}
                        {journal.map((r, i) => (
                            <tr key={i}>
                                <td>{r.account_code} - {r.account_name}</td>
                                <td className="ta-right mono">{r.debit ? n2(r.debit) : ""}</td>
                                <td className="ta-right mono">{r.credit ? n2(r.credit) : ""}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Modal>
    );
}