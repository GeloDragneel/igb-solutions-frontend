// Setup → Products: the extra tab of each Item Class
//   Stock Item          → Inventory      (minimum stock, reorder quantity)
//   Master Stock Item   → Variants       (sizes × colors → one row each: SKU / barcode, price, active)
//   Serialized Stock    → Serial Numbers (label, warranty, serial list: in stock / sold / defective / returned)
//   Assembly            → Components     (items it is made of + quantity → build cost)
//   Service             → Service        (rate basis, estimated duration)
//   Non-stock item      → no extra tab
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../context/AuthContext";
import SearchSelect from "../../components/SearchSelect";
import Icon from "../../components/Icons";
import "./ProductClassDetails.css";
import "./QtyReminder.css";

/* ---------- which kind is an Item Class (by its name) ---------- */
export function classKind(name) {
    const n = String(name || "").toLowerCase();
    if (/master/.test(n)) return "master";
    if (/serial/.test(n)) return "serial";
    if (/assembl|kit|bundle/.test(n)) return "assembly";
    if (/non[\s-]*stock|charge|description/.test(n)) return "nonstock";
    if (/service|labor|labour|activity/.test(n)) return "service";
    if (/stock/.test(n)) return "stock";
    return "nonstock";
}
export const KIND_TAB = { stock: "Inventory", master: "Variants", serial: "Serial Numbers", assembly: "Components", service: "Service" };
const STOCKED = ["stock", "master", "serial", "assembly"];

export const emptyExtra = () => ({ variants: [], serials: [], components: [] });

const SERIAL_LABELS = ["Serial No", "IMEI", "Chassis No", "Engine No", "MAC Address"].map((v) => ({ value: v, label: v }));
const SERIAL_STATUS = ["In stock", "Sold", "Defective", "Returned"];
const WARRANTY_UNITS = [{ value: "days", label: "Day(s)" }, { value: "months", label: "Month(s)" }, { value: "years", label: "Year(s)" }];
const RATES = ["Per job", "Per hour", "Per day", "Per session", "Per month"].map((v) => ({ value: v, label: v }));
const DURATION_UNITS = [{ value: "minutes", label: "Minute(s)" }, { value: "hours", label: "Hour(s)" }, { value: "days", label: "Day(s)" }];

