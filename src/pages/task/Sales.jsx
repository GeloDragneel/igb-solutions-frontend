import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import SearchCard from "../../components/SearchCard";
import ServerDataTable from "../../components/ServerDataTable";   // paging / search / sort on the backend
import useServerTable from "../../components/useServerTable";
import Badge from "../../components/Badge";
import Modal from "../../components/Modal";
import { SALES_TABS } from "../../components/routesMeta";
import { useAuth, apiFetch } from "../../context/AuthContext";
import { usePeriod } from "../../context/PeriodContext";
import { TicketViewModal } from "./sales/SalesDetail";
import Icon from "../../components/Icons";
import Form2307Modal from "../../components/invoice/Form2307Modal";
import InvoiceLogsModal from "../../components/invoice/InvoiceLogsModal";
import Copyable from "../../components/CopyCell";
import PageTour, { useTour, byText } from "../../components/PageTour";

// Sales list tour (parts that are not on the screen are skipped)
const SALES_TOUR = [
  { target: byText('[data-tour="sales-top"] a', "Invoice"), title: "Sales tabs", text: "Invoice is the list of posted sales. Sales Order and Scanned Receipts are on the next tabs." },
  { target: '[data-tour="sales-top"] input', title: "Search", text: "Type a customer, a generated no (invoice no) or a document no. The search stays when you come back to this page." },
  { target: byText('[data-tour="sales-top"] button', "Refresh"), title: "Refresh", text: "Loads the list again from the server (after someone else added or changed a sale)." },
  { target: byText('[data-tour="sales-top"] button', "Add Sale"), title: "Add Sale", text: "Opens a new sales invoice. The customer, items, VAT and totals are filled in there." },
  { target: '[data-tour="sales-table"] thead', title: "Columns", text: "Click a column name to sort. Status shows PAID, PARTIAL or UNPAID; a small ticket icon next to the no means a pending ticket." },
  { target: '[data-tour="sales-table"] tbody tr', title: "Open a sale", text: "Click a row to open the invoice. Inside it, < and > go to the next and previous sale of this list." },
  { target: () => document.querySelector('[data-tour="sales-table"] tbody tr td:last-child button'), title: "More for each sale", text: "The ⋮ menu has the Journal (debit / credit), the 2307 and the Logs (who added, changed or voided it)." },
  { target: () => document.querySelector('[data-tour="sales-table"] .table-foot, [data-tour="sales-table"] .pager, [data-tour="sales-table"] footer'), title: "Pages and Export", text: "Choose how many rows to show, move between pages, or Export CSV to download the whole list." },
];
// search text kept per browser tab: survives refresh (F5), going back to the list and switching tabs
const SEARCH_KEY = "sales.search";
const readSearch = () => { try { return sessionStorage.getItem(SEARCH_KEY) || ""; } catch { return ""; } };
const saveSearch = (v) => { try { v ? sessionStorage.setItem(SEARCH_KEY, v) : sessionStorage.removeItem(SEARCH_KEY); } catch { /* ignore */ } };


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

export const statusTone = (s) => {
  const v = String(s).toUpperCase();
  if (v.includes("UNPAID")) return "red";
  if (v.includes("PARTIAL")) return "orange";
  if (v.includes("PAID")) return "green";
  if (v.includes("VOID") || v.includes("CANCEL")) return "gray";
  return "blue";
};

export const auditTone = (s) => {
  const v = String(s).toUpperCase();
  if (v.includes("PENDING")) return "orange";
  if (v.includes("APPROVED") || v.includes("DONE") || v.includes("AUDITED")) return "green";
  if (v.includes("REJECT") || v.includes("RETURN")) return "red";
  return "blue";
};

