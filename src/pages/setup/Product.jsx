import { useCallback, useEffect, useMemo, useState } from "react";
import SearchCard from "../../components/SearchCard";
import DataTable from "../../components/DataTable";
import TableSkeleton from "../../components/TableSkeleton";
import Modal, { Field } from "../../components/Modal";
import ConfirmDialog from "../../components/ConfirmDialog";
import SearchSelect from "../../components/SearchSelect";
import Icon from "../../components/Icons";
import { useToast } from "../../components/Toast";
import { useAuth, apiFetch, apiBlob, apiForm } from "../../context/AuthContext";
import { useLookups } from "../../context/LookupsContext";
import { usePeriod } from "../../context/PeriodContext";
import { AccountForm } from "./ChartOfAccounts";
import "./ProductUnits.css";
import "./ProductGallery.css";
import PageTour, { useTour, byText } from "../../components/PageTour";

// Products tour (parts that are not on the screen are skipped)
const PRODUCTS_TOUR = [
  { target: '[data-tour="prod-top"] input', title: "Search", text: "Type an item ID, description, item class or barcode." },
  { target: byText('[data-tour="prod-top"] button', "Beginning Balances"), title: "Beginning Balances", text: "The stock on hand and unit cost of each item at the start, before your first transaction in the system." },
  { target: byText('[data-tour="prod-top"] button', "Refresh"), title: "Refresh", text: "Loads the list again from the server." },
  { target: byText('[data-tour="prod-top"] button', "Add New Product"), title: "Add New Product", text: "Item ID, description, item class and the Unit List (units with value and selling price). Its Sales, Inventory and Cost of Sales accounts are made for you on SAVE." },
  { target: '[data-tour="prod-table"] thead', title: "Columns", text: "Selling price and the last unit cost (from the latest purchase / receipt)." },
  { target: '[data-tour="prod-table"] tbody tr', title: "Edit a product", text: "Click a row to edit it: Information, the class details (variants, serials, components…) and Media (images)." },
  { target: () => document.querySelector('[data-tour="prod-table"] tbody tr td:last-child button'), title: "More", text: "The ⋮ menu has Edit, Price History (price vs. PO cost and margin) and Delete." },
];
import ProductClassDetails, { classKind, KIND_TAB, emptyExtra, toExtra, validateExtra, extraPayload } from "./ProductClassDetails";

