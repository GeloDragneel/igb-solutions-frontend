import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import SearchCard from "../../../components/SearchCard";
import ServerDataTable from "../../../components/ServerDataTable";   // paging / search / sort on the backend
import useServerTable from "../../../components/useServerTable";
import Badge from "../../../components/Badge";
import Modal from "../../../components/Modal";
import Icon from "../../../components/Icons";
import { useToast } from "../../../components/Toast";
import { SALES_TABS } from "../../../components/routesMeta";
import { useAuth, apiFetch, apiBlob, apiForm } from "../../../context/AuthContext";
import Copyable from "../../../components/CopyCell";
import "./ReaderResult.css";
import PageTour, { useTour, byText } from "../../../components/PageTour";

// Scanned Receipts tour (parts that are not on the screen are skipped)
const SCAN_TOUR = [
    { target: byText('[data-tour="scan-top"] a', "Scanned"), title: "Scanned Receipts", text: "The receipts uploaded for this business. Each one is turned into a sales invoice with Scan." },
    { target: '[data-tour="scan-top"] input', title: "Search", text: "Type a file name or an invoice no." },
    { target: '[data-tour="scan-top"] select', title: "Status", text: "Pending = not made into an invoice yet. Confirmed = already has its invoice." },
    { target: byText('[data-tour="scan-top"] button', "Refresh"), title: "Refresh", text: "Loads the list again (new uploads show up)." },
    { target: () => document.querySelector('[data-tour="scan-table"] tbody tr .scan-icon, [data-tour="scan-table"] tbody tr .open-icon'), title: "Scan", text: "Reads the receipt and opens a new sales invoice already filled in: customer, document no, date and items. Check it, then save. A receipt that already has its invoice shows Open instead." },
    { target: () => document.querySelector('[data-tour="scan-table"] tbody tr .inv-no-cell'), title: "View the file", text: "Click the file icon to see the receipt (image or PDF), download it or open it in a new tab." },
    { target: '[data-tour="scan-table"] thead', title: "Columns", text: "Status, the Invoice No made from the receipt, and when it was added / updated. Click a column name to sort." },
];

const TABLE_HEIGHT = "calc(100vh - 375px)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// search + status filter kept per browser tab: survive refresh (F5), going back to the list and switching tabs
const KEY = "sales-scanned";
const readKept = (k) => { try { return sessionStorage.getItem(`${KEY}.${k}`) || ""; } catch { return ""; } };
const keep = (k, v) => { try { v ? sessionStorage.setItem(`${KEY}.${k}`, v) : sessionStorage.removeItem(`${KEY}.${k}`); } catch { /* ignore */ } };


// receipts read ahead in the background (id → request), so Scan opens the invoice at once
const preRead = new Map();
const readScan = (id) => {
    if (!preRead.has(id)) {
        const p = apiFetch(`/sales/scanned/${id}/read`, { method: "POST" });
        preRead.set(id, p);
        p.catch(() => preRead.delete(id));            // failed → try again on click
    }
    return preRead.get(id);
};

const STATUS = {
    0: { label: "Pending", tone: "orange" },
    1: { label: "Confirmed", tone: "green" },
};

