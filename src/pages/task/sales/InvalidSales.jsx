import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import SearchCard from "../../../components/SearchCard";
import ServerDataTable from "../../../components/ServerDataTable";   // paging / search / sort on the backend
import useServerTable from "../../../components/useServerTable";
import Badge from "../../../components/Badge";
import Modal, { Field } from "../../../components/Modal";
import Icon from "../../../components/Icons";
import { SALES_TABS } from "../../../components/routesMeta";
import { useAuth, apiFetch } from "../../../context/AuthContext";
import { usePeriod } from "../../../context/PeriodContext";
import { TicketViewModal } from "./SalesDetail";
import InvoiceLogsModal from "../../../components/invoice/InvoiceLogsModal";
import InvalidReasonModal from "../../../components/invoice/InvalidReasonModal";
import Copyable from "../../../components/CopyCell";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TABLE_HEIGHT = "calc(100vh - 375px)";

// "2026-09-19" -> "Sep 19 2026"
const fmtDay = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return `${MONTHS[m - 1]} ${String(d).padStart(2, "0")} ${y}`;
};

// 2,142.8571
const fmt4 = (n) => Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

// 153,025.00 (blank when 0)
const fmt2 = (n) =>
    Number(n) ? Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
// receipt status (same labels as the old Invalid tab)
const SCAN_STATUS = {
    2: { label: "Invalid", tone: "red" },
    3: { label: "Partially Invalid", tone: "blue" },
    5: { label: "Cancel", tone: "gray" },
};
export default function InvalidSales() {
    const { user } = useAuth();
    const { from, to } = usePeriod();
    const navigate = useNavigate();

    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState([]);
    const [clearTicks, setClearTicks] = useState(0);
    const [journalFor, setJournalFor] = useState(null);
    const [ticketFor, setTicketFor] = useState(null);
    const [logsFor, setLogsFor] = useState(null);
    const [remarksFor, setRemarksFor] = useState(null);   // row whose invalid reason is shown
    const fromMonth = from.slice(0, 7);
    const toMonth = to.slice(0, 7);

    // backend paging: only this page's rows come from the server (search + sort there too)
    const list = useServerTable({
        path: "/sales",
        params: { from: fromMonth, to: toMonth, trans_type: "invalid" },
        query,
        stateKey: "sales-invalid",
        scope: `${user?.id}:${user?.caid}`,
        match: (r, t) => [r.customer_name, r.invoice_no, r.document_no, r.reason, SCAN_STATUS[r.scan_status]?.label].join(" ").toLowerCase().includes(t),
    });
    const { rows, loading, loadedOnce, error, refresh } = list;   // Refresh = clear the cache + load again

    const columns = [
        { key: "customer_name", label: "Customer Name", render: (r) => <Copyable text={r.customer_name}><Trunc text={r.customer_name} className="strong" max={240} /></Copyable> },
        {
            key: "invoice_no",
            label: "Invoice No",
            render: (r) => (
                <div className="inv-no-cell">
                    <Copyable text={r.invoice_no}><span className="mono">{r.invoice_no}</span></Copyable>
                    {r.ticket_no && (
                        <button
                            type="button"
                            className="ticket-icon"
                            onClick={() => setTicketFor(r.ticket_no)}
                            data-tip={`Ticket pending: ${r.ticket_no}`}
                            aria-label={`View pending ticket ${r.ticket_no}`}
                        >
                            <Icon name="fileText" size={14} />
                        </button>
                    )}
                </div>
            ),
        },
        { key: "document_no", label: "Document No", render: (r) => <Copyable text={r.document_no}><Trunc text={r.document_no} max={160} /></Copyable> },
        { key: "transaction_date", label: "Transaction Date", render: (r) => fmtDay(r.transaction_date) },
        { key: "declared_month", label: "Declared Month" },
        { key: "total", label: "Total", align: "right", value: (r) => Number(r.total), render: (r) => <span className="mono">{fmt4(r.total)}</span> },
        { key: "reason", label: "Reason", sortable: false, render: (r) => <Trunc text={r.reason} max={220} /> },
        {
            key: "scan_status",
            label: "Status",
            sortable: false,
            value: (r) => SCAN_STATUS[r.scan_status]?.label || "",
            render: (r) => {
                const s = SCAN_STATUS[r.scan_status];
                return s ? <Badge tone={s.tone}>{s.label}</Badge> : "—";
            },
        },
    ];

    const location = useLocation();
    const openInvoice = (r) =>
        navigate(`/task/sales/${encodeURIComponent(r.invoice_no)}`, { state: { from: location.pathname, fromScan: true } });

    // ⋮ menu for each row
    const rowActions = (r) => [
        { label: "Journal", onClick: () => setJournalFor(r.invoice_no) },
        { label: "Logs", onClick: () => setLogsFor(r.invoice_no) },
        { label: "Reason", onClick: () => setRemarksFor(r) },
    ];

    // "Update Declared Month" only when something is ticked (no Add Sale here)
    const actions = [
        { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: refresh, disabled: loading },
    ];

    return (
        <>
            <SearchCard
                query={query}
                setQuery={setQuery}
                placeholder="Search customer, invoice or document no..."
                navTabs={SALES_TABS}
                actions={actions}
                actionsLead={
                    selected.length > 0 && (
                        <div className="sel-chip">
                            <span>{selected.length} selected</span>
                            <button type="button" className="btn btn-sm" onClick={() => setClearTicks((n) => n + 1)}>
                                Clear
                            </button>
                        </div>
                    )
                }
                sticky
            />

            {error && (
                <div className="alert-error" role="alert">
                    {error} <button className="btn btn-sm" onClick={refresh}>Try again</button>
                </div>
            )}

            {loading && !loadedOnce ? (
                <TableSkeleton columns={columns} bodyHeight={TABLE_HEIGHT} />
            ) : (
                <div className="sales-table">
                    <ServerDataTable
                        bodyHeight={TABLE_HEIGHT}
                        columns={columns}
                        rows={rows}
                        rowKey="id"
                        total={list.total}
                        page={list.page}
                        pageSize={list.pageSize}
                        onPage={list.setPage}
                        onPageSize={list.setPageSize}
                        sort={list.sort}
                        onSort={list.onSort}
                        onExport={() => list.exportAll(columns, `invalid-sales-${fromMonth}-to-${toMonth}`)}
                        exporting={list.exporting}
                        loading={loading}
                        emptyText={list.q ? `Nothing matches “${list.q}”.` : "No records for this period."}
                        selectable
                        onSelectionChange={setSelected}
                        resetSelection={clearTicks}
                        onRowClick={openInvoice}
                        rowActions={rowActions}
                    />
                </div>
            )}
            {journalFor && <JournalModal invoiceNo={journalFor} onClose={() => setJournalFor(null)} />}
            {ticketFor && <TicketViewModal ticketNo={ticketFor} onClose={() => setTicketFor(null)} />}
            {logsFor && <InvoiceLogsModal type="sales" invoiceNo={logsFor} onClose={() => setLogsFor(null)} />}
            {remarksFor && <InvalidReasonModal row={remarksFor} partyLabel="Customer" onClose={() => setRemarksFor(null)} />}
        </>
    );
}