const TABLE_HEIGHT = "calc(100vh - 330px)";
const num = (n, d = 2) => (Number(n) || 0).toLocaleString("en-PH", { minimumFractionDigits: d, maximumFractionDigits: d });
const cleanNum = (v) => String(v).replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
const LIFE_TYPES = [
  { value: "infinite", label: "Infinite (no expiry)" },
  { value: "date", label: "Expiration Date" },
  { value: "duration", label: "Duration (days / months / years)" },
];
const LIFE_UNITS = [
  { value: "days", label: "Day(s)" },
  { value: "weeks", label: "Week(s)" },
  { value: "months", label: "Month(s)" },
  { value: "years", label: "Year(s)" },
];
const MAX_IMAGES = 20;
const MARKUP = 0.30;
// Item Class "?" popup: what each class is for + sample items (matched by the class name)
const CLASS_HELP = [
  [/master/i, "A parent item with sizes / colors under it.", ["T-shirt (S, M, L)", "Shoes (sizes 7–11)", "Paint (colors)"]],
  [/serial/i, "Kept in inventory and tracked one by one by serial number.", ["Cellphone (IMEI)", "Laptop", "Refrigerator"]],
  [/non[\s-]*stock/i, "Bought or sold but NOT counted in inventory.", ["Office supplies", "Special-order items", "Packaging used once"]],
  [/stock/i, "Kept in inventory: quantity on hand and cost are tracked.", ["Canned goods", "Shampoo 200ml", "Cellphone charger"]],
  [/service/i, "Work you sell – no quantity on hand.", ["Repair service", "Delivery fee", "Consultation"]],
  [/labor|labour/i, "Hours of work billed to a customer.", ["Installation labor", "Technician hours", "Carpentry work"]],
  [/assembly|kit|bundle/i, "Made from other items put together.", ["Gift basket", "Computer set", "Meal combo"]],
  [/activity/i, "Time / activity billed (time tickets).", ["Training session", "Bookkeeping hours", "Site visit"]],
  [/charge|fee/i, "Extra charges on an invoice.", ["Rush fee", "Service charge", "Shipping"]],
  [/description/i, "Text only on the invoice – no amount tracked.", ["Notes", "Section headings", "Warranty text"]],
];
const helpOf = (name) => CLASS_HELP.find(([re]) => re.test(name || "")) || null;   // suggested price = cost + 30% (+ 12% VAT when the tax type is VAT)
let imgKey = 0;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDateTime = (v) => {
  if (!v) return "—";
  const [d, t = "00:00"] = String(v).split(" ");
  const [y, m, day] = d.split("-").map(Number);
  let [h, min] = t.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${MONTHS[m - 1]} ${String(day).padStart(2, "0")} ${y} ${h}:${String(min).padStart(2, "0")}${ap}`;
};

/* =========================================================
   Setup → Products
   ========================================================= */
export default function Products() {
  const { user } = useAuth();
  const { lookups, refresh: refreshLookups } = useLookups();
  const notify = useToast();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [opts, setOpts] = useState({ item_classes: [], tax_types: [], unit_types: [] });
  const [form, setForm] = useState(null);       // null | {} | row
  const [confirm, setConfirm] = useState(null); // row to delete
  const [history, setHistory] = useState(null); // row for price history
  const [showBeg, setShowBeg] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  // starts on load (after the list is in) · skipped / closed → not again for 1 day · the Tour button shows it again
  const tour = useTour("setup-products", { auto: loadedOnce });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await apiFetch("/products"));
    } catch (e) {
      setError(e.message || "Couldn't load products.");
      setRows([]);
    } finally {
      setLoading(false);
      setLoadedOnce(true);
    }
  }, []);

  useEffect(() => { load(); }, [load, user?.id, user?.caid]);
  useEffect(() => { apiFetch("/products-lookups").then(setOpts).catch(() => { }); }, [user?.id, user?.caid]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.item_code, r.description, r.item_class, r.tax_type, r.upc_sku].join(" ").toLowerCase().includes(q));
  }, [rows, query]);

  const doDelete = async () => {
    try {
      const res = await apiFetch(`/products/${confirm.id}`, { method: "DELETE" });
      notify(res.message);
      load();
      refreshLookups?.();
    } catch (e) {
      notify(e.message || "Couldn't delete the product.", "error");
    } finally {
      setConfirm(null);
    }
  };

  const columns = [
    { key: "item_code", label: "Item ID", render: (r) => <span className="mono strong">{r.item_code}</span> },
    { key: "description", label: "Description", render: (r) => <span className="cell-trunc" style={{ maxWidth: 320 }} title={r.description}>{r.description}</span> },
    { key: "item_class", label: "Item Class", render: (r) => r.item_class || "—" },
    { key: "price", label: "Selling Price", align: "right", value: (r) => r.price, render: (r) => <span className="mono">{num(r.price, 4)}</span> },
    { key: "last_unit_cost", label: "Last Unit Cost", align: "right", value: (r) => r.last_unit_cost, render: (r) => <span className="mono">{num(r.last_unit_cost, 4)}</span> },
    // Tax Type hidden (the product's tax type is only the default – each transaction line has its own)
    // { key: "tax_type", label: "Tax Type", render: (r) => r.tax_type || "—" },
  ];

  const actions = [
    { label: "Tour", onClick: tour.start },
    { label: "Beginning Balances", icon: "calendar", onClick: () => setShowBeg(true) },
    { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
    { label: "Add New Product", icon: "plus", variant: "primary", onClick: () => setForm({}) },
  ];

  return (
    <>
      <div data-tour="prod-top" style={{ display: "contents" }}>
        <SearchCard query={query} setQuery={setQuery} placeholder="Search item ID, description or class..." actions={actions} sticky />
      </div>

      {error && (
        <div className="alert-error" role="alert">
          {error} <button className="btn btn-sm" onClick={load}>Try again</button>
        </div>
      )}

      {loading ? (
        <TableSkeleton columns={columns} bodyHeight={TABLE_HEIGHT} label="Loading products" />
      ) : (
        <div className="sales-table" data-tour="prod-table">
          <DataTable
            bodyHeight={TABLE_HEIGHT}
            columns={columns}
            rows={filtered}
            rowKey="id"
            exportName="products"
            showToolbar={false}
            emptyText="No products yet."
            onRowClick={(r) => setForm(r)}
            rowActions={(r) => [
              { label: "Edit", onClick: () => setForm(r) },
              { label: "Price History", onClick: () => setHistory(r) },
              { label: "Delete", onClick: () => setConfirm(r) },
            ]}
          />
        </div>
      )}

      {form && (
        <ProductForm
          record={form.id ? form : null}
          opts={opts}
          accounts={lookups?.accounts || []}
          onClose={() => setForm(null)}
          onSaved={(res) => {
            notify(res.message);
            if (res.image_error) notify(res.image_error, "error");
            setForm(null);
            load();
            refreshLookups?.(); // invoice item dropdowns pick up the change
          }}
        />
      )}

      <PageTour open={tour.open} onClose={tour.close} steps={PRODUCTS_TOUR} />
      {history && <PriceHistoryModal product={history} onClose={() => setHistory(null)} />}
      {showBeg && <BegBalanceModal onClose={() => setShowBeg(false)} />}

      {confirm && (
        <ConfirmDialog
          title={`Delete ${confirm.item_code}?`}
          message="You can't undo this."
          confirmLabel="Delete"
          onCancel={() => setConfirm(null)}
          onConfirm={doDelete}
        />
      )}
    </>
  );
}

/* =========================================================
   Add / Update Product popup
   ========================================================= */
let unitKey = 0;
const newUnit = () => ({ key: `n${unitKey++}`, id: null, unit_type_id: "", value: "", price: "", cost: "" });
// default accounts of a new product (picked if they exist, else added to the chart of accounts on SAVE)
//   names: what counts as the default · create: the name of the new account · sib: similar accounts (to find the header)
const ACCT_DEFAULTS = {
  gl_sales_account: { prefix: "4", type: "Revenue", names: (d) => [`Sales - ${d}`], create: (d) => `Sales - ${d}`, perItem: true, sib: /^sales\s*-/i, head: /sales|revenue|income/i },
  gl_inventory_account: { prefix: "1", type: "Asset", names: (d) => [`Inventory - ${d}`], create: (d) => `Inventory - ${d}`, perItem: true, sib: /^inventor(y|ies)\s*-/i, head: /inventor/i },
  gl_cost_of_sales_account: { prefix: "5", type: "Cost of Sales", names: (d) => [`Cost of Sales - ${d}`], create: (d) => `Cost of Sales - ${d}`, perItem: true, sib: /^cost of (sales|goods)/i, head: /cost of (sales|goods)/i },
  input_vat_account: { prefix: "1", type: "Asset", names: () => ["Input VAT", "Input Tax"], create: () => "Input VAT", sib: /^input\s*(vat|tax)/i, head: /input|vat|tax|prepaid|other current/i },
  output_vat_account: { prefix: "2", type: "Liability", names: () => ["Output VAT", "Output Tax"], create: () => "Output VAT", sib: /^output\s*(vat|tax)/i, head: /output|vat|tax|payable|current liab/i },
};
const NEW_ACCT = "new:";                         // dropdown value of an account that will be added on SAVE
const normName = (s) => String(s || "").replace(/[\u2013\u2014]/g, "-").replace(/\s*-\s*/g, " - ").replace(/\s+/g, " ").trim().toLowerCase();

// next free code under a header (same rule as the Charts of Account page)
function nextCode(parent, chart, taken) {
  const nums = chart.filter((a) => a.parent === parent).map((a) => Number(a.code)).filter((n) => !isNaN(n));
  let n = nums.length ? Math.max(...nums) + 1 : /^\d+$/.test(parent || "") ? Number(parent) + 1 : NaN;
  if (isNaN(n)) return "";
  while (taken.has(String(n))) n++;
  return String(n);
}
// header for a new default account: next to a similar account · else a matching header · else the first header of the group
function headerFor(def, chart) {
  const inGroup = (a) => String(a.code).startsWith(def.prefix);
  const sib = chart.find((a) => !a.isGroup && inGroup(a) && a.parent && def.sib.test(String(a.name || "").trim()));
  if (sib) return sib.parent;
  const heads = chart.filter((a) => a.isGroup && inGroup(a)).sort((x, y) => String(x.code).localeCompare(String(y.code), undefined, { numeric: true }));
  const hasPosting = (h) => chart.some((a) => a.parent === h.code && !a.isGroup);
  return (heads.find((h) => def.head.test(h.name || "") && hasPosting(h)) || heads.find((h) => def.head.test(h.name || "")) || heads.find(hasPosting) || heads[0])?.code || null;
}
export function ProductForm({ record, opts: optsProp, accounts, defaultName = "", onClose, onSaved }) {
  // dropdowns: passed in (Products page) or loaded here (invoice page)
  const [opts, setOpts] = useState(optsProp || { item_classes: [], tax_types: [], unit_types: [] });
  useEffect(() => {
    if (optsProp) {
      setOpts(optsProp);
      return;
    }
    apiFetch("/products-lookups").then(setOpts).catch(() => { });
  }, [optsProp]);

  const [f, setF] = useState(() => ({
    item_code: record?.item_code || "",
    description: record?.description || defaultName || "",
    upc_sku: record?.upc_sku || "",
    item_class_id: record?.item_class_id ? String(record.item_class_id) : "",
    tax_type_id: record?.tax_type_id ? String(record.tax_type_id) : "",
    equivalent_conversion: record?.equivalent_conversion ?? "",
    gl_sales_account: record?.gl_sales_account || "",
    gl_inventory_account: record?.gl_inventory_account || "",
    gl_cost_of_sales_account: record?.gl_cost_of_sales_account || "",
    input_vat_account: record?.input_vat_account || "",
    output_vat_account: record?.output_vat_account || "",
    minimum_stock: record?.minimum_stock ?? 0,
    reorder_quantity: record?.reorder_quantity ?? 0,
    life_type: record?.life_type || "infinite",
    life_date: record?.life_date || "",
    life_value: record?.life_value ?? "",
    life_unit: record?.life_unit || "months",
    // per Item Class (see ProductClassDetails)
    serial_label: record?.serial_label || "Serial No",
    warranty_value: record?.warranty_value ?? "",
    warranty_unit: record?.warranty_unit || "months",
    service_rate: record?.service_rate || "Per job",
    service_duration_value: record?.service_duration_value ?? "",
    service_duration_unit: record?.service_duration_unit || "hours",
    sold_by_qty: record ? record.sold_by_qty !== false : true,
    sold_by_amount: !!record?.sold_by_amount,
  }));
  // Tax Type is hidden: always VAT (a product that already has another tax type keeps it)
  const vatId = useMemo(() => {
    const isVat = (t) => /vat/i.test(t.name || "") && !/non|exempt|zero/i.test(t.name || "");
    return opts.tax_types.find((t) => isVat(t) && /^\s*vat(able)?\s*$/i.test(t.name || ""))?.id ?? opts.tax_types.find(isVat)?.id ?? "";
  }, [opts.tax_types]);
  useEffect(() => {
    if (vatId && !f.tax_type_id) set("tax_type_id", String(vatId));
  }, [vatId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [units, setUnits] = useState([]);
  const [classHelp, setClassHelp] = useState(false);   // Item Class "?" popup
  const [classProducts, setClassProducts] = useState(null);   // your products → samples per class
  const loadProducts = useCallback(() => {
    if (!classProducts) apiFetch("/products").then((l) => setClassProducts(Array.isArray(l) ? l : [])).catch(() => setClassProducts([]));
  }, [classProducts]);
  const openClassHelp = () => { setClassHelp(true); loadProducts(); };
  // the extra tab of the picked Item Class: variants / serial numbers / components / service / inventory
  const className = opts.item_classes.find((c) => String(c.id) === String(f.item_class_id))?.name || "";
  const kind = f.item_class_id ? classKind(className) : "";
  const [extra, setExtra] = useState(emptyExtra);
  const [extraLoading, setExtraLoading] = useState(!!record);
  useEffect(() => {
    if (!record) return;
    apiFetch(`/products/${record.id}/details`).then((r) => setExtra(toExtra(r))).catch(() => { }).finally(() => setExtraLoading(false));
  }, [record]);
  useEffect(() => { if (kind === "assembly") loadProducts(); }, [kind, loadProducts]);
  const [unitsLoading, setUnitsLoading] = useState(!!record);
  // images: [{ key, id (saved; 0 = old single image) | null, file (new) | null, url }] · thumb = key of the thumbnail
  const [images, setImages] = useState([]);
  const [thumb, setThumb] = useState(null);
  const [slide, setSlide] = useState(0);
  const [tab, setTab] = useState("info");       // info | details | media
  const [imagesLoading, setImagesLoading] = useState(!!record);
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const formNotify = useToast();

  // "Add new" in a Unit dropdown → POST /unit-types (this client's own unit; an existing one with that name is reused)
  const addUnitType = async (text) => {
    const name = String(text || "").trim();
    if (!name) { formNotify("Type the unit name first, then click Add new.", "error"); return null; }
    try {
      const res = await apiFetch("/unit-types", { method: "POST", body: JSON.stringify({ name }) });
      setOpts((o) => (o.unit_types.some((t) => String(t.id) === String(res.id)) ? o
        : { ...o, unit_types: [...o.unit_types, { id: res.id, name: res.name }].sort((a, b) => String(a.name).localeCompare(String(b.name))) }));
      formNotify(res.message || `Unit ${res.name} added.`);
      return res;
    } catch (e) {
      formNotify(e.message || "Couldn't add the unit.", "error");
      return null;
    }
  };
  // "Add new" in a component's Item dropdown → POST /products/quick (Stock Item, next Item ID, its own accounts)
  const addQuickProduct = async (text) => {
    const description = String(text || "").trim();
    if (!description) { formNotify("Type the item name first, then click Add new.", "error"); return null; }
    try {
      const res = await apiFetch("/products/quick", { method: "POST", body: JSON.stringify({ description }) });
      setClassProducts((l) => ((l || []).some((p) => String(p.id) === String(res.id)) ? l : [...(l || []), res]));
      refreshLookups?.();
      formNotify(res.message || `${res.item_code} added.`);
      return res;
    } catch (e) {
      formNotify(e.message || "Couldn't add the item.", "error");
      return null;
    }
  };
  // new product → every account follows the default until it is picked by hand
  const [auto, setAuto] = useState(() => Object.fromEntries(Object.keys(ACCT_DEFAULTS).map((k) => [k, !record])));
  const desc = f.description.trim();
  const defaultFor = useCallback((key) => {
    const def = ACCT_DEFAULTS[key];
    if (def.perItem && !desc) return { value: "", name: "" };
    const wanted = def.names(desc).map(normName);
    const hit = (accounts || []).find((a) =>
      String(a.account_code).startsWith(def.prefix) && a.root_name && String(a.root_name) !== "0" && wanted.includes(normName(a.account_name)));
    return hit ? { value: String(hit.account_code), name: hit.account_name } : { value: NEW_ACCT + key, name: def.create(desc) };
  }, [accounts, desc]);
  const valueOf = (key) => (auto[key] ? defaultFor(key).value : f[key]);
  const { refresh: refreshLookups } = useLookups();
  const [newAccts, setNewAccts] = useState([]);   // accounts added from this popup (shown right away)
  const [addAcct, setAddAcct] = useState(null);   // { key, label, prefix, name }
  const [coa, setCoa] = useState(null);           // full chart for the Charts of Account popup (loaded in the background)
  const [coaError, setCoaError] = useState("");
  const loadCoa = useCallback(() => {
    setCoaError("");
    apiFetch("/accounts")
      .then((r) => setCoa(Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : Array.isArray(r?.accounts) ? r.accounts : []))
      .catch((e) => setCoaError(e.message || "Couldn't load the chart of accounts."));
  }, []);
  useEffect(() => { loadCoa(); }, [loadCoa]);

  // existing units + image
  useEffect(() => {
    if (!record) return;
    apiFetch(`/products/${record.id}/units`)
      .then((list) =>
        setUnits(list.map((u) => ({
          key: `o${u.id}`,
          id: u.id,
          unit_type_id: u.unit_type_id ? String(u.unit_type_id) : "",
          value: u.description ?? "",
          price: u.price ?? "",
          cost: u.cost ?? "",
        })))
      )
      .catch(() => { })
      .finally(() => setUnitsLoading(false));

    let alive = true;
    const urls = [];
    apiFetch(`/products/${record.id}/images`)
      .then(async (list) => {
        const loaded = await Promise.all((list || []).map(async (im) => {
          try {
            const blob = await apiBlob(`/products/${record.id}/images/${im.id}`);
            if (!blob.type.startsWith("image/")) return null;
            const url = URL.createObjectURL(blob);
            urls.push(url);
            return { key: `s${im.id}`, id: im.id, file: null, url, is_thumbnail: im.is_thumbnail };
          } catch { return null; }
        }));
        if (!alive) return;
        const ok = loaded.filter(Boolean);
        setImages(ok);
        setThumb(ok.find((i) => i.is_thumbnail)?.key || null);
      })
      .catch(() => { })
      .finally(() => alive && setImagesLoading(false));
    return () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [record]);

  // Media: one Thumbnail + Slides (the rest of the images, in order)
  const thumbImg = images.find((i) => i.key === thumb) || null;
  const slides = images.filter((i) => i.key !== thumb);
  const okFiles = (files, room) => {
    const bad = files.find((f) => !f.type.startsWith("image/"));
    if (bad) { setSaveError(`${bad.name} is not an image.`); return false; }
    const big = files.find((f) => f.size > 5 * 1024 * 1024);
    if (big) { setSaveError(`${big.name} is too big (max 5 MB).`); return false; }
    if (files.length > room) { setSaveError(`Up to ${MAX_IMAGES} images only.`); return false; }
    setSaveError("");
    return true;
  };
  const toImg = (file) => ({ key: `n${imgKey++}`, id: null, file, url: URL.createObjectURL(file) });
  const pickThumb = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !okFiles([file], MAX_IMAGES - slides.length)) return;
    const im = toImg(file);
    setImages((l) => [im, ...l.filter((i) => i.key !== thumb)]);   // replaces the old thumbnail
    setThumb(im.key);
  };
  const pickSlides = (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length || !okFiles(files, MAX_IMAGES - images.length)) return;
    setImages((l) => [...l, ...files.map(toImg)]);
    setSlide(slides.length);   // show the first new one
  };
  const removeImage = (key) => {
    setImages((l) => l.filter((i) => i.key !== key));
    if (key === thumb) return setThumb(null);
    const idx = slides.findIndex((i) => i.key === key);
    setSlide((s) => Math.max(0, Math.min(s > idx ? s - 1 : s, slides.length - 2)));
  };
  const moveSlide = (key, dir) => {
    const i = slides.findIndex((x) => x.key === key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= slides.length) return;
    const l = [...slides];
    [l[i], l[j]] = [l[j], l[i]];
    setImages(thumbImg ? [thumbImg, ...l] : l);
    setSlide(j);
  };
  const slideAsThumb = (key) => {     // a slide becomes the thumbnail; the old thumbnail goes back to the slides
    const im = slides.find((i) => i.key === key);
    if (!im) return;
    setImages([im, ...images.filter((i) => i.key !== key)]);
    setThumb(key);
    setSlide((s) => Math.max(0, Math.min(s, slides.length - 1)));
  };
  const cur = slides[Math.min(slide, slides.length - 1)];

  // label under Price: Suggested price (from the cost) · VAT inclusive or not · suggested income
  const taxName = opts.tax_types.find((t) => String(t.id) === String(f.tax_type_id))?.name || "";
  const withVat = /vat/i.test(taxName) && !/non|exempt|zero/i.test(taxName);
  const costOf = (u) => Number(u.cost) || Number(record?.last_unit_cost) || 0;
  const suggestText = (u) => {
    const cost = costOf(u);
    if (cost <= 0) return "";
    const income = cost * MARKUP;
    const price = (cost + income) * (withVat ? 1.12 : 1);
    return `Suggested ${num(price, 2)} (${withVat ? "VAT inclusive" : "no VAT"}) · income ${num(income, 2)}`;
  };

  const setUnit = (key, k, v) => setUnits((list) => list.map((u) => (u.key === key ? { ...u, [k]: v } : u)));

  // Excel-like keys in the unit grid: Enter / ↓ next row (a new one at the end), ↑ previous, ← → next cell
  const focusCell = (r, c) => requestAnimationFrame(() => document.querySelector(`.pu-input[data-r="${r}"][data-c="${c}"]`)?.focus());
  const addUnitRow = (openUnit = false) => {
    setUnits((l) => [...l, newUnit()]);
    if (openUnit) requestAnimationFrame(() => {
      const rows = document.querySelectorAll(".pu-unit button");
      rows[rows.length - 1]?.focus();
    });
  };
  const unitKey = (e, r, c) => {
    const last = r === units.length - 1;
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      if (last) { setUnits((l) => [...l, newUnit()]); focusCell(r + 1, c); } else focusCell(r + 1, c);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (r > 0) focusCell(r - 1, c);
    } else if (e.key === "ArrowRight" && e.target.selectionStart === e.target.value.length && c < 1) {
      e.preventDefault();
      focusCell(r, c + 1);
    } else if (e.key === "ArrowLeft" && e.target.selectionStart === 0 && c > 0) {
      e.preventDefault();
      focusCell(r, c - 1);
    }
  };
  const removeUnit = (key) => setUnits((list) => list.filter((u) => u.key !== key));

  // posting accounts only (old: Root_Name != 0), filtered by first digit
  const acctOpts = (prefix) => {
    const list = accounts
      .filter((a) => String(a.account_code).startsWith(prefix) && a.root_name && String(a.root_name) !== "0")
      .map((a) => ({ value: String(a.account_code), label: `${a.account_code} - ${a.account_name}` }));
    const extra = newAccts
      .filter((a) => a.account_code.startsWith(prefix) && !list.some((o) => o.value === a.account_code))
      .map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` }));
    return [{ value: "", label: "— None —" }, ...list, ...extra];
  };
  const optsFor = (key, prefix) => {
    const d = defaultFor(key);
    const base = acctOpts(prefix);
    return d.value.startsWith(NEW_ACCT) ? [base[0], { value: d.value, label: `NEW · ${d.name}`, hint: "added to the chart of accounts on SAVE" }, ...base.slice(1)] : base;
  };

  // "+ Add new account" → the Charts of Account popup; the saved account is selected here
  const accountAdded = (key, acct) => {
    setNewAccts((l) => [...l, { account_code: String(acct.account_code), account_name: acct.account_name }]);
    loadCoa();                   // the next "Add new account" sees it too
    set(key, String(acct.account_code));
    setAddAcct(null);
    refreshLookups?.();          // every account dropdown in the app picks it up
  };

  const submit = async () => {
    const e = {};
    if (!f.item_code.trim()) e.item_code = "Item ID is required";
    if (!f.description.trim()) e.description = "Description is required";
    if (!f.item_class_id) e.item_class_id = "Item Class is required";
    if (units.some((u) => !u.unit_type_id)) e.units = "Choose a unit for every unit row.";
    if (f.life_type === "date" && !f.life_date) e.life = "Choose the expiration date.";
    if (f.life_type === "duration" && !(Number(f.life_value) >= 1)) e.life = "Enter how long the item lasts (1 or more).";
    setErrors(e);
    if (Object.keys(e).length) return;
    const extraError = validateExtra(kind, extra);
    if (extraError) { setSaveError(extraError); setTab("details"); return; }

    // accounts: the default (or the one picked); "NEW ·" ones are added to the chart of accounts first
    const accts = Object.fromEntries(Object.keys(ACCT_DEFAULTS).map((k) => [k, valueOf(k)]));
    const toCreate = Object.entries(accts).filter(([, v]) => String(v).startsWith(NEW_ACCT));
    if (toCreate.length) {
      if (!coa) { setSaveError(coaError || "The chart of accounts is still loading. Try again in a moment."); return; }
      setSaving(true);
      setSaveError("");
      const chart = [...coa];
      const taken = new Set(chart.map((a) => String(a.code)));
      try {
        for (const [k] of toCreate) {
          const def = ACCT_DEFAULTS[k];
          const name = def.create(f.description.trim());
          const parent = headerFor(def, chart);
          const code = nextCode(parent, chart, taken);
          if (!parent || !code) {
            // no ${prefix}xxxx header in this client's chart: use an existing posting account of that group, else leave it blank (SAVE still works)
            const posting = (accounts || []).filter((a) => String(a.account_code).startsWith(def.prefix) && a.root_name && String(a.root_name) !== "0");
            const hit = posting.find((a) => def.head.test(a.account_name || "")) || posting[0];
            accts[k] = hit ? String(hit.account_code) : "";
            continue;
          }
          const p = chart.find((a) => a.code === parent);
          const acc = {
            code, name, parent, description: null,
            type: p?.type || def.type,
            is_sales: !!p?.is_sales, is_purchases: !!p?.is_purchases, is_expenses: !!p?.is_expenses, is_for_paid: false,
          };
          await apiFetch("/accounts", { method: "POST", body: JSON.stringify(acc) });
          chart.push({ ...acc, isGroup: false });
          taken.add(code);
          accts[k] = code;
          setNewAccts((l) => [...l, { account_code: code, account_name: name }]);
        }
        refreshLookups?.();
        loadCoa();
      } catch (err) {
        setSaveError(err.message || "Couldn't add the default accounts.");
        setSaving(false);
        return;
      }
    }

    const data = {
      ...f,
      ...accts,
      item_code: f.item_code.trim(),
      description: f.description.trim(),
      upc_sku: f.upc_sku.trim() || null,
      item_class_id: Number(f.item_class_id),
      tax_type_id: f.tax_type_id ? Number(f.tax_type_id) : null,
      equivalent_conversion: f.equivalent_conversion === "" ? null : Number(f.equivalent_conversion),
      minimum_stock: Number(f.minimum_stock) || 0,
      reorder_quantity: Number(f.reorder_quantity) || 0,
      life_type: f.life_type,
      life_date: f.life_type === "date" ? f.life_date : null,
      life_value: f.life_type === "duration" ? Number(f.life_value) : null,
      life_unit: f.life_type === "duration" ? f.life_unit : null,
      sold_by_qty: !!f.sold_by_qty || !f.sold_by_amount,
      sold_by_amount: !!f.sold_by_amount,
      units: units.map((u) => ({
        id: u.id,
        unit_type_id: Number(u.unit_type_id),
        value: u.value === "" ? null : Number(u.value),
        price: Number(u.price) || 0,
        cost: Number(u.cost) || 0,
      })),
      ...extraPayload(kind, extra, f),
    };

    // images: kept order (saved ids / "new:N") + thumbnail; new files go as images[]
    const newFiles = images.filter((i) => i.file);
    const tok = (i) => (i.file ? `new:${newFiles.indexOf(i)}` : String(i.id));
    data.image_order = (thumbImg ? [thumbImg, ...slides] : slides).map(tok);
    data.image_thumb = thumbImg ? tok(thumbImg) : null;

    const form = new FormData();
    form.append("data", JSON.stringify(data));
    newFiles.forEach((i) => form.append("images[]", i.file));

    setSaving(true);
    setSaveError("");
    try {
      const res = await apiForm(record ? `/products/${record.id}` : "/products", form);
      const taxName = opts.tax_types.find((t) => String(t.id) === String(f.tax_type_id))?.name || "";
      onSaved(res, { ...data, tax_type: taxName });
    } catch (err) {
      setSaveError(err.message || "Couldn't save the product.");
      setSaving(false);
    }
  };

  return (
    <Modal
      title={record ? "Update Product" : "Add Product"}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={saving}>Close</button>
          <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : record ? "UPDATE" : "SAVE"}</button>
        </>
      }
    >
      {saveError && <div className="alert-error" role="alert">{saveError}</div>}

      <div className="pt-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "info"} className={`pt-tab ${tab === "info" ? "is-active" : ""}`} onClick={() => setTab("info")}>Information</button>
        {KIND_TAB[kind] && (
          <button type="button" role="tab" aria-selected={tab === "details"} className={`pt-tab ${tab === "details" ? "is-active" : ""}`} onClick={() => setTab("details")}>
            {KIND_TAB[kind]}
            {kind === "master" && extra.variants.length > 0 && <span className="pt-count">{extra.variants.length}</span>}
            {kind === "serial" && extra.serials.length > 0 && <span className="pt-count">{extra.serials.length}</span>}
            {kind === "assembly" && extra.components.length > 0 && <span className="pt-count">{extra.components.length}</span>}
          </button>
        )}
        <button type="button" role="tab" aria-selected={tab === "media"} className={`pt-tab ${tab === "media" ? "is-active" : ""}`} onClick={() => setTab("media")}>
          Media {images.length > 0 && <span className="pt-count">{images.length}</span>}
        </button>
      </div>

      <div className="prod-form" style={{ gridTemplateColumns: "minmax(0, 1fr)", display: tab === "info" ? undefined : "none" }}>
        {/* ---------- left ---------- */}
        <div className="prod-left">
          <fieldset className="prod-box">
            <legend>Product Information</legend>
            <div className="prod-info">
              <div className="prod-img">
                <div className="prod-img-view">
                  {imagesLoading ? <span className="sk" style={{ width: "100%", height: "100%" }} />
                    : thumbImg ? <img src={thumbImg.url} alt="Product" /> : <Icon name="fileText" size={40} />}
                </div>
                <label className="btn btn-info btn-sm prod-img-btn">
                  Upload Image
                  <input type="file" accept="image/*" hidden onChange={pickThumb} />
                </label>
              </div>

              <div className="prod-fields">
                <div className="pf-stack">
                  <div className="pf-row2">
                    <Field label="Item ID *" error={errors.item_code}>
                      <input className="input" value={f.item_code} onChange={(e) => set("item_code", e.target.value)} autoFocus />
                    </Field>
                    <Field label="Barcode">
                      <input className="input" value={f.upc_sku} onChange={(e) => set("upc_sku", e.target.value)} />
                    </Field>
                  </div>
                  <Field label="Description *" error={errors.description}>
                    <input className="input" value={f.description} onChange={(e) => set("description", e.target.value)} />
                  </Field>
                  <div className="field">
                    <span className="field-label pc-label">
                      Item Class *
                      <button type="button" className="pc-help" onClick={openClassHelp} title="What is each Item Class?" aria-label="Item Class samples">?</button>
                    </span>
                    <SearchSelect
                      value={f.item_class_id}
                      onChange={(v) => set("item_class_id", v)}
                      options={[{ value: "", label: "— Select —" }, ...opts.item_classes.map((c) => ({ value: String(c.id), label: c.name }))]}
                      aria-label="Item Class"
                    />
                    {errors.item_class_id && <div className="field-error">{errors.item_class_id}</div>}
                    {KIND_TAB[kind] && (
                      <button type="button" className="pcd-goto" onClick={() => setTab("details")}>Set up {KIND_TAB[kind]} →</button>
                    )}
                  </div>
                  {/* Tax Type hidden – saved as VAT (see vatId) */}
                  <div className="field">
                    <span className="field-label">Item Life</span>
                    <div className="pl-row">
                      <div className="pl-type">
                        <SearchSelect value={f.life_type} onChange={(v) => set("life_type", v || "infinite")} options={LIFE_TYPES} aria-label="Item Life" />
                      </div>
                      {f.life_type === "date" && (
                        <input type="date" className="input pl-date" value={f.life_date} onChange={(e) => set("life_date", e.target.value)} aria-label="Expiration date" />
                      )}
                      {f.life_type === "duration" && (
                        <>
                          <input className="input ta-right pl-num" inputMode="numeric" placeholder="1" value={f.life_value}
                            onChange={(e) => set("life_value", e.target.value.replace(/\D/g, "").slice(0, 5))} aria-label="Item life length" />
                          <div className="pl-unit">
                            <SearchSelect value={f.life_unit} onChange={(v) => set("life_unit", v || "months")} options={LIFE_UNITS} aria-label="Item life unit" />
                          </div>
                        </>
                      )}
                    </div>
                    {errors.life && <div className="field-error">{errors.life}</div>}
                  </div>
                  <div className="field">
                    <span className="field-label">Sold by</span>
                    {/* Quantity · Fixed amount (₱) · both – e.g. gas is bought by amount, not by liters */}
                    <div className="pf-soldby" role="group" aria-label="Sold by">
                      {[["sold_by_qty", "Quantity"], ["sold_by_amount", "Fixed amount (₱)"]].map(([k, label]) => {
                        const on = !!f[k];
                        const other = k === "sold_by_qty" ? "sold_by_amount" : "sold_by_qty";
                        const toggle = () => { if (on && !f[other]) return; set(k, !on); };   // at least one stays checked
                        return (
                          <label key={k} className={`pf-soldby-opt${on ? " is-on" : ""}`}>
                            <input type="checkbox" checked={on} onChange={toggle} />
                            <span>{label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </fieldset>

          <fieldset className="prod-box">
            <legend>Unit List</legend>
            {errors.units && <div className="field-error" style={{ marginBottom: 8 }}>{errors.units}</div>}
            <div className="pu-sheet" role="grid" aria-label="Unit list">
              <table className="pu-table">
                <colgroup>
                  <col style={{ width: 40 }} />
                  <col />
                  <col style={{ width: "22%" }} />
                  <col style={{ width: "28%" }} />
                  <col style={{ width: 34 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="pu-num">#</th>
                    <th>Unit</th>
                    <th className="ta-right">Value</th>
                    <th className="ta-right">Selling Price</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {unitsLoading && (
                    <tr><td colSpan={5}><span className="sk sk-cell" style={{ width: "100%" }} /></td></tr>
                  )}
                  {!unitsLoading && units.map((u, r) => (
                    <tr key={u.key} className={r === 0 ? "is-default" : ""}>
                      <td className="pu-num" title={r === 0 ? "Default unit on invoices" : undefined}>{r === 0 ? "★" : r + 1}</td>
                      <td className="pu-cell pu-unit">
                        <SearchSelect
                          value={u.unit_type_id}
                          onChange={(v) => setUnit(u.key, "unit_type_id", v)}
                          options={[{ value: "", label: "— Select —" }, ...opts.unit_types.map((t) => ({ value: String(t.id), label: t.name }))]}
                          onAddNew={async (t) => { const ut = await addUnitType(t); if (ut) setUnit(u.key, "unit_type_id", String(ut.id)); }}
                          addNewLabel="Add new unit"
                          aria-label={`Unit, row ${r + 1}`}
                        />
                      </td>
                      {["value", "price"].map((k, c) => (
                        <td key={k} className="pu-cell">
                          <input
                            className="pu-input"
                            inputMode="decimal"
                            data-r={r}
                            data-c={c}
                            value={u[k]}
                            placeholder={k === "value" ? "1" : "0.0000"}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setUnit(u.key, k, cleanNum(e.target.value))}
                            onKeyDown={(e) => unitKey(e, r, c)}
                            aria-label={`${k[0].toUpperCase()}${k.slice(1)}, row ${r + 1}`}
                          />
                        </td>
                      ))}
                      <td className="pu-cell pu-del">
                        <button type="button" onClick={() => removeUnit(u.key)} aria-label={`Remove row ${r + 1}`} title="Remove row">
                          <Icon name="x" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!unitsLoading && (
                    <tr className="pu-new">
                      <td className="pu-num">+</td>
                      <td colSpan={4}>
                        <button type="button" className="pu-add" onClick={() => addUnitRow(true)}>
                          {units.length ? "Add unit" : "No units yet – click to add the first unit"}
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="field-hint" style={{ marginTop: 8 }}>
              ★ = the default unit and price on invoices. <kbd>Enter</kbd> / <kbd>↓</kbd> next row (adds one at the end) · <kbd>↑</kbd> row above · <kbd>←</kbd> <kbd>→</kbd> next cell.
            </p>
            {units.some((u) => suggestText(u)) && (
              <div className="pu-suggest-list">
                {units.filter((u) => suggestText(u)).map((u) => (
                  <div key={u.key} className="pu-suggest">
                    <b>{opts.unit_types.find((t) => String(t.id) === String(u.unit_type_id))?.name || "Unit"}</b> · {suggestText(u)}
                  </div>
                ))}
              </div>
            )}

          </fieldset>
        </div>

        {/* Accounting Settings are hidden: the default accounts are still filled in and saved (see ACCT_DEFAULTS) */}
      </div>

      {tab === "details" && KIND_TAB[kind] && (
        <ProductClassDetails kind={kind} className={className} f={f} set={set} extra={extra} setExtra={setExtra} unitTypes={opts.unit_types}
          onAddUnitType={addUnitType} onAddProduct={addQuickProduct}
          products={classProducts} itemId={record?.id} loading={extraLoading} />
      )}
      {tab === "details" && !KIND_TAB[kind] && (
        <div className="pcd-empty">{className || "This Item Class"} has no extra details. <button type="button" className="btn btn-sm" onClick={() => setTab("info")}>Back to Information</button></div>
      )}

      {tab === "media" && (
        <div className="pm-media">
          {/* ---------- Thumbnail ---------- */}
          <fieldset className="prod-box">
            <legend>Thumbnail</legend>
            <div className="pm-thumb">
              <div className="pm-thumb-view">
                {imagesLoading ? <span className="sk" style={{ width: "100%", height: "100%" }} />
                  : thumbImg ? <img src={thumbImg.url} alt="Thumbnail" />
                    : <div className="pm-empty"><Icon name="fileText" size={36} /><span>No thumbnail</span></div>}
              </div>
              <div className="pm-thumb-btns">
                <label className="btn btn-info btn-sm">
                  {thumbImg ? "Change" : "Upload Thumbnail"}
                  <input type="file" accept="image/*" hidden onChange={pickThumb} />
                </label>
                {thumbImg && <button type="button" className="btn btn-sm" onClick={() => removeImage(thumbImg.key)}>Remove</button>}
              </div>
              <p className="field-hint">Shown on product lists and invoices.</p>
            </div>
          </fieldset>

          {/* ---------- Slides ---------- */}
          <fieldset className="prod-box">
            <legend>Slides {slides.length > 0 && <span className="muted">({slides.length})</span>}</legend>
            <div className="pg-view pm-slide-view">
              {imagesLoading ? <span className="sk" style={{ width: "100%", height: "100%" }} />
                : cur ? <img src={cur.url} alt={`Slide ${slide + 1}`} />
                  : <div className="pm-empty"><Icon name="fileText" size={36} /><span>No slides yet</span></div>}
              {slides.length > 1 && (
                <>
                  <button type="button" className="pg-nav pg-prev" onClick={() => setSlide((s) => (s - 1 + slides.length) % slides.length)} aria-label="Previous slide">‹</button>
                  <button type="button" className="pg-nav pg-next" onClick={() => setSlide((s) => (s + 1) % slides.length)} aria-label="Next slide">›</button>
                </>
              )}
              {cur && <span className="pg-count">{Math.min(slide, slides.length - 1) + 1} / {slides.length}</span>}
            </div>
            {cur && (
              <div className="pg-tools">
                <button type="button" className="pg-tool" onClick={() => slideAsThumb(cur.key)} title="Use this slide as the thumbnail">★ Set as thumbnail</button>
                <button type="button" className="pg-tool" disabled={slide === 0} onClick={() => moveSlide(cur.key, -1)} title="Move left" aria-label="Move left">◀</button>
                <button type="button" className="pg-tool" disabled={slide >= slides.length - 1} onClick={() => moveSlide(cur.key, 1)} title="Move right" aria-label="Move right">▶</button>
                <button type="button" className="pg-tool pg-del" onClick={() => removeImage(cur.key)} title="Remove this slide" aria-label="Remove slide"><Icon name="x" size={12} /></button>
              </div>
            )}
            <div className="pg-strip">
              {slides.map((im, i) => (
                <button type="button" key={im.key} className={`pg-thumb ${i === slide ? "is-active" : ""}`} onClick={() => setSlide(i)} title={`Slide ${i + 1}`}>
                  <img src={im.url} alt="" />
                  <span className="pm-num">{i + 1}</span>
                </button>
              ))}
              <label className="pg-thumb pm-add" title="Add slides">
                +
                <input type="file" accept="image/*" multiple hidden onChange={pickSlides} />
              </label>
            </div>
            <p className="field-hint" style={{ marginTop: 6 }}>Up to {MAX_IMAGES} images · 5 MB each. You can pick several files at once.</p>
          </fieldset>
        </div>
      )}
      {classHelp && (
        <Modal title="Item Class · samples" onClose={() => setClassHelp(false)} size="lg"
          footer={<button className="btn" onClick={() => setClassHelp(false)}>Close</button>}>
          <div className="pc-list">
            {opts.item_classes.map((c) => {
              const h = helpOf(c.name);
              const mine = (classProducts || []).filter((r) => String(r.item_class_id) === String(c.id) || (!r.item_class_id && r.item_class === c.name));
              const on = String(f.item_class_id) === String(c.id);
              return (
                <button type="button" key={c.id} className={`pc-card ${on ? "is-on" : ""}`}
                  onClick={() => { set("item_class_id", String(c.id)); setClassHelp(false); }} title={`Use ${c.name}`}>
                  <div className="pc-head">
                    <b>{c.name}</b>
                    {on ? <span className="pc-pick">✓ selected</span> : <span className="pc-use">Use this</span>}
                  </div>
                  {h && <p className="pc-desc">{h[1]}</p>}
                  {h && <div className="pc-chips"><small>e.g.</small>{h[2].map((x) => <span key={x} className="pc-chip">{x}</span>)}</div>}
                  <div className="pc-chips is-mine">
                    <small>Your products</small>
                    {!classProducts ? <span className="muted">Loading…</span>
                      : !mine.length ? <span className="muted">none yet</span>
                        : (
                          <>
                            {mine.slice(0, 5).map((r) => <span key={r.id} className="pc-chip is-mine" title={r.item_code}>{r.description}</span>)}
                            {mine.length > 5 && <span className="pc-more">+{mine.length - 5} more</span>}
                          </>
                        )}
                  </div>
                </button>
              );
            })}
            {!opts.item_classes.length && <p className="muted">No item classes yet.</p>}
          </div>
        </Modal>
      )}
    </Modal>
  );
}

/* =========================================================
   "+ Add new account" from an account dropdown → the Charts of Account popup (AccountForm)
   Opens under the header of the account picked in that dropdown (else the first header of that group, e.g. 4xxxx),
   with the typed text as the name. Saves like Setup → Charts of Account (POST /accounts).
   ========================================================= */
const ACCT_TYPES = ["Asset", "Liability", "Equity", "Revenue", "Cost of Sales", "Expense"];
const byNumCode = (x, y) => x.code.localeCompare(y.code, undefined, { numeric: true });

function AddAccountPopup({ info, accounts, loadError, onRetry, current, onClose, onAdded }) {
  const notify = useToast();

  const byCode = useMemo(() => Object.fromEntries((accounts || []).map((a) => [a.code, a])), [accounts]);
  const kids = useMemo(() => {
    const map = {};
    (accounts || []).forEach((a) => { if (a.parent) (map[a.parent] ??= []).push(a); });
    return map;
  }, [accounts]);
  const childrenOf = (code) => kids[code] || [];
  const descendants = (code) => {
    const out = [];
    const walk = (c, d) => { if (d > 20) return; childrenOf(c).forEach((k) => { out.push(k.code); walk(k.code, d + 1); }); };
    walk(code, 0);
    return out;
  };
  const typeOptions = useMemo(() => [...new Set([...ACCT_TYPES, ...(accounts || []).map((a) => a.type).filter(Boolean)])], [accounts]);

  // header to put the new account under: the picked account's parent, else the first header of the group (prefix)
  const defaultParent = useMemo(() => {
    if (!accounts) return null;
    const cur = current ? byCode[current] : null;
    if (cur?.parent && byCode[cur.parent]) return cur.parent;
    const headers = accounts.filter((a) => a.isGroup && String(a.code).startsWith(info.prefix)).sort(byNumCode);
    return (headers.find((h) => childrenOf(h.code).some((k) => !k.isGroup)) || headers[0])?.code || null;
  }, [accounts, current, byCode, info.prefix]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError || !accounts) {
    return (
      <Modal title="Add Account" onClose={onClose} size="sm"
        footer={<>{loadError && <button className="btn" onClick={onRetry}>Try again</button>}<button className="btn" onClick={onClose}>Close</button></>}>
        {loadError
          ? <div className="alert-error" role="alert">{loadError}</div>
          : <p className="muted">Loading the chart of accounts…</p>}
      </Modal>
    );
  }

  return (
    <AccountForm
      defaultParent={defaultParent}
      defaultName={info.name}
      accounts={accounts}
      byCode={byCode}
      typeOptions={typeOptions}
      childrenOf={childrenOf}
      descendants={descendants}
      onClose={onClose}
      onSave={async (acc) => {
        const res = await apiFetch("/accounts", { method: "POST", body: JSON.stringify(acc) });
        notify(res.message || "Account added.");
        onAdded({ account_code: acc.code, account_name: acc.name });
      }}
    />
  );
}

/* =========================================================
   Price History
   ========================================================= */
function PriceHistoryModal({ product, onClose }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch(`/products/${product.id}/price-history`)
      .then((list) => setRows((list || []).filter((r) => Number(r.price) > 0)))   // a 0.00 price isn't a price change
      .catch((e) => setError(e.message || "Couldn't load the price history."));
  }, [product.id]);

  return (
    <Modal title={`Price History · ${product.item_code}`} onClose={onClose} size="lg" footer={<button className="btn" onClick={onClose}>Close</button>}>
      {error && <div className="alert-error" role="alert">{error}</div>}
      <table className="table">
        <thead>
          <tr>
            <th>Date Added</th>
            <th className="ta-right">Price</th>
            <th className="ta-right" title="Unit price on the latest Purchase Order on or before this date">Cost (PO)</th>
            <th className="ta-right">Margin</th>
            <th className="ta-right">Margin %</th>
          </tr>
        </thead>
        <tbody>
          {!rows && !error && Array.from({ length: 3 }).map((_, i) => (
            <tr key={i}><td colSpan={5}><span className="sk sk-cell" style={{ width: "100%" }} /></td></tr>
          ))}
          {rows && rows.length === 0 && <tr><td colSpan={5} className="empty">No price changes yet.</td></tr>}
          {rows?.map((r, i) => (
            <tr key={i}>
              <td>{fmtDateTime(r.date)}</td>
              <td className="ta-right mono">{num(r.price, 4)}</td>
              <td className="ta-right mono" title={r.po_number ? `${r.po_number} · ${r.po_date}` : "No Purchase Order before this date"}>
                {r.cost == null ? <span className="muted">—</span> : <>{num(r.cost, 4)}{r.po_number && <small className="muted" style={{ display: "block", fontSize: 11 }}>{r.po_number}</small>}</>}
              </td>
              <td className="ta-right mono" style={{ color: r.margin == null ? undefined : r.margin < 0 ? "#b91c1c" : "#15803d", fontWeight: 700 }}>
                {r.margin == null ? <span className="muted">—</span> : num(r.margin, 4)}
              </td>
              <td className="ta-right">
                {r.margin_pct == null ? <span className="muted">—</span> : (
                  <span style={{
                    display: "inline-block", padding: "2px 9px", borderRadius: 999, fontSize: 12, fontWeight: 700,
                    background: r.margin_pct < 0 ? "rgba(220,38,38,.12)" : "rgba(22,163,74,.12)", color: r.margin_pct < 0 ? "#b91c1c" : "#15803d"
                  }}>
                    {num(r.margin_pct, 2)}%
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

/* =========================================================
   Inventory Beginning Balances
   ========================================================= */
function BegBalanceModal({ onClose }) {
  const { from, to } = usePeriod();
  const notify = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [sel, setSel] = useState(null); // { item_id, item_code, description, quantity, unit_cost }
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch(`/products/beginning?from=${from}&to=${to}`)
      .then(setRows)
      .catch((e) => setError(e.message || "Couldn't load beginning balances."));
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const total = sel ? (Number(sel.quantity) || 0) * (Number(sel.unit_cost) || 0) : 0;

  const save = async () => {
    if (!sel) return;
    setSaving(true);
    try {
      const res = await apiFetch("/products/beginning", {
        method: "POST",
        body: JSON.stringify({ item_id: sel.item_id, quantity: Number(sel.quantity) || 0, unit_cost: Number(sel.unit_cost) || 0, from, to }),
      });
      notify(res.message);
      load();
    } catch (e) {
      notify(e.message || "Couldn't save.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Inventory Beginning Balances"
      onClose={onClose}
      size="xlg"
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={saving}>Close</button>
          <button className="btn btn-primary" onClick={save} disabled={!sel || saving}>{saving ? "Saving…" : "SAVE"}</button>
        </>
      }
    >
      {error && <div className="alert-error" role="alert">{error}</div>}

      <div className="beg-edit">
        <Field label="Item ID"><input className="input" readOnly value={sel?.item_code || ""} placeholder="Click a product below" /></Field>
        <Field label="Description"><input className="input" readOnly value={sel?.description || ""} /></Field>
        <Field label="Quantity">
          <input className="input ta-right" inputMode="decimal" disabled={!sel} value={sel?.quantity ?? ""} onChange={(e) => setSel((s) => ({ ...s, quantity: cleanNum(e.target.value) }))} />
        </Field>
        <Field label="Unit Cost">
          <input className="input ta-right" inputMode="decimal" disabled={!sel} value={sel?.unit_cost ?? ""} onChange={(e) => setSel((s) => ({ ...s, unit_cost: cleanNum(e.target.value) }))} />
        </Field>
        <Field label="Total Cost"><input className="input ta-right" readOnly value={sel ? num(total, 4) : ""} /></Field>
      </div>

      <div className="table-scroll beg-list">
        <table className="table">
          <thead>
            <tr>
              <th>Item ID</th>
              <th>Description</th>
              <th className="ta-right">Quantity</th>
              <th className="ta-right">Unit Cost</th>
              <th className="ta-right">Total Cost</th>
            </tr>
          </thead>
          <tbody>
            {!rows && !error && Array.from({ length: 5 }).map((_, i) => (
              <tr key={i}><td colSpan={5}><span className="sk sk-cell" style={{ width: "100%" }} /></td></tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={5} className="empty">No products.</td></tr>}
            {rows?.map((r) => (
              <tr
                key={r.item_id}
                className={`beg-row ${sel?.item_id === r.item_id ? "is-selected" : ""}`}
                onClick={() => setSel({ ...r })}
              >
                <td className="mono">{r.item_code}</td>
                <td>{r.description}</td>
                <td className="ta-right mono">{num(r.quantity, 2)}</td>
                <td className="ta-right mono">{num(r.unit_cost, 4)}</td>
                <td className="ta-right mono">{num(r.total_cost, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}