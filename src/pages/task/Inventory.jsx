// Task → Inventory → Receive Inventory list (old Receive_Inventory.php; same look as Sales.jsx)
import { useCallback, useEffect, useMemo, useState } from "react";
import ReportsTab from "./inventory/ReportsTab";
import { useLocation, useNavigate } from "react-router-dom";
import SearchCard from "../../components/SearchCard";
import DataTable from "../../components/DataTable";
import Modal from "../../components/Modal";
import { useAuth, apiFetch } from "../../context/AuthContext";
import { usePeriod } from "../../context/PeriodContext";
import { INVENTORY_TABS, RECEIVE_DETAIL_PATH } from "./inventory/inventoryMeta";
import PageTour, { useTour, byText } from "../../components/PageTour";

// Receive Inventory list tour (parts that are not on the screen are skipped)
const RECEIVE_TOUR = [
  { target: '[data-tour="rcv-top"] a', title: "Inventory tabs", text: "Receive Inventory is where goods from a PO come in. Stocks shows the count per item, Adjustment adds or removes stock, Settings sets the costing method." },
  { target: '[data-tour="rcv-top"] input', title: "Search", text: "Type a vendor, a transaction no (GRN), a location or a PO no." },
  { target: byText('[data-tour="rcv-top"] button', "Refresh"), title: "Refresh", text: "Loads the list again from the server." },
  { target: byText('[data-tour="rcv-top"] a', "Reports"), title: "Reports", text: "Opens the inventory reports (costing, remaining stock, cost of goods sold)." },
  { target: () => [...document.querySelectorAll('[data-tour="rcv-top"] button')].reverse().find((b) => /receive inventory/i.test(b.textContent)) || null, title: "Receive Inventory", text: "Receive goods: pick the vendor and its PO, the items fill in. Saving adds the qty to stock." },
  { target: '[data-tour="rcv-table"] thead', title: "Columns", text: "Click a column name to sort. PO / Invoice is the PO the goods came from." },
  { target: '[data-tour="rcv-table"] tbody tr', title: "Open a receipt", text: "Click a row to open it (or VOID it there, which takes the stock back)." },
  { target: () => document.querySelector('[data-tour="rcv-table"] tbody tr td:last-child button'), title: "More for each receipt", text: "The ⋮ menu has the Journal (with the advance applied and payments) and opens the receipt." },
];

// Task → Inventory → Receive Inventory list (old Receive_Inventory.php; same look as Sales.jsx)

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TABLE_HEIGHT = "calc(100vh - 375px)";
const fmtDay = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${String(d).padStart(2, "0")} ${y}`;
};
const fmt4 = (n) => Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const fmt2 = (n) => (Number(n) ? Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const statusTone = (s) => {
  const v = String(s || "").toUpperCase();
  if (v.includes("VOID") || v.includes("CANCEL")) return "gray";
  if (v.includes("UNPAID")) return "red";
  if (v.includes("PARTIAL")) return "orange";
  if (v.includes("PAID")) return "green";
  return "blue";
};

export default function Inventory() {
  const { user } = useAuth();
  const { from, to } = usePeriod();
  const navigate = useNavigate();
  const location = useLocation();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [journalFor, setJournalFor] = useState(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  // starts on load (after the list is in) · skipped / closed → not again for 1 day · the Tour button shows it again
  const tour = useTour("inventory-receive", { auto: loadedOnce });
  const fromMonth = from.slice(0, 7);
  const toMonth = to.slice(0, 7);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await apiFetch(`/inventory/receive?from=${fromMonth}&to=${toMonth}`));
    } catch (e) {
      setError(e.message || "Couldn't load received inventory.");
      setRows([]);
    } finally {
      setLoading(false);
      setLoadedOnce(true);
    }
  }, [fromMonth, toMonth]);

  useEffect(() => { load(); }, [load, user?.id, user?.caid]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.vendor, r.no, r.location, r.po, r.status].join(" ").toLowerCase().includes(q));
  }, [rows, query]);

  const open = (r) => navigate(`${RECEIVE_DETAIL_PATH}/${encodeURIComponent(r.no)}`, { state: { from: location.pathname } });

  // old columns: Vendor · Transaction No · Transaction Date · Location · Total · Status
  const columns = [
    { key: "vendor", label: "Vendor", render: (r) => <span className="strong">{r.vendor}</span> },
    { key: "no", label: "Transaction No", render: (r) => <span className="mono">{r.no}</span> },
    { key: "date", label: "Transaction Date", render: (r) => fmtDay(r.date) },
    { key: "location", label: "Location" },
    { key: "po", label: "PO / Invoice", render: (r) => <span className="mono">{r.po || "—"}</span> },
    { key: "total", label: "Total", align: "right", value: (r) => Number(r.total), render: (r) => <span className="mono">{fmt4(r.total)}</span> },
  ];

  const rowActions = (r) => [
    { label: "Journal", onClick: () => setJournalFor(r.no) },
    { label: "Receive Inventory", onClick: () => open(r) },
  ];

  const actions = [
    { label: "Tour", onClick: tour.start },
    { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
    // { label: "Reports", icon: "barChart", onClick: () => navigate("/other/inventory") },   // moved to the tabs row (right side)
    { label: "Receive Inventory", icon: "plus", variant: "primary", onClick: () => navigate(`${RECEIVE_DETAIL_PATH}/new`, { state: { from: location.pathname } }) },
  ];

  return (
    <>
      <div data-tour="rcv-top" style={{ display: "contents" }}>
        <SearchCard query={query} setQuery={setQuery} placeholder="Search vendor, transaction no, location or PO..." navTabs={INVENTORY_TABS} actions={actions} sticky />
      </div>
      <ReportsTab within='[data-tour="rcv-top"]' />

      {error && (
        <div className="alert-error" role="alert">
          {error} <button className="btn btn-sm" onClick={load}>Try again</button>
        </div>
      )}

      <div className="sales-table" data-tour="rcv-table">
        <DataTable
          bodyHeight={TABLE_HEIGHT}
          columns={columns}
          rows={loading ? [] : filtered}
          rowKey="id"
          exportName={`receive-inventory-${fromMonth}-to-${toMonth}`}
          showToolbar={false}
          emptyText={loading ? "Loading…" : "Nothing received in this period."}
          onRowClick={open}
          rowActions={rowActions}
        />
      </div>

      {journalFor && <JournalModal no={journalFor} onClose={() => setJournalFor(null)} />}
      <PageTour open={tour.open} onClose={tour.close} steps={RECEIVE_TOUR} />
    </>
  );
}

function JournalModal({ no, onClose }) {
  const [data, setData] = useState(null); // { journal: [], collection: [], collection_label }
  const [error, setError] = useState("");
  useEffect(() => {
    apiFetch(`/inventory/receive/record/${encodeURIComponent(no)}/journal`)
      .then((res) => setData(Array.isArray(res) ? { journal: res, collection: [] } : res))
      .catch((e) => setError(e.message || "Couldn't load the journal."));
  }, [no]);
  const rows = data ? data.journal || [] : null;
  const pay = data?.collection || [];
  // totals = receive journal only (payment is shown, not added)
  const dr = (rows || []).reduce((n, r) => n + Number(r.debit || 0), 0);
  const cr = (rows || []).reduce((n, r) => n + Number(r.credit || 0), 0);
  const Row = ({ r }) => (
    <tr>
      <td>{r.account_code} - {r.account_name}</td>
      <td className="ta-right mono">{fmt2(r.debit)}</td>
      <td className="ta-right mono">{fmt2(r.credit)}</td>
    </tr>
  );
  return (
    <Modal title="Journal" onClose={onClose} size="lg">
      <p className="muted small" style={{ marginTop: 0 }}>{no}</p>
      {error && <div className="alert-error" role="alert">{error}</div>}
      <div className="table-scroll">
        <table className="table journal-table">
          <thead><tr><th>Account No</th><th className="ta-right">Debit</th><th className="ta-right">Credit</th></tr></thead>
          <tbody>
            {!rows && !error && <tr><td colSpan={3}><span className="sk sk-cell" style={{ width: "60%" }} /></td></tr>}
            {rows && rows.length === 0 && <tr><td colSpan={3} className="empty">No journal entries.</td></tr>}
            {rows?.map((r, i) => <Row key={`j${i}`} r={r} />)}
            {pay.length > 0 && (
              <>
                <tr className="journal-section"><td colSpan={3}>{data?.collection_label || "PAYMENT"}</td></tr>
                {pay.map((r, i) => <Row key={`p${i}`} r={r} />)}
              </>
            )}
          </tbody>
          {rows && rows.length > 0 && (
            <tfoot><tr><td /><td className="ta-right mono strong">{fmt2(dr) || "0.00"}</td><td className="ta-right mono strong">{fmt2(cr) || "0.00"}</td></tr></tfoot>
          )}
        </table>
      </div>
      {rows && rows.length > 0 && Math.abs(dr - cr) > 0.01 && <div className="alert-error" style={{ marginTop: 12 }}>Not balanced: difference of {fmt2(Math.abs(dr - cr))}</div>}
    </Modal>
  );
}