let seq = 0;
const k = () => `x${seq++}`;
const clean = (v) => String(v).replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
// Unit Qty / Qty also take a fraction or a mixed number: "1/2" → 0.5 · "1 1/2" → 1.5 (worked out when you leave the cell)
const cleanFrac = (v) => String(v).replace(/[^\d./ ]/g, "").replace(/\s+/g, " ").replace(/^\s+/, "");
const fracToNum = (v) => {
    const t = String(v || "").trim();
    const m = t.match(/^(?:(\d+(?:\.\d+)?)\s+)?(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
    if (m) {
        const den = Number(m[3]);
        if (!den) return t;
        return String(Math.round(((Number(m[1]) || 0) + Number(m[2]) / den) * 10000) / 10000);
    }
    return clean(t);
};

/* quick reminder under the Components grid: fractions → decimals and common unit sizes */
const FRACTIONS = [
    ["1/2", "0.5"], ["1/3", "0.3333"], ["2/3", "0.6667"], ["1/4", "0.25"], ["3/4", "0.75"],
    ["1/5", "0.2"], ["2/5", "0.4"], ["3/5", "0.6"], ["4/5", "0.8"], ["1/6", "0.1667"], ["5/6", "0.8333"],
    ["1/8", "0.125"], ["3/8", "0.375"], ["5/8", "0.625"], ["7/8", "0.875"], ["1/10", "0.1"],
    ["1/12", "0.0833"], ["1/16", "0.0625"], ["1/20", "0.05"], ["1/24", "0.0417"], ["1/25", "0.04"],
    ["1/50", "0.02"], ["1/100", "0.01"], ["1 1/2", "1.5"], ["2 1/2", "2.5"],
];
const UNIT_SIZES = [
    ["1 DOZEN", "12 PCS"], ["1 BOX", "pcs inside (e.g. 12 / 24 / 50)"], ["1 KILO", "1,000 GRAMS"], ["1 GRAM", "1,000 MILLIGRAMS"],
    ["1 METRIC TON", "1,000 KILOS"], ["1 POUND", "0.4536 KILO"], ["1 KILO", "2.2046 POUNDS"], ["1 OUNCE", "28.35 GRAMS"],
    ["1 LITER", "1,000 MILLILITERS"], ["1 GALLON", "3.785 LITERS"], ["1 CUBIC METER", "1,000 LITERS"], ["1 DRUM", "200 LITERS"],
    ["1 SACK 50kls", "50 KILOS"], ["1 SACK 25kls", "25 KILOS"], ["1 HALF SACK 12.5kls", "12.5 KILOS"], ["1 CAVAN (rice)", "50 KILOS"],
    ["1 METER", "100 CENTIMETERS"], ["1 CENTIMETER", "10 MILLIMETERS"], ["1 KILOMETER", "1,000 METERS"], ["1 FOOT", "12 INCHES · 0.3048 METER"],
    ["1 INCH", "2.54 CENTIMETERS"], ["1 CUBIC FEET", "28.32 LITERS"], ["1 REAM", "500 SHEETS"], ["1 PAIR", "2 PCS"],
];

function QtyReminder() {
    const [open, setOpen] = useState(false);
    return (
        <div className={`qr${open ? " is-open" : ""}`}>
            <button type="button" className="qr-head" onClick={() => setOpen(!open)} aria-expanded={open}>
                <span className="qr-ico" aria-hidden="true">💡</span>
                <b>Reminder</b>
                <span className="qr-sub">fractions → decimals · common unit sizes · you can type <code>1/2</code> or <code>1 1/2</code> in Qty</span>
                <span className="qr-caret" aria-hidden="true">{open ? "▴" : "▾"}</span>
            </button>
            {open && (
                <div className="qr-body">
                    <div className="qr-group">
                        <span className="qr-title">Fractions</span>
                        <div className="qr-chips">
                            {FRACTIONS.map(([a, b]) => <span key={a} className="qr-chip"><b>{a}</b> = {b}</span>)}
                        </div>
                    </div>
                    <div className="qr-group">
                        <span className="qr-title">Unit sizes (set in the item's Unit List)</span>
                        <div className="qr-chips">
                            {UNIT_SIZES.map(([a, b], i) => <span key={i} className="qr-chip"><b>{a}</b> = {b}</span>)}
                        </div>
                    </div>
                    <ul className="qr-tips">
                        <li><b>Unit</b> shows its size from the item's Unit List: BOX (24) = 24 base units. Base unit = the ★ unit of that item.</li>
                        <li><b>Qty</b> = how many of that unit go into 1 piece of this Assembly (half a box → 0.5).</li>
                        <li>Using less than a whole unit: pick the unit, Qty is the part (250 grams from a KILO item → Unit KILO (1), Qty 0.25).</li>
                        <li><b>Cost</b> = last unit cost × the unit's size × Qty.</li>
                    </ul>
                </div>
            )}
        </div>
    );
}
const money = (n) => (Number(n) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const vKey = (v) => `${String(v.size || "").trim().toLowerCase()}|${String(v.color || "").trim().toLowerCase()}`;

/** rows from GET /products/{id}/details → editable rows */
export function toExtra(res) {
    return {
        variants: (res?.variants || []).map((v) => ({ key: k(), id: v.id, size: v.size || "", color: v.color || "", sku: v.sku || "", price: v.price ?? "", is_active: !!Number(v.is_active ?? 1) })),
        serials: (res?.serials || []).map((s) => ({ key: k(), id: s.id, serial_no: s.serial_no || "", status: s.status || "In stock", remarks: s.remarks || "" })),
        components: (res?.components || []).map((c) => ({
            key: k(), id: c.id, component_item_id: String(c.component_item_id || ""), quantity: c.quantity ?? "1",
            unit_type_id: c.unit_type_id ? String(c.unit_type_id) : "", unit_qty: c.unit_qty != null ? String(Number(c.unit_qty)) : "1",
            unit_cost: c.unit_cost != null && c.unit_cost !== "" ? String(Number(c.unit_cost)) : "",
        })),
    };
}

/** error text before SAVE ("" = ok) */
export function validateExtra(kind, extra) {
    if (kind === "master") {
        const seen = new Set();
        for (const v of extra.variants) {
            if (!String(v.size).trim() && !String(v.color).trim()) return "Variants: every row needs a size or a color.";
            if (seen.has(vKey(v))) return `Variants: ${[v.size, v.color].filter(Boolean).join(" / ")} is listed twice.`;
            seen.add(vKey(v));
        }
    }
    if (kind === "serial") {
        const seen = new Set();
        for (const s of extra.serials) {
            const n = String(s.serial_no).trim().toUpperCase();
            if (!n) return "Serial Numbers: a row has no serial number.";
            if (seen.has(n)) return `Serial Numbers: ${s.serial_no} is listed twice.`;
            seen.add(n);
        }
    }
    if (kind === "assembly") {
        const seen = new Set();
        for (const c of extra.components) {
            if (!c.component_item_id) return "Components: pick the item on every row.";
            if (!(Number(c.quantity) > 0)) return "Components: quantity must be more than 0.";
            if (!(Number(c.unit_qty || 1) > 0)) return "Components: unit qty must be more than 0.";
            if (seen.has(c.component_item_id)) return "Components: an item is listed twice.";
            seen.add(c.component_item_id);
        }
    }
    return "";
}

/** fields + rows for the save payload (only what belongs to this kind) */
export function extraPayload(kind, extra, f) {
    const num = (v) => (v === "" || v == null ? null : Number(v));
    const out = {
        serial_label: kind === "serial" ? f.serial_label || "Serial No" : null,
        warranty_value: kind === "serial" ? num(f.warranty_value) : null,
        warranty_unit: kind === "serial" && f.warranty_value !== "" ? f.warranty_unit : null,
        service_rate: kind === "service" ? f.service_rate || "Per job" : null,
        service_duration_value: kind === "service" ? num(f.service_duration_value) : null,
        service_duration_unit: kind === "service" && f.service_duration_value !== "" ? f.service_duration_unit : null,
    };
    if (kind === "master") {
        out.variants = extra.variants.map((v, i) => ({
            id: v.id || null, size: String(v.size).trim() || null, color: String(v.color).trim() || null,
            sku: String(v.sku).trim() || null, price: num(v.price), is_active: !!v.is_active, sort_order: i,
        }));
    }
    if (kind === "serial") {
        out.serials = extra.serials.map((s) => ({ id: s.id || null, serial_no: String(s.serial_no).trim(), status: s.status || "In stock", remarks: String(s.remarks).trim() || null }));
    }
    if (kind === "assembly") {
        out.components = extra.components.map((c, i) => ({
            id: c.id || null, component_item_id: Number(c.component_item_id), quantity: Number(c.quantity), sort_order: i,
            unit_type_id: c.unit_type_id ? Number(c.unit_type_id) : null, unit_qty: Number(c.unit_qty) > 0 ? Number(c.unit_qty) : 1,
            unit_cost: c.unit_cost !== "" && c.unit_cost != null ? Number(c.unit_cost) : null,
        }));
    }
    return out;
}

/* ===================================================================== */
export default function ProductClassDetails({ kind, className, f, set, extra, setExtra, products, itemId, loading, unitTypes = [], onAddUnitType, onAddProduct }) {
    if (!KIND_TAB[kind]) return null;
    return (
        <div className="pcd">
            <div className={`pcd-banner is-${kind}`}>
                <b>{className}</b>
                <span>
                    {kind === "stock" && "Quantity on hand and cost are tracked. Set when to restock."}
                    {kind === "master" && "One product with sizes / colors. Each combination gets its own SKU and price."}
                    {kind === "serial" && "Every piece has its own serial number – track which ones are in stock or sold."}
                    {kind === "assembly" && "Made from other products. List what goes into one piece."}
                    {kind === "service" && "Work you sell – no stock is counted."}
                </span>
            </div>

            {STOCKED.includes(kind) && (
                <fieldset className="prod-box">
                    <legend>Inventory</legend>
                    <div className="pcd-grid2">
                        <label className="pcd-field">
                            <span>Minimum Stock</span>
                            <input className="input ta-right" inputMode="decimal" value={f.minimum_stock} onChange={(e) => set("minimum_stock", clean(e.target.value))} />
                            <small>Warn me when stock goes below this.</small>
                        </label>
                        <label className="pcd-field">
                            <span>Reorder Quantity</span>
                            <input className="input ta-right" inputMode="decimal" value={f.reorder_quantity} onChange={(e) => set("reorder_quantity", clean(e.target.value))} />
                            <small>How many to buy when restocking.</small>
                        </label>
                    </div>
                </fieldset>
            )}

            {loading ? (
                <div className="pcd-loading"><span className="sk" style={{ width: "100%", height: 120 }} /></div>
            ) : (
                <>
                    {kind === "master" && <Variants f={f} extra={extra} setExtra={setExtra} />}
                    {kind === "serial" && <Serials f={f} set={set} extra={extra} setExtra={setExtra} />}
                    {kind === "assembly" && <Components extra={extra} setExtra={setExtra} products={products} itemId={itemId} unitTypes={unitTypes}
                        onAddUnitType={onAddUnitType} onAddProduct={onAddProduct} />}
                    {kind === "service" && <Service f={f} set={set} />}
                </>
            )}
        </div>
    );
}

/* ---------- chips input (type + Enter or comma) ---------- */
function Chips({ label, values, onChange, placeholder }) {
    const [text, setText] = useState("");
    const add = (raw) => {
        const list = String(raw).split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
        const next = [...values];
        list.forEach((x) => { if (!next.some((y) => y.toLowerCase() === x.toLowerCase())) next.push(x); });
        onChange(next);
        setText("");
    };
    return (
        <div className="pcd-field">
            <span>{label}</span>
            <div className="pcd-chips">
                {values.map((v) => (
                    <span key={v} className="pcd-chip">{v}<button type="button" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`}>×</button></span>
                ))}
                <input value={text} placeholder={values.length ? "" : placeholder} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === ",") && text.trim()) { e.preventDefault(); add(text); }
                        else if (e.key === "Backspace" && !text && values.length) onChange(values.slice(0, -1));
                    }}
                    onBlur={() => text.trim() && add(text)} onPaste={(e) => { const t = e.clipboardData.getData("text"); if (/[,\n]/.test(t)) { e.preventDefault(); add(t); } }} />
            </div>
        </div>
    );
}

/* ---------- Master Stock Item: sizes × colors ---------- */
function Variants({ f, extra, setExtra }) {
    const rows = extra.variants;
    const distinct = (key) => [...new Set(rows.map((r) => String(r[key] || "").trim()).filter(Boolean))];
    const [sizes, setSizes] = useState(() => distinct("size"));
    const [colors, setColors] = useState(() => distinct("color"));
    const setRows = (fn) => setExtra((x) => ({ ...x, variants: fn(x.variants) }));
    const setRow = (key, field, v) => setRows((l) => l.map((r) => (r.key === key ? { ...r, [field]: v } : r)));

    const sku = (s, c) => [f.item_code || "ITEM", s, c].filter(Boolean).join("-").toUpperCase().replace(/\s+/g, "");
    const combos = (sizes.length ? sizes : [""]).flatMap((s) => (colors.length ? colors : [""]).map((c) => ({ size: s, color: c })))
        .filter((x) => x.size || x.color);
    const missing = combos.filter((c) => !rows.some((r) => vKey(r) === vKey(c)));
    const generate = () => setRows((l) => [...l, ...missing.map((c) => ({ key: k(), id: null, ...c, sku: sku(c.size, c.color), price: "", is_active: true }))]);

    return (
        <fieldset className="prod-box">
            <legend>Variants {rows.length > 0 && <span className="muted">({rows.length})</span>}</legend>
            <div className="pcd-grid2">
                <Chips label="Sizes" values={sizes} onChange={setSizes} placeholder="e.g. S, M, L, XL – press Enter" />
                <Chips label="Colors" values={colors} onChange={setColors} placeholder="e.g. Red, Blue, Black – press Enter" />
            </div>
            <div className="pcd-bar">
                <button type="button" className="btn btn-primary btn-sm" onClick={generate} disabled={!missing.length}>
                    {missing.length ? `Create ${missing.length} variant${missing.length === 1 ? "" : "s"}` : "All combinations added"}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setRows((l) => [...l, { key: k(), id: null, size: "", color: "", sku: "", price: "", is_active: true }])}>+ Add row</button>
                <small className="muted">Price blank = same as the product price.</small>
            </div>

            {!rows.length ? (
                <div className="pcd-empty">Type the sizes and/or colors above, then press <b>Create variants</b>.</div>
            ) : (
                <div className="pcd-table-wrap">
                    <table className="pcd-table">
                        <thead>
                            <tr><th className="pcd-num">#</th><th>Size</th><th>Color</th><th>SKU / Barcode</th><th className="ta-right">Price</th><th className="ta-center">Active</th><th /></tr>
                        </thead>
                        <tbody>
                            {rows.map((r, i) => (
                                <tr key={r.key} className={r.is_active ? "" : "is-off"}>
                                    <td className="pcd-num">{i + 1}</td>
                                    <td><input className="pcd-in" value={r.size} onChange={(e) => setRow(r.key, "size", e.target.value)} placeholder="—" /></td>
                                    <td><input className="pcd-in" value={r.color} onChange={(e) => setRow(r.key, "color", e.target.value)} placeholder="—" /></td>
                                    <td><input className="pcd-in mono" value={r.sku} onChange={(e) => setRow(r.key, "sku", e.target.value)} placeholder={sku(r.size, r.color)} /></td>
                                    <td><input className="pcd-in ta-right" inputMode="decimal" value={r.price} onChange={(e) => setRow(r.key, "price", clean(e.target.value))} placeholder="same" /></td>
                                    <td className="ta-center"><input type="checkbox" checked={r.is_active} onChange={(e) => setRow(r.key, "is_active", e.target.checked)} aria-label="Active" /></td>
                                    <td className="pcd-del"><button type="button" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} aria-label="Remove"><Icon name="x" size={13} /></button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </fieldset>
    );
}

/* ---------- Serialized Stock Item ---------- */
function Serials({ f, set, extra, setExtra }) {
    const rows = extra.serials;
    const [text, setText] = useState("");
    const [q, setQ] = useState("");
    const [err, setErr] = useState("");
    const setRows = (fn) => setExtra((x) => ({ ...x, serials: fn(x.serials) }));
    const setRow = (key, field, v) => setRows((l) => l.map((r) => (r.key === key ? { ...r, [field]: v } : r)));
    const label = f.serial_label || "Serial No";

    const add = () => {
        const have = new Set(rows.map((r) => String(r.serial_no).trim().toUpperCase()));
        const list = text.split(/[\n,;\t]+/).map((x) => x.trim()).filter(Boolean);
        const dup = [];
        const fresh = [];
        list.forEach((x) => { const u = x.toUpperCase(); if (have.has(u)) dup.push(x); else { have.add(u); fresh.push(x); } });
        if (fresh.length) setRows((l) => [...fresh.map((x) => ({ key: k(), id: null, serial_no: x, status: "In stock", remarks: "" })), ...l]);
        setErr(dup.length ? `Already listed: ${dup.slice(0, 5).join(", ")}${dup.length > 5 ? ` +${dup.length - 5} more` : ""}` : "");
        setText("");
    };
    const count = (st) => rows.filter((r) => r.status === st).length;
    const shown = useMemo(() => {
        const s = q.trim().toLowerCase();
        return s ? rows.filter((r) => `${r.serial_no} ${r.status} ${r.remarks}`.toLowerCase().includes(s)) : rows;
    }, [rows, q]);

    return (
        <fieldset className="prod-box">
            <legend>Serial Numbers</legend>
            <div className="pcd-grid3">
                <div className="pcd-field">
                    <span>Track by</span>
                    <SearchSelect value={f.serial_label || "Serial No"} onChange={(v) => set("serial_label", v || "Serial No")} options={SERIAL_LABELS} aria-label="Track by" />
                </div>
                <div className="pcd-field">
                    <span>Warranty</span>
                    <div className="pcd-inline">
                        <input className="input ta-right pcd-w80" inputMode="numeric" placeholder="0" value={f.warranty_value}
                            onChange={(e) => set("warranty_value", e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Warranty length" />
                        <div className="pcd-grow"><SearchSelect value={f.warranty_unit || "months"} onChange={(v) => set("warranty_unit", v || "months")} options={WARRANTY_UNITS} aria-label="Warranty unit" /></div>
                    </div>
                </div>
                <div className="pcd-field">
                    <span>On record</span>
                    <div className="pcd-stats">
                        <span className="is-in">{count("In stock")} in stock</span>
                        <span className="is-sold">{count("Sold")} sold</span>
                        {count("Defective") > 0 && <span className="is-bad">{count("Defective")} defective</span>}
                        {count("Returned") > 0 && <span className="is-ret">{count("Returned")} returned</span>}
                    </div>
                </div>
            </div>

            <div className="pcd-add">
                <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }}
                    placeholder={`Type or paste ${label}s – one per line (or scan them one after another)`} aria-label={`Add ${label}`} />
                <button type="button" className="btn btn-primary" onClick={add} disabled={!text.trim()}>Add</button>
            </div>
            {err && <div className="field-error">{err}</div>}

            {!rows.length ? (
                <div className="pcd-empty">No {label}s yet. Paste a list above and press <b>Add</b>.</div>
            ) : (
                <>
                    {rows.length > 8 && <input className="input pcd-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label} or status…`} />}
                    <div className="pcd-table-wrap is-tall">
                        <table className="pcd-table">
                            <thead>
                                <tr><th className="pcd-num">#</th><th>{label}</th><th style={{ width: 150 }}>Status</th><th>Remarks</th><th /></tr>
                            </thead>
                            <tbody>
                                {shown.map((r, i) => (
                                    <tr key={r.key}>
                                        <td className="pcd-num">{i + 1}</td>
                                        <td><input className="pcd-in mono" value={r.serial_no} onChange={(e) => setRow(r.key, "serial_no", e.target.value)} /></td>
                                        <td>
                                            <select className={`pcd-status is-${String(r.status).replace(/\s+/g, "").toLowerCase()}`} value={r.status} onChange={(e) => setRow(r.key, "status", e.target.value)} aria-label="Status">
                                                {SERIAL_STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
                                            </select>
                                        </td>
                                        <td><input className="pcd-in" value={r.remarks} onChange={(e) => setRow(r.key, "remarks", e.target.value)} placeholder="—" /></td>
                                        <td className="pcd-del"><button type="button" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} aria-label="Remove"><Icon name="x" size={13} /></button></td>
                                    </tr>
                                ))}
                                {!shown.length && <tr><td colSpan={5} className="pcd-empty">No match.</td></tr>}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </fieldset>
    );
}

/* ---------- Assembly: components (Excel-like, same as the Unit List) ---------- */
function Components({ extra, setExtra, products, itemId, unitTypes = [], onAddUnitType, onAddProduct }) {
    const rows = extra.components;
    const setRows = (fn) => setExtra((x) => ({ ...x, components: fn(x.components) }));
    const setRow = (key, field, v) => setRows((l) => l.map((r) => (r.key === key ? { ...r, [field]: v } : r)));

    // each component's own units (Unit List of that product): item id → [{ unit_type_id, value }]
    const [unitsOf, setUnitsOf] = useState({});
    const typeName = useMemo(() => Object.fromEntries((unitTypes || []).map((t) => [String(t.id), t.name])), [unitTypes]);
    const loadUnits = (id) => {
        if (!id || unitsOf[id]) return Promise.resolve(unitsOf[id] || []);
        return apiFetch(`/products/${id}/units`)
            .then((l) => {
                const list = (Array.isArray(l) ? l : []).filter((u) => u.unit_type_id)
                    .map((u) => ({ unit_type_id: String(u.unit_type_id), value: Number(u.description) > 0 ? Number(u.description) : 1 }));
                setUnitsOf((m) => ({ ...m, [id]: list }));
                return list;
            })
            .catch(() => { setUnitsOf((m) => ({ ...m, [id]: [] })); return []; });
    };
    // units of the components already saved
    useEffect(() => {
        [...new Set(rows.map((r) => r.component_item_id).filter(Boolean))].forEach((id) => loadUnits(id));
    }, [rows.map((r) => r.component_item_id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
    const unitOptions = (id, current) => {
        const own = unitsOf[id] || [];
        const list = own.length
            ? own.map((u) => ({ value: u.unit_type_id, label: `${typeName[u.unit_type_id] || `Unit ${u.unit_type_id}`} (${u.value})` }))
            : (unitTypes || []).map((t) => ({ value: String(t.id), label: t.name }));       // no Unit List on that product → any unit
        // a unit just added (or picked before) that is not in the product's Unit List still shows
        if (current && !list.some((o) => o.value === String(current))) list.push({ value: String(current), label: typeName[current] || `Unit ${current}` });
        return [{ value: "", label: "—" }, ...list];
    };
    // picking the item → its default unit (★ first row of its Unit List) and that unit's value
    const pickItem = (r, i, v) => {
        setRow(r.key, "component_item_id", v);
        if (!v) return;
        loadUnits(v).then((list) => {
            const u = list[0];
            setRows((l) => l.map((x) => (x.key === r.key ? { ...x, unit_type_id: u ? u.unit_type_id : "", unit_qty: String(u ? u.value : 1) } : x)));
        });
        focusQty(i);
    };
    // picking the unit → its value from that product's Unit List (still editable)
    const pickUnit = (r, v) => {
        const u = (unitsOf[r.component_item_id] || []).find((x) => x.unit_type_id === v);
        setRows((l) => l.map((x) => (x.key === r.key ? { ...x, unit_type_id: v, unit_qty: String(u ? u.value : x.unit_qty || 1) } : x)));
    };
    const byId = useMemo(() => Object.fromEntries((products || []).map((p) => [String(p.id), p])), [products]);
    const options = useMemo(() => [{ value: "", label: "— Select item —" },
    ...(products || []).filter((p) => String(p.id) !== String(itemId || ""))
        .map((p) => ({ value: String(p.id), label: `${p.item_code} – ${p.description}` }))], [products, itemId]);
    // last unit cost is per base unit → × unit qty (BOX = 12) × qty
    const autoCost = (r) => (Number(byId[r.component_item_id]?.last_unit_cost) || 0) * (Number(r.unit_qty) > 0 ? Number(r.unit_qty) : 1);
    // Unit Cost can be typed; empty = last unit cost × the unit's size
    const unitCost = (r) => (r.unit_cost !== "" && r.unit_cost != null ? Number(r.unit_cost) || 0 : autoCost(r));
    const lineCost = (r) => unitCost(r) * (Number(r.quantity) || 0);
    const total = rows.reduce((s, r) => s + lineCost(r), 0);

    // Enter / ↓ next row (a new one at the end, its Item opens) · ↑ row above
    const newRow = () => ({ key: k(), id: null, component_item_id: "", quantity: "1", unit_type_id: "", unit_qty: "1", unit_cost: "" });
    const openLastItem = () => requestAnimationFrame(() => {
        const list = document.querySelectorAll(".pcd-comp .pu-unit button");
        list[list.length - 1]?.focus();
    });
    const focusQty = (r) => requestAnimationFrame(() => document.querySelector(`.pcd-comp .pu-input[data-r="${r}"]`)?.focus());
    const addRow = () => { setRows((l) => [...l, newRow()]); openLastItem(); };
    const qtyKey = (e, r) => {
        if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            if (r === rows.length - 1) addRow(); else focusQty(r + 1);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (r > 0) focusQty(r - 1);
        }
    };

    return (
        <fieldset className="prod-box">
            <legend>Components {rows.length > 0 && <span className="muted">({rows.length})</span>}</legend>
            <div className="pu-sheet pcd-comp" role="grid" aria-label="Components">
                <table className="pu-table">
                    <colgroup>
                        <col style={{ width: 40 }} />
                        <col />
                        <col style={{ width: "18%" }} />
                        {/* <col style={{ width: "11%" }} />  Unit Qty (hidden) */}
                        <col style={{ width: "12%" }} />
                        <col style={{ width: "14%" }} />
                        <col style={{ width: "14%" }} />
                        <col style={{ width: 34 }} />
                    </colgroup>
                    <thead>
                        <tr>
                            <th className="pu-num">#</th>
                            <th>Item</th>
                            <th>Unit</th>
                            {/* <th className="ta-right" title="Base units in this unit (e.g. 1 BOX = 12 PCS)">Unit Qty</th>  hidden – it comes from the Unit List, shown in the Unit: BOX (12) */}
                            <th className="ta-right">Qty</th>
                            <th className="ta-right">Unit Cost</th>
                            <th className="ta-right">Cost</th>
                            <th />
                        </tr>
                    </thead>
                    <tbody>
                        {!products && (
                            <tr><td colSpan={7}><span className="sk sk-cell" style={{ width: "100%" }} /></td></tr>
                        )}
                        {products && rows.map((r, i) => (
                            <tr key={r.key}>
                                <td className="pu-num">{i + 1}</td>
                                <td className="pu-cell pu-unit">
                                    <SearchSelect value={r.component_item_id} onChange={(v) => pickItem(r, i, v)}
                                        options={options} aria-label={`Item, row ${i + 1}`}
                                        onAddNew={onAddProduct ? async (t) => { const p = await onAddProduct(t); if (p) pickItem(r, i, String(p.id)); } : undefined}
                                        addNewLabel="Add new item" />
                                </td>
                                <td className="pu-cell pu-unit">
                                    <SearchSelect value={r.unit_type_id || ""} onChange={(v) => pickUnit(r, v)} disabled={!r.component_item_id}
                                        options={unitOptions(r.component_item_id, r.unit_type_id)} aria-label={`Unit, row ${i + 1}`}
                                        onAddNew={onAddUnitType ? async (t) => { const ut = await onAddUnitType(t); if (ut) pickUnit(r, String(ut.id)); } : undefined}
                                        addNewLabel="Add new unit" />
                                </td>
                                {/* Unit Qty hidden – filled in from the item's Unit List when the Unit is picked (still saved)
                                <td className="pu-cell">
                                    <input className="pu-input" inputMode="decimal" value={r.unit_qty ?? "1"} placeholder="1" disabled={!r.component_item_id}
                                        onFocus={(e) => e.target.select()} onChange={(e) => setRow(r.key, "unit_qty", cleanFrac(e.target.value))}
                                        onBlur={(e) => setRow(r.key, "unit_qty", fracToNum(e.target.value))}
                                        aria-label={`Unit qty, row ${i + 1}`} />
                                </td>
                                */}
                                <td className="pu-cell">
                                    <input className="pu-input" inputMode="decimal" data-r={i} value={r.quantity} placeholder="1"
                                        onFocus={(e) => e.target.select()} onChange={(e) => setRow(r.key, "quantity", cleanFrac(e.target.value))}
                                        onBlur={(e) => setRow(r.key, "quantity", fracToNum(e.target.value))}
                                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") setRow(r.key, "quantity", fracToNum(e.target.value)); qtyKey(e, i); }}
                                        aria-label={`Qty, row ${i + 1}`} />
                                </td>
                                {/* <td className="pu-cell pcd-ro">{r.component_item_id ? money(unitCost(r)) : ""}</td> */}
                                <td className="pu-cell">
                                    <input className="pu-input" inputMode="decimal" value={r.unit_cost ?? ""} disabled={!r.component_item_id}
                                        placeholder={r.component_item_id ? money(autoCost(r)) : ""}
                                        title="Type the cost of 1 unit · leave empty to use the last unit cost"
                                        onFocus={(e) => e.target.select()}
                                        onChange={(e) => setRow(r.key, "unit_cost", e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))}
                                        aria-label={`Unit cost, row ${i + 1}`} />
                                </td>
                                <td className="pu-cell pcd-ro strong">{r.component_item_id ? money(lineCost(r)) : ""}</td>
                                <td className="pu-cell pu-del">
                                    <button type="button" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} aria-label={`Remove row ${i + 1}`} title="Remove row">
                                        <Icon name="x" size={14} />
                                    </button>
                                </td>
                            </tr>
                        ))}
                        {products && (
                            <tr className="pu-new">
                                <td className="pu-num">+</td>
                                <td colSpan={6}>
                                    <button type="button" className="pu-add" onClick={addRow}>
                                        {rows.length ? "Add component" : "No components yet – click to add the first item"}
                                    </button>
                                </td>
                            </tr>
                        )}
                    </tbody>
                    {rows.length > 0 && (
                        <tfoot>
                            <tr className="pcd-total">
                                <td colSpan={5} className="ta-right">Cost to build 1 piece</td>
                                <td className="ta-right">{money(total)}</td>
                                <td />
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
            <p className="field-hint" style={{ marginTop: 8 }}>
                Unit = the item's own units (its Unit List), with its size: BOX (12) = 12 base units · Qty = how many of that unit go into 1 piece · Unit Cost = type it, or leave it empty for last unit cost × the unit's size. <kbd>Enter</kbd> / <kbd>↓</kbd> next row (adds one at the end) · <kbd>↑</kbd> row above.
            </p>
            <QtyReminder />
        </fieldset>
    );
}

/* ---------- Service ---------- */
function Service({ f, set }) {
    return (
        <fieldset className="prod-box">
            <legend>Service</legend>
            <div className="pcd-grid2">
                <div className="pcd-field">
                    <span>Price is</span>
                    <SearchSelect value={f.service_rate || "Per job"} onChange={(v) => set("service_rate", v || "Per job")} options={RATES} aria-label="Rate basis" />
                    <small>How the price in the Unit List is charged.</small>
                </div>
                <div className="pcd-field">
                    <span>Estimated time</span>
                    <div className="pcd-inline">
                        <input className="input ta-right pcd-w80" inputMode="decimal" placeholder="0" value={f.service_duration_value}
                            onChange={(e) => set("service_duration_value", clean(e.target.value).slice(0, 7))} aria-label="Estimated time" />
                        <div className="pcd-grow"><SearchSelect value={f.service_duration_unit || "hours"} onChange={(v) => set("service_duration_unit", v || "hours")} options={DURATION_UNITS} aria-label="Time unit" /></div>
                    </div>
                    <small>Optional – how long one job usually takes.</small>
                </div>
            </div>
        </fieldset>
    );
}