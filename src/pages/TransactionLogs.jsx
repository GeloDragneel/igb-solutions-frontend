// Admin → Logs: who inserted / updated / voided / deleted a transaction, when, and the data before and after
import { useCallback, useEffect, useMemo, useState } from "react";
import SearchCard from "../components/SearchCard";
import DataTable from "../components/DataTable";
import Badge from "../components/Badge";
import Modal from "../components/Modal";
import SearchSelect from "../components/SearchSelect";
import { useAuth, apiFetch } from "../context/AuthContext";
import { usePeriod } from "../context/PeriodContext";
import "./administration/Ticket.css";
import "./TransactionLogs.css";

const TABLE_HEIGHT = "calc(100vh - 380px)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtWhen = (v) => {
    if (!v) return "—";
    const [d, t = "00:00:00"] = String(v).split(/[ T]/);
    const [y, m, day] = d.split("-").map(Number);
    let [h, min, sec] = t.split(":").map(Number);
    const ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${MONTHS[m - 1]} ${String(day).padStart(2, "0")} ${y} ${h}:${String(min).padStart(2, "0")}:${String(sec || 0).padStart(2, "0")} ${ap}`;
};

export const LOG_MODULES = {
    sales: "Sales",
    purchases: "Purchases",
    expenses: "Expenses",
    purchase_order: "Purchase Order",
    receive_inventory: "Receive Inventory",
    inventory_adjustment: "Inventory Adjustment",
    memo: "Credit / Debit Memo",
    receive_money: "Receive Money",
    pay_bill: "Pay Bill",
};
const ACTIONS = { insert: "Insert", update: "Update", void: "Void", cancel: "Cancel", delete: "Delete", post: "Post", status: "Status" };
const ACTION_TONE = { insert: "green", update: "blue", void: "red", cancel: "red", delete: "red", post: "blue", status: "gray" };
const USER_TYPES = { employee: "Employee", client: "Client", client_staff: "Employee" };   // client_staff: old rows, same as Employee

const opt = (map, all) => [{ value: "", label: all }, ...Object.entries(map).map(([value, label]) => ({ value, label }))];

export default function TransactionLogs() {
    const { user } = useAuth();
    const { from, to } = usePeriod();
    const [rows, setRows] = useState([]);
    const [limited, setLimited] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [search, setSearch] = useState("");          // sent to the server (after typing stops)
    const [module, setModule] = useState("");
    const [action, setAction] = useState("");
    const [userType] = useState("");                // User type filter hidden
    const [open, setOpen] = useState(null);

    useEffect(() => {
        const t = setTimeout(() => setSearch(query.trim()), 350);
        return () => clearTimeout(t);
    }, [query]);

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const p = new URLSearchParams({ from, to });
            if (search) p.set("q", search);
            if (module) p.set("module", module);
            if (action) p.set("action", action);
            if (userType) p.set("user_type", userType);
            const r = await apiFetch(`/transaction-logs?${p}`);
            setRows(r?.rows || []);
            setLimited(!!r?.limited);
        } catch (e) {
            setError(e.message || "Couldn't load the logs.");
            setRows([]);
        } finally {
            setLoading(false);
        }
    }, [from, to, search, module, action, userType]);
    useEffect(() => { load(); }, [load, user?.id, user?.caid]);

    const columns = useMemo(() => [
        { key: "created_at", label: "Date & Time", render: (r) => <span className="mono">{fmtWhen(r.created_at)}</span> },
        { key: "module", label: "Transaction", value: (r) => LOG_MODULES[r.module] || r.module, render: (r) => <span className="strong">{LOG_MODULES[r.module] || r.module}</span> },
        { key: "action", label: "Action", value: (r) => ACTIONS[r.action] || r.action, render: (r) => <Badge tone={ACTION_TONE[r.action] || "gray"}>{(ACTIONS[r.action] || r.action).toUpperCase()}</Badge> },
        { key: "reference_no", label: "Generated No", render: (r) => <span className="mono">{r.reference_no || "—"}</span> },
        { key: "document_no", label: "Document No", render: (r) => r.document_no || "—" },
        { key: "related_no", label: "For Invoice", render: (r) => r.related_no || <span className="muted">—</span> },
        { key: "user_name", label: "By", render: (r) => r.user_name || "—" },
        { key: "user_type", label: "User Type", value: (r) => USER_TYPES[r.user_type] || r.user_type, render: (r) => USER_TYPES[r.user_type] || r.user_type || "—" },
        { key: "changed", label: "Changes", align: "right", value: (r) => r.changed ?? -1, render: (r) => (r.changed == null ? <span className="muted">—</span> : `${r.changed} field${r.changed === 1 ? "" : "s"}`) },
    ], []);

    return (
        <>
            <SearchCard
                query={query}
                setQuery={setQuery}
                placeholder="Search generated no (invoice no), document no or user..."
                extra={
                    <>
                        <div className="tl-sel">
                            <SearchSelect value={module} onChange={setModule} options={opt(LOG_MODULES, "All transactions")} aria-label="Transaction" />
                        </div>
                        <div className="tl-sel tl-sel-sm">
                            <SearchSelect value={action} onChange={setAction} options={opt(ACTIONS, "All actions")} aria-label="Action" />
                        </div>
                        {/* User type filter: hidden */}
                    </>
                }
                actions={[{ label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading }]}
                sticky
            />

            {limited && <p className="tl-note">Showing the newest 2,000 – narrow the search to see older ones.</p>}

            {error && (
                <div className="alert-error" role="alert">
                    {error} <button className="btn btn-sm" onClick={load}>Try again</button>
                </div>
            )}

            <div className="sales-table">
                <DataTable
                    bodyHeight={TABLE_HEIGHT}
                    columns={columns}
                    rows={loading ? [] : rows}
                    rowKey="id"
                    exportName={`transaction-logs-${from}-to-${to}`}
                    showToolbar={false}
                    emptyText={loading ? "Loading…" : "No logs for this period."}
                    onRowClick={(r) => setOpen(r)}
                    rowActions={(r) => [{ label: "View details", onClick: () => setOpen(r) }]}
                />
            </div>

            {open && <LogDetail row={open} onClose={() => setOpen(null)} />}
        </>
    );
}

/* ---------- one log: same popup as Ticket (read-only form · items · totals), New data / Old data switch ---------- */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n4 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const monthLabel = (ym) => (ym && /^\d{4}-\d{2}/.test(ym) ? `${MON[+String(ym).slice(5, 7) - 1]} ${String(ym).slice(0, 4)}` : ym || "");
const dateLabel = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}` : d || "");
const PARTY = { sales: "Customer", receive_money: "Customer", inventory_adjustment: "Customer" };

