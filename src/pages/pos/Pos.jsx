// Task → POS  (full screen, opens in its own browser tab: /pos)
// Every Item Class (Setup → Products): Stock · Master Stock (variants) · Serialized (serial no.) · Assembly · Non-stock / Service
// Sold by Quantity and/or Fixed amount (₱) · Unit List prices (PCS / BOX …) · Cash / GCash / Card / split · 58/80mm receipt · shift open/close · sales list (reprint / void)
// Every sale = Sales Invoice (PAID) + Collection per payment, so it shows in Sales, Banking, VAT and Inventory reports.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth, apiFetch, apiBlob } from "../../context/AuthContext";
import "./pos.css";
import "./PosClasses.css";

const peso = (v) => `₱${(Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (v) => String(Math.round((Number(v) || 0) * 10000) / 10000);
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
// cart line key: item + variant + unit (+ "s" for a serial-number line)
const keyOf = (item, o = {}) => [item.id, o.variant?.id || "", o.unit?.unit_type_id || "", o.serials ? "s" : ""].join("|");
const baseOf = (l) => l.qty * (l.unit?.value || 1);                       // qty in base units (BOX of 12 → 12)
const lineName = (l) => [l.item.name, l.variant ? `(${l.variant.label})` : "", l.unit && l.item.units?.length > 1 ? `· ${l.unit.name}` : ""].filter(Boolean).join(" ");
const avail = (i) => (i.track === false ? Infinity : i.stock);            // Non-stock / Service: never "Out"
const needsPick = (i) => (i.kind === "master" && i.variants > 0) || (i.units?.length || 0) > 1;
const METHODS = [
    { key: "cash", label: "Cash", color: "#16a34a" },
    { key: "gcash", label: "GCash", color: "#0a6cff" },
    { key: "card", label: "Card", color: "#7c3aed" },
];
// employee as customer
const EMP_TYPES = [
    { key: "charge", label: "Charge", long: "Employee Charge", color: "#ea580c", hint: "Deducted from the employee later" },
    { key: "allowance", label: "Allowance", long: "Employee Allowance", color: "#0d9488", hint: "Company benefit, no payment" },
];
const ALL_METHODS = [...METHODS, ...EMP_TYPES.map((t) => ({ key: t.key, label: t.long, color: t.color }))];
const methodOf = (k) => ALL_METHODS.find((m) => m.key === k) || METHODS[0];
const HUES = [212, 262, 152, 24, 340, 190, 45, 290];
const hueOf = (s) => HUES[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
const fmtTime = (v) => {
    const d = v ? new Date(String(v).replace(" ", "T")) : new Date();
    return isNaN(d) ? String(v || "") : d.toLocaleString("en-PH", { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
};
const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};

/* ---------- product images: loaded one by one, cached for the tab ---------- */
const imgCache = new Map();          // id → url | "" (none)
const imgQueue = [];
let imgBusy = false;
function loadImage(id, cb) {
    if (imgCache.has(id)) return cb(imgCache.get(id));
    imgQueue.push([id, cb]);
    if (!imgBusy) pump();
}
async function pump() {
    imgBusy = true;
    while (imgQueue.length) {
        const [id, cb] = imgQueue.shift();
        if (!imgCache.has(id)) {
            try {
                const b = await apiBlob(`/products/${id}/image`);
                imgCache.set(id, b.type.startsWith("image/") ? URL.createObjectURL(b) : "");
            } catch { imgCache.set(id, ""); }
        }
        cb(imgCache.get(id));
    }
    imgBusy = false;
}
function Thumb({ item, size = "lg" }) {
    const [src, setSrc] = useState(imgCache.get(item.id) || "");
    const ref = useRef(null);
    useEffect(() => {
        if (item.has_image === false || imgCache.has(item.id)) { setSrc(imgCache.get(item.id) || ""); return; }
        let alive = true;
        const el = ref.current;
        const io = new IntersectionObserver(([e]) => {
            if (!e.isIntersecting) return;
            io.disconnect();
            loadImage(item.id, (u) => alive && setSrc(u));
        }, { rootMargin: "200px" });
        if (el) io.observe(el);
        return () => { alive = false; io.disconnect(); };
    }, [item.id, item.has_image]);
    const h = hueOf(item.name);
    return (
        <div ref={ref} className={`pos-thumb pos-thumb-${size}`} style={src ? undefined : { background: `linear-gradient(135deg, hsl(${h} 85% 92%), hsl(${h + 30} 80% 86%))`, color: `hsl(${h} 60% 32%)` }}>
            {src ? <img src={src} alt="" /> : <span>{item.name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•"}</span>}
        </div>
    );
}

/* ---------- small pieces ---------- */
const I = {
    search: <path d="m21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z" />,
    scan: <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M11 8v8M15 8v8M18 8v8" />,
    receipt: <path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2ZM9 7h6M9 11h6M9 15h4" />,
    clock: <path d="M12 7v5l3 2M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20Z" />,
    gear: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />,
    expand: <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />,
    moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />,
    sun: <path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />,
    trash: <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />,
    user: <path d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z" />,
    lock: <path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" />,
    x: <path d="M18 6 6 18M6 6l12 12" />,
    minus: <path d="M5 12h14" />,
    plus: <path d="M12 5v14M5 12h14" />,
    print: <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />,
    tag: <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8ZM7 7h.01" />,
    back: <path d="M19 12H5M12 19l-7-7 7-7" />,
    cart: <path d="M3 3h2l2.4 12.4a2 2 0 0 0 2 1.6h9.2a2 2 0 0 0 2-1.6L22 7H6M9 21h.01M18 21h.01" />,
};
const Ico = ({ n, s = 18 }) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{I[n]}</svg>
);

function Dialog({ title, onClose, children, footer, wide, tone }) {
    useEffect(() => {
        const k = (e) => { if (e.key === "Escape") onClose?.(); };
        window.addEventListener("keydown", k);
        return () => window.removeEventListener("keydown", k);
    }, [onClose]);
    return (
        <div className="pos-dlg-back" onMouseDown={onClose}>
            <div className={`pos-dlg ${wide ? "is-wide" : ""} ${tone ? `tone-${tone}` : ""}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
                <header><h3>{title}</h3>{onClose && <button className="pos-icon" onClick={onClose} aria-label="Close"><Ico n="x" /></button>}</header>
                <div className="pos-dlg-body">{children}</div>
                {footer && <footer>{footer}</footer>}
            </div>
        </div>
    );
}

/* =========================================================
   On-screen keyboard (the device keyboard never opens)
   Every input has inputMode="none" + data-osk="text" | "num".
   Tap one → this keyboard slides up (only when tapped, never on its own); keys type into it (React onChange still fires).
   ========================================================= */
function typeInto(el, key) {
    if (!el) return;
    if (key === "enter") {
        el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        return;
    }
    const v = el.value ?? "";
    let a = el.selectionStart ?? v.length;
    let b = el.selectionEnd ?? v.length;
    let next;
    if (key === "⌫") {
        if (a === b && a > 0) a -= 1;
        next = v.slice(0, a) + v.slice(b);
    } else if (key === "clear") {
        next = ""; a = 0;
    } else {
        next = v.slice(0, a) + key + v.slice(b);
        a += key.length;
    }
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    requestAnimationFrame(() => { try { el.setSelectionRange(a, a); } catch { /* number-like inputs */ } });
}

const ROWS = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", "-"],
    ["shift", "z", "x", "c", "v", "b", "n", "m", ".", "⌫"],
];

function Osk({ onOpenChange }) {
    const [target, setTarget] = useState(null);       // focused input
    const [mode, setMode] = useState("text");
    const [caps, setCaps] = useState(true);
    useEffect(() => {
        // opens ONLY when a field is tapped / clicked (never on auto-focus, never for the barcode scanner)
        const onTap = (e) => {
            const el = e.target?.closest?.("[data-osk]");
            const m = el?.getAttribute("data-osk");
            if (m === "text" || m === "num") { setTarget(el); setMode(m); }
        };
        const onOut = () => setTimeout(() => {
            const a = document.activeElement;
            const m = a?.getAttribute?.("data-osk");
            if (m !== "text" && m !== "num") setTarget(null);
        }, 0);
        document.addEventListener("pointerdown", onTap, true);
        document.addEventListener("focusout", onOut);
        return () => {
            document.removeEventListener("pointerdown", onTap, true);
            document.removeEventListener("focusout", onOut);
        };
    }, []);
    useEffect(() => { onOpenChange?.(!!target); }, [target, onOpenChange]);
    if (!target) return null;

    const press = (k) => (e) => {
        e.preventDefault();                           // keep the focus in the input
        if (k === "shift") return setCaps((c) => !c);
        if (k === "done") { target.blur(); return; }
        typeInto(target, k.length === 1 && caps ? k.toUpperCase() : k);
    };
    const keyProps = (k) => ({ onPointerDown: press(k), onMouseDown: (e) => e.preventDefault(), type: "button" });

    return (
        <div className={`pos-osk is-${mode}`} role="group" aria-label="On-screen keyboard" onMouseDown={(e) => e.preventDefault()}>
            {mode === "num" ? (
                <div className="pos-osk-num">
                    {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫"].map((k) => <button key={k} {...keyProps(k)}>{k}</button>)}
                    <button className="is-muted" {...keyProps("clear")}>Clear</button>
                    <button className="is-go" {...keyProps("done")}>Done</button>
                </div>
            ) : (
                <div className="pos-osk-text">
                    {ROWS.map((r, i) => (
                        <div key={i}>
                            {r.map((k) => (
                                <button key={k} {...keyProps(k)} className={k === "shift" ? `is-muted ${caps ? "is-on" : ""}` : k === "⌫" ? "is-muted" : ""}>
                                    {k === "shift" ? "⇧" : k.length === 1 && caps ? k.toUpperCase() : k}
                                </button>
                            ))}
                        </div>
                    ))}
                    <div>
                        <button className="is-muted" {...keyProps("clear")}>Clear</button>
                        <button className="is-space" {...keyProps(" ")}>space</button>
                        <button className="is-muted" {...keyProps("enter")}>Enter</button>
                        <button className="is-go" {...keyProps("done")}>Done</button>
                    </div>
                </div>
            )}
        </div>
    );
}

/* number pad that edits a string value (Start shift) */
const numKey = (v, k, dec = 2) => {
    if (k === "clear") return "";
    if (k === "⌫") return v.slice(0, -1);
    if (k === "." && v.includes(".")) return v;
    if (new RegExp(`\\.\\d{${dec}}$`).test(v)) return v;
    return (v === "0" && k !== "." ? "" : v) + k;
};
function NumPad({ onKey }) {
    return (
        <div className="pos-keypad">
            {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫"].map((k) => (
                <button key={k} type="button" onPointerDown={(e) => { e.preventDefault(); onKey(k); }}>{k}</button>
            ))}
            <button type="button" className="is-wide" onPointerDown={(e) => { e.preventDefault(); onKey("clear"); }}>Clear</button>
        </div>
    );
}

