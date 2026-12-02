// Other Reports → Inventory
// Tabs: Item Costing Report · Inventory Profitability Report · Cost of Goods Sold Journal · Inventory Adjustment Journal
// Data: GET /reports/inventory/{report}?from=&to=&items=   ·   Excel: GET /reports/inventory/{report}/excel?from=&to=&items=
// Filters: Item (one or more) · Date range or Month range · footer = totals of the rows shown
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import SearchCard from "../../components/SearchCard";
import { useToast } from "../../components/Toast";
import { useAuth, apiFetch, apiBlob } from "../../context/AuthContext";
import { usePeriod } from "../../context/PeriodContext";
import { INVENTORY_REPORT_TABS } from "../../components/routesMeta";

// path → report key on the server
const REPORT_OF = {
    "/other/inventory": "costing",
    "/other/inventory/profitability": "profitability",
    "/other/inventory/cogs-journal": "cogs",
    "/other/inventory/adjustment-journal": "adjustment",
};
const FILE_OF = {
    costing: "Item_Costing_Report.xlsx",
    profitability: "Inventory_Profitability_Report.xlsx",
    cogs: "COST_OF_GOOD_SOLD_JOURNAL.xlsx",
    adjustment: "Inventory_Adjustment_Journal.xlsx",
};
const TABLE_HEIGHT = "calc(100vh - 375px)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDay = (iso) => {
    if (!iso) return "";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return `${MONTHS[m - 1]} ${String(d).padStart(2, "0")} ${y}`;
};
// per-unit / percent / running-balance columns are not added up in the footer
const PER_UNIT = new Set(["unit", "price", "margin", "gp_pct"]);
const BALANCE = new Set(["rem_qty", "rem_value", "rem_margin"]);
const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function InventoryReports() {
    const { user } = useAuth();
    const { from, to } = usePeriod();
    const notify = useToast();
    const { pathname } = useLocation();
    const report = REPORT_OF[pathname.replace(/\/+$/, "")] || "costing";

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [sheet, setSheet] = useState(0);              // Item Costing: Cost / Sales / Margin
    const [busy, setBusy] = useState(false);

    // filters: Date range (yyyy-mm-dd) or Month range (yyyy-mm) – starts at the app period · items: none picked = all
    const [mode, setMode] = useState("date");
    const [dFrom, setDFrom] = useState(from);
    const [dTo, setDTo] = useState(to);
    const [mFrom, setMFrom] = useState(String(from).slice(0, 7));
    const [mTo, setMTo] = useState(String(to).slice(0, 7));
    const [picked, setPicked] = useState([]);             // item ids
    useEffect(() => { setDFrom(from); setDTo(to); setMFrom(String(from).slice(0, 7)); setMTo(String(to).slice(0, 7)); }, [from, to]);
    const qFrom = mode === "month" ? mFrom : dFrom;
    const qTo = mode === "month" ? mTo : dTo;
    const params = useMemo(() => {
        const p = { from: qFrom, to: qTo };
        if (picked.length) p.items = picked.join(",");
        return new URLSearchParams(p).toString();
    }, [qFrom, qTo, picked]);
    const ready = !!qFrom && !!qTo;

    // only the latest request counts (changing a date quickly no longer shows an older answer)
    const reqId = useRef(0);
    const load = useCallback(async () => {
        if (!ready) return;
        const id = ++reqId.current;
        setLoading(true);
        setError("");
        try {
            const d = await apiFetch(`/reports/inventory/${report}?${params}`);
            if (id === reqId.current) setData(d);
        } catch (e) {
            if (id === reqId.current) { setError(e.message || "Couldn't load the report."); setData(null); }
        } finally {
            if (id === reqId.current) setLoading(false);
        }
    }, [report, params, ready]);

    useEffect(() => { setSheet(0); }, [report]);
    // wait until the dates / items stop changing (typing a date fired a full report on every key)
    useEffect(() => {
        const t = setTimeout(load, 450);
        return () => clearTimeout(t);
    }, [load, user?.id, user?.caid]);

    const exportExcel = async () => {
        setBusy(true);
        try {
            const blob = await apiBlob(`/reports/inventory/${report}/excel?${params}`);
            const url = URL.createObjectURL(blob);
            const a = Object.assign(document.createElement("a"), { href: url, download: FILE_OF[report] });
            document.body.append(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            notify(`Downloaded ${FILE_OF[report]}`);
        } catch (e) {
            notify(e.message || "Couldn't make the Excel file.", "error");
        } finally {
            setBusy(false);
        }
    };

    const sheets = data?.sheets || [];
    const cur = sheets[Math.min(sheet, Math.max(0, sheets.length - 1))];

    // search: keeps item / group rows whose text matches · the report's own Total row moves to the footer
    const rows = useMemo(() => {
        const all = (cur?.rows || []).filter((r) => r.kind !== "total");
        const q = query.trim().toLowerCase();
        if (!q) return all;
        return all.filter((r) => Object.values(r.cells || {}).join(" ").toLowerCase().includes(q));
    }, [cur, query]);

    // footer totals of the rows shown:
    //   amounts / quantities → sum of the lines · per-unit columns → blank
    //   Remaining columns → the last balance of each item, added up (what is left at the end)
    //   Gross Profit (%) → Gross Profit ÷ Sales
    const totals = useMemo(() => {
        const cols = cur?.columns || [];
        const isCosting = report === "costing";
        const t = {};
        const lines = rows.filter((r) => r.kind === "line");
        cols.forEach(([key, , type]) => {
            if (type !== "num") return;
            if (PER_UNIT.has(key) || (isCosting && key === "cost")) return;
            if (BALANCE.has(key)) {
                const lastOf = {};
                rows.forEach((r) => {
                    const code = r.cells?.item_code;
                    if (code != null && r.cells?.[key] !== undefined && r.cells?.[key] !== "") lastOf[code] = Number(r.cells[key]) || 0;
                });
                t[key] = Object.values(lastOf).reduce((a, b) => a + b, 0);
                return;
            }
            t[key] = lines.reduce((a, r) => a + (Number(r.cells?.[key]) || 0), 0);
        });
        if ("gp_pct" in Object.fromEntries(cols.map((c) => [c[0], 1])) && t.sales) t.gp_pct = (t.gp / t.sales) * 100;
        return t;
    }, [cur, rows, report]);

    const items = data?.items || [];
    const actions = [
        { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
        { label: busy ? "Preparing…" : "Export Excel", icon: "download", variant: "primary", onClick: exportExcel, disabled: busy || loading },
    ];

    return (
        <>
            <SearchCard
                query={query}
                setQuery={setQuery}
                placeholder="Search item, reference or account..."
                navTabs={INVENTORY_REPORT_TABS}
                extra={
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <div className="btn-group" role="group" aria-label="Date filter" style={{ display: "inline-flex" }}>
                            <button type="button" className={`btn btn-sm${mode === "date" ? " btn-primary" : ""}`} onClick={() => setMode("date")}>Date range</button>
                            <button type="button" className={`btn btn-sm${mode === "month" ? " btn-primary" : ""}`} onClick={() => setMode("month")}>Month range</button>
                        </div>
                        {mode === "date" ? (
                            <>
                                <input type="date" className="input" style={{ width: 150 }} value={dFrom} max={dTo || undefined} onChange={(e) => setDFrom(e.target.value)} aria-label="From date" />
                                <span className="muted">to</span>
                                <input type="date" className="input" style={{ width: 150 }} value={dTo} min={dFrom || undefined} onChange={(e) => setDTo(e.target.value)} aria-label="To date" />
                            </>
                        ) : (
                            <>
                                <input type="month" className="input" style={{ width: 150 }} value={mFrom} max={mTo || undefined} onChange={(e) => setMFrom(e.target.value)} aria-label="From month" />
                                <span className="muted">to</span>
                                <input type="month" className="input" style={{ width: 150 }} value={mTo} min={mFrom || undefined} onChange={(e) => setMTo(e.target.value)} aria-label="To month" />
                            </>
                        )}
                        <ItemPicker items={items} value={picked} onChange={setPicked} />
                    </div>
                }
                actions={actions}
                sticky
            />

            {error && (
                <div className="alert-error" role="alert">
                    {error} <button className="btn btn-sm" onClick={load}>Try again</button>
                </div>
            )}

            {sheets.length > 1 && (
                <div className="gj-tabs" role="tablist" aria-label="Report" style={{ display: "flex", gap: 6, margin: "0 0 10px" }}>
                    {sheets.map((s, i) => (
                        <button key={s.name} type="button" role="tab" aria-selected={sheet === i}
                            className={`btn btn-sm${sheet === i ? " btn-primary" : ""}`} onClick={() => setSheet(i)}>
                            {s.name}
                        </button>
                    ))}
                </div>
            )}

            <section className="card table-card">
                <div className="table-scroll scroll-body" style={{ maxHeight: TABLE_HEIGHT }}>
                    <table className="table">
                        <thead>
                            <tr>
                                {(cur?.columns || []).map(([key, label, type]) => (
                                    <th key={key} className={type === "num" ? "ta-right" : ""} style={{ whiteSpace: "nowrap" }}>{label}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {loading && Array.from({ length: 8 }).map((_, i) => (
                                <tr key={`sk${i}`}>
                                    {(cur?.columns || Array.from({ length: 8 }, (_, k) => [k])).map(([key]) => (
                                        <td key={key}><span className="sk sk-cell" style={{ width: "70%" }} /></td>
                                    ))}
                                </tr>
                            ))}
                            {!loading && !rows.length && (
                                <tr><td colSpan={cur?.columns?.length || 8} className="empty">No records for this period.</td></tr>
                            )}
                            {!loading && rows.map((r, i) => (
                                <tr key={i} style={r.kind === "group" ? { background: "var(--surface-2, #f1f5f9)", fontWeight: 700 } : r.kind === "total" ? { fontWeight: 700, borderTop: "2px solid var(--border, #cbd5e1)" } : undefined}>
                                    {cur.columns.map(([key, , type]) => {
                                        const v = r.cells?.[key];
                                        const has = v !== undefined && v !== null && v !== "";
                                        return (
                                            <td key={key} className={type === "num" ? "ta-right mono" : ""} style={{ whiteSpace: "nowrap" }}>
                                                {!has ? "" : type === "num" ? n2(v) : type === "date" ? fmtDay(v) : v}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                        {!loading && rows.length > 0 && (
                            <tfoot>
                                <tr style={{ fontWeight: 800, background: "var(--surface-2, #f1f5f9)", position: "sticky", bottom: 0 }}>
                                    {cur.columns.map(([key, , type], i) => (
                                        <td key={key} className={type === "num" ? "ta-right mono" : ""} style={{ whiteSpace: "nowrap", borderTop: "2px solid var(--border, #cbd5e1)" }}>
                                            {i === 0 ? "Total" : type === "num" && totals[key] !== undefined ? (key === "gp_pct" ? `${n2(totals[key])}%` : n2(totals[key])) : ""}
                                        </td>
                                    ))}
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
                <div className="table-foot">
                    <span className="muted small">
                        {data?.title || ""}{cur && sheets.length > 1 ? ` · ${cur.name}` : ""} · {fmtDay(data?.from || from)} – {fmtDay(data?.to || to)}
                        {picked.length ? ` · ${picked.length} item${picked.length === 1 ? "" : "s"}` : " · all items"}
                    </span>
                    <span className="muted small">{rows.filter((r) => r.kind === "line").length} line(s)</span>
                </div>
            </section>
        </>
    );
}

/* ---------- Item filter: tick one or more items (same as Task → Inventory → Stocks) · none = all items ---------- */
function ItemPicker({ items, value, onChange }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const [draft, setDraft] = useState(value);
    const ref = useRef(null);

    useEffect(() => { if (open) { setDraft(value); setQ(""); } }, [open, value]);
    useEffect(() => {
        if (!open) return undefined;
        const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
        const esc = (e) => e.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
    }, [open]);

    const shown = items.filter((i) => `${i.description} ${i.item_code}`.toLowerCase().includes(q.trim().toLowerCase()));
    const toggle = (id) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));
    const apply = () => { onChange(draft); setOpen(false); };

    const label = !value.length ? "All items"
        : value.length === 1 ? (items.find((i) => i.id === value[0])?.description || "1 item")
            : `${value.length} items selected`;

    return (
        <div ref={ref} style={{ position: "relative" }}>
            <button type="button" className="input" onClick={() => setOpen((o) => !o)} aria-expanded={open}
                style={{ minWidth: 240, textAlign: "left", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 260 }}>{label}</span>
                <span aria-hidden="true">▾</span>
            </button>
            {open && (
                <div className="card" role="dialog" aria-label="Select items"
                    style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 50, width: 340, padding: 10, boxShadow: "0 12px 30px rgba(0,0,0,.18)" }}>
                    <input className="input" autoFocus placeholder="Search item..." value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", marginBottom: 8 }} />
                    <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                        <button type="button" className="btn btn-sm" onClick={() => setDraft([...new Set([...draft, ...shown.map((i) => i.id)])])}>Select all{q ? " shown" : ""}</button>
                        <button type="button" className="btn btn-sm" onClick={() => setDraft([])}>Clear</button>
                        <span className="muted small" style={{ marginLeft: "auto", alignSelf: "center" }}>{draft.length} selected</span>
                    </div>
                    <div style={{ maxHeight: 260, overflow: "auto", borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 4 }}>
                        {shown.length === 0 && <div className="muted small" style={{ padding: 8 }}>No items found.</div>}
                        {shown.map((i) => (
                            <label key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 4px", cursor: "pointer" }}>
                                <input type="checkbox" checked={draft.includes(i.id)} onChange={() => toggle(i.id)} />
                                <span style={{ flex: 1 }}>{i.description || i.item_code}</span>
                                <span className="muted small mono">{i.item_code}</span>
                            </label>
                        ))}
                    </div>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 8 }}>
                        <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
                        <button type="button" className="btn btn-sm btn-primary" onClick={apply}>
                            {draft.length ? `Show ${draft.length} item${draft.length === 1 ? "" : "s"}` : "Show all items"}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}