// "2026-05-05 11:28:00" -> "May 05 2026 11:28AM"
const fmtDateTime = (v) => {
    if (!v) return "—";
    const [d, t = "00:00"] = String(v).split(" ");
    const [y, m, day] = d.split("-").map(Number);
    let [h, min] = t.split(":").map(Number);
    const ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${MONTHS[m - 1]} ${String(day).padStart(2, "0")} ${y} ${h}:${String(min).padStart(2, "0")}${ap}`;
};

export default function ScannedReceipts() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const notify = useToast();

    const [query, setQueryState] = useState(() => readKept("search"));
    const [status, setStatusState] = useState(() => readKept("status"));
    const setQuery = useCallback((v) => setQueryState((cur) => {
        const next = typeof v === "function" ? v(cur) : v;
        keep("search", next);
        return next;
    }), []);
    const setStatus = (v) => { keep("status", v); setStatusState(v); };
    const [preview, setPreview] = useState(null);
    const [scanningId, setScanningId] = useState(null);
    const [readResult, setReadResult] = useState(null);   // { row, data } – IGB Receipt Reader output (test popup)

    // backend paging: only this page's rows come from the server (search + status filter there too)
    const list = useServerTable({
        path: "/sales/scanned",
        params: { status },
        query,
        stateKey: KEY,
        scope: `${user?.id}:${user?.caid}`,
        match: (r, t) => (status === "" || String(r.trans_status) === status) && [r.filename, r.reference_no, STATUS[r.trans_status]?.label].join(" ").toLowerCase().includes(t),
    });
    const { rows, loading, loadedOnce, error, refresh } = list;   // Refresh = clear the cache + load again
    // starts by itself when the page loads (not again for 1 day after it is closed) · the Tour button shows it again
    const tour = useTour("sales-scanned", { auto: loadedOnce });

    // read the newest pending receipts ahead (one at a time, max 5); the server keeps the result
    // – off for now: Scan uses the IGB Receipt Reader (test popup), not this read
    // useEffect(() => {
    //     let stop = false;
    //     const todo = rows.filter((r) => !r.reference_no && Number(r.trans_status) === 0 && !preRead.has(r.id)).slice(0, 5);
    //     (async () => {
    //         for (const r of todo) {
    //             if (stop) return;
    //             try { await readScan(r.id); } catch { /* clicked Scan will show the error */ }
    //         }
    //     })();
    //     return () => { stop = true; };
    // }, [rows]);


    const openInvoice = (invoiceNo) =>
        navigate(`/task/sales/${encodeURIComponent(invoiceNo)}`, { state: { from: location.pathname, fromScan: true } });

    // Scan: the file → IGB Receipt Reader (/receipt-reader/read, for = sales) → a new invoice filled with what was read
    const scan = async (r) => {
        if (r.reference_no) return openInvoice(r.reference_no);
        setScanningId(r.id);
        try {
            const blob = await apiBlob(`/sales/scanned/${r.id}/file`);
            const form = new FormData();
            form.append("file", blob, r.filename || "receipt.jpg");
            form.append("for", "sales");
            const data = await apiForm("/receipt-reader/read", form);
            const fv = (k) => data?.fields?.[k]?.value ?? null;
            // the receipt date only when the reader is sure and it makes sense (not in the future, not over 2 years old);
            // not found / not readable (handwritten) → the invoice uses today
            const okDate = (() => {
                const d = data?.fields?.date;
                if (!d?.value || d.derived || (d.confidence ?? 0) < 0.8) return null;
                const t = new Date(`${d.value}T00:00:00`);
                if (Number.isNaN(t.getTime())) return null;
                const now = new Date();
                const oldest = new Date(now.getFullYear() - 2, now.getMonth(), now.getDate());
                return t <= now && t >= oldest ? d.value : null;
            })();
            navigate("/task/sales/new", {
                state: {
                    from: location.pathname,
                    scan: {
                        scan_id: r.id,
                        filename: r.filename,
                        document_no: fv("doc_no") || "",
                        document_type_id: data?.document_type?.id || null,   // "SERVICE INVOICE" → m_document_type
                        customer_id: data?.customer?.id || null,         // the buyer ("Sold to") = your customer
                        customers: data?.customer?.candidates || [],
                        default_item_id: data?.default_item_id || null,
                        reader: {
                            date: okDate,                                     // null → today
                            total: fv("total"),
                            items: data?.items || [],
                            vatable_sales: fv("vatable_sales"),
                            vat_amount: fv("vat_amount"),
                            needs_review: !!data?.needs_review,
                        },
                    },
                },
            });
        } catch (e) {
            notify(e.message || "Scanning failed.", "error");
        } finally {
            setScanningId(null);
        }
    };

    // old Scan: read the receipt, then open a new invoice filled with what was found (back on when the reader is connected to the invoice)
    // eslint-disable-next-line no-unused-vars
    const scanToInvoice = async (r) => {
        if (r.reference_no) return openInvoice(r.reference_no);
        setScanningId(r.id);
        try {
            const res = await readScan(r.id);          // already read in the background → instant
            if (res.reference_no) return openInvoice(res.reference_no);
            navigate("/task/sales/new", { state: { from: location.pathname, scan: res } });
        } catch (e) {
            notify(e.message || "Scanning failed.", "error");
        } finally {
            setScanningId(null);
        }
    };

    const columns = [
        {
            key: "scan",
            label: "",
            sortable: false,
            csv: false,
            render: (r) =>
                r.reference_no ? (
                    <button
                        type="button"
                        className="ticket-icon open-icon tip-right"
                        onClick={() => openInvoice(r.reference_no)}
                        data-tip={`Open ${r.reference_no}`}
                        aria-label={`Open invoice ${r.reference_no}`}
                    >
                        <OpenIcon />
                    </button>
                ) : (
                    <button
                        type="button"
                        className="ticket-icon scan-icon tip-right"
                        onClick={() => scan(r)}
                        disabled={scanningId !== null}
                        data-tip={scanningId === r.id ? "Scanning…" : "Scan receipt"}
                        aria-label={`Scan ${r.filename}`}
                    >
                        {scanningId === r.id ? <span className="scan-spin" /> : <ScanIcon />}
                    </button>
                ),
        },
        {
            key: "filename",
            label: "Filename",
            render: (r) => (
                <div className="inv-no-cell">
                    <button
                        type="button"
                        className="ticket-icon scan-icon"
                        onClick={() => setPreview(r)}
                        data-tip="View file"
                        aria-label={`View ${r.filename}`}
                    >
                        <Icon name="fileText" size={14} />
                    </button>
                    <Copyable text={r.filename}><span className="mono">{r.filename}</span></Copyable>
                </div>
            ),
        },
        {
            key: "trans_status",
            label: "Status",
            value: (r) => STATUS[r.trans_status]?.label || "",
            render: (r) => {
                const s = STATUS[r.trans_status] || { label: "Unknown", tone: "gray" };
                return <Badge tone={s.tone}>{s.label}</Badge>;
            },
        },
        { key: "reference_no", label: "Invoice No", render: (r) => (r.reference_no ? <Copyable text={r.reference_no}><span className="mono">{r.reference_no}</span></Copyable> : <span className="mono">—</span>) },
        { key: "date_added", label: "Date Added", render: (r) => fmtDateTime(r.date_added) },
        { key: "date_updated", label: "Date Updated", render: (r) => fmtDateTime(r.date_updated) },
    ];

    const rowActions = (r) => [
        { label: r.reference_no ? "Open invoice" : "Scan", onClick: () => scan(r) },
        { label: "View file", onClick: () => setPreview(r) },
    ];

    const actions = [
        { label: "Tour", onClick: tour.start },
        { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: refresh, disabled: loading },
    ];

    return (
        <>
            <div data-tour="scan-top">
                <SearchCard
                    query={query}
                    setQuery={setQuery}
                    placeholder="Search filename or invoice no..."
                    navTabs={SALES_TABS}
                    actions={actions}
                    extra={
                        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
                            <option value="">All statuses</option>
                            {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
                        </select>
                    }
                    sticky
                />
            </div>

            {error && (
                <div className="alert-error" role="alert">
                    {error} <button className="btn btn-sm" onClick={refresh}>Try again</button>
                </div>
            )}
            <div className="scanned-table" data-tour="scan-table">
                <ServerDataTable
                    bodyHeight={TABLE_HEIGHT}
                    columns={columns}
                    rows={loading && !loadedOnce ? [] : rows}
                    rowKey="id"
                    total={list.total}
                    page={list.page}
                    pageSize={list.pageSize}
                    onPage={list.setPage}
                    onPageSize={list.setPageSize}
                    sort={list.sort}
                    onSort={list.onSort}
                    onExport={() => list.exportAll(columns, "scanned-receipts")}
                    exporting={list.exporting}
                    loading={loading}
                    emptyText={loading && !loadedOnce ? "Loading…" : list.q || status ? "Nothing matches." : "No scanned receipts."}
                    onRowClick={(r) => (r.reference_no ? openInvoice(r.reference_no) : setPreview(r))}
                    rowActions={rowActions}
                />
            </div>
            {preview && <ScanPreview row={preview} onClose={() => setPreview(null)} />}
            <PageTour open={tour.open} onClose={tour.close} steps={SCAN_TOUR} />
            {/* reader popup (test) – off: Scan opens the invoice filled in
            {readResult && <ReaderResult row={readResult.row} data={readResult.data} blob={readResult.blob} onClose={() => setReadResult(null)} />} */}
        </>
    );
}

/* ---------- IGB Receipt Reader result (test): summary + the full JSON ---------- */
const FIELD_LABELS = [
    ["vendor_name", "Vendor"], ["vendor_operator", "Operated by"], ["vendor_address", "Address"], ["vendor_tin", "Vendor TIN"],
    ["is_vat_registered", "VAT registered"], ["doc_type", "Document type"], ["doc_no", "Document no."], ["date", "Date"],
    ["buyer_name", "Sold to"], ["buyer_tin", "Buyer TIN"],
    ["vatable_sales", "VATable sales"], ["vat_amount", "VAT (12%)"], ["vat_exempt", "VAT-exempt"], ["zero_rated", "Zero-rated"],
    ["discount", "Discount"], ["total", "Total"], ["cash", "Cash"], ["change", "Change"],
];
const MONEY_KEYS = new Set(["vatable_sales", "vat_amount", "vat_exempt", "zero_rated", "discount", "total", "cash", "change"]);
const fmtVal = (k, v) => (v === true ? "Yes" : v === false ? "No" : MONEY_KEYS.has(k) && typeof v === "number"
    ? v.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(v));
const confTone = (c) => (c >= 0.8 ? "is-good" : c >= 0.6 ? "is-ok" : "is-low");

// the server may send a file without its type → tell image / PDF by the file name
const kindOf = (blob, name) => {
    const t = blob?.type || "";
    const ext = String(name || "").toLowerCase().split(".").pop();
    if (t.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "heic"].includes(ext)) return "image";
    if (t === "application/pdf" || ext === "pdf") return "pdf";
    return "";
};

function ReaderResult({ row, data, blob, onClose }) {
    const notify = useToast();
    const [tab, setTab] = useState("summary");
    const [file, setFile] = useState(null);   // { url, kind: image | pdf }
    const json = useMemo(() => JSON.stringify(data, null, 2), [data]);
    const f = data?.fields || {};

    // the same file that was read (no second download)
    useEffect(() => {
        const kind = kindOf(blob, row.filename);
        if (!blob || !kind) return undefined;
        // a PDF / image without a type → give it one, so the browser shows it
        const typed = blob.type ? blob : new Blob([blob], { type: kind === "pdf" ? "application/pdf" : "image/jpeg" });
        const url = URL.createObjectURL(typed);
        setFile({ url, kind });
        return () => URL.revokeObjectURL(url);
    }, [blob, row.filename]);

    const copy = async () => {
        try { await navigator.clipboard.writeText(json); notify("JSON copied."); } catch { notify("Couldn't copy.", "error"); }
    };

    return (
        <Modal title={`Receipt reader · ${row.filename}`} onClose={onClose} size="lg"
            footer={<>
                <button className="btn" onClick={copy}>Copy JSON</button>
                <button className="btn btn-primary" onClick={onClose}>Close</button>
            </>}>
            <div className="rr-top">
                <span className={`rr-pill ${data?.needs_review ? "is-low" : "is-good"}`}>{data?.needs_review ? "Needs review" : "Looks right"}</span>
                <span className="rr-meta">{data?.engine} · {data?.seconds}s · {data?.pages} page{data?.pages === 1 ? "" : "s"}</span>
                {data?.vendor?.id ? <span className="rr-meta">Vendor matched by {data.vendor.by}: <b>{data.vendor.name}</b></span>
                    : <span className="rr-meta">No vendor match{data?.vendor?.candidates?.length ? ` (${data.vendor.candidates.length} possible)` : ""}</span>}
                {data?.duplicates?.length > 0 && <span className="rr-pill is-low">Possible duplicate: {data.duplicates.map((d) => d.invoice_no).join(", ")}</span>}
                <div className="rr-tabs" role="tablist">
                    {[["summary", "Summary"], ["json", "JSON"], ["text", "Text read"]].map(([k, l]) => (
                        <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>{l}</button>
                    ))}
                </div>
            </div>

            <div className={`rr-body ${file ? "has-img" : ""}`}>
                {file && (
                    <div className={`rr-img ${file.kind === "pdf" ? "is-pdf" : ""}`}>
                        {file.kind === "pdf"
                            ? <iframe src={file.url} title={row.filename} />
                            : <a href={file.url} target="_blank" rel="noopener noreferrer" title="Open full size"><img src={file.url} alt={row.filename} /></a>}
                    </div>
                )}
                <div className="rr-main">
                    {tab === "summary" && (
                        <>
                            <table className="rr-table">
                                <tbody>
                                    {FIELD_LABELS.filter(([k]) => f[k]).map(([k, l]) => (
                                        <tr key={k}>
                                            <th>{l}</th>
                                            <td className={MONEY_KEYS.has(k) ? "ta-right mono" : ""}>{fmtVal(k, f[k].value)}{f[k].derived && <small className="rr-derived"> worked out</small>}</td>
                                            <td className="rr-conf"><span className={`rr-dot ${confTone(f[k].confidence)}`} />{Math.round(f[k].confidence * 100)}%</td>
                                        </tr>
                                    ))}
                                    {data?.missing?.map((k) => (
                                        <tr key={`m-${k}`}><th>{FIELD_LABELS.find(([x]) => x === k)?.[1] || k}</th><td className="rr-missing">not found</td><td /></tr>
                                    ))}
                                </tbody>
                            </table>

                            <h4 className="rr-h">Items ({data?.items?.length || 0})</h4>
                            {data?.items?.length ? (
                                <table className="rr-table rr-items">
                                    <thead><tr><th>Description</th><th className="ta-right">Qty</th><th className="ta-right">Price</th><th className="ta-right">Amount</th><th>VAT</th><th>Account</th><th /></tr></thead>
                                    <tbody>
                                        {data.items.map((it, i) => (
                                            <tr key={i}>
                                                <td>{it.description}</td>
                                                <td className="ta-right mono">{it.qty}</td>
                                                <td className="ta-right mono">{fmtVal("total", it.unit_price)}</td>
                                                <td className="ta-right mono">{fmtVal("total", it.amount)}</td>
                                                <td>{it.vat_type || "—"}</td>
                                                <td className="mono">{it.account_code || "—"}{it.learned && <small className="rr-derived"> learned</small>}</td>
                                                <td className="rr-conf"><span className={`rr-dot ${confTone(it.confidence)}`} />{Math.round(it.confidence * 100)}%</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            ) : <p className="muted">No item lines found.</p>}

                            <h4 className="rr-h">Checks</h4>
                            <ul className="rr-checks">
                                {(data?.checks || []).map((c) => (
                                    <li key={c.name} className={c.ok ? "is-ok" : "is-bad"}><span aria-hidden="true">{c.ok ? "✓" : "✗"}</span>{c.message}</li>
                                ))}
                                {!data?.checks?.length && <li className="muted">No checks could run.</li>}
                            </ul>
                        </>
                    )}
                    {tab === "json" && <pre className="rr-pre">{json}</pre>}
                    {tab === "text" && <pre className="rr-pre">{data?.text || ""}</pre>}
                </div>
            </div>
        </Modal>
    );
}

/* ---------- File preview (PDF / image) ---------- */
function ScanPreview({ row, onClose }) {
    const [url, setUrl] = useState("");
    const [type, setType] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        let objectUrl = "";
        let alive = true;
        apiBlob(`/sales/scanned/${row.id}/file`)
            .then((blob) => {
                if (!alive) return;
                objectUrl = URL.createObjectURL(blob);
                setType(blob.type || "");
                setUrl(objectUrl);
            })
            .catch((e) => alive && setError(e.message || "Couldn't load the file."));
        return () => {
            alive = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [row.id]);

    const isImage = type.startsWith("image/");

    return (
        <Modal
            title={row.filename}
            onClose={onClose}
            size="lg"
            footer={
                <>
                    {url && <a className="btn" href={url} download={row.filename}>Download</a>}
                    {url && <a className="btn" href={url} target="_blank" rel="noopener noreferrer">Open in new tab</a>}
                    <button className="btn btn-primary" onClick={onClose}>Close</button>
                </>
            }
        >
            {error ? (
                <div className="alert-error" role="alert">{error}</div>
            ) : !url ? (
                <span className="sk" style={{ display: "block", height: "70vh", borderRadius: 12 }} />
            ) : isImage ? (
                <img src={url} alt={row.filename} style={{ maxWidth: "100%", display: "block", margin: "0 auto" }} />
            ) : (
                <iframe src={url} title={row.filename} style={{ width: "100%", height: "70vh", border: 0 }} />
            )}
        </Modal>
    );
}
/* ---------- icons ---------- */
function ScanIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 7V5a2 2 0 0 1 2-2h2" />
            <path d="M17 3h2a2 2 0 0 1 2 2v2" />
            <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
            <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
            <line x1="7" y1="12" x2="17" y2="12" />
        </svg>
    );
}

function OpenIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
        </svg>
    );
}