export default function Sales() {
  const { user } = useAuth();
  const { from, to } = usePeriod();
  const navigate = useNavigate();
  const location = useLocation();

  const fromMonth = from.slice(0, 7);
  const toMonth = to.slice(0, 7);
  const [query, setQueryState] = useState(readSearch);
  const setQuery = useCallback((v) => {
    setQueryState((cur) => {
      const next = typeof v === "function" ? v(cur) : v;
      saveSearch(next);
      return next;
    });
  }, []);
  const [journalFor, setJournalFor] = useState(null);
  const [ticketFor, setTicketFor] = useState(null);
  const [form2307For, setForm2307For] = useState(null);
  const [logsFor, setLogsFor] = useState(null);
  // backend paging; every page loaded is cached → Refresh clears the cache and loads again
  const list = useServerTable({
    path: "/sales",
    params: { from: fromMonth, to: toMonth, trans_type: "posted" },
    query,
    stateKey: "sales",
    scope: `${user?.id}:${user?.caid}`,
    match: (r, t) => [r.customer_name, r.invoice_no, r.document_no, r.status, r.account].join(" ").toLowerCase().includes(t),
  });
  const { rows, loading, loadedOnce, error, refresh } = list;
  // starts by itself every time the page loads (after the list is in, so the rows are part of it) · the Tour button shows it again
  const tour = useTour("sales-list", { auto: loadedOnce });

  const columns = [
    { key: "customer_name", label: "Customer Name", render: (r) => <Copyable text={r.customer_name}><Trunc text={r.customer_name} className="strong" max={240} /></Copyable> },
    {
      key: "invoice_no",
      label: "Generated No",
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
    { key: "account", label: "Accounts", render: (r) => <Trunc text={r.account} max={220} /> },
    { key: "total", label: "Total", align: "right", value: (r) => Number(r.total), render: (r) => <span className="mono">{fmt4(r.total)}</span> },
    { key: "status", label: "Status", render: (r) => (r.status ? <Badge tone={statusTone(r.status)}>{r.status}</Badge> : "—") },
  ];

  // the < > buttons in the details follow this page (same order)
  const openInvoice = (r) =>
    navigate(`/task/sales/${encodeURIComponent(r.invoice_no)}`, {
      state: { from: location.pathname, list: rows.map((x) => x.invoice_no) },
    });

  // ⋮ menu for each row
  const rowActions = (r) => [
    { label: "Journal", onClick: () => setJournalFor(r.invoice_no) },
    { label: "2307", onClick: () => setForm2307For(r.invoice_no) },
    { label: "Logs", onClick: () => setLogsFor(r.invoice_no) },
    // { label: "Sales Invoice", onClick: () => openInvoice(r) },
    // { label: "Voucher", onClick: () => alert(`Voucher for ${r.invoice_no}`) },
  ];

  const actions = [
    { label: "Tour", onClick: tour.start },
    { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: refresh, disabled: loading },
    { label: "Add Sale", icon: "plus", variant: "primary", onClick: () => navigate("/task/sales/new") },
  ];

  return (
    <>
      <div data-tour="sales-top">
        <SearchCard
          query={query}
          setQuery={setQuery}
          placeholder="Search customer, invoice or document no..."
          navTabs={SALES_TABS}
          actions={actions}
          sticky
        />
      </div>

      {error && (
        <div className="alert-error" role="alert">
          {error} <button className="btn btn-sm" onClick={refresh}>Try again</button>
        </div>
      )}

      {loading && !loadedOnce ? (
        <SalesTableSkeleton columns={columns} bodyHeight={TABLE_HEIGHT} />
      ) : (
        <div className="sales-table" data-tour="sales-table">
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
            onExport={() => list.exportAll(columns, `sales-${fromMonth}-to-${toMonth}`)}
            exporting={list.exporting}
            loading={loading}
            emptyText={list.q ? `Nothing matches “${list.q}”.` : "No sales for this period."}
            onRowClick={openInvoice}
            rowActions={rowActions}
          />
        </div>
      )}

      {journalFor && <JournalModal invoiceNo={journalFor} onClose={() => setJournalFor(null)} />}
      {ticketFor && <TicketViewModal ticketNo={ticketFor} onClose={() => setTicketFor(null)} />}
      {form2307For && <Form2307Modal type="sales" invoiceNo={form2307For} onClose={() => setForm2307For(null)} />}
      {logsFor && <InvoiceLogsModal type="sales" invoiceNo={logsFor} onClose={() => setLogsFor(null)} />}
      <PageTour open={tour.open} onClose={tour.close} steps={SALES_TOUR} />
    </>
  );
}

/* ---------- Loading placeholder for the table ---------- */
function SalesTableSkeleton({ columns, bodyHeight, rows = 10 }) {
  // bar widths per column so it looks like real data
  const widths = ["70%", "85%", "60%", "55%", "65%", "70%", "45%", "60%"];

  return (
    <section className="card table-card" aria-busy="true" aria-label="Loading sales">
      <div className="table-scroll scroll-body" style={{ maxHeight: bodyHeight }}>
        <table className="table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={c.align ? `ta-${c.align}` : ""}>{c.label}</th>
              ))}
              <th className="ta-center">Action</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }).map((_, r) => (
              <tr key={r}>
                {columns.map((c, i) => (
                  <td key={c.key} className={c.align ? `ta-${c.align}` : ""}>
                    <span
                      className={`sk sk-cell ${c.key === "status" ? "sk-pill" : ""}`}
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
  const [data, setData] = useState(null); // { journal: [], collection: [] }
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch(`/sales/invoice/${encodeURIComponent(invoiceNo)}/journal`)
      .then((res) => setData(Array.isArray(res) ? { journal: res, collection: [] } : res))
      .catch((e) => setError(e.message || "Couldn't load the journal."));
  }, [invoiceNo]);

  const journal = data?.journal || [];
  const collection = data?.collection || [];
  // inventory / cost of sales lines come tagged section: "cost" (Stock Items only, shown under their own heading)
  const salesRows = journal.filter((r) => r.section !== "cost");
  const costRows = journal.filter((r) => r.section === "cost");

  // totals = invoice journal only (inventory / cost of sales and collection are shown, not added)
  const totalDr = salesRows.reduce((n, r) => n + Number(r.debit || 0), 0);
  const totalCr = salesRows.reduce((n, r) => n + Number(r.credit || 0), 0);

  const Row = ({ r }) => (
    <tr>
      <td>{r.account_code} - {r.account_name}</td>
      <td className="ta-right mono">{fmt2(r.debit)}</td>
      <td className="ta-right mono">{fmt2(r.credit)}</td>
    </tr>
  );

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
            {!data && !error &&
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  <td><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                  <td className="ta-right"><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                  <td className="ta-right"><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                </tr>
              ))}
            {data && journal.length === 0 && (
              <tr><td colSpan={3} className="empty">No journal entries.</td></tr>
            )}

            {salesRows.map((r, i) => <Row key={`j${i}`} r={r} />)}

            {/* total of the invoice journal only, right under its lines */}
            {salesRows.length > 0 && (
              <tr className="journal-total">
                <td />
                <td className="ta-right mono strong" style={{ borderTop: "2px solid var(--line, #e3e8f1)" }}>{fmt2(totalDr) || "0.00"}</td>
                <td className="ta-right mono strong" style={{ borderTop: "2px solid var(--line, #e3e8f1)" }}>{fmt2(totalCr) || "0.00"}</td>
              </tr>
            )}

            {costRows.length > 0 && (
              <>
                <tr className="journal-section">
                  <td colSpan={3}>INVENTORY / COST OF SALES</td>
                </tr>
                {costRows.map((r, i) => <Row key={`k${i}`} r={r} />)}
              </>
            )}

            {collection.length > 0 && (
              <>
                <tr className="journal-section">
                  <td colSpan={3}>COLLECTION</td>
                </tr>
                {collection.map((r, i) => <Row key={`c${i}`} r={r} />)}
              </>
            )}
          </tbody>
        </table>
      </div>
      {journal.length > 0 && Math.abs(totalDr - totalCr) > 0.01 && (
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