function LogDetail({ row, onClose }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [side, setSide] = useState("new");
    useEffect(() => {
        apiFetch(`/transaction-logs/${row.id}`).then((d) => {
            setData(d);
            if (!d.new_view) setSide("old");
        }).catch((e) => setError(e.message || "Couldn't load the log."));
    }, [row.id]);

    const both = !!(data?.old_view && data?.new_view);
    const inv = data ? (side === "old" ? data.old_view : data.new_view) || data.old_view || data.new_view : null;
    const compare = both ? (side === "new" ? data.old_view : data.new_view) : null;
    const tone = { insert: "is-1", update: "is-0", void: "is-2", cancel: "is-2", delete: "is-2", post: "is-1", status: "is-0" }[row.action] || "is-0";

    return (
        <Modal size="xxlg" onClose={onClose}
            title={(
                <span className="at-mtitle">
                    {LOG_MODULES[row.module] || row.module}
                    <span className={`at-tag ${tone}`}>{(ACTIONS[row.action] || row.action).toUpperCase()}</span>
                </span>
            )}
            footer={<div className="at-foot"><button type="button" className="btn" onClick={onClose}>Close</button></div>}>
            {error && <div className="alert-error" role="alert">{error}</div>}
            {!data && !error && <div className="at-empty">Loading the log…</div>}
            {data && (
                <div className="at-iv">
                    <div className="at-ticket">
                        <div className="at-ticket-info">
                            <span className={`at-act is-${row.action === "insert" ? "edit" : row.action}`}>{(ACTIONS[row.action] || row.action).toUpperCase()}</span>
                            <span className="at-mono">{row.reference_no || "—"}</span>
                            <span>by <b>{row.user_name || "—"}</b> · {USER_TYPES[row.user_type] || row.user_type || "—"}</span>
                            <span>{fmtWhen(row.created_at)}</span>
                        </div>
                        <div className="at-reason">
                            <b>Document No</b><span>{row.document_no || "—"}{row.related_no ? ` · for ${row.related_no}` : ""}</span>
                        </div>
                    </div>

                    {both && (
                        <div className="at-switch" role="tablist" aria-label="Show">
                            <button type="button" role="tab" aria-selected={side === "new"} className={side === "new" ? "is-on" : ""} onClick={() => setSide("new")}>New data</button>
                            <button type="button" role="tab" aria-selected={side === "old"} className={side === "old" ? "is-on" : ""} onClick={() => setSide("old")}>Old data</button>
                            <span className="at-legend"><i /> changed</span>
                        </div>
                    )}
                    {!both && <p className="tl-only">{data.new_view ? "New record – no old data." : "Removed – this is the data before it was deleted."}</p>}

                    {inv && <LogView module={row.module} inv={inv} compare={compare} />}
                </div>
            )}
        </Modal>
    );
}