function Toast({ msg }) {
    if (!msg) return null;
    return <div className={`pos-toast ${msg.type === "error" ? "is-err" : ""}`} role="status">{msg.text}</div>;
}

/* =========================================================
   POS
   ========================================================= */
export default function Pos() {
    const { user } = useAuth();
    const [boot, setBoot] = useState(null);          // { settings, accounts, customers, shift, cashier }
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [fatal, setFatal] = useState("");
    const [toast, setToast] = useState(null);
    const notify = useCallback((text, type = "ok") => {
        setToast({ text, type, at: Date.now() });
    }, []);
    useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);

    const [dark, setDark] = useState(() => store.get("pos-dark", false));
    const [oskOpen, setOskOpen] = useState(false);
    // fuel: tapping an item asks for ₱ amount or liters (this device)
    const [askQty, setAskQty] = useState(() => store.get("pos-ask-qty", true));
    useEffect(() => store.set("pos-ask-qty", askQty), [askQty]);
    useEffect(() => store.set("pos-dark", dark), [dark]);

    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState("all");      // all · stock · low
    const [cart, setCart] = useState([]);             // [{ item, qty, price, discount }]
    const [customerId, setCustomerId] = useState("");    // "" walk-in · "12" customer · "e:5" employee
    const [empType, setEmpType] = useState("charge");      // charge · allowance
    const [orderDisc, setOrderDisc] = useState(null); // (old order discount – replaced by Discount Type)
    // Discount Type = Setup → Discount List (same as Task → Sales): line discount = amount net of VAT × rate
    const [discounts, setDiscounts] = useState([]);
    const [discType, setDiscType] = useState(null);   // { id, description, value }
    useEffect(() => { apiFetch("/discount-list").then((r) => setDiscounts(Array.isArray(r) ? r : [])).catch(() => { }); }, [user?.id, user?.caid]);
    const [dlg, setDlg] = useState(null);             // pay · receipt · shift · sales · settings · disc · close
    const [receipt, setReceipt] = useState(null);     // sale to show / print
    const [printSale, setPrintSale] = useState(null); // sale being printed
    const [now, setNow] = useState(new Date());
    const searchRef = useRef(null);

    useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
    useEffect(() => { document.title = "POS · IGB"; }, []);

    const loadItems = useCallback(async () => {
        try { setItems(await apiFetch("/pos/items")); } catch (e) { notify(e.message || "Couldn't load the items.", "error"); }
    }, [notify]);
    const loadBoot = useCallback(async () => {
        setLoading(true);
        setFatal("");
        try {
            const [b, it] = await Promise.all([apiFetch("/pos/bootstrap"), apiFetch("/pos/items")]);
            setBoot(b);
            setItems(it);
        } catch (e) {
            setFatal(e.message || "Couldn't open the POS.");
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => { loadBoot(); }, [loadBoot, user?.id, user?.caid]);

    const settings = boot?.settings;
    const shift = boot?.shift;
    const needsSetup = settings && (!settings.ar_account || !settings.cash_account);

    /* ---------- items ---------- */
    // per item: everything in the cart, in base units
    const inCart = useMemo(() => cart.reduce((m, l) => ({ ...m, [l.item.id]: (m[l.item.id] || 0) + baseOf(l) }), {}), [cart]);
    // what is left to sell = stock − what is already in this sale (base units) · Non-stock / Service: never "Out"
    const leftOf = useCallback((i) => (i.track === false ? Infinity : Math.round(((Number(i.stock) || 0) - (inCart[i.id] || 0)) * 10000) / 10000), [inCart]);
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return items.filter((i) => {
            if (filter === "stock" && leftOf(i) <= 0) return false;
            if (filter === "low" && !(leftOf(i) > 0 && leftOf(i) <= 5)) return false;
            if (filter === "out" && leftOf(i) > 0) return false;
            return !q || `${i.name} ${i.code} ${i.upc}`.toLowerCase().includes(q);
        });
    }, [items, query, filter, leftOf]);
    const counts = useMemo(() => ({
        all: items.length,
        stock: items.filter((i) => leftOf(i) > 0).length,
        low: items.filter((i) => leftOf(i) > 0 && leftOf(i) <= 5).length,
        out: items.filter((i) => leftOf(i) <= 0).length,
    }), [items, leftOf]);

    // o = { unit, variant, serials, price } – picked in the item's dialog (Unit List / variant / serial numbers)
    const add = useCallback((item, n = 1, o = {}) => {
        const unitVal = o.unit?.value || 1;
        const have = (inCart[item.id] || 0) + n * unitVal;
        if (!settings?.allow_negative && have > avail(item) + 1e-9) {
            const left = Math.max(0, avail(item) - (inCart[item.id] || 0));
            notify(left > 0 ? `Only ${qtyText(left)} left of ${item.name}.` : `${item.name} is out of stock.`, "error");
            return;
        }
        const key = keyOf(item, o);
        const price = o.price ?? o.variant?.price ?? (o.unit?.price || undefined) ?? item.price;
        setCart((c) => {
            const i = c.findIndex((l) => l.key === key);
            if (i < 0) return [...c, { key, item, qty: n, price, discount: 0, unit: o.unit || null, variant: o.variant || null, serials: o.serials || null }];
            const next = [...c];
            next[i] = { ...next[i], qty: next[i].qty + n, serials: o.serials ? [...(next[i].serials || []), ...o.serials] : next[i].serials };
            return next;
        });
    }, [inCart, settings?.allow_negative, notify]);

    const setQty = (key, qty) => {
        const line = cart.find((l) => l.key === key);
        if (!line) return;
        const q = Math.max(0, Math.round((Number(qty) || 0) * 10000) / 10000);
        if (q === 0) return setCart((c) => c.filter((l) => l.key !== key));
        if (line.serials) return notify("Serial numbers: remove the line and pick them again.", "error");
        const other = (inCart[line.item.id] || 0) - baseOf(line);
        if (!settings?.allow_negative && other + q * (line.unit?.value || 1) > avail(line.item) + 1e-9) return notify(`Only ${qtyText(Math.max(0, line.item.stock - other))} left of ${line.item.name}.`, "error");
        setCart((c) => c.map((l) => (l.key === key ? { ...l, qty: q } : l)));
    };
    const patchLine = (key, patch) => setCart((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)));

    // tap an item: serial numbers → variant / unit → ₱ amount or quantity → add
    const proceed = (item, o = {}) => {
        const byAmt = item.sold_by_amount === undefined ? askQty : item.sold_by_amount;
        if (byAmt) setDlg({ kind: "qty", id: item.id, o });
        else add(item, 1, o);
    };
    const tap = (item) => {
        if (item.kind === "serial" && item.serials > 0) return setDlg({ kind: "serial", id: item.id });
        if (needsPick(item)) return setDlg({ kind: "pick", id: item.id });
        proceed(item, item.units?.length === 1 ? { unit: item.units[0] } : {});
    };

    // barcode / code: exact match on Enter adds it
    // barcode / item code → 1 piece at its price, no popup · the same code again = +1 on the same line
    // (a Serialized item still asks which serial number)
    const scanCode = (raw) => {
        const q = String(raw || "").trim().toLowerCase();
        if (!q) return false;
        const hit = items.find((i) => i.upc.toLowerCase() === q || i.code.toLowerCase() === q);
        if (!hit) { notify(`No item for barcode "${String(raw).trim()}".`, "error"); return false; }
        if (hit.kind === "serial" && hit.serials > 0) setDlg({ kind: "serial", id: hit.id });
        else add(hit, 1, hit.units?.length ? { unit: hit.units[0] } : {});
        return true;
    };
    // Enter in the search box: a barcode / code adds it · one match left adds it · else the box just filters
    const onSearchKey = (e) => {
        if (e.key !== "Enter") return;
        const q = query.trim();
        if (!q) return;
        const exact = items.some((i) => i.upc.toLowerCase() === q.toLowerCase() || i.code.toLowerCase() === q.toLowerCase());
        if (exact) { scanCode(q); setQuery(""); return; }
        if (shown.length === 1) { const one = shown[0]; setQuery(""); add(one, 1, one.units?.length ? { unit: one.units[0] } : {}); return; }
        notify(`No item for "${q}".`, "error");
    };
    // scanner anywhere on the screen (no need to click the search box): fast keys + Enter = a barcode
    const scanRef = useRef({ buf: "", at: 0 });
    const scanFn = useRef(scanCode);
    scanFn.current = scanCode;
    useEffect(() => {
        const onKey = (e) => {
            const t = e.target;
            const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
            if (typing || dlg || e.ctrlKey || e.altKey || e.metaKey) return;      // the search box / dialogs handle their own keys
            const now = Date.now();
            const st = scanRef.current;
            if (now - st.at > 80) st.buf = "";                                   // a person types slower than a scanner
            st.at = now;
            if (e.key === "Enter") {
                if (st.buf.length >= 3) { e.preventDefault(); scanFn.current(st.buf); }
                st.buf = "";
            } else if (e.key.length === 1) {
                st.buf += e.key;
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [dlg]);

    /* ---------- totals ---------- */
    // Discount Type picked → every line: (qty × price, net of VAT when VATable) × rate · else the line's own discount
    const discOf = (l) => {
        if (!discType) return Number(l.discount) || 0;
        const g = l.qty * l.price;
        return r2((l.item.vat_type === "vatable" ? g / 1.12 : g) * ((Number(discType.value) || 0) / 100));
    };
    const lineAmt = (l) => r2(l.qty * l.price - discOf(l));
    const gross = r2(cart.reduce((a, l) => a + l.qty * l.price, 0));
    const lineDisc = r2(cart.reduce((a, l) => a + discOf(l), 0));
    const beforeOrder = r2(gross - lineDisc);
    const orderDiscAmt = !orderDisc ? 0 : r2(Math.min(beforeOrder, orderDisc.type === "pct" ? beforeOrder * (Number(orderDisc.value) || 0) / 100 : Number(orderDisc.value) || 0));
    // order discount is spread over the lines (biggest line takes the rounding)
    const lines = useMemo(() => {
        if (!orderDiscAmt || !beforeOrder) return cart.map((l) => ({ ...l, extra: 0 }));
        let left = orderDiscAmt;
        const big = cart.reduce((b, l, i) => (lineAmt(l) > lineAmt(cart[b]) ? i : b), 0);
        const out = cart.map((l, i) => {
            if (i === big) return { ...l, extra: 0 };
            const e = r2(orderDiscAmt * lineAmt(l) / beforeOrder);
            left = r2(left - e);
            return { ...l, extra: e };
        });
        out[big] = { ...out[big], extra: left };
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cart, orderDiscAmt, beforeOrder, discType]);
    const total = r2(beforeOrder - orderDiscAmt);
    const vat = r2(lines.filter((l) => l.item.vat_type === "vatable").reduce((a, l) => a + (lineAmt(l) - l.extra) * 12 / 112, 0));
    const itemCount = cart.reduce((a, l) => a + l.qty, 0);

    const clearSale = () => { setCart([]); setOrderDisc(null); setDiscType(null); setCustomerId(""); setEmpType("charge"); };

    /* ---------- keyboard ---------- */
    useEffect(() => {
        const k = (e) => {
            if (dlg) return;
            if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
            if (e.key === "F9" && cart.length && shift) { e.preventDefault(); setDlg("pay"); }
            if (e.key === "F4") { e.preventDefault(); setDlg("sales"); }
        };
        window.addEventListener("keydown", k);
        return () => window.removeEventListener("keydown", k);
    }, [dlg, cart.length, shift]);

    /* ---------- print ---------- */
    const doPrint = (sale) => {
        setPrintSale(sale);
        setTimeout(() => window.print(), 80);
    };

    const fullscreen = () => {
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => { });
    };

    /* ---------- screens ---------- */
    if (loading) {
        return <div className={`pos ${dark ? "pos-dark" : ""}`}><div className="pos-center"><div className="pos-spinner" /><p>Opening POS…</p></div></div>;
    }
    if (fatal) {
        return (
            <div className={`pos ${dark ? "pos-dark" : ""}`}>
                <div className="pos-center">
                    <div className="pos-card pos-gate">
                        <h2>POS can't open</h2>
                        <p className="pos-muted">{fatal}</p>
                        <button className="pos-btn pos-btn-primary" onClick={loadBoot}>Try again</button>
                    </div>
                </div>
            </div>
        );
    }

    const customers = boot?.customers || [];
    const employees = boot?.employees || [];
    const employee = String(customerId).startsWith("e:") ? employees.find((e) => `e:${e.id}` === customerId) || null : null;
    const empInfo = employee ? EMP_TYPES.find((t) => t.key === empType) : null;

    return (
        <div className={`pos ${dark ? "pos-dark" : ""} ${oskOpen ? "osk-open" : ""}`}>
            {/* ===== top bar ===== */}
            <header className="pos-top">
                <div className="pos-brand">
                    <span className="pos-logo"><Ico n="cart" s={18} /></span>
                    <div>
                        <b>{settings?.store_name || "Point of Sale"}</b>
                        <small>{shift ? `${shift.shift_no} · ${shift.cashier}` : boot?.cashier}</small>
                    </div>
                </div>
                <div className="pos-top-mid">
                    <span className="pos-chip"><Ico n="clock" s={15} />{now.toLocaleString("en-PH", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                    {shift && <span className="pos-chip is-live"><i />Shift open</span>}
                </div>
                <nav className="pos-top-act">
                    <button className="pos-tbtn" onClick={() => setDlg("sales")} title="Sales (F4)"><Ico n="receipt" /><span>Sales</span></button>
                    {shift && <button className="pos-tbtn" onClick={() => setDlg("close")} title="Close shift"><Ico n="lock" /><span>Close shift</span></button>}
                    <button className="pos-tbtn" onClick={() => setDlg("settings")} title="Settings"><Ico n="gear" /><span>Settings</span></button>
                    <button className="pos-icon" onClick={() => setDark((d) => !d)} title={dark ? "Light" : "Dark"} aria-label="Theme"><Ico n={dark ? "sun" : "moon"} /></button>
                    <button className="pos-icon" onClick={fullscreen} title="Full screen" aria-label="Full screen"><Ico n="expand" /></button>
                </nav>
            </header>

            {/* ===== gates ===== */}
            {needsSetup ? (
                <div className="pos-center">
                    <div className="pos-card pos-gate">
                        <span className="pos-gate-ico"><Ico n="gear" s={26} /></span>
                        <h2>Set up the POS first</h2>
                        <p className="pos-muted">Choose the Accounts Receivable and Cash accounts the sales and collections will use.</p>
                        <button className="pos-btn pos-btn-primary pos-btn-lg" onClick={() => setDlg("settings")}>Open settings</button>
                    </div>
                </div>
            ) : !shift ? (
                <OpenShift cashier={boot?.cashier} onOpened={(s) => { setBoot((b) => ({ ...b, shift: s })); notify("Shift opened. Ready to sell."); }} />
            ) : (
                <main className="pos-main">
                    {/* ===== products ===== */}
                    <section className="pos-left">
                        <div className="pos-search">
                            <span className="pos-search-ico"><Ico n="search" /></span>
                            <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey}
                                inputMode="none" data-osk="text" autoComplete="off" autoFocus
                                placeholder="Search item or scan barcode…" aria-label="Search item or scan barcode" />
                            <span className="pos-kbd">F2</span>
                            <span className="pos-search-scan" title="Scan a barcode then press Enter"><Ico n="scan" /></span>
                        </div>
                        <div className="pos-filters" role="tablist">
                            {[["all", "All items"], ["stock", "In stock"], ["low", "Low stock"], ["out", "Out of stock"]].map(([k, l]) => (
                                <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? "is-on" : ""} onClick={() => setFilter(k)}>
                                    {l}<em>{counts[k]}</em>
                                </button>
                            ))}
                            <button className="pos-refresh" onClick={loadItems} title="Refresh items">↻</button>
                        </div>
                        <div className={`pos-grid ${shown.length <= 12 ? "is-few" : ""}`}>
                            {shown.map((i) => {
                                const n = inCart[i.id];
                                const left = leftOf(i);                                  // stock − what is in this sale
                                const out = left <= 0 && !settings?.allow_negative;
                                const tag = i.kind === "master" && i.variants ? `${i.variants} variants` : i.kind === "serial" ? "Serial no." : i.kind === "assembly" ? "Assembly" : i.units?.length > 1 ? `${i.units.length} units` : i.sold_by_amount ? "By amount ₱" : "";
                                return (
                                    <button key={i.id} className={`pos-item ${out ? "is-out" : ""} ${n ? "is-in" : ""}`} onClick={() => tap(i)} disabled={out} title={i.name}>
                                        <Thumb item={i} />
                                        {n ? <span className="pos-item-n">{qtyText(n)}</span> : null}
                                        {i.track === false
                                            ? <span className="pos-stock is-svc">{i.kind === "service" ? "Service" : "Non-stock"}</span>
                                            : <span className={`pos-stock ${left <= 0 ? "is-zero" : left <= 5 ? "is-low" : ""}`}>{left <= 0 ? "Out" : `${(Math.round(left * 100) / 100).toLocaleString("en-PH")} left`}</span>}
                                        <div className="pos-item-body">
                                            <b>{i.name}</b>
                                            <small>{i.code}{tag && <em className="pos-item-tag">{tag}</em>}</small>
                                            <strong>{i.units?.length > 1 ? `from ${peso(Math.min(...i.units.map((u) => u.price || i.price)))}` : peso(i.price)}</strong>
                                        </div>
                                    </button>
                                );
                            })}
                            {!shown.length && (
                                <div className="pos-empty">
                                    <Ico n="search" s={28} />
                                    <p>{items.length ? "No item matches." : "No products yet. Add them in Setup → Products."}</p>
                                </div>
                            )}
                        </div>
                    </section>

                    {/* ===== cart ===== */}
                    <aside className="pos-cart">
                        <div className="pos-cart-head">
                            <div>
                                <h2>Current sale</h2>
                                <small>{itemCount ? `${qtyText(itemCount)} item${itemCount === 1 ? "" : "s"}` : "No items yet"}</small>
                            </div>
                            {cart.length > 0 && <button className="pos-link-danger" onClick={clearSale}><Ico n="trash" s={15} />Clear</button>}
                        </div>

                        <CustomerPick customers={customers} employees={employees} value={customerId} onChange={setCustomerId} notify={notify}
                            onAdded={(c) => {
                                setBoot((b) => ({ ...b, customers: [...(b.customers || []).filter((x) => x.id !== c.id), c].sort((x, y) => x.name.localeCompare(y.name)) }));
                                setCustomerId(String(c.id));
                            }} />
                        {employee && (
                            <div className="pos-emp-type">
                                {EMP_TYPES.map((t) => (
                                    <button key={t.key} className={empType === t.key ? "is-on" : ""} style={{ "--m": t.color }} onClick={() => setEmpType(t.key)}>
                                        <b>{t.label}</b><small>{t.hint}</small>
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="pos-lines">
                            {!cart.length && (
                                <div className="pos-cart-empty">
                                    <span><Ico n="cart" s={30} /></span>
                                    <p>Tap an item or scan a barcode<br />to start a sale.</p>
                                </div>
                            )}
                            {lines.map((l) => (
                                <div key={l.key} className="pos-line pos-line-v2">
                                    <Thumb item={l.item} size="sm" />
                                    <div className="pl-main">
                                        {/* row 1: name · line total (tap the name to edit price / discount) */}
                                        <div className="pl-top">
                                            <button type="button" className="pl-name" title={`${lineName(l)} – tap to edit`} onClick={() => setDlg({ kind: "line", id: l.key })}>{lineName(l)}</button>
                                            <strong className="pl-amt">{n2(lineAmt(l))}</strong>
                                        </div>
                                        {l.serials?.length > 0 && <small className="pos-line-sn" title={l.serials.map((x) => x.serial_no).join(", ")}>SN: {l.serials.map((x) => x.serial_no).join(", ")}</small>}
                                        {/* row 2: price (− discount) · quantity */}
                                        <div className="pl-bot">
                                            <span className="pl-meta">
                                                {peso(l.price)}{l.unit && l.item.units?.length > 1 ? ` / ${l.unit.name}` : ""}
                                                {discOf(l) > 0 && <em className="pl-disc">−{n2(discOf(l))}</em>}
                                            </span>
                                            {l.serials ? (
                                                <span className="pl-qty-fixed">× {qtyText(l.qty)}</span>
                                            ) : (
                                                <div className="pos-qty pl-qty">
                                                    <button onClick={() => setQty(l.key, l.qty - 1)} aria-label="Less"><Ico n="minus" s={13} /></button>
                                                    <button className="pos-qty-val" onClick={() => setDlg({ kind: "qty", id: l.item.id, key: l.key, edit: true })} aria-label="Quantity">{qtyText(l.qty)}</button>
                                                    <button onClick={() => setQty(l.key, l.qty + 1)} aria-label="More"><Ico n="plus" s={13} /></button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="pos-sum">
                            <div><span>Subtotal</span><span>{n2(gross)}</span></div>
                            <div className={lineDisc > 0 ? "is-disc" : ""}>
                                <button className="pos-mini" onClick={() => setDlg("disc")} disabled={!cart.length}>
                                    <Ico n="tag" s={12} />{discType ? `${discType.description} ${Number(discType.value)}%` : "Discount Type"}
                                </button>
                                <span>{lineDisc > 0 ? `−${n2(lineDisc)}` : "0.00"}</span>
                            </div>
                            <div className="is-muted"><span>VAT (incl.)</span><span>{n2(vat)}</span></div>
                            <div className="pos-total"><span>Total</span><span>{peso(total)}</span></div>
                        </div>

                        <button className="pos-charge" disabled={!cart.length} onClick={() => setDlg("pay")}
                            style={empInfo ? { background: `linear-gradient(135deg, ${empInfo.color}, ${empInfo.color}cc)` } : undefined}>
                            <span>{empInfo ? empInfo.label : "Charge"}</span><b>{peso(total)}</b><em>F9</em>
                        </button>
                    </aside>
                </main>
            )}

            {/* ===== dialogs ===== */}
            {dlg === "pay" && (
                <PayDialog total={total} shift={shift} customerId={employee ? "" : customerId} employee={employee} empType={empType} methods={METHODS}
                    lines={lines.map((l) => ({ ...l, discount_eff: discOf(l) }))} discTypeId={discType?.id}
                    onClose={() => setDlg(null)}
                    onPaid={(sale) => {
                        setDlg("receipt");
                        setReceipt(sale);
                        clearSale();
                        // stock on the cards
                        // (assemblies / serial counts come right on the next refresh)
                        setItems((list) => list.map((i) => {
                            const sold = sale.lines.filter((l) => l.item_id === i.id && !(l.components || []).length).reduce((a, l) => a + Number(l.base_qty ?? l.qty), 0)
                                + sale.lines.reduce((a, l) => a + (l.components || []).filter((c) => c.item_id === i.id).reduce((x, c) => x + Number(c.qty), 0), 0);
                            const sn = sale.lines.filter((l) => l.item_id === i.id).reduce((a, l) => a + (l.serial_ids || []).length, 0);
                            return sold || sn ? { ...i, stock: Math.round((i.stock - sold) * 10000) / 10000, serials: Math.max(0, (i.serials || 0) - sn) } : i;
                        }));
                    }} />
            )}
            {dlg === "receipt" && receipt && (
                <Dialog title="Payment complete" tone="ok" onClose={() => { setDlg(null); searchRef.current?.focus(); }}
                    footer={<>
                        <button className="pos-btn" onClick={() => doPrint(receipt)}><Ico n="print" s={16} />Print receipt</button>
                        <button className="pos-btn pos-btn-primary" autoFocus onClick={() => { setDlg(null); searchRef.current?.focus(); }}>New sale</button>
                    </>}>
                    <div className="pos-done">
                        <span className="pos-done-ico">✓</span>
                        {receipt.change > 0 ? (
                            <><small>Change</small><b>{peso(receipt.change)}</b></>
                        ) : (<><small>Paid</small><b>{peso(receipt.total)}</b></>)}
                        <p className="pos-muted">{receipt.receipt_no} · {receipt.payments.map((p) => `${methodOf(p.method).label} ${n2(p.amount)}`).join(" + ")}</p>
                    </div>
                    <ReceiptPaper sale={receipt} settings={settings} />
                </Dialog>
            )}
            {dlg === "disc" && (
                <DiscountTypeDialog list={discounts} value={discType} onClose={() => setDlg(null)}
                    preview={(rate) => r2(cart.reduce((a, l) => a + (l.item.vat_type === "vatable" ? l.qty * l.price / 1.12 : l.qty * l.price) * rate, 0))} onPick={(d) => { setDiscType(d); setOrderDisc(null); setDlg(null); }} />
            )}
            {dlg?.kind === "qty" && (() => {
                const line = dlg.key ? cart.find((l) => l.key === dlg.key) : null;
                const it = items.find((x) => x.id === dlg.id) || line?.item;
                const o = line ? { unit: line.unit, variant: line.variant } : dlg.o || {};
                const price = line?.price ?? o.price ?? o.variant?.price ?? (o.unit?.price || undefined) ?? it?.price;
                return it ? (
                    <QtyDialog item={it} price={price} unitName={o.unit?.name || it.unit} current={dlg.edit ? line?.qty || 0 : 0} edit={!!dlg.edit}
                        left={it.track === false ? null : Math.round(((Number(it.stock) || 0) - (inCart[it.id] || 0) + (dlg.edit && line ? baseOf(line) : 0)) * 10000) / 10000}
                        onClose={() => setDlg(null)}
                        onSave={(q) => {
                            if (dlg.edit) setQty(dlg.key, q);
                            else add(it, q, o);
                            setDlg(null);
                        }} />
                ) : null;
            })()}
            {dlg?.kind === "pick" && (() => {
                const it = items.find((x) => x.id === dlg.id);
                // sold by amount → the ₱ popup next · else the quantity picked here
                return it ? <PickDialog item={it} byAmount={!!it.sold_by_amount} onClose={() => setDlg(null)}
                    onPick={({ qty, ...o }) => { setDlg(null); if (it.sold_by_amount) proceed(it, o); else add(it, qty || 1, o); }} /> : null;
            })()}
            {dlg?.kind === "serial" && (() => {
                const it = items.find((x) => x.id === dlg.id);
                const taken = cart.filter((l) => l.item.id === dlg.id).flatMap((l) => (l.serials || []).map((x) => x.id));
                return it ? (
                    <SerialDialog item={it} taken={taken} onClose={() => setDlg(null)}
                        onPick={(list) => { setDlg(null); add(it, list.length, { serials: list, unit: it.units?.[0] }); }} />
                ) : null;
            })()}
            {dlg?.kind === "line" && (() => {
                const l = cart.find((x) => x.key === dlg.id);
                return l ? (
                    <LineDialog line={l} discType={discType} onClose={() => setDlg(null)}
                        onSave={(p) => { patchLine(l.key, p); setDlg(null); }}
                        onRemove={() => { setCart((c) => c.filter((x) => x.key !== l.key)); setDlg(null); }} />
                ) : null;
            })()}
            {dlg === "sales" && (
                <SalesDialog shift={shift} settings={settings} onClose={() => setDlg(null)} onPrint={doPrint} notify={notify}
                    onVoided={() => loadItems()} />
            )}
            {dlg === "close" && shift && (
                <CloseShiftDialog shift={shift} onClose={() => setDlg(null)} onPrint={(z) => { setPrintSale({ z }); setTimeout(() => window.print(), 80); }}
                    onClosed={() => { setBoot((b) => ({ ...b, shift: null })); clearSale(); }} notify={notify} />
            )}
            {dlg === "settings" && (
                <SettingsDialog settings={settings} accounts={boot?.accounts || []} onClose={() => setDlg(null)} notify={notify}
                    askQty={askQty} setAskQty={setAskQty}
                    onSaved={(s) => { setBoot((b) => ({ ...b, settings: s })); setDlg(null); }} />
            )}

            {/* ===== what window.print() prints ===== */}
            <div className={`pos-print pos-print-${settings?.paper || 80}`} aria-hidden="true">
                {printSale?.z ? <ZReport data={printSale.z} settings={settings} /> : printSale ? <ReceiptPaper sale={printSale} settings={settings} /> : null}
            </div>
            <Toast msg={toast} />
            <Osk onOpenChange={setOskOpen} />
        </div>
    );
}

/* =========================================================
   Customer picker (Walk-in by default)
   ========================================================= */
function CustomerPick({ customers, employees = [], value, onChange, onAdded, notify }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    // "+ Add new customer": { name, tin, address, busy, err }
    const [nc, setNc] = useState(null);
    const saveNew = async () => {
        if (!nc?.name.trim() || nc.busy) return setNc((x) => ({ ...x, err: "Type the customer name." }));
        setNc((x) => ({ ...x, busy: true, err: "" }));
        try {
            const r = await apiFetch("/pos/customers", { method: "POST", body: JSON.stringify({ name: nc.name.trim(), tin: nc.tin.trim() || null, address: nc.address.trim() || null }) });
            onAdded?.(r.customer);
            notify?.(r.message || "Customer added.");
            setNc(null); setQ(""); setOpen(false);
        } catch (e) {
            setNc((x) => ({ ...x, busy: false, err: e.message || "Couldn't add the customer." }));
        }
    };
    const [tab, setTab] = useState(String(value).startsWith("e:") ? "emp" : "cust");
    const box = useRef(null);
    useEffect(() => {
        if (!open) return;
        const h = (e) => { if (!box.current?.contains(e.target) && !e.target.closest?.(".pos-osk")) setOpen(false); };
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, [open]);
    const isEmp = String(value).startsWith("e:");
    const cur = isEmp ? employees.find((e) => `e:${e.id}` === value) : customers.find((c) => String(c.id) === String(value));
    const src = tab === "emp" ? employees.map((e) => ({ ...e, key: `e:${e.id}` })) : customers.map((c) => ({ ...c, key: String(c.id) }));
    const list = src.filter((c) => !q || `${c.name} ${c.tin || ""} ${c.branch || ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
    return (
        <div className="pos-cust" ref={box}>
            <button className="pos-cust-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                <span className="pos-cust-av"><Ico n="user" s={16} /></span>
                <span><small>{isEmp ? "Employee" : "Customer"}</small><b>{cur ? cur.name : "Walk-in customer"}</b></span>
                <span className="pos-caret">▾</span>
            </button>
            {open && (
                <div className="pos-pop">
                    <div className="pos-seg" style={{ marginBottom: 6 }}>
                        <button className={tab === "cust" ? "is-on" : ""} onClick={() => setTab("cust")}>Customers</button>
                        <button className={tab === "emp" ? "is-on" : ""} onClick={() => setTab("emp")}>Employees{employees.length ? ` (${employees.length})` : ""}</button>
                    </div>
                    <input autoFocus inputMode="none" data-osk="text" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)}
                        placeholder={tab === "emp" ? "Search employee…" : "Search customer…"} aria-label="Search" />
                    <ul>
                        {tab === "cust" && <li><button className={!value ? "is-on" : ""} onClick={() => { onChange(""); setOpen(false); }}>Walk-in customer</button></li>}
                        {list.map((c, i) => {
                            const head = tab === "emp" && c.branch !== list[i - 1]?.branch;
                            const ini = c.name.split(/[\s,]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("");
                            return [
                                head ? <li key={`h${c.key}`} className="pos-pop-group">{c.branch || "Other"}</li> : null,
                                <li key={c.key}>
                                    <button className={`pos-pop-row ${c.key === String(value) ? "is-on" : ""}`} onClick={() => { onChange(c.key); setOpen(false); setQ(""); }}>
                                        {tab === "emp" && <span className="pos-pop-av">{ini}</span>}
                                        <span className="pos-pop-name">{c.name}</span>
                                        {tab === "cust" && c.tin ? <small>{c.tin}</small> : null}
                                    </button>
                                </li>,
                            ];
                        })}
                        {!list.length && <li className="pos-muted" style={{ padding: 10 }}>{tab === "emp" ? "No employee found (HR → Employees of this client)." : "No customer found."}</li>}
                    </ul>
                    {tab === "cust" && (
                        <button type="button" className="pos-newcust-btn" onClick={() => { setNc({ name: q.trim(), tin: "", address: "", busy: false, err: "" }); setOpen(false); }}>
                            <Ico n="plus" s={14} /> Add new customer{q.trim() ? ` "${q.trim()}"` : ""}
                        </button>
                    )}
                </div>
            )}
            {nc && (
                <Dialog title="New customer" onClose={() => !nc.busy && setNc(null)}
                    footer={<>
                        <button type="button" className="pos-btn" onClick={() => setNc(null)} disabled={nc.busy}>Cancel</button>
                        <button type="button" className="pos-btn pos-btn-primary" onClick={saveNew} disabled={nc.busy}>{nc.busy ? "Saving…" : "Save & pick"}</button>
                    </>}>
                    <div className="pos-newcust">
                        <label className="pos-field"><span>Customer name <b className="pos-req">*</b></span>
                            <input className="pos-input" autoFocus inputMode="none" data-osk="text" autoComplete="off" value={nc.name}
                                onChange={(e) => setNc((x) => ({ ...x, name: e.target.value, err: "" }))} onKeyDown={(e) => e.key === "Enter" && saveNew()} />
                        </label>
                        <label className="pos-field"><span>TIN <small className="pos-muted">(optional)</small></span>
                            <input className="pos-input" inputMode="none" data-osk="num" autoComplete="off" value={nc.tin} placeholder="000-000-000"
                                onChange={(e) => setNc((x) => ({ ...x, tin: e.target.value.replace(/[^\d-]/g, "").slice(0, 15) }))} />
                        </label>
                        <label className="pos-field"><span>Address <small className="pos-muted">(optional)</small></span>
                            <input className="pos-input" inputMode="none" data-osk="text" autoComplete="off" value={nc.address}
                                onChange={(e) => setNc((x) => ({ ...x, address: e.target.value }))} />
                        </label>
                        {nc.err && <div className="pos-err">{nc.err}</div>}
                    </div>
                </Dialog>
            )}
        </div>
    );
}

/* =========================================================
   Open shift
   ========================================================= */
function OpenShift({ cashier, onOpened }) {
    const [cash, setCash] = useState("");
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const open = async () => {
        setBusy(true);
        setErr("");
        try {
            const r = await apiFetch("/pos/shift/open", { method: "POST", body: JSON.stringify({ opening_cash: Number(String(cash).replace(/,/g, "")) || 0 }) });
            onOpened(r.shift);
        } catch (e) { setErr(e.message || "Couldn't open the shift."); } finally { setBusy(false); }
    };
    return (
        <div className="pos-center">
            <div className="pos-card pos-gate">
                <span className="pos-gate-ico"><Ico n="clock" s={26} /></span>
                <h2>Start your shift</h2>
                <p className="pos-muted">Hi {cashier}. Count the cash in the drawer before your first sale.</p>
                <label className="pos-field">
                    <span>Opening cash</span>
                    <div className="pos-money pos-money-xl"><em>₱</em><input inputMode="none" value={cash} placeholder="0.00" autoComplete="off"
                        onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={(e) => e.key === "Enter" && open()} /></div>
                </label>
                <div className="pos-quick">
                    {[500, 1000, 2000, 3000, 5000].map((v) => <button key={v} type="button" onClick={() => setCash(String(v))}>{n2(v)}</button>)}
                </div>
                <NumPad onKey={(k) => setCash((v) => numKey(v, k))} />
                {err && <div className="pos-err">{err}</div>}
                <button className="pos-btn pos-btn-primary pos-btn-lg" onClick={open} disabled={busy}>{busy ? "Opening…" : "Open shift"}</button>
            </div>
        </div>
    );
}

/* =========================================================
   Payment
   ========================================================= */
function PayDialog({ total, shift, customerId, employee, empType, lines, methods, discTypeId, onClose, onPaid }) {
    const [pays, setPays] = useState([]);                 // [{ method, amount, reference }]
    const [method, setMethod] = useState("cash");
    const [entry, setEntry] = useState(String(total.toFixed(2)));
    const fresh = useRef(true);                           // first key replaces the pre-filled amount
    const [ref, setRef] = useState("");
    const [target, setTarget] = useState("amt");         // keypad types into: amt | ref
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const paid = r2(pays.reduce((a, p) => a + p.amount, 0));
    const due = r2(Math.max(0, total - paid));
    const change = r2(Math.max(0, paid - total));
    const typed = Number(String(entry).replace(/,/g, "")) || 0;

    useEffect(() => { setEntry(due ? due.toFixed(2) : ""); setRef(""); setTarget("amt"); fresh.current = true; }, [due, method]);

    const addPay = (amt = typed) => {
        setErr("");
        if (amt <= 0) return;
        if (method !== "cash" && amt - due > 0.001) return setErr(`${methodOf(method).label} can't be more than the amount due (${n2(due)}).`);
        if (method !== "cash" && !ref.trim()) return setErr(`Type the ${methodOf(method).label} reference no.`);
        setPays((p) => [...p, { method, amount: r2(amt), reference: ref.trim() }]);
    };
    const key = (k) => {
        if (target === "ref") {
            setRef((r) => (k === "C" ? "" : k === "⌫" ? r.slice(0, -1) : k === "." ? r : (r + k).slice(0, 60)));
            return;
        }
        const first = fresh.current;
        fresh.current = false;
        setEntry((prev) => {
            const e = first && k !== "⌫" ? "" : prev;
            if (k === "C") return "";
            if (k === "⌫") return e.slice(0, -1);
            if (k === "." && e.includes(".")) return e;
            if (/\.\d\d$/.test(e)) return e;
            return (e === "0" && k !== "." ? "" : e) + k;
        });
    };
    const quick = [...new Set([due, ...[20, 50, 100, 200, 500, 1000].map((b) => Math.ceil(due / b) * b)].filter((v) => v >= due && v > 0))].slice(0, 5);

    const finish = async () => {
        setBusy(true);
        setErr("");
        try {
            const r = await apiFetch("/pos/checkout", {
                method: "POST",
                body: JSON.stringify({
                    shift_id: shift.id,
                    customer_id: customerId ? Number(customerId) : null,
                    discount_type_id: discTypeId || null,
                    ...(employee ? { employee_id: employee.id, employee_type: empType } : {}),
                    lines: lines.map((l) => ({
                        item_id: l.item.id, qty: l.qty, price: l.price, discount: r2((Number(l.discount_eff ?? l.discount) || 0) + (l.extra || 0)),
                        unit_type_id: l.unit?.unit_type_id || null, variant_id: l.variant?.id || null,
                        ...(l.serials ? { serial_ids: l.serials.map((x) => x.id) } : {}),
                    })),
                    payments: employee ? [] : pays,
                }),
            });
            onPaid(r.sale);
        } catch (e) { setErr(e.message || "Couldn't save the sale."); } finally { setBusy(false); }
    };

    const ready = paid + 0.001 >= total;
    if (employee) {
        const t = EMP_TYPES.find((x) => x.key === empType) || EMP_TYPES[0];
        return (
            <Dialog title={t.long} onClose={busy ? undefined : onClose}>
                <div className="pos-emp-pay" style={{ "--m": t.color }}>
                    <span className="pos-emp-av"><Ico n="user" s={26} /></span>
                    <small>{t.key === "charge" ? "Charge to" : "Allowance for"}</small>
                    <b>{employee.name}</b>
                    <strong>{peso(total)}</strong>
                    <p className="pos-muted">{t.hint}. No cash is collected.</p>
                </div>
                {err && <div className="pos-err" style={{ marginTop: 12 }}>{err}</div>}
                <button className="pos-charge" style={{ marginTop: 14, background: `linear-gradient(135deg, ${t.color}, ${t.color}cc)` }} disabled={busy} onClick={finish}>
                    <span>{busy ? "Saving…" : `Confirm ${t.label.toLowerCase()}`}</span><b>{peso(total)}</b>
                </button>
            </Dialog>
        );
    }
    return (
        <Dialog title="Payment" wide onClose={busy ? undefined : onClose}>
            <div className="pos-pay">
                <div className="pos-pay-left">
                    <div className="pos-due">
                        <small>{ready ? (change ? "Change" : "Fully paid") : paid ? "Remaining" : "Amount due"}</small>
                        <b className={ready ? "is-ok" : ""}>{peso(ready ? change : due)}</b>
                        <span>Total {peso(total)}</span>
                    </div>
                    <div className="pos-methods">
                        {methods.map((m) => (
                            <button key={m.key} className={method === m.key ? "is-on" : ""} style={{ "--m": m.color }} onClick={() => setMethod(m.key)} disabled={ready}>
                                <i>{m.label[0]}</i>{m.label}
                            </button>
                        ))}
                    </div>
                    {!ready && (
                        <>
                            <div className={`pos-money pos-money-xl ${target === "amt" ? "is-target" : ""}`} onClick={() => setTarget("amt")}><em>₱</em>
                                <input value={entry} inputMode="none" autoComplete="off" onChange={(e) => { fresh.current = false; setEntry(e.target.value.replace(/[^\d.]/g, "")); }}
                                    onFocus={() => setTarget("amt")} onKeyDown={(e) => e.key === "Enter" && addPay()} aria-label="Amount" />
                            </div>
                            {method !== "cash" && (
                                <div className={`pos-money ${target === "ref" ? "is-target" : ""}`} onClick={() => setTarget("ref")}><em>Ref</em>
                                    <input value={ref} inputMode="none" autoComplete="off" onChange={(e) => setRef(e.target.value)} onFocus={() => setTarget("ref")}
                                        placeholder={`${methodOf(method).label} reference no. (tap, then use the keypad)`} style={{ fontSize: 16 }}
                                        onKeyDown={(e) => e.key === "Enter" && addPay()} aria-label="Reference no." />
                                </div>
                            )}
                            {method === "cash" && (
                                <div className="pos-quick">
                                    {quick.map((v) => <button key={v} onClick={() => addPay(v)}>{v === due ? "Exact" : n2(v)}</button>)}
                                </div>
                            )}
                            <button className="pos-btn pos-btn-primary pos-btn-lg" onClick={() => addPay()} disabled={typed <= 0}>
                                Add {methodOf(method).label} {typed > 0 ? n2(typed) : ""}
                            </button>
                        </>
                    )}
                    {pays.length > 0 && (
                        <ul className="pos-paylist">
                            {pays.map((p, i) => (
                                <li key={i} style={{ "--m": methodOf(p.method).color }}>
                                    <i>{methodOf(p.method).label[0]}</i>
                                    <span>{methodOf(p.method).label}{p.reference ? <small>Ref {p.reference}</small> : null}</span>
                                    <b>{n2(p.amount)}</b>
                                    <button className="pos-icon" onClick={() => setPays((x) => x.filter((_, j) => j !== i))} aria-label="Remove payment" disabled={busy}><Ico n="x" s={14} /></button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                <div className="pos-pay-right">
                    {!ready ? (
                        <div className="pos-keypad">
                            {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫"].map((k) => <button key={k} onClick={() => key(k)}>{k}</button>)}
                            <button className="is-wide" onClick={() => key("C")}>Clear</button>
                        </div>
                    ) : (
                        <div className="pos-ready">
                            <span className="pos-done-ico">✓</span>
                            <p>{change ? <>Give change <b>{peso(change)}</b></> : "Amount fully covered"}</p>
                        </div>
                    )}
                    {err && <div className="pos-err">{err}</div>}
                    <button className="pos-charge" disabled={!ready || busy} onClick={finish}>
                        <span>{busy ? "Saving…" : "Complete sale"}</span><b>{peso(total)}</b>
                    </button>
                </div>
            </div>
        </Dialog>
    );
}

/* =========================================================
   Discounts
   ========================================================= */
/* =========================================================
   Discount Type (Setup → Discount List) – same as Task → Sales
   ========================================================= */
function DiscountTypeDialog({ list, value, preview, onClose, onPick }) {
    const tone = (name) => (/senior/i.test(name) ? "is-senior" : /pwd|disab/i.test(name) ? "is-pwd" : /member/i.test(name) ? "is-member" : "");
    // Senior / PWD (by law) first, then the store's own discounts
    const legal = (d) => /senior|pwd|disab/i.test(d.description || "");
    const groups = [["Senior Citizen / PWD", list.filter(legal)], ["Store discounts", list.filter((d) => !legal(d))]].filter(([, g]) => g.length);
    const row = (d) => {
        const rate = (Number(d.value) || 0) / 100;
        const on = String(value?.id) === String(d.id);
        return (
            <button key={d.id} type="button" className={`pos-dt-card ${tone(d.description)}${on ? " is-on" : ""}`} onClick={() => onPick(d)}>
                <span className="pos-dt-pct">{Number(d.value)}%</span>
                <span className="pos-dt-txt"><b>{d.description}</b><small>−{peso(preview(rate))}</small></span>
                <span className={`pos-dt-radio${on ? " is-on" : ""}`} aria-hidden="true" />
            </button>
        );
    };
    return (
        <Dialog title="Discount" onClose={onClose}
            footer={<>
                {value && <button className="pos-btn pos-btn-danger" onClick={() => onPick(null)}>Remove discount</button>}
                <button className="pos-btn" onClick={onClose}>Close</button>
            </>}>
            {groups.map(([title, g]) => (
                <section key={title} className="pos-dt-group">
                    <p className="pos-h">{title}</p>
                    <div className="pos-dt">{g.map(row)}</div>
                </section>
            ))}
            {!list.length && <p className="pos-muted">No discounts yet – add them in Setup → Discount List.</p>}
        </Dialog>
    );
}

function DiscountDialog({ value, max, onClose, onSave }) {
    const [type, setType] = useState(value?.type || "pct");
    const [v, setV] = useState(value ? String(value.value) : "");
    const num = Number(v) || 0;
    const amt = type === "pct" ? Math.min(max, max * num / 100) : Math.min(max, num);
    return (
        <Dialog title="Order discount" onClose={onClose}
            footer={<>
                {value && <button className="pos-btn" onClick={() => onSave(null)}>Remove</button>}
                <button className="pos-btn pos-btn-primary" onClick={() => onSave(num > 0 ? { type, value: num } : null)}>Apply</button>
            </>}>
            <div className="pos-seg">
                <button className={type === "pct" ? "is-on" : ""} onClick={() => setType("pct")}>Percent %</button>
                <button className={type === "amt" ? "is-on" : ""} onClick={() => setType("amt")}>Amount ₱</button>
            </div>
            <div className="pos-quick" style={{ margin: "12px 0" }}>
                {(type === "pct" ? [5, 10, 20] : [10, 20, 50, 100]).map((x) => <button key={x} onClick={() => setV(String(x))}>{type === "pct" ? `${x}%` : n2(x)}</button>)}
            </div>
            <div className="pos-money"><em>{type === "pct" ? "%" : "₱"}</em>
                <input autoFocus inputMode="none" data-osk="num" autoComplete="off" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={(e) => e.key === "Enter" && onSave(num > 0 ? { type, value: num } : null)} />
            </div>
            <p className="pos-muted" style={{ marginTop: 10 }}>Discount: <b>{peso(amt)}</b> · 20% for Senior / PWD if applicable.</p>
        </Dialog>
    );
}

/* =========================================================
   Amount (₱) or quantity for an item – Sold by (Setup → Products)
   ========================================================= */
function QtyDialog({ item, price, unitName, current, edit, left, onClose, onSave }) {
    // Sold by (Setup → Products): Fixed amount only → ₱ only · both → ₱ / quantity
    const amountOnly = item.sold_by_amount && item.sold_by_qty === false;
    const unit = String(unitName || "").trim() || "qty";
    const [mode, setMode] = useState(item.sold_by_amount === false ? "qty" : "amt");   // amt · qty
    const [v, setV] = useState(edit && current ? String(r2(current * price)) : "");
    const num = Number(v) || 0;
    const p = Number(price) || 0;
    const qty = mode === "amt" ? (p ? Math.round((num / p) * 10000) / 10000 : 0) : Math.round(num * 10000) / 10000;
    const amt = mode === "amt" ? num : r2(num * p);
    const switchTo = (m) => {
        if (m === mode) return;
        setV(num ? (m === "amt" ? String(r2(qty * p)) : String(qty)) : "");
        setMode(m);
    };
    const save = () => { if (qty > 0) onSave(qty); };
    useEffect(() => {
        const k = (e) => {
            if (/^[0-9.]$/.test(e.key)) setV((x) => numKey(x, e.key, mode === "amt" ? 2 : 3));
            else if (e.key === "Backspace") setV((x) => x.slice(0, -1));
            else if (e.key === "Enter") save();
        };
        window.addEventListener("keydown", k);
        return () => window.removeEventListener("keydown", k);
    });
    const presets = mode === "amt" ? [100, 200, 300, 500, 1000] : [1, 2, 5, 10, 20];
    return (
        <Dialog title={item.name} onClose={onClose}
            footer={<>
                <button className="pos-btn" onClick={onClose}>Cancel</button>
                <button className="pos-btn pos-btn-primary" onClick={save} disabled={qty <= 0}>{edit ? "Update" : "Add to sale"}</button>
            </>}>
            <div className="pos-qd">
                <div className="pos-qd-price"><span>{peso(p)}</span> per {unit}</div>
                {!amountOnly && (
                    <div className="pos-seg">
                        <button className={mode === "amt" ? "is-on" : ""} onClick={() => switchTo("amt")}>Amount ₱</button>
                        <button className={mode === "qty" ? "is-on" : ""} onClick={() => switchTo("qty")}>Quantity ({unit})</button>
                    </div>
                )}
                <div className="pos-money pos-money-xl is-target">
                    <em>{mode === "amt" ? "₱" : unit}</em>
                    <span className="pos-qd-val">{v || <i>0{mode === "amt" ? ".00" : ""}</i>}</span>
                </div>
                <div className="pos-qd-conv">
                    {mode === "amt"
                        ? <>= <b>{qtyText(Math.round(qty * 1000) / 1000)}</b> {unit}</>
                        : <>= <b>{peso(amt)}</b></>}
                    {item.track !== false && left != null && <span> · {left > 0 ? `${qtyText(left)} left` : "none left"}</span>}
                </div>
                <div className="pos-quick">
                    {presets.map((x) => <button key={x} type="button" onClick={() => setV(String(x))}>{mode === "amt" ? `₱${x.toLocaleString()}` : `${x} ${unit}`}</button>)}
                </div>
                <NumPad onKey={(k) => setV((x) => numKey(x, k, mode === "amt" ? 2 : 3))} />
            </div>
        </Dialog>
    );
}

/* =========================================================
   Pick variant (Master Stock Item) and/or unit (Unit List: PCS / BOX …)
   ========================================================= */
function PickDialog({ item, byAmount, onClose, onPick }) {
    const wantVar = item.kind === "master" && item.variants > 0;
    const units = item.units || [];
    const [opts, setOpts] = useState(wantVar ? null : { variants: [] });
    const [err, setErr] = useState("");
    const [variant, setVariant] = useState(null);
    const [unit, setUnit] = useState(units[0] || null);
    const [qty, setQty] = useState("1");
    const fresh = useRef(true);                                   // the first key replaces the 1
    useEffect(() => {
        if (!wantVar) return;
        apiFetch(`/pos/items/${item.id}/options`).then(setOpts).catch((e) => setErr(e.message || "Couldn't load the variants."));
    }, [item.id, wantVar]);
    const price = variant?.price ?? (unit?.price || undefined) ?? item.price;
    const q = Math.round((Number(qty) || 0) * 10000) / 10000;
    const ok = (!wantVar || variant) && (units.length < 2 || unit) && (byAmount || q > 0);
    return (
        <Dialog title={item.name} onClose={onClose}
            footer={<>
                <button className="pos-btn" onClick={onClose}>Cancel</button>
                <button className="pos-btn pos-btn-primary" disabled={!ok} onClick={() => onPick({ variant, unit, price, qty: q })}>
                    {byAmount ? `Next · ${peso(price)}` : `Add to sale · ${peso(price * q)}`}
                </button>
            </>}>
            {err && <div className="pos-err">{err}</div>}
            {wantVar && (
                <>
                    <p className="pos-h">Variant</p>
                    {!opts ? <div className="pos-spinner" /> : (
                        <div className="pos-opts">
                            {opts.variants.map((v) => (
                                <button key={v.id} type="button" className={variant?.id === v.id ? "is-on" : ""} onClick={() => setVariant(v)}>
                                    <b>{v.label || v.sku || "—"}</b>
                                    <small>{peso(v.price ?? (unit?.price || undefined) ?? item.price)}</small>
                                </button>
                            ))}
                            {!opts.variants.length && <p className="pos-muted">No active variants.</p>}
                        </div>
                    )}
                </>
            )}
            {units.length > 1 && (
                <>
                    <p className="pos-h">Unit</p>
                    <div className="pos-opts">
                        {units.map((u) => (
                            <button key={u.unit_type_id} type="button" className={unit?.unit_type_id === u.unit_type_id ? "is-on" : ""} onClick={() => setUnit(u)}>
                                <b>{u.name}</b>
                                <small>{peso(u.price || item.price)}{u.value !== 1 ? ` · ${qtyText(u.value)} pcs` : ""}</small>
                            </button>
                        ))}
                    </div>
                </>
            )}
            {!byAmount && (
                <>
                    <p className="pos-h">Quantity</p>
                    <div className="pos-pick-qty">
                        <button type="button" onClick={() => { fresh.current = false; setQty(String(Math.max(1, Math.round((q - 1) * 10000) / 10000))); }} aria-label="Less"><Ico n="minus" s={18} /></button>
                        <div className="pos-money is-target"><em>{unit?.name || item.unit || "qty"}</em><span className="pos-qd-val">{qty || <i>0</i>}</span></div>
                        <button type="button" onClick={() => { fresh.current = false; setQty(String(Math.round((q + 1) * 10000) / 10000)); }} aria-label="More"><Ico n="plus" s={18} /></button>
                    </div>
                    <NumPad onKey={(k) => { const f = fresh.current; fresh.current = false; setQty((x) => numKey(f && k !== "⌫" && k !== "clear" ? "" : x, k, 3)); }} />
                </>
            )}
        </Dialog>
    );
}

/* =========================================================
   Serialized Stock Item: pick the serial number(s) in stock
   ========================================================= */
function SerialDialog({ item, taken, onClose, onPick }) {
    const [list, setList] = useState(null);
    const [err, setErr] = useState("");
    const [q, setQ] = useState("");
    const [sel, setSel] = useState([]);
    useEffect(() => {
        apiFetch(`/pos/items/${item.id}/options`).then((r) => setList((r.serials || []).filter((x) => !taken.includes(x.id))))
            .catch((e) => setErr(e.message || "Couldn't load the serial numbers."));
    }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps
    const shown = (list || []).filter((x) => !q.trim() || x.serial_no.toLowerCase().includes(q.trim().toLowerCase()));
    const toggle = (x) => setSel((s) => (s.some((y) => y.id === x.id) ? s.filter((y) => y.id !== x.id) : [...s, x]));
    return (
        <Dialog title={`${item.name} · serial no.`} onClose={onClose}
            footer={<>
                <span className="pos-foot-note">{sel.length} picked · {peso(sel.length * item.price)}</span>
                <button className="pos-btn" onClick={onClose}>Cancel</button>
                <button className="pos-btn pos-btn-primary" disabled={!sel.length} onClick={() => onPick(sel)}>Add to sale</button>
            </>}>
            {err && <div className="pos-err">{err}</div>}
            <input className="pos-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or scan the serial number…" autoFocus
                onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    const hit = (list || []).find((x) => x.serial_no.toLowerCase() === q.trim().toLowerCase());
                    if (hit) { if (!sel.some((y) => y.id === hit.id)) toggle(hit); setQ(""); }
                }} />
            {!list ? <div className="pos-spinner" style={{ marginTop: 14 }} /> : (
                <div className="pos-sn-list">
                    {shown.map((x) => {
                        const on = sel.some((y) => y.id === x.id);
                        return (
                            <button key={x.id} type="button" className={on ? "is-on" : ""} onClick={() => toggle(x)}>
                                <span className="pos-sn-box">{on ? "✓" : ""}</span>{x.serial_no}
                            </button>
                        );
                    })}
                    {!shown.length && <p className="pos-muted">{list.length ? "No match." : "No serial numbers in stock."}</p>}
                </div>
            )}
        </Dialog>
    );
}

function LineDialog({ line, discType, onClose, onSave, onRemove }) {
    const [price, setPrice] = useState(String(line.price));
    const [own, setDisc] = useState(line.discount ? String(line.discount) : "");
    const gross = (Number(price) || 0) * line.qty;
    // Discount Type on the sale → this line's discount follows it (same as Sales)
    const disc = discType ? String(r2((line.item.vat_type === "vatable" ? gross / 1.12 : gross) * ((Number(discType.value) || 0) / 100))) : own;
    return (
        <Dialog title={lineName(line)} onClose={onClose}
            footer={<>
                <button className="pos-btn pos-btn-danger" onClick={onRemove}><Ico n="trash" s={15} />Remove</button>
                <button className="pos-btn pos-btn-primary" onClick={() => onSave({ price: Number(price) || 0, discount: discType ? line.discount : Math.min(gross, Number(disc) || 0) })}>Save</button>
            </>}>
            <div className="pos-two">
                <label className="pos-field"><span>Price</span>
                    <div className="pos-money"><em>₱</em><input inputMode="none" data-osk="num" autoComplete="off" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} /></div>
                </label>
                <label className="pos-field"><span>{discType ? `Discount (${discType.description} ${Number(discType.value)}%)` : "Discount (₱, this line)"}</span>
                    <div className="pos-money"><em>₱</em><input autoFocus={!discType} readOnly={!!discType} inputMode="none" data-osk="num" autoComplete="off" value={disc} placeholder="0.00" onChange={(e) => setDisc(e.target.value.replace(/[^\d.]/g, ""))} /></div>
                </label>
            </div>
            <p className="pos-muted" style={{ marginTop: 10 }}>{qtyText(line.qty)} × {n2(Number(price) || 0)} = {n2(gross)} · Line total <b>{peso(gross - Math.min(gross, Number(disc) || 0))}</b></p>
        </Dialog>
    );
}

/* =========================================================
   Sales list (reprint / void)
   ========================================================= */
function SalesDialog({ shift, settings, onClose, onPrint, notify, onVoided }) {
    const [rows, setRows] = useState(null);
    const [sel, setSel] = useState(null);
    const [voiding, setVoiding] = useState(false);
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => {
        try {
            const r = await apiFetch(`/pos/sales?${new URLSearchParams(shift ? { shift_id: shift.id } : {})}`);
            setRows(r);
            setSel((s) => (s ? r.find((x) => x.id === s.id) || null : r[0] || null));
        } catch (e) { notify(e.message || "Couldn't load the sales.", "error"); setRows([]); }
    }, [shift, notify]);
    useEffect(() => { load(); }, [load]);

    const doVoid = async () => {
        setBusy(true);
        try {
            const r = await apiFetch(`/pos/sales/${sel.id}/void`, { method: "POST", body: JSON.stringify({ reason }) });
            notify(r.message || "Voided.");
            setVoiding(false);
            setReason("");
            await load();
            onVoided();
        } catch (e) { notify(e.message || "Couldn't void.", "error"); } finally { setBusy(false); }
    };
    const paid = (rows || []).filter((r) => r.status === "PAID");

    return (
        <Dialog title={shift ? `Sales · ${shift.shift_no}` : "Today's sales"} wide onClose={onClose}
            footer={sel ? (
                sel.status === "VOID" ? (
                    <><span className="pos-foot-note is-bad">Voided · {sel.void_reason}</span><button className="pos-btn" onClick={onClose}>Close</button></>
                ) : voiding ? (
                    <>
                        <input className="pos-input pos-foot-input" autoFocus inputMode="none" data-osk="text" autoComplete="off" value={reason}
                            onChange={(e) => setReason(e.target.value)} placeholder={`Reason for voiding ${sel.receipt_no}`} aria-label="Reason for voiding" />
                        <button className="pos-btn" onClick={() => { setVoiding(false); setReason(""); }} disabled={busy}>Cancel</button>
                        <button className="pos-btn pos-btn-danger" onClick={doVoid} disabled={busy || !reason.trim()}>{busy ? "Voiding…" : "Confirm void"}</button>
                    </>
                ) : (
                    <>
                        <button className="pos-btn pos-btn-danger" style={{ marginRight: "auto" }} onClick={() => setVoiding(true)}><Ico n="x" s={15} />Void sale</button>
                        <button className="pos-btn" onClick={onClose}>Close</button>
                        <button className="pos-btn pos-btn-primary" onClick={() => onPrint(sel)}><Ico n="print" s={15} />Reprint receipt</button>
                    </>
                )
            ) : null}>
            <div className="pos-sales">
                <div className="pos-sales-list">
                    <div className="pos-sales-sum"><span>{paid.length} sale{paid.length === 1 ? "" : "s"}</span><b>{peso(paid.reduce((a, r) => a + r.total, 0))}</b></div>
                    {!rows && <p className="pos-muted" style={{ padding: 12 }}>Loading…</p>}
                    {rows?.length === 0 && <p className="pos-muted" style={{ padding: 12 }}>No sales yet.</p>}
                    {rows?.map((r) => (
                        <button key={r.id} className={`pos-sale-row ${sel?.id === r.id ? "is-on" : ""} ${r.status === "VOID" ? "is-void" : ""}`} onClick={() => { setSel(r); setVoiding(false); }}>
                            <span><b>{r.receipt_no}</b><small>{fmtTime(r.date)} · {r.customer}</small></span>
                            <span className="pos-sale-amt">{r.status === "VOID" ? <em>VOID</em> : null}{n2(r.total)}</span>
                        </button>
                    ))}
                </div>
                <div className="pos-sales-view">
                    {sel ? (
                        <>
                            <ReceiptPaper sale={sel} settings={settings} />
                        </>
                    ) : <p className="pos-muted">Pick a sale.</p>}
                </div>
            </div>
        </Dialog>
    );
}

/* =========================================================
   Close shift (Z-report)
   ========================================================= */
function CloseShiftDialog({ shift, onClose, onClosed, onPrint, notify }) {
    const [sum, setSum] = useState(null);
    const [counted, setCounted] = useState("");
    const [notes, setNotes] = useState("");
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(null);
    useEffect(() => {
        apiFetch(`/pos/shift/${shift.id}/summary`).then(setSum).catch((e) => notify(e.message || "Couldn't load the shift.", "error"));
    }, [shift.id, notify]);
    const c = Number(String(counted).replace(/,/g, "")) || 0;
    const diff = sum ? r2(c - sum.expected_cash) : 0;

    const close = async () => {
        setBusy(true);
        try {
            const r = await apiFetch("/pos/shift/close", { method: "POST", body: JSON.stringify({ shift_id: shift.id, counted_cash: c, notes }) });
            setDone(r);
            notify("Shift closed.");
        } catch (e) { notify(e.message || "Couldn't close the shift.", "error"); } finally { setBusy(false); }
    };
    const data = done || sum;

    return (
        <Dialog title={done ? "Shift closed" : "Close shift"} onClose={done ? () => { onClose(); onClosed(); } : onClose}
            footer={done ? <>
                <button className="pos-btn" onClick={() => onPrint(done)}><Ico n="print" s={15} />Print Z-report</button>
                <button className="pos-btn pos-btn-primary" onClick={() => { onClose(); onClosed(); }}>Done</button>
            </> : <>
                <button className="pos-btn" onClick={onClose}>Cancel</button>
                <button className="pos-btn pos-btn-primary" onClick={close} disabled={busy || !sum || counted === ""}>{busy ? "Closing…" : "Close shift"}</button>
            </>}>
            {!data ? <p className="pos-muted">Loading…</p> : (
                <>
                    <div className="pos-zgrid">
                        <div><small>Sales</small><b>{data.sales_count}</b></div>
                        <div><small>Net sales</small><b>{peso(data.net)}</b></div>
                        <div><small>Voids</small><b>{data.void_count}</b></div>
                    </div>
                    <div className="pos-zlist">
                        <div><span>Opening cash</span><b>{n2(data.shift.opening_cash)}</b></div>
                        {ALL_METHODS.map((m) => <div key={m.key}><span><i style={{ background: m.color }} />{m.label}</span><b>{n2(data.by_method[m.key])}</b></div>)}
                        <div><span>Discounts</span><b>{n2(data.discount)}</b></div>
                        <div className="is-strong"><span>Expected cash in drawer</span><b>{n2(data.expected_cash)}</b></div>
                    </div>
                    {!done ? (
                        <>
                            <label className="pos-field" style={{ marginTop: 14 }}>
                                <span>Counted cash</span>
                                <div className="pos-money"><em>₱</em><input autoFocus inputMode="none" data-osk="num" autoComplete="off" value={counted} placeholder="0.00" onChange={(e) => setCounted(e.target.value.replace(/[^\d.,]/g, ""))} /></div>
                            </label>
                            {counted !== "" && <p className={`pos-over ${diff < 0 ? "is-short" : diff > 0 ? "is-over" : "is-even"}`}>{diff === 0 ? "Drawer is balanced" : diff < 0 ? `Short ${peso(-diff)}` : `Over ${peso(diff)}`}</p>}
                            <label className="pos-field"><span>Notes</span><textarea className="pos-input" rows={2} inputMode="none" data-osk="text" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
                        </>
                    ) : (
                        <p className={`pos-over ${done.shift.over_short < 0 ? "is-short" : done.shift.over_short > 0 ? "is-over" : "is-even"}`}>
                            Counted {peso(done.shift.counted_cash)} · {done.shift.over_short === 0 ? "balanced" : done.shift.over_short < 0 ? `short ${peso(-done.shift.over_short)}` : `over ${peso(done.shift.over_short)}`}
                        </p>
                    )}
                </>
            )}
        </Dialog>
    );
}

/* =========================================================
   Settings
   ========================================================= */
function SettingsDialog({ settings, accounts, onClose, onSaved, notify, askQty, setAskQty }) {
    const [f, setF] = useState({
        store_name: settings?.store_name || "", address: settings?.address || "", tin: settings?.tin || "", footer: settings?.footer || "",
        paper: String(settings?.paper || 80), ar_account: settings?.ar_account || "", cash_account: settings?.cash_account || "",
        gcash_account: settings?.gcash_account || "", card_account: settings?.card_account || "", allow_negative: !!settings?.allow_negative,
    });
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
    const save = async () => {
        setBusy(true);
        setErr("");
        try {
            const r = await apiFetch("/pos/settings", { method: "POST", body: JSON.stringify({ ...f, paper: Number(f.paper) }) });
            notify(r.message || "Saved.");
            onSaved(r.settings);
        } catch (e) { setErr(e.message || "Couldn't save."); } finally { setBusy(false); }
    };
    const acct = (k, label, required) => (
        <label key={k} className="pos-field"><span>{label}{required && <b className="pos-req"> *</b>}</span>
            <select className="pos-input" value={f[k]} onChange={(e) => set(k, e.target.value)}>
                <option value="">{required ? "— Choose —" : "— Not used —"}</option>
                {accounts.map((a) => <option key={a.code} value={a.code}>{a.code} - {a.name}</option>)}
            </select>
        </label>
    );
    return (
        <Dialog title="POS settings" wide onClose={onClose}
            footer={<>
                <button className="pos-btn" onClick={onClose}>Cancel</button>
                <button className="pos-btn pos-btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
            </>}>
            {err && <div className="pos-err" style={{ marginBottom: 10 }}>{err}</div>}
            <h4 className="pos-h">Receipt</h4>
            <div className="pos-two">
                <label className="pos-field"><span>Store name</span><input className="pos-input" inputMode="none" data-osk="text" autoComplete="off" value={f.store_name} onChange={(e) => set("store_name", e.target.value)} /></label>
                <label className="pos-field"><span>TIN</span><input className="pos-input" inputMode="none" data-osk="text" autoComplete="off" value={f.tin} onChange={(e) => set("tin", e.target.value)} /></label>
                <label className="pos-field"><span>Address</span><input className="pos-input" inputMode="none" data-osk="text" autoComplete="off" value={f.address} onChange={(e) => set("address", e.target.value)} /></label>
                <label className="pos-field"><span>Paper</span>
                    <div className="pos-seg">
                        {["58", "80"].map((p) => <button key={p} type="button" className={f.paper === p ? "is-on" : ""} onClick={() => set("paper", p)}>{p} mm</button>)}
                    </div>
                </label>
            </div>
            <label className="pos-field"><span>Footer</span><input className="pos-input" inputMode="none" data-osk="text" autoComplete="off" value={f.footer} onChange={(e) => set("footer", e.target.value)} /></label>
            <h4 className="pos-h">Accounts</h4>
            <div className="pos-two">
                {acct("ar_account", "Sales invoice debit (Accounts Receivable)", true)}
                {acct("cash_account", "Cash", true)}
                {acct("gcash_account", "GCash")}
                {acct("card_account", "Card")}
            </div>
            <label className="pos-check">
                <input type="checkbox" checked={f.allow_negative} onChange={(e) => set("allow_negative", e.target.checked)} />
                <span>Allow selling items with no stock</span>
            </label>
            <label className="pos-check">
                <input type="checkbox" checked={!!askQty} onChange={(e) => setAskQty(e.target.checked)} />
                <span>Ask amount (₱) or quantity when an item is tapped <small className="pos-muted">(only items with no "Sold by" in Setup → Products · this device)</small></span>
            </label>
        </Dialog>
    );
}

/* =========================================================
   Receipt (58 / 80 mm) and Z-report
   ========================================================= */
function ReceiptPaper({ sale, settings }) {
    return (
        <div className="pos-paper">
            <div className="pp-c">
                <b className="pp-store">{settings?.store_name || "Store"}</b>
                {settings?.address && <div>{settings.address}</div>}
                {settings?.tin && <div>TIN {settings.tin}</div>}
            </div>
            <div className="pp-hr" />
            <div className="pp-row"><span>Receipt</span><span>{sale.receipt_no}</span></div>
            <div className="pp-row"><span>Date</span><span>{fmtTime(sale.date)}</span></div>
            <div className="pp-row"><span>Cashier</span><span>{sale.cashier}</span></div>
            <div className="pp-row"><span>{sale.employee_id ? "Employee" : "Customer"}</span><span>{sale.customer}</span></div>
            {sale.customer_tin && <div className="pp-row"><span>TIN</span><span>{sale.customer_tin}</span></div>}
            <div className="pp-hr" />
            {sale.lines.map((l, i) => (
                <div key={i} className="pp-line">
                    <div>{l.name}</div>
                    <div className="pp-row"><span>{qtyText(l.qty)} × {n2(l.price)}{l.discount > 0 ? ` (−${n2(l.discount)})` : ""}{l.vat_type !== "vatable" ? ` ${l.vat_type === "exempt" ? "E" : l.vat_type === "zero" ? "Z" : "N"}` : ""}</span><span>{n2(l.amount)}</span></div>
                </div>
            ))}
            <div className="pp-hr" />
            <div className="pp-row"><span>Subtotal</span><span>{n2(sale.sub_total)}</span></div>
            {sale.discount > 0 && <div className="pp-row"><span>Discount</span><span>−{n2(sale.discount)}</span></div>}
            <div className="pp-row pp-total"><span>TOTAL</span><span>{n2(sale.total)}</span></div>
            {sale.payments.map((p, i) => (
                <div key={i} className="pp-row"><span>{p.label || methodOf(p.method).label}{p.reference ? ` #${p.reference}` : ""}</span><span>{n2(p.tendered ?? p.amount)}</span></div>
            ))}
            {sale.change > 0 && <div className="pp-row"><span>Change</span><span>{n2(sale.change)}</span></div>}
            <div className="pp-hr" />
            <div className="pp-row"><span>VATable sales</span><span>{n2(sale.lines.filter((l) => l.vat_type === "vatable").reduce((a, l) => a + l.amount, 0) - sale.vat)}</span></div>
            <div className="pp-row"><span>VAT (12%)</span><span>{n2(sale.vat)}</span></div>
            <div className="pp-row"><span>VAT-exempt</span><span>{n2(sale.lines.filter((l) => l.vat_type === "exempt").reduce((a, l) => a + l.amount, 0))}</span></div>
            <div className="pp-row"><span>Zero-rated</span><span>{n2(sale.lines.filter((l) => l.vat_type === "zero").reduce((a, l) => a + l.amount, 0))}</span></div>
            <div className="pp-hr" />
            {sale.sale_type === "CHARGE" && (
                <div className="pp-sign"><div className="pp-c pp-void">EMPLOYEE CHARGE</div><div className="pp-line-sig" /><div className="pp-c">{sale.customer}</div><div className="pp-c pp-small">Signature over printed name</div></div>
            )}
            {sale.sale_type === "ALLOWANCE" && <div className="pp-c pp-void">EMPLOYEE ALLOWANCE</div>}
            {sale.status === "VOID" && <div className="pp-c pp-void">*** VOID ***</div>}
            <div className="pp-c">{settings?.footer || "Thank you!"}</div>
            <div className="pp-c pp-small">{sale.invoice_no}</div>
        </div>
    );
}

function ZReport({ data, settings }) {
    return (
        <div className="pos-paper">
            <div className="pp-c"><b className="pp-store">{settings?.store_name || "Store"}</b><div>Z-READING</div></div>
            <div className="pp-hr" />
            <div className="pp-row"><span>Shift</span><span>{data.shift.shift_no}</span></div>
            <div className="pp-row"><span>Cashier</span><span>{data.shift.cashier}</span></div>
            <div className="pp-row"><span>Opened</span><span>{fmtTime(data.shift.opened_at)}</span></div>
            <div className="pp-row"><span>Closed</span><span>{fmtTime(data.shift.closed_at)}</span></div>
            <div className="pp-hr" />
            <div className="pp-row"><span>Sales</span><span>{data.sales_count}</span></div>
            <div className="pp-row"><span>Gross</span><span>{n2(data.gross)}</span></div>
            <div className="pp-row"><span>Discounts</span><span>{n2(data.discount)}</span></div>
            <div className="pp-row pp-total"><span>NET</span><span>{n2(data.net)}</span></div>
            <div className="pp-row"><span>VAT</span><span>{n2(data.vat)}</span></div>
            <div className="pp-row"><span>Voids ({data.void_count})</span><span>{n2(data.void_total)}</span></div>
            <div className="pp-hr" />
            {ALL_METHODS.map((m) => <div key={m.key} className="pp-row"><span>{m.label}</span><span>{n2(data.by_method[m.key])}</span></div>)}
            <div className="pp-hr" />
            <div className="pp-row"><span>Opening cash</span><span>{n2(data.shift.opening_cash)}</span></div>
            <div className="pp-row"><span>Expected cash</span><span>{n2(data.expected_cash)}</span></div>
            <div className="pp-row"><span>Counted cash</span><span>{n2(data.shift.counted_cash)}</span></div>
            <div className="pp-row pp-total"><span>Over / Short</span><span>{n2(data.shift.over_short)}</span></div>
        </div>
    );
}