/* ---------- Loading placeholder for the table ---------- */
function TableSkeleton({ columns, bodyHeight, rows = 10 }) {
    const widths = ["70%", "85%", "60%", "55%", "65%", "70%", "45%", "60%"];

    return (
        <section className="card table-card" aria-busy="true" aria-label="Loading">
            <div className="table-scroll scroll-body" style={{ maxHeight: bodyHeight }}>
                <table className="table">
                    <thead>
                        <tr>
                            <th className="col-check"><span className="sk sk-check" /></th>
                            {columns.map((c) => (
                                <th key={c.key} className={c.align ? `ta-${c.align}` : ""}>{c.label}</th>
                            ))}
                            <th className="ta-center">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Array.from({ length: rows }).map((_, r) => (
                            <tr key={r}>
                                <td className="col-check"><span className="sk sk-check" /></td>
                                {columns.map((c, i) => (
                                    <td key={c.key} className={c.align ? `ta-${c.align}` : ""}>
                                        <span
                                            className={`sk sk-cell ${c.key === "status" || c.key === "audit_status" ? "sk-pill" : ""}`}
                                            style={{ width: widths[i % widths.length] }}
                                        />
                                    </td>
                                ))}
                                <td className="ta-center"><span className="sk sk-dots" /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="table-foot">
                <span className="sk sk-foot" />
                <span className="sk sk-foot sk-foot-sm" />
            </div>
        </section>
    );
}

/* ---------- Journal popup ---------- */
function JournalModal({ invoiceNo, onClose }) {
    const [rows, setRows] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        apiFetch(`/sales/invoice/${encodeURIComponent(invoiceNo)}/journal`)
            .then((res) => setRows(Array.isArray(res) ? res : res?.journal || []))
            .catch((e) => setError(e.message || "Couldn't load the journal."));
    }, [invoiceNo]);

    const totalDr = (rows || []).reduce((n, r) => n + Number(r.debit || 0), 0);
    const totalCr = (rows || []).reduce((n, r) => n + Number(r.credit || 0), 0);

    return (
        <Modal title="Journal" onClose={onClose} size="lg">
            <p className="muted small" style={{ marginTop: 0 }}>{invoiceNo}</p>
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="table-scroll">
                <table className="table journal-table">
                    <thead>
                        <tr>
                            <th>Account No</th>
                            <th className="ta-right">Debit</th>
                            <th className="ta-right">Credit</th>
                        </tr>
                    </thead>
                    <tbody>
                        {!rows && !error &&
                            Array.from({ length: 4 }).map((_, i) => (
                                <tr key={i}>
                                    <td><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                                    <td className="ta-right"><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                                    <td className="ta-right"><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                                </tr>
                            ))}
                        {rows && rows.length === 0 && (
                            <tr><td colSpan={3} className="empty">No journal entries.</td></tr>
                        )}
                        {rows?.map((r, i) => (
                            <tr key={i}>
                                <td>{r.account_code} - {r.account_name}</td>
                                <td className="ta-right mono">{fmt2(r.debit)}</td>
                                <td className="ta-right mono">{fmt2(r.credit)}</td>
                            </tr>
                        ))}
                    </tbody>
                    {rows && rows.length > 0 && (
                        <tfoot>
                            <tr>
                                <td />
                                <td className="ta-right mono strong">{fmt2(totalDr) || "0.00"}</td>
                                <td className="ta-right mono strong">{fmt2(totalCr) || "0.00"}</td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
            {rows && rows.length > 0 && Math.abs(totalDr - totalCr) > 0.01 && (
                <div className="alert-error" style={{ marginTop: 12 }}>
                    Not balanced: difference of {fmt2(Math.abs(totalDr - totalCr))}
                </div>
            )}
        </Modal>
    );
}
/* ---------- Text cut with "…"; tooltip only when it's actually cut ---------- */
function Trunc({ text, className = "", max }) {
    const ref = useRef(null);
    const [cut, setCut] = useState(false);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const check = () => setCut(el.scrollWidth > el.clientWidth);
        check();
        const ro = new ResizeObserver(check);
        ro.observe(el);
        return () => ro.disconnect();
    }, [text]);

    return (
        <span
            ref={ref}
            className={`cell-trunc ${className}`}
            style={max ? { maxWidth: max } : undefined}
            title={cut ? text : undefined}
        >
            {text || "—"}
        </span>
    );
}