function F({ label, children, changed }) {
    return (
        <div className={`at-f${changed ? " is-changed" : ""}`}>
            <span className="at-f-label">{label}</span>
            <div className="at-f-box" title={typeof children === "string" ? children : undefined}>{children || <span className="at-f-empty">—</span>}</div>
        </div>
    );
}

function LogView({ module, inv, compare }) {
    const lines = inv.lines || [];
    const party = PARTY[module] || (module === "memo" ? "Customer / Supplier" : "Vendor");
    const vatLabel = module === "sales" ? "Output VAT" : "VAT";
    const diff = (k) => !!compare && String(compare[k] ?? "") !== String(inv[k] ?? "");
    const linesChanged = !!compare && JSON.stringify(compare.lines) !== JSON.stringify(inv.lines);
    return (
        <div className="at-inv">
            <div className="at-form-ro tl-form">
                <F label={party} changed={diff("party")}>{inv.party}</F>
                <F label="TIN">{inv.party_tin}</F>
                <F label="Date" changed={diff("date")}>{dateLabel(inv.date)}</F>
                <F label="Declared Month" changed={diff("declared_month")}>{monthLabel(inv.declared_month)}</F>
                <F label="Generated No">{inv.invoice_no}</F>
                <F label="Document #" changed={diff("document_no")}>{inv.document_no}</F>
                <F label="Document Type" changed={diff("document_type")}>{inv.document_type}</F>
                <F label="Accounts" changed={diff("account")}>{inv.account}</F>
                <F label="Status" changed={diff("invoice_status")}>{inv.invoice_status}</F>
                {inv.currency && <F label="Currency" changed={diff("currency")}>{inv.currency}</F>}
                {inv.bank && <F label="Bank / Payment" changed={diff("bank")}>{inv.bank}</F>}
                <F label="Remarks" changed={diff("remarks")}>{inv.remarks}</F>
                <F label="Attachment" changed={diff("attachment")}>{inv.attachment ? <span className="at-f-file" title={inv.attachment}>{inv.attachment}</span> : ""}</F>
            </div>

            <div className={`at-items${linesChanged ? " is-changed" : ""}`}>
                <table>
                    <thead>
                        <tr>
                            <th className="at-c-no">#</th><th>Description</th><th>Accounts</th><th>Unit Type</th>
                            <th className="at-num">Qty</th><th className="at-num">Price</th><th className="at-num">Total</th>
                            <th className="at-num">{vatLabel}</th><th className="at-num">Net of VAT</th>
                            <th className="at-num">VAT Exempt</th><th className="at-num">Non VAT</th><th className="at-num">Zero Rated</th>
                        </tr>
                    </thead>
                    <tbody>
                        {lines.map((l, i) => (
                            <tr key={i}>
                                <td className="at-c-no">{i + 1}</td>
                                <td title={l.description}>{l.description || (l.ref ? `For ${l.ref}` : "—")}</td>
                                <td title={l.account}>{l.account || "—"}</td>
                                <td>{l.unit_type}</td>
                                <td className="at-num">{n2(l.quantity)}</td>
                                <td className="at-num">{n4(l.price)}</td>
                                <td className="at-num">{n2(l.total)}</td>
                                <td className="at-num">{n4(l.vat)}</td>
                                <td className="at-num">{n4(l.net_of_vat)}</td>
                                <td className="at-num">{n4(l.vat_exempt)}</td>
                                <td className="at-num">{n4(l.non_vat)}</td>
                                <td className="at-num">{n4(l.zero_rated)}</td>
                            </tr>
                        ))}
                        {!lines.length && <tr><td colSpan={12} className="at-empty">No items.</td></tr>}
                    </tbody>
                </table>
            </div>

            <div className="at-foot-sum">
                <F label="Sub Total" changed={diff("sub_total")}><span className="at-f-num">{n4(inv.sub_total)}</span></F>
                <F label="ATC (VT/PT)" changed={diff("atc_vt")}>{inv.atc_vt}</F>
                <F label="2307 (VT/PT)" changed={diff("vt_2307")}><span className="at-f-num">{n4(inv.vt_2307)}</span></F>
                <F label="2307 (VT/PT) Declared Month" changed={diff("vt_month")}>{monthLabel(inv.vt_month)}</F>
                <F label="ATC (IT)" changed={diff("atc_it")}>{inv.atc_it}</F>
                <F label="2307 (IT)" changed={diff("it_2307")}><span className="at-f-num">{n4(inv.it_2307)}</span></F>
                <F label="2307 (IT) Declared Month" changed={diff("it_month")}>{monthLabel(inv.it_month)}</F>
                <F label="Discount Amt" changed={diff("discount")}><span className="at-f-num">{n4(inv.discount)}</span></F>
                <F label="Total" changed={diff("total")}><span className="at-f-num is-total">{n4(inv.total)}</span></F>
            </div>
        </div>
    );
}