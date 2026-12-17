import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Modal from "../../components/Modal";
import SearchSelect from "../../components/SearchSelect";
import { useToast } from "../../components/Toast";
import { useAuth, apiFetch, apiBlob } from "../../context/AuthContext";
import { usePeriod } from "../../context/PeriodContext";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v) => `${((Number(v) || 0) * 100).toFixed(2)}%`;
const monLabel = (ym) => MON[+ym.slice(5) - 1];
const rangeText = (a, b) => (a && b ? `${MON[+a.slice(5) - 1]} - ${MON[+b.slice(5) - 1]} ${b.slice(0, 4)}` : "");

/* ---------- remembered filters (From / To / Branch) per login + client ---------- */
const isYm = (v) => /^\d{4}-\d{2}$/.test(v || "");
const filterKey = (u) => `igb-its-filter:${u?.id ?? ""}:${u?.caid ?? ""}`;
const readFilter = (u) => {
    try {
        const f = JSON.parse(localStorage.getItem(filterKey(u)) || "null");
        if (!f || !isYm(f.from) || !isYm(f.to)) return null;
        return { from: f.from, to: f.to, branch: f.branch ? String(f.branch) : "all" };
    } catch { return null; }
};
const writeFilter = (u, f) => {
    try { localStorage.setItem(filterKey(u), JSON.stringify(f)); } catch { /* storage blocked: just don't remember */ }
};

let seq = 0;
const newUid = () => `r${++seq}`;

