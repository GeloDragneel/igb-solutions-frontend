import { useCallback, useEffect, useState } from "react";
import Modal from "../../components/Modal";
import SearchSelect from "../../components/SearchSelect";
import { useAuth, apiFetch } from "../../context/AuthContext";
import { usePeriod } from "../../context/PeriodContext";
import { downloadCSV } from "../../utils/format";
import "./BalanceSheetDetail.css";

// 1,234.56 · (1,234.56) for negatives · blank for 0 (old fmtAmount)
const amt = (v) => {
    const n = Number(v) || 0;
    if (!n) return "";
    const s = Math.abs(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `(${s})` : s;
};

const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// a ledger line → its document (same /view pages as the other reports); General Journal has no detail page
const docUrl = (r) => {
    const ref = encodeURIComponent(r.ref_data || "");
    if (!r.ref_data) return null;
    if (r.trans_type === "INV" || r.trans_type === "RV") return `/view/sales/${ref}`;
    if (r.trans_type === "AP") return r.jrnl === "PJ" ? `/view/purchases/${ref}` : `/view/expenses/${ref}`;
    if (r.trans_type === "GRN") return `/view/inventory/receive/${ref}`;
    return null;
};

/* =========================================================
   Financial Reports → Balance Sheet
   ========================================================= */
export default function BalanceSheet() {
    const { user } = useAuth();
    const { to: pTo } = usePeriod();
    const thisYear = Number(pTo.slice(0, 4)) || new Date().getFullYear();

    const [yearFrom, setYearFrom] = useState(String(thisYear));
    const [yearTo, setYearTo] = useState(String(thisYear));
    const [branch, setBranch] = useState("current");

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [detail, setDetail] = useState(null);       // { code, name, year, amount }

    const search = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const qs = new URLSearchParams({ year_from: yearFrom, year_to: yearTo, branch });
            setData(await apiFetch(`/reports/balance-sheet?${qs}`));
        } catch (e) {
            setError(e.message || "Couldn't load the balance sheet.");
        } finally {
            setLoading(false);
        }
    }, [yearFrom, yearTo, branch]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { search(); }, [user?.id, user?.caid]);

    const years = data?.years || [];
    const t = data?.totals || {};
    const s = data?.sections || { assets: [], liabilities: [], equity: [] };
    const label = years.length > 1 ? `${years[0]} - ${years[years.length - 1]}` : String(years[0] || yearFrom);

    const branchOpts = [
        { value: "current", label: "This branch" },
        ...(data?.branches?.length ? [{ value: "all", label: "All Branches" }] : []),
        ...(data?.branches || []).map((b) => ({ value: String(b.id), label: b.label })),
    ];

    // table body as a list of rows (used for screen and CSV)
    const lines = [];
    const section = (title, list) => {
        lines.push({ kind: "section", label: title });
        list.forEach((r) => lines.push({ kind: "row", code: r.code, label: r.name, amounts: r.amounts }));
    };
    const total = (title, amounts, grand = false) => lines.push({ kind: grand ? "grand" : "total", label: title, amounts: amounts || {} });

    if (data) {
        section("Current Assets", s.assets);
        total("Total Current Assets", t.current_assets);
        total("TOTAL ASSETS", t.current_assets);
        section("Current Liabilities", s.liabilities);
        total("Total Current Liabilities", t.current_liabilities);
        total("TOTAL LIABILITIES", t.current_liabilities);
        section("Retained Earnings", s.equity);
        total("Total Retained Earnings", t.retained_earnings);
        total("TOTAL EQUITY", t.retained_earnings);
        total("TOTAL LIABILITIES AND EQUITY", t.liabilities_equity, true);
    }

    const exportCSV = () => {
        const body = lines.map((l) =>
            l.kind === "section"
                ? [l.label, "", ...years.map(() => "")]
                : [l.code || "", l.label, ...years.map((y) => (Number(l.amounts?.[y]) || 0).toFixed(2))]
        );
        downloadCSV(`balance-sheet-${label}.csv`, ["Code", "Account", ...years.map(String)], body);
    };

    return (
        <section className="card jr-card">
            <header className="jr-head">
                <h2>{data?.company?.trade_name || " "}</h2>
                <div className="jr-title">Balance Sheet</div>
                <div>Year {label}</div>
            </header>

            <div className="jr-filters no-print">
                <label className="field bs-year">
                    <span className="field-label">From</span>
                    <input type="number" className="input" min="2000" max="2100" step="1" value={yearFrom} onChange={(e) => setYearFrom(e.target.value)} />
                </label>
                <label className="field bs-year">
                    <span className="field-label">To</span>
                    <input type="number" className="input" min="2000" max="2100" step="1" value={yearTo} onChange={(e) => setYearTo(e.target.value)} />
                </label>
                {branchOpts.length > 1 && (
                    <div className="field jr-branch">
                        <span className="field-label">Branch</span>
                        <SearchSelect value={branch} onChange={setBranch} options={branchOpts} aria-label="Branch" />
                    </div>
                )}
                <div className="jr-btns">
                    <button className="btn btn-primary" onClick={search} disabled={loading}>{loading ? "Searching…" : "Search"}</button>
                    <button className="btn" onClick={exportCSV} disabled={loading || !data}>Export CSV</button>
                    <button className="btn" onClick={() => window.print()} disabled={loading || !data}>Print</button>
                </div>
            </div>

            {error && <div className="alert-error" role="alert">{error} <button className="btn btn-sm" onClick={search}>Try again</button></div>}

            <div className="cf-scroll">
                <table className="table bs-table">
                    <thead>
                        <tr>
                            <th className="bs-code">Code</th>
                            <th>Account</th>
                            {years.map((y) => <th key={y} className="ta-right bs-amt">{y}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {loading &&
                            Array.from({ length: 14 }).map((_, i) => (
                                <tr key={i}>
                                    <td><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                                    <td><span className="sk sk-cell" style={{ width: "70%" }} /></td>
                                    {(years.length ? years : [0]).map((y) => (
                                        <td key={y} className="ta-right"><span className="sk sk-cell" style={{ width: "60%" }} /></td>
                                    ))}
                                </tr>
                            ))}

                        {!loading &&
                            lines.map((l, i) =>
                                l.kind === "section" ? (
                                    <tr key={i} className="bs-section">
                                        <td colSpan={2 + years.length}>{l.label}</td>
                                    </tr>
                                ) : (
                                    <tr key={i} className={l.kind === "row" ? "" : l.kind === "grand" ? "bs-grand" : "bs-total"}>
                                        {l.kind === "row" ? (
                                            <>
                                                <td className="mono bs-code">{l.code}</td>
                                                <td>{l.label}</td>
                                            </>
                                        ) : (
                                            <td colSpan={2}>{l.label}</td>
                                        )}
                                        {years.map((y) => (
                                            <td key={y} className="ta-right mono">
                                                {/* account amount → its General Ledger for that year */}
                                                {l.kind === "row" && l.code && Number(l.amounts?.[y]) ? (
                                                    <button type="button" className="bs-link" title="View details"
                                                        onClick={() => setDetail({ code: l.code, name: l.label, year: y, amount: Number(l.amounts[y]) })}>
                                                        {amt(l.amounts?.[y])}
                                                    </button>
                                                ) : amt(l.amounts?.[y])}
                                            </td>
                                        ))}
                                    </tr>
                                )
                            )}
                    </tbody>
                </table>
            </div>

            {detail && <AccountDetail detail={detail} branch={branch} onClose={() => setDetail(null)} />}
        </section>
    );
}

/* =========================================================
   Details: General Ledger of one account for one year → each line opens its document
   ========================================================= */
function AccountDetail({ detail, branch, onClose }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [frame, setFrame] = useState(null);         // { title, url }

    useEffect(() => {
        const qs = new URLSearchParams({ filter_type: "DR", from: `${detail.year}-01-01`, to: `${detail.year}-12-31`, account_code: detail.code, branch });
        apiFetch(`/ledgers/general?${qs}`)
            .then(setData)
            .catch((e) => setError(e.message || "Couldn't load the details."));
    }, [detail, branch]);

    // balance shown the same way as the Balance Sheet: assets debit − credit, the others credit − debit
    const sign = String(detail.code).startsWith("1") ? 1 : -1;
    const rows = data?.rows || [];
    const begin = Number(data?.beginning?.[detail.code]?.balance) || 0;
    const debit = rows.reduce((a, r) => a + (Number(r.debit) || 0), 0);
    const credit = rows.reduce((a, r) => a + (Number(r.credit) || 0), 0);
    const ending = begin + debit - credit;

    const open = (r) => {
        const url = docUrl(r);
        if (url) setFrame({ title: `${detail.code} ${detail.name} · ${r.reference || r.ref_data}`, url });
    };

    return (
        <>
            <Modal title={`Details · ${detail.code} - ${detail.name} · ${detail.year}`} onClose={onClose} size="xlg"
                footer={<button className="btn" onClick={onClose}>Close</button>}>
                {error && <div className="alert-error" role="alert">{error}</div>}
                <div className="bs-detail-scroll">
                    <table className="table bs-detail">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Reference</th>
                                <th>Jrnl</th>
                                <th>Description</th>
                                <th className="ta-right">Debit</th>
                                <th className="ta-right">Credit</th>
                                <th className="ta-right">Balance</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!data && !error && Array.from({ length: 8 }).map((_, i) => (
                                <tr key={i}>{Array.from({ length: 7 }).map((__, j) => <td key={j}><span className="sk sk-cell" /></td>)}</tr>
                            ))}
                            {data && (
                                <tr className="bs-detail-begin">
                                    <td>{detail.year}-01-01</td><td /><td /><td>Beginning Balance</td><td /><td />
                                    <td className="ta-right mono">{amt(begin * sign) || "0.00"}</td>
                                </tr>
                            )}
                            {data && rows.length === 0 && <tr><td colSpan={7} className="empty">No entries in {detail.year}.</td></tr>}
                            {rows.map((r, i) => {
                                const url = docUrl(r);
                                return (
                                    <tr key={i}
                                        {...(url ? { className: "bs-detail-link", tabIndex: 0, title: "Open details", onClick: () => open(r), onKeyDown: (e) => e.key === "Enter" && open(r) } : {})}>
                                        <td>{r.date}</td>
                                        <td>{url ? <span className="bs-ref">{r.reference || r.ref_data}</span> : r.reference}</td>
                                        <td>{r.jrnl}</td>
                                        <td><span className="bs-desc" title={r.description}>{r.description}</span></td>
                                        <td className="ta-right mono">{Number(r.debit) ? n2(r.debit) : ""}</td>
                                        <td className="ta-right mono">{Number(r.credit) ? n2(r.credit) : ""}</td>
                                        <td className="ta-right mono">{amt((Number(r.balance) || 0) * sign) || "0.00"}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                        {data && (
                            <tfoot>
                                <tr className="bs-detail-end">
                                    <td colSpan={4}>Ending Balance</td>
                                    <td className="ta-right mono">{n2(debit)}</td>
                                    <td className="ta-right mono">{n2(credit)}</td>
                                    <td className="ta-right mono">{amt(ending * sign) || "0.00"}</td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </Modal>

            {frame && (
                <Modal title={frame.title} onClose={() => setFrame(null)} size="xxlg">
                    <iframe src={frame.url} title={frame.title}
                        style={{ display: "block", width: "100%", height: "78vh", border: 0, borderRadius: 10, background: "var(--bg, #f4f6fb)" }} />
                </Modal>
            )}
        </>
    );
}