/* ---------- editable money box (keeps focus while typing) ---------- */
function MoneyInput({ value, onChange, allowNegative = true, adj = false, label }) {
    const [draft, setDraft] = useState(null);
    return (
        <input
            className={`xl-input num its-in ${adj ? "its-adj" : ""}`}
            inputMode="decimal"
            aria-label={label}
            value={draft ?? n2(value)}
            onFocus={(e) => { setDraft(value ? String(value) : ""); requestAnimationFrame(() => e.target.select()); }}
            onChange={(e) => {
                let t = e.target.value.replace(allowNegative ? /[^\d.-]/g : /[^\d.]/g, "");
                t = t.replace(/(?!^)-/g, "").replace(/(\..*)\./g, "$1");
                setDraft(t);
                onChange(Number(t) || 0);
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
    );
}

/* ---------- the page behind a document (opened in an iframe, without the sidebar / top bar) ---------- */
const docUrl = (d) => {
    const ref = encodeURIComponent(d.ref || "");
    const m = String(d.module || "");
    if (!d.ref) return null;
    if (m.startsWith("Sales")) return `/view/sales/${ref}`;
    if (m === "Vendor Invoice") return `/view/purchases/${ref}`;
    if (m === "Expenses") return `/view/expenses/${ref}`;
    if (m === "Receive Inventory") return `/view/inventory/receive/${ref}`;
    return null;   // General Journal: no detail page
};

/* ---------- helpers ---------- */
const zeroValues = (months = []) => Object.fromEntries(months.map((m) => [m, 0]));
const manualRow = (type, months) => ({
    uid: newUid(), type, manual: true, code: "", label: "", values: zeroValues(months), refs: {}, total: 0, adjustment: 0, nonvat: 0,
});

// stock bought is booked on the item's Inventory account (1xxxx) → in Cost of Sales it is a PURCHASE, so show it as "Purchases - <item>"
const purchaseLabel = (x) => (String(x.code || "").startsWith("1")
    ? `Purchases - ${String(x.label || "").replace(/^\s*inventor(y|ies)\s*[-–—:]?\s*/i, "") || x.code}`
    : x.label);

export const fromApi = (r) => ({
    sales: r.sales.map((x) => ({ ...x, uid: newUid() })),
    purchases: r.purchases.map((x) => ({ ...x, label: purchaseLabel(x), uid: newUid() })),
    costs: (r.costs || []).map((x) => ({ ...x, uid: newUid() })),            // cost of Stock Items sold (read only)
    expenses: r.expenses.map((x) => ({ ...x, uid: newUid() })),
    beg: { total: r.beginning, adjustment: 0 },
    // Ending of the last month = value of the stock on hand by the Inventory Method (same as Item Costing → Remain Value)
    end: { total: Number(r.ending) || 0, adjustment: 0, api: r.ending != null },
    other: { total: 0, adjustment: 0 },
    taxPrev: { total: 0, adjustment: 0 },
    cwPrev: { total: 0, adjustment: 0 },
    cw2307: { total: r.ewt2307, adjustment: 0 },
});

// saved adjustments get fresh row ids
// (no Adjustment column any more → adjustments are cleared; empty manual lines are dropped)
const noAdj = (f) => ({ ...(f || {}), adjustment: 0 });
const keepRow = (x) => !x.manual || x.label || Number(x.total);
const withNewUids = (st, months = []) => ({
    ...st,
    sales: (st.sales || []).filter(keepRow).map((x) => ({ ...x, adjustment: 0, uid: newUid() })),
    purchases: (st.purchases || []).filter(keepRow).map((x) => ({ ...x, adjustment: 0, uid: newUid() })),
    expenses: (st.expenses || []).filter(keepRow).map((x) => ({ ...x, adjustment: 0, uid: newUid() })),
    costs: (st.costs || []).map((x) => ({ ...x, adjustment: 0, uid: newUid() })),
    beg: noAdj(st.beg), end: noAdj(st.end), other: noAdj(st.other),
    taxPrev: noAdj(st.taxPrev), cwPrev: noAdj(st.cwPrev), cw2307: noAdj(st.cw2307),
});

/* ---------- old-system save → { months, st } ----------
 * old shape: { columns:{0:{key:"07-Jul"}…}, sales:{rows:{…}}, costOfSales:{inventoryBeginning, purchaseRows, inventoryEnding},
 *              expenses:{rows:{…}}, taxAdjustments:{otherIncome, taxPaymentsPreviousQtr, creditableWithholdingPreviousQtr, creditableWithholding2307ThisQtr} }
 * month keys have no year ("07-Jul"), so the year comes from the saved period (from → to) */
const listOf = (x) => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.values(x) : []);

const periodMonths = (from, to) => {
    if (!/^\d{4}-\d{2}$/.test(from || "")) return [];
    const end = /^\d{4}-\d{2}$/.test(to || "") ? to : from;
    const out = [];
    let [y, m] = from.split("-").map(Number);
    for (let i = 0; i < 24; i++) {
        const k = `${y}-${String(m).padStart(2, "0")}`;
        out.push(k);
        if (k >= end) break;
        if (++m > 12) { m = 1; y++; }
    }
    return out;
};

const fromOldSave = (d, period, fallbackMonths) => {
    const cols = listOf(d.columns).map((c) => String(c?.key ?? c ?? "")).filter(Boolean);
    const known = [...(period || []), ...(fallbackMonths || [])];
    const year = Number((known[0] || "").slice(0, 4)) || new Date().getFullYear();

    // "07-Jul" → "2026-07"; months before the first one roll into the next year (Nov-Dec-Jan)
    const firstMM = Number((cols[0] || "").slice(0, 2)) || 1;
    const toYm = (key) => {
        const s = String(key || "");
        if (/^\d{4}-\d{2}$/.test(s)) return s;
        const mm = Number(s.slice(0, 2));
        if (!mm) return null;
        const hit = known.find((k) => Number(k.slice(5)) === mm);
        if (hit) return hit;
        return `${mm < firstMM ? year + 1 : year}-${String(mm).padStart(2, "0")}`;
    };
    const months = [...new Set(cols.map(toYm).filter(Boolean))];

    const remap = (obj, isRef) => {
        const out = {};
        Object.entries(obj || {}).forEach(([k, v]) => {
            const ym = toYm(k);
            if (!ym) return;
            out[ym] = isRef ? String(v ?? "").split(",").map((t) => t.trim()).filter(Boolean).join(",") : Number(v) || 0;
        });
        return out;
    };

    const row = (r, type) => {
        const values = { ...zeroValues(months), ...remap(r?.values) };
        const manual = !!r?.isManualRow || /manual/i.test(String(r?.field || ""));
        return {
            type: r?._origType || type,
            manual,
            code: r?.accountCode ? String(r.accountCode) : "",
            label: r?.label || "",
            values,
            refs: remap(r?.refNos, true),
            total: r?.total != null ? Number(r.total) || 0 : Object.values(values).reduce((a, b) => a + b, 0),
            adjustment: Number(r?.adjustment) || 0,
            nonvat: Number(r?.nonVAT ?? r?.nonvat) || 0,
        };
    };
    const field = (f) => ({ total: Number(f?.total) || 0, adjustment: Number(f?.adjustment) || 0 });

    const cos = d.costOfSales || {};
    const ta = d.taxAdjustments || {};
    const pick = (re) => ta[Object.keys(ta).find((k) => re.test(k))];

    let purchases = listOf(cos.purchaseRows).map((r) => row(r, "COGS"));
    let expenses = listOf(d.expenses?.rows).map((r) => row(r, "EXP"));
    // keep the blank manual row on top like a fresh report
    if (!purchases.some((r) => r.manual)) purchases = [manualRow("COGS", months), ...purchases];
    if (!expenses.some((r) => r.manual)) expenses = [manualRow("EXP", months), ...expenses];

    return {
        months: months.length ? months : fallbackMonths,
        st: {
            sales: listOf(d.sales?.rows).map((r) => row(r, "SALES")),
            purchases,
            expenses,
            beg: field(cos.inventoryBeginning),
            end: field(cos.inventoryEnding),
            other: field(ta.otherIncome),
            taxPrev: field(ta.taxPaymentsPreviousQtr ?? pick(/taxPayment/i)),
            cwPrev: field(ta.creditableWithholdingPreviousQtr ?? pick(/previous/i)),
            cw2307: field(ta.creditableWithholding2307ThisQtr ?? pick(/2307/)),
        },
    };
};

/**
 * a saved adjustment → { months, st } or null
 * accepts: { months, st } · the same as a JSON string · the statement itself ({ sales:[…], purchases, … })
 *          · an old-system save ({ columns, sales:{rows}, costOfSales, expenses:{rows}, taxAdjustments })
 * period = [from, to] of the saved version (gives the year to old-system month keys)
 */
const parseSaved = (raw, fallbackMonths, period = []) => {
    let d = raw;
    for (let i = 0; i < 3 && typeof d === "string"; i++) {
        const t = d.replace(/^\uFEFF/, "").trim();
        if (!t) return null;
        try { d = JSON.parse(t); } catch { return null; }
    }
    if (!d || typeof d !== "object") return null;

    // old system
    if (!d.st && (d.columns || d.costOfSales || d.taxAdjustments || (d.sales && !Array.isArray(d.sales) && d.sales.rows))) {
        return fromOldSave(d, periodMonths(period[0], period[1]), fallbackMonths);
    }

    const st = d.st && typeof d.st === "object" ? d.st : (Array.isArray(d.sales) ? d : null);
    if (!st) return null;
    const row = (r) => ({
        ...r, values: r?.values || {}, refs: r?.refs || {},
        total: Number(r?.total) || 0, adjustment: Number(r?.adjustment) || 0, nonvat: Number(r?.nonvat) || 0,
    });
    const field = (f) => ({ total: Number(f?.total) || 0, adjustment: Number(f?.adjustment) || 0 });
    const rows = [...(st.sales || []), ...(st.purchases || []), ...(st.expenses || [])];
    const months = Array.isArray(d.months) && d.months.length
        ? d.months
        : [...new Set(rows.flatMap((r) => Object.keys(r?.values || {})))].sort();
    return {
        months: months.length ? months : fallbackMonths,
        st: {
            sales: (st.sales || []).map(row), purchases: (st.purchases || []).map(row), expenses: (st.expenses || []).map(row),
            ...(Array.isArray(st.costs) ? { costs: st.costs.map(row) } : {}),
            beg: field(st.beg), end: field(st.end), other: field(st.other),
            taxPrev: field(st.taxPrev), cwPrev: field(st.cwPrev), cw2307: field(st.cw2307),
        },
    };
};

const sumRows = (rows = [], months = []) => {
    const values = zeroValues(months);
    let total = 0, adjustment = 0;
    rows.forEach((r) => {
        months.forEach((m) => { values[m] += Number(r.values?.[m]) || 0; });
        total += Number(r.total) || 0;
        adjustment += Number(r.adjustment) || 0;
    });
    return { values, total, adjustment };
};

/* ---------- all the totals (same rules as the old page) ---------- */
export function calc(st, months, brackets, corporate) {
    const S = sumRows(st.sales, months);
    const P = sumRows(st.purchases, months);
    const C = sumRows(st.costs || [], months);          // cost of Stock Items sold
    const E = sumRows(st.expenses, months);
    const per = (f) => Object.fromEntries(months.map((m) => [m, f(m)]));

    // Merchandise Inventory per month: Ending = Beginning + Purchases − Cost of Sales · next month's Beginning = this Ending
    const begVals = {}, endVals = {};
    let run = Number(st.beg.total) || 0;
    months.forEach((m) => {
        begVals[m] = run;
        endVals[m] = run + (P.values[m] || 0) - (C.values[m] || 0);
        run = endVals[m];
    });
    const begFirst = Number(st.beg.total) || 0;
    // last month's Ending = the stock on hand from the server (Item Costing Remain Value), not Beginning + Purchases − Cost of Sales
    if (st.end?.api && months.length) endVals[months[months.length - 1]] = Number(st.end.total) || 0;
    const endLast = months.length ? endVals[months[months.length - 1]] : begFirst;
    const inv = {
        beg: { values: begVals, subtotal: begFirst, adjustment: st.beg.adjustment, total: begFirst + st.beg.adjustment },
        end: { values: endVals, subtotal: endLast, adjustment: st.end.adjustment, total: endLast + st.end.adjustment },
    };

    const cogas = { values: per((m) => begVals[m] + P.values[m]), subtotal: begFirst + P.total, adjustment: P.adjustment + st.beg.adjustment };
    cogas.total = cogas.subtotal + cogas.adjustment;

    const cogsVals = per((m) => begVals[m] + P.values[m] - endVals[m]);   // = cost of sales of the month
    const gross = per((m) => S.values[m] - cogsVals[m]);
    const subCOGS = begFirst + P.total - endLast;
    const adjCOGS = P.adjustment + st.beg.adjustment - st.end.adjustment;
    const subGross = S.total - subCOGS;
    const adjGross = S.adjustment - adjCOGS;
    const subSubj = subGross - E.total;
    const adjSubj = adjGross - E.adjustment;
    const subTaxable = subSubj + st.other.total;
    const adjTaxable = adjSubj + st.other.adjustment;
    const taxable = subTaxable + adjTaxable;

    let amount = 0, bracket = null, rate = 0, excess = 0;
    if (corporate) {
        rate = 0.2;
        excess = taxable;
        amount = taxable * 0.2;
    } else {
        // top bracket = no upper limit: max empty / 0 / not above min counts as "and above"
        const open = (b) => b.max === null || b.max === "" || !(Number(b.max) > Number(b.min));
        const list = [...(brackets || [])].map((b) => ({ ...b, min: Number(b.min) || 0, max: open(b) ? null : Number(b.max), base: Number(b.base) || 0, rate: Number(b.rate) || 0 }))
            .sort((x, y) => x.min - y.min);
        bracket = list.find((b) => taxable >= b.min && (b.max === null || taxable < b.max))
            // above every limit → the highest bracket ("8,000,000 and above")
            || (list.length && taxable >= list[list.length - 1].min ? list[list.length - 1] : null);
        if (bracket) {
            rate = bracket.rate;
            excess = taxable - bracket.min;
            amount = excess * bracket.rate + bracket.base;
        }
    }

    const credits =
        st.taxPrev.total + st.taxPrev.adjustment +
        st.cwPrev.total + st.cwPrev.adjustment +
        st.cw2307.total + st.cw2307.adjustment;

    const salesAll = S.total + S.adjustment;
    const grossAll = subGross + adjGross;

    return {
        S, P, C, E, cogas, inv,
        totalCOGS: { values: cogsVals, subtotal: subCOGS, adjustment: adjCOGS, total: subCOGS + adjCOGS },
        gross: { values: gross, subtotal: subGross, adjustment: adjGross, total: grossAll },
        gpr: {
            values: per((m) => (S.values[m] ? gross[m] / S.values[m] : 0)),
            subtotal: S.total ? subGross / S.total : 0,
            adjustment: null,
            total: salesAll ? grossAll / salesAll : 0,
        },
        subject: { values: per((m) => gross[m] - E.values[m]), subtotal: subSubj, adjustment: adjSubj, total: subSubj + adjSubj },
        taxable: { values: per((m) => gross[m] - E.values[m]), subtotal: subTaxable, adjustment: adjTaxable, total: taxable },
        tax: { amount, bracket, rate, excess, corporate },
        payable: amount - credits,
    };
}

/* =========================================================
   BIR & Tax → Income Tax Summary
   ========================================================= */
/**
 * BIR & Tax → Income Tax Summary.
 * <IncomeTaxSummary embedded userIds="12,15" from="2026-01" to="2026-10" />
 *   = the same statement for one client (Reports → Income Summary popup):
 *     no From / To / Branch, scoped to those logins. Ends at Income Tax Payable (excess), like the page.
 */
export default function IncomeTaxSummary({ embedded = false, userIds = "", from: fixedFrom = "", to: fixedTo = "" }) {
    const { user } = useAuth();
    const notify = useToast();
    const { from: pFrom, to: pTo } = usePeriod();
    const scope = embedded ? { user_ids: userIds } : {};

    const cached = useMemo(() => (embedded ? null : readFilter(user)), []); // eslint-disable-line react-hooks/exhaustive-deps
    const [from, setFrom] = useState(embedded ? fixedFrom : cached?.from || pFrom.slice(0, 7));
    const [to, setTo] = useState(embedded ? fixedTo : cached?.to || pTo.slice(0, 7));
    const [branch, setBranch] = useState(embedded ? "all" : cached?.branch || "all");

    const [info, setInfo] = useState(null);     // company, branches, brackets, corporate
    const [months, setMonths] = useState([]);
    const [st, setSt] = useState(null);         // the editable statement
    const [used, setUsed] = useState(null);     // filters behind what's shown
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const [docs, setDocs] = useState(null);         // documents popup
    const [frame, setFrame] = useState(null);       // { title, url } document details in an iframe
    const [saveAsk, setSaveAsk] = useState(null);   // existing version → ask
    const [picker, setPicker] = useState(null);     // several saved versions
    const [busy, setBusy] = useState(false);
    const [printing, setPrinting] = useState(false);

    // the global period only takes over when it changes after the page opened (so the remembered filter wins on open)
    const firstPeriod = useRef(true);
    useEffect(() => {
        if (embedded) return;
        if (firstPeriod.current) {
            firstPeriod.current = false;
            if (cached) return;
        }
        setFrom(pFrom.slice(0, 7));
        setTo(pTo.slice(0, 7));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pFrom, pTo, embedded]);

    // remember the filter
    useEffect(() => {
        if (embedded || !isYm(from) || !isYm(to)) return;
        writeFilter(user, { from, to, branch });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [from, to, branch, embedded, user?.id, user?.caid]);

    const load = useCallback(async () => {
        if (!from || !to) return setError("Choose both months.");
        setLoading(true);
        setError("");
        try {
            const r = await apiFetch(`/reports/income-tax-summary?${new URLSearchParams({ from, to, branch, ...scope })}`);
            setInfo({ company: r.company, branches: r.branches, brackets: r.brackets, corporate: r.corporate });
            setMonths(r.months);
            setSt(fromApi(r));
            setUsed({ from, to, branch });
        } catch (e) {
            setError(e.message || "Couldn't load the income tax summary.");
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [from, to, branch, embedded, userIds]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { load(); }, [user?.id, user?.caid, embedded ? userIds : ""]);

    // a remembered branch that no longer exists → All branches
    useEffect(() => {
        if (embedded || !info || branch === "all") return;
        if (!(info.branches || []).some((b) => String(b.id) === String(branch))) setBranch("all");
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [info]);

    const c = useMemo(
        () => (st && info ? calc(st, months, info.brackets, info.corporate) : null),
        [st, info, months]
    );

    const patchField = (key, patch) => setSt((s) => ({ ...s, [key]: { ...s[key], ...patch } }));

    /* ---------- popups ---------- */
    const openDocs = async (type, refs, title, code = "") => {
        if (!refs) return;
        setDocs({ title, rows: null });
        try {
            const rows = await apiFetch(`/reports/income-tax-summary/docs?${new URLSearchParams({ type, refs, code, branch: used.branch, ...scope })}`);
            setDocs({ title, rows });
        } catch (e) {
            setDocs({ title, rows: [], error: e.message || "Couldn't load the documents." });
        }
    };

    /* ---------- save / load adjustments ---------- */
    const save = async (mode) => {
        setSaveAsk(null);
        setBusy(true);
        try {
            const r = await apiFetch("/reports/income-tax-summary/adjustments", {
                method: "POST",
                body: JSON.stringify({ from: used.from, to: used.to, mode, data: { months, st }, ...scope }),
            });
            notify(`Adjustment saved for ${rangeText(used.from, used.to)} (Version ${r.version}).`);
        } catch (e) {
            notify(e.message || "Couldn't save the adjustment.", "error");
        } finally {
            setBusy(false);
        }
    };

    const askSave = async () => {
        if (!st) return notify("Load the report first.", "error");
        setBusy(true);
        try {
            const list = await apiFetch(`/reports/income-tax-summary/adjustments?${new URLSearchParams({ from: used.from, to: used.to, ...scope })}`);
            const mine = list.find((x) => x.mine);
            if (mine) setSaveAsk(mine);
            else await save("new_version");
        } catch (e) {
            notify(e.message || "Couldn't check saved adjustments.", "error");
        } finally {
            setBusy(false);
        }
    };

    const apply = (item) => {
        const saved = parseSaved(item?.data, months, [item?.from || used?.from || from, item?.to || used?.to || to]);
        if (!saved) {
            notify(`Version ${item?.version ?? ""} can't be opened: the saved data is empty or not in the expected format.`, "error");
            return;
        }
        setMonths(saved.months);
        // older saves have no cost of sales rows → keep the ones on screen
        setSt((cur) => withNewUids({ ...saved.st, costs: saved.st.costs ?? cur?.costs ?? [] }));
        setPicker(null);
        notify(`Loaded Version ${item.version} by ${item.employee}.`);
    };

    const loadSaved = async () => {
        setBusy(true);
        try {
            const list = await apiFetch(`/reports/income-tax-summary/adjustments?${new URLSearchParams({ from, to, ...scope })}`);
            if (!list.length) notify("Nothing saved for this period yet.", "error");
            else if (list.length === 1) {
                if (!info) await load();
                setUsed((u) => ({ ...(u || {}), from, to, branch }));
                apply(list[0]);
            } else setPicker(list);
        } catch (e) {
            notify(e.message || "Couldn't load saved adjustments.", "error");
        } finally {
            setBusy(false);
        }
    };

    /* ---------- Print (old: table rows → tbl2_income_statement_report → merge.php + IncomeStatement.xlsx) ---------- */
    const printRows = () => {
        const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
        const blank = months.map(() => "");
        const out = [];
        const add = (k, c) => out.push({ k, c });
        const line = (k, label, values, sub, adj, total, isPct) => {
            const f = (v) => (isPct ? `${((Number(v) || 0) * 100).toFixed(2)}%` : r2(v));
            add(k, [label, ...(values ? months.map((m) => f(values[m])) : blank), f(sub), adj == null ? "" : f(adj), f(total)]);
        };
        const rowLine = (r) => line("row", r.label || "(manual)", r.values, r.total, r.adjustment, r.total + r.adjustment);
        const fieldLine = (label, f) => line("row", label, null, f.total, f.adjustment, f.total + f.adjustment);
        const calcLine = (k, label, x, isPct) => line(k, label, x.values, x.subtotal, x.adjustment, x.total, isPct);
        const totalOnly = (k, label, value) => add(k, [label, ...blank, "", "", value === "" ? "" : r2(value)]);
        const keep = (r) => !r.manual || r.label || r.total || r.adjustment;

        add("head", ["SALES", ...months.map(monLabel), "Sub Total", "Adjustment", "Total"]);
        st.sales.filter(keep).forEach(rowLine);
        line("sum", "TOTAL SALES", c.S.values, c.S.total, c.S.adjustment, c.S.total + c.S.adjustment);
        add("sec", ["COST OF SALES"]);
        calcLine("row", "Merchandise Inventory, Beginning", c.inv.beg);
        st.purchases.filter(keep).forEach(rowLine);
        calcLine("row", "Total cost of goods available for sale", c.cogas);
        // (st.costs || []).forEach((r) => line("row", `Less: ${r.label}`, r.values, r.total, null, r.total));   hidden, same as on screen
        calcLine("row", "Less: Merchandise Inventory, Ending", c.inv.end);
        calcLine("bold", "TOTAL COST OF GOODS SOLD", c.totalCOGS);
        calcLine("bold", "GROSS AMOUNT", c.gross);
        calcLine("row", "Gross Profit Rate", c.gpr, true);
        add("sec", ["1601-C"]);
        st.expenses.filter(keep).forEach(rowLine);
        line("sum", "TOTAL EXPENSES", c.E.values, c.E.total, c.E.adjustment, c.E.total + c.E.adjustment);
        calcLine("row", "INCOME SUBJECT TO INCOME TAX", c.subject);
        fieldLine("Add: Other Income", st.other);
        calcLine("row", "Total Taxable Income:", c.taxable);
        totalOnly("line", `Less : ${c.tax.corporate ? "—" : n2(c.tax.bracket?.min ?? 0)}`, "");
        totalOnly("line", `Excess ${c.tax.corporate ? "20% (corporate)" : pct(c.tax.rate)}`, c.tax.excess);
        totalOnly("line", "Income Tax Expense", c.tax.amount);
        fieldLine("Less: Tax Payments for the previous qtr", st.taxPrev);
        fieldLine("Creditable Withholding Tax-previous qtr", st.cwPrev);
        fieldLine("Creditable Withholding Tax-2307 for this qtr", st.cw2307);
        totalOnly("grand", "Income Tax Payable (excess)", c.payable);
        return out;
    };

    const printXlsx = async () => {
        if (!st || !c || !used) return;
        setPrinting(true);
        try {
            const { token } = await apiFetch("/print/income-tax-summary", {
                method: "POST",
                body: JSON.stringify({
                    from: used.from, to: used.to, branch: used.branch, range: rangeText(used.from, used.to), rows: printRows(),
                    ...(embedded ? { company: info?.company || null } : {}),   // popup: the header is the client's, not mine
                }),
            });
            const blob = await apiBlob(`/print/income-tax-summary/${token}`);
            const name = `IncomeStatement-${user?.username || user?.id || ""}.xlsx`;
            const url = URL.createObjectURL(blob);
            const a = Object.assign(document.createElement("a"), { href: url, download: name });
            document.body.append(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (e) {
            notify(e.message || "Couldn't print the income tax summary.", "error");
        } finally {
            setPrinting(false);
        }
    };

    /* ---------- table pieces (plain functions, not components) ---------- */
    const cols = months.length + 3;
    const dash = () => months.map((m) => <td key={m} className="ta-center muted">—</td>);
    const empty = () => months.map((m) => <td key={m} />);

    const drillRow = (sec, r) => (
        <tr key={r.uid}>
            <td className="its-label"><i>{r.label || "(manual)"}</i></td>
            {months.map((m) => (
                <td key={m} className="ta-right mono">
                    {r.values?.[m] && r.refs?.[m] ? (
                        <button type="button" className="vs-link" onClick={() => openDocs(r.type, r.refs[m], `${r.label} · ${monLabel(m)}`, r.code || "")}>{n2(r.values[m])}</button>
                    ) : n2(r.values?.[m])}
                </td>
            ))}
            <td className="ta-right mono">{n2(r.total)}</td>
            <td className="ta-right mono strong">{n2(r.total)}</td>
        </tr>
    );

    const fieldRow = (key, label, { allowNegative = false } = {}) => (
        <tr key={key}>
            <td className="its-label"><i>{label}</i></td>
            {dash()}
            <td><MoneyInput value={st[key].total} allowNegative={allowNegative} label={label} onChange={(v) => patchField(key, { total: v })} /></td>
            <td className="ta-right mono strong">{n2(st[key].total)}</td>
        </tr>
    );

    const calcRow = (key, label, x, { bold = false, percent = false } = {}) => {
        const f = percent ? pct : n2;
        return (
            <tr key={key} className={bold ? "its-bold" : ""}>
                <td className={bold ? "its-label its-center" : "its-label"}>{bold ? <b><i>{label}</i></b> : <i>{label}</i>}</td>
                {months.map((m) => <td key={m} className="ta-right mono">{f(x.values[m])}</td>)}
                <td className="ta-right mono">{f(x.subtotal)}</td>
                <td className="ta-right mono strong">{f(x.total)}</td>
            </tr>
        );
    };

    // Merchandise Inventory per month; Beginning's Sub Total (first month) can be typed over, Ending is worked out
    const invRow = (key, label, x, editable) => (
        <tr key={key}>
            <td className="its-label"><i>{label}</i></td>
            {months.map((m) => <td key={m} className="ta-right mono">{n2(x.values[m])}</td>)}
            <td>
                {editable
                    ? <MoneyInput value={st.beg.total} allowNegative={false} label={`${label} (first month)`} onChange={(v) => patchField("beg", { total: v })} />
                    : <span className="its-ro mono">{n2(x.subtotal)}</span>}
            </td>
            <td className="ta-right mono strong">{n2(x.total)}</td>
        </tr>
    );

    // cost of Stock Items sold (read only, amounts open their sales invoices)
    const costRow = (r) => (
        <tr key={r.uid}>
            <td className="its-label"><i>Less: {r.label}</i></td>
            {months.map((m) => (
                <td key={m} className="ta-right mono">
                    {r.values?.[m] && r.refs?.[m] ? (
                        <button type="button" className="vs-link" onClick={() => openDocs(r.type, r.refs[m], `${r.label} · ${monLabel(m)}`, r.code || "")}>{n2(r.values[m])}</button>
                    ) : n2(r.values?.[m])}
                </td>
            ))}
            <td className="ta-right mono">{n2(r.total)}</td>
            <td className="ta-right mono strong">{n2(r.total)}</td>
        </tr>
    );

    const sumRow = (key, label, x, bold = true) =>
        calcRow(key, label, { values: x.values, subtotal: x.total, adjustment: x.adjustment, total: x.total + x.adjustment }, { bold });

    const section = (label) => (
        <tr key={`sec-${label}`} className="its-sec">
            <td colSpan={cols}>
                <span style={{ display: "inline-flex", alignItems: "center", position: "sticky", left: 10 }}>
                    <i style={{ position: "static" }}>{label}</i>
                </span>
            </td>
        </tr>
    );
    const gap = (k) => <tr key={k} className="its-gap"><td colSpan={cols} /></tr>;

    const lineRow = (key, left, right, value, bold = false) => (
        <tr key={key} className={bold ? "its-bold" : ""}>
            <td className={bold ? "its-label its-center" : "its-label"}>
                <div className="its-split">{left}{right !== undefined && <span className="mono">{right}</span>}</div>
            </td>
            {empty()}
            <td className={`ta-right mono ${bold && value < 0 ? "vs-neg" : ""}`}>{value === null ? "" : n2(value)}</td>
            <td className={`ta-right mono ${bold ? "strong" : ""} ${bold && value < 0 ? "vs-neg" : ""}`}>{value === null ? "" : n2(value)}</td>
        </tr>
    );

    const branchOpts = [
        { value: "all", label: "All branches" },
        ...(info?.branches || []).map((b) => ({ value: String(b.id), label: b.label })),
    ];

    return (
        <section className={embedded ? "jr-card its-embedded" : "card jr-card"}>
            <header className="jr-head">
                <h2>{info?.company?.name || " "}</h2>
                {info?.company?.tin && <div className="mono">TIN : {info.company.tin}</div>}
                <div>Date : {used ? rangeText(used.from, used.to) : ""}</div>
                {info?.corporate && <div className="muted">Corporation · 20% income tax</div>}
            </header>

            <div className="jr-filters no-print">
                {!embedded && <label className="field"><span className="field-label">From</span>
                    <input type="month" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></label>}
                {!embedded && <label className="field"><span className="field-label">To</span>
                    <input type="month" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></label>}
                {!embedded && info?.branches?.length > 1 && (
                    <div className="field jr-branch">
                        <span className="field-label">Branch</span>
                        <SearchSelect value={branch} onChange={setBranch} options={branchOpts} aria-label="Branch" />
                    </div>
                )}
                <div className="jr-btns">
                    {!embedded && <button className="btn btn-primary" onClick={load} disabled={loading}>{loading ? "Searching…" : "Search"}</button>}
                    <button className="btn" onClick={printXlsx} disabled={!st || loading || printing}>{printing ? "Printing…" : "Print"}</button>
                    {/* <button className="btn" onClick={askSave} disabled={!st || loading || busy}>Save Adj.</button> */}
                    {/* <button className="btn btn-primary-soft" onClick={loadSaved} disabled={loading || busy}>Adjusted</button> */}
                </div>
            </div>

            {error && <div className="alert-error" role="alert">{error} <button className="btn btn-sm" onClick={load}>Try again</button></div>}

            <div className="xl-wrap its-xl">
                <div className="xl-scroll its-xl-scroll">
                    <table className="xl its-table its-xl-table">
                        <colgroup>
                            <col className="its-col-label" />
                            {months.map((m) => <col key={m} className="its-col-num" />)}
                            <col className="its-col-num" /><col className="its-col-num" />
                        </colgroup>
                        <thead>
                            <tr>
                                <th className="its-label"><i>SALES</i></th>
                                {months.map((m) => <th key={m} className="ta-right">{monLabel(m)}</th>)}
                                <th className="ta-right">Sub Total</th>
                                <th className="ta-right">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading && Array.from({ length: 10 }).map((_, i) => (
                                <tr key={i}>{Array.from({ length: Math.max(cols, 6) }).map((__, j) => <td key={j}><span className="sk sk-cell" /></td>)}</tr>
                            ))}

                            {!loading && st && c && (
                                <>
                                    {st.sales.map((r) => drillRow("sales", r))}
                                    {sumRow("sales-total", "TOTAL SALES", c.S)}

                                    {section("COST OF SALES")}
                                    {invRow("beg", "Merchandise Inventory, Beginning", c.inv.beg, true)}
                                    {st.purchases.map((r) => drillRow("purchases", r))}
                                    {calcRow("cogas", "Total cost of goods available for sale", c.cogas)}
                                    {/* {(st.costs || []).map(costRow)}  hidden: Cost of Sales = Beginning + Purchases − Ending (the item costs are inside the Ending) */}
                                    {invRow("end", "Less: Merchandise Inventory, Ending", c.inv.end, false)}
                                    {calcRow("cogs", "TOTAL COST OF GOODS SOLD", c.totalCOGS, { bold: true })}
                                    {gap("g1")}
                                    {calcRow("gross", "GROSS AMOUNT", c.gross, { bold: true })}
                                    {calcRow("gpr", "Gross Profit Rate", c.gpr, { percent: true })}

                                    {section("1601-C")}
                                    {st.expenses.map((r) => drillRow("expenses", r))}
                                    {sumRow("exp-total", "TOTAL EXPENSES", c.E)}
                                    {calcRow("subject", "INCOME SUBJECT TO INCOME TAX", c.subject)}
                                    {fieldRow("other", "Add: Other Income", { allowNegative: true })}
                                    {calcRow("taxable", "Total Taxable Income:", c.taxable)}

                                    {lineRow("less", <i>Less :</i>, c.tax.corporate ? "—" : n2(c.tax.bracket?.min ?? 0), null)}
                                    {lineRow("excess", <i>Excess</i>, c.tax.corporate ? "20% (corporate)" : pct(c.tax.rate), c.tax.excess)}
                                    {lineRow("tax", <i>Income Tax Expense</i>, undefined, c.tax.amount)}
                                    {fieldRow("taxPrev", "Less: Tax Payments for the previous qtr")}
                                    {fieldRow("cwPrev", "Creditable Withholding Tax-previous qtr")}
                                    {fieldRow("cw2307", "Creditable Withholding Tax-2307 for this qtr")}
                                    {lineRow("payable", <b><i>Income Tax Payable (excess)</i></b>, undefined, c.payable, true)}
                                </>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* ---------- documents behind an amount ---------- */}
            {docs && (
                <Modal title={docs.title} onClose={() => setDocs(null)} size="xlg">
                    {docs.error && <div className="alert-error" role="alert">{docs.error}</div>}
                    <p className="muted small" style={{ margin: "0 0 8px" }}>
                        {docs.rows ? `${docs.rows.length} record${docs.rows.length === 1 ? "" : "s"}` : "Loading…"}
                    </p>
                    <div className="its-scroll">
                        <table className="table">
                            <thead>
                                <tr><th className="ta-right" style={{ width: 48 }}>#</th><th>Customer / Vendor</th><th>Invoice No</th><th>Document No</th><th>Date</th><th>Declared Month</th><th className="ta-right">Total</th></tr>
                            </thead>
                            <tbody>
                                {!docs.rows && Array.from({ length: 4 }).map((_, i) => (
                                    <tr key={i}>{Array.from({ length: 7 }).map((__, j) => <td key={j}><span className="sk sk-cell" /></td>)}</tr>
                                ))}
                                {docs.rows?.length === 0 && !docs.error && <tr><td colSpan={7} className="empty">No documents.</td></tr>}
                                {docs.rows?.map((d, i) => {
                                    const url = docUrl(d);
                                    const open = () => url && setFrame({ title: `${d.module} · ${d.ref}`, url });
                                    return (
                                        <tr key={i}
                                            onClick={open}
                                            onKeyDown={(e) => e.key === "Enter" && open()}
                                            tabIndex={url ? 0 : undefined}
                                            title={url ? "Open details" : undefined}
                                            style={url ? { cursor: "pointer" } : undefined}>
                                            <td className="ta-right muted mono">{i + 1}</td>
                                            <td>
                                                {/* long names cut with "…" (full name on hover) */}
                                                <span className="cell-trunc" style={{ display: "inline-block", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", verticalAlign: "bottom" }} title={d.name}>
                                                    {d.name || "—"}
                                                </span>
                                            </td>
                                            <td>{d.ref}</td><td>{d.doc}</td><td>{d.date}</td><td>{d.month}</td>
                                            <td className="ta-right mono">{n2(d.total)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </Modal>
            )}

            {/* ---------- document details (iframe) ---------- */}
            {frame && (
                <Modal title={frame.title} onClose={() => setFrame(null)} size="xxlg">
                    <iframe
                        src={frame.url}
                        title={frame.title}
                        style={{ display: "block", width: "100%", height: "78vh", border: 0, borderRadius: 10, background: "var(--bg, #f4f6fb)" }}
                    />
                </Modal>
            )}

            {/* ---------- you already saved this period ---------- */}
            {saveAsk && (
                <Modal
                    title="Adjustment already exists"
                    onClose={() => setSaveAsk(null)}
                    footer={
                        <div className="its-footer-end">
                            <button className="btn" onClick={() => setSaveAsk(null)}>Cancel</button>
                            <button className="btn" onClick={() => save("continue")}>Overwrite Version {saveAsk.version}</button>
                            <button className="btn btn-primary" onClick={() => save("new_version")}>Create new version</button>
                        </div>
                    }
                >
                    <p>
                        You already saved an adjustment (Version {saveAsk.version}) for {rangeText(used.from, used.to)} on {saveAsk.date_updated !== "—" ? saveAsk.date_updated : saveAsk.date_added}.
                        Create a new version, or overwrite that one?
                    </p>
                </Modal>
            )}

            {/* ---------- pick a saved version ---------- */}
            {picker && (
                <Modal title={`Saved adjustments · ${rangeText(from, to)}`} onClose={() => setPicker(null)}>
                    <div className="its-scroll">
                        <table className="table">
                            <thead><tr><th>Employee</th><th>Date Added</th><th>Version</th><th /></tr></thead>
                            <tbody>
                                {picker.map((x) => (
                                    <tr key={x.id}>
                                        <td>{x.employee}{x.mine && <span className="muted"> (you)</span>}</td>
                                        <td>{x.date_added}</td><td>{x.version}</td>
                                        <td><button className="btn btn-sm btn-primary" onClick={() => apply(x)}>Open</button></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Modal>
            )}
        </section>
    );
}