// Purchases → Purchase Order (old Purchase_Order.php) – same layout as SalesDetail.jsx.
// Lists come from /purchases/lookups; no declared month, scan or audit on a PO.
// The API returns the same field names as Sales (customers, sales_accounts, customer_id …),
// where "customer" means the vendor and "sales account" means the purchase order account.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ContactForm } from "../../setup/Contacts";
import ConfirmDialog from "../../../components/ConfirmDialog";
import { useToast } from "../../../components/Toast";
import Icon from "../../../components/Icons";
import TransImages, { commitTransFiles } from "../../../components/TransImages";
import Modal, { Field } from "../../../components/Modal";
import Badge from "../../../components/Badge";
import SearchSelect from "../../../components/SearchSelect";
import { apiFetch as rawFetch, apiBlob, apiForm as rawForm, apiUpload as rawUpload, useAuth } from "../../../context/AuthContext";
import { clearTableCache } from "../../../components/useServerTable";
import { usePeriod } from "../../../context/PeriodContext";
import { auditTone } from "../Purchases";
import { ProductForm } from "../../setup/Product";
import { AccountForm } from "../../setup/ChartOfAccounts";
import PageTour, { useTour } from "../../../components/PageTour";
import PayBillModal from "../../../components/payments/PayBillModal";

// Purchase Order tour (parts that are not on the screen are skipped)
const col = (n) => () => document.querySelectorAll(".inv-fields .inv-col")[n] || null;
const PO_DETAIL_TOUR = [
    { target: ".inv-head", title: "The purchase order", text: "NEW until it is saved, then SAVED. Saving a PO doesn't add stock yet; that happens in Receive Inventory." },
    { target: col(0), title: "Vendor and terms", text: "Pick the vendor. The address and TIN fill in by themselves. Choose the Payment Terms and Shipping Terms." },
    { target: col(1), title: "Date and currency", text: "PO Date, the currency and exchange rate (only for foreign vendors), the PO Status and Remarks." },
    { target: col(2), title: "PO details", text: "PO Number, Ship To, Delivery Method, the Cash / Bank / AP account and the attachment." },
    { target: ".inv-lines", title: "Items", text: "One row per item you order: item, unit, qty and price. VAT and the line total are worked out for you." },
    { target: ".inv-summary", title: "Totals", text: "Sub Total, Input VAT and Total, with the 2307 ATC and discount if any." },
    { target: ".inv-actions", title: "Save", text: "SAVE records the PO. After that, receive the goods in Receive Inventory and pay from the PO list." },
];

/* =========================================================
   Lists for this page (vendors, items, purchase order accounts, ATC ...)
   Same shape as the Sales lookups. Kept 10 minutes per account.
========================================================= */
const LK_MAX_AGE = 10 * 60 * 1000;
const lkCache = { key: null, at: 0, data: null };

function useLookups() {
    const { user } = useAuth();
    const key = user ? `${user.type}-${user.id}-${user.caid ?? 0}` : null;
    const fresh = () => lkCache.key === key && lkCache.data && Date.now() - lkCache.at < LK_MAX_AGE;

    const [lookups, setL] = useState(() => (fresh() ? lkCache.data : null));
    const [error, setError] = useState("");

    const refresh = useCallback(async () => {
        if (!key) return;
        setError("");
        try {
            const data = await apiFetch("/purchases/lookups");
            Object.assign(lkCache, { key, at: Date.now(), data });
            setL(data);
        } catch (e) {
            setError(e.message || "Couldn't load lists.");
        }
    }, [key]);

    useEffect(() => {
        if (!key) return;
        if (fresh()) setL(lkCache.data);
        else refresh();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, refresh]);

    const setLookups = useCallback((updater) => {
        setL((prev) => {
            const next = typeof updater === "function" ? updater(prev) : updater;
            Object.assign(lkCache, { key, at: Date.now(), data: next });
            return next;
        });
    }, [key]);

    return { lookups, setLookups, ready: !!lookups, error, refresh };
}
/* =========================================================
   Helpers
========================================================= */

// any save / insert / update / void / audit / ticket / payment here → the Purchase lists' cache is cleared,
// so Purchases · Purchase Orders · For Payment · Invalid · Scanned Receipts load fresh when you close this page
const clearPurchaseLists = () => clearTableCache("/purchase");   // "/purchases", "/purchases/scanned", "/purchase-orders"
const changed = (p) => p.then((r) => { clearPurchaseLists(); return r; });
const apiFetch = (url, opts) => {
    const method = String(opts?.method || "GET").toUpperCase();
    return method === "GET" ? rawFetch(url, opts) : changed(rawFetch(url, opts));
};
const apiForm = (...a) => changed(rawForm(...a));
const apiUpload = (...a) => changed(rawUpload(...a));

const CURRENCY_OPTS = ["PHP", "USD", "EUR", "JPY"].map((c) => ({ value: c, label: c }));
const AUDITOR_DESIGNATIONS = [5, 10];
const FOR_PAYMENT_PATH = "/task/purchases/purchase-orders/for-payment"; // change if your route is different

const AUDIT_CHOICES = [
    { id: 2, name: "AUDITED" },
    { id: 3, name: "REVERTED" },
];

const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
const num4 = (n) => (Number(n) || 0).toLocaleString("en-PH", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const cleanNum = (v) => String(v).replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
const today = () => new Date().toISOString().slice(0, 10);

// item Tax Type (m_tax_type name) → the amount columns it uses
// VAT → Net of VAT · NonVAT → Non VAT · VAT Exempt → VAT Exempt · Zero Rated → Zero Rated
// VAT/VAT Exempt · VAT/Zero Rated · VAT/VAT Exempt/Zero Rated → those columns · none → Net of VAT
const ALL_TAX_TYPES = ["vatable", "exempt", "nonvat", "zero"];
const allowedTaxTypes = (taxName) => {
    const parts = String(taxName || "").toLowerCase().split("/").map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return ALL_TAX_TYPES;
    const out = [];
    for (const p of parts) {
        const v = p.includes("non") ? "nonvat" : p.includes("exempt") ? "exempt" : p.includes("zero") ? "zero" : "vatable";
        if (!out.includes(v)) out.push(v);
    }
    return ALL_TAX_TYPES.filter((v) => out.includes(v));
};
// amount column of a line: Net of VAT when the Tax Type has VAT (or none), else its only type
const vatTypeOf = (taxName) => {
    const ok = allowedTaxTypes(taxName);
    return ok.includes("vatable") ? "vatable" : ok[0];
};
const TAX_TYPES = ALL_TAX_TYPES;

const vatTypeOfLine = (l) =>
    Number(l.vat_exempt) > 0 ? "exempt" : Number(l.zero_rated) > 0 ? "zero" : Number(l.non_vat) > 0 ? "nonvat" : "vatable";

const vatTypeOfAccount = (name) => {
    const t = String(name || "").toLowerCase();
    if (t.includes("exempt")) return "exempt";
    if (t.includes("zero")) return "zero";
    if (t.includes("non vat") || t.includes("non-vat") || t.includes("nonvat")) return "nonvat";
    return "vatable";
};

const blankLine = () => ({ itemId: "", unitTypeId: null, qty: 1, price: 0, discount: 0, vatType: "vatable", taxTypeId: "", accountCode: "" });

function lineCalc(l) {
    const gross = r4((Number(l.qty) || 0) * (Number(l.price) || 0));
    const amount = r4(gross - r4(l.discount));
    const out = { total: gross, outputVat: 0, netOfVat: 0, vatExempt: 0, nonVat: 0, zeroRated: 0 };
    if (l.vatType === "exempt") out.vatExempt = amount;
    else if (l.vatType === "zero") out.zeroRated = amount;
    else if (l.vatType === "nonvat") out.nonVat = amount;
    else {
        out.outputVat = r4((amount / 1.12) * 0.12);
        out.netOfVat = r4(amount - out.outputVat);
    }
    return out;
}

const atcRate = (atc) => {
    const r = Number(atc?.rate) || 0;
    return r > 1 ? r / 100 : r;
};

function invoiceCalc(f, atcList) {
    const used = f.lines.filter((l) => l.itemId);
    const c = used.map(lineCalc);
    const s = (k) => r4(c.reduce((n, x) => n + x[k], 0));
    const exRate = Number(f.exRate) || 1;

    const discount = r4(used.reduce((n, l) => n + (Number(l.discount) || 0), 0));
    const subTotal = r4((s("netOfVat") + s("vatExempt") + s("nonVat") + s("zeroRated")) * exRate);
    const vt = r4(subTotal * atcRate(atcList.find((a) => String(a.id) === String(f.atcVtId))));
    const it = r4(subTotal * atcRate(atcList.find((a) => String(a.id) === String(f.atcItId))));
    const total = r4(subTotal - (vt + it + discount));
    const linesNet = used.reduce((n, l) => n + (lineCalc(l).total - (Number(l.discount) || 0)), 0);
    const grandTotal = r4(linesNet * exRate - (vt + it));

    return { outputVat: s("outputVat"), subTotal, wtaxVT: vt, wtaxIT: it, discount, total, grandTotal };
}

const GRID_COLS = [
    { key: "itemId", label: "Item ID", width: "12%", type: "item", required: true },
    { key: "accountCode", label: "Purchase Order Account", width: "13%", type: "select", required: true },
    { key: "taxTypeId", label: "Tax Type", width: "9%", type: "tax" },
    { key: "qty", label: "Qty", width: "5%", type: "num" },
    { key: "price", label: "Price", width: "8%", type: "num", required: true },
    { key: "total", label: "Total", width: "8%", type: "calc" },
    { key: "discount", label: "Discount", width: "7%", type: "num" },
    { key: "outputVat", label: "Input VAT", width: "7%", type: "calc" },
    { key: "netOfVat", label: "Net of VAT", width: "7.5%", type: "calc" },
    { key: "vatExempt", label: "VAT Exempt", width: "7%", type: "calc" },
    { key: "nonVat", label: "Non VAT", width: "7%", type: "calc" },
    { key: "zeroRated", label: "Zero Rated", width: "7%", type: "calc" },
];
const EDITABLE = GRID_COLS.map((c, i) => (c.type === "calc" || c.type === "ro" ? null : i)).filter((i) => i !== null);

/* =========================================================
   Page
   ========================================================= */
export default function PurchaseOrderDetail() {
    const { id } = useParams();
    const location = useLocation();
    const invoiceNo = decodeURIComponent(id || "");
    const isNew = invoiceNo === "new";
    const { lookups, setLookups, ready, error: lkError, refresh } = useLookups();

    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);

    useEffect(() => {
        if (isNew) {
            setData(null);
            return;
        }
        let alive = true;
        setError("");
        setData(null);
        apiFetch(`/purchase-orders/invoice/${encodeURIComponent(invoiceNo)}`)
            .then((inv) => alive && setData(inv))
            .catch((e) => alive && setError(e.status === 404 ? "404" : e.message || "Couldn't load the invoice."));
        return () => { alive = false; };
    }, [invoiceNo, isNew, reloadKey]);

    const lk = useMemo(() => {
        if (!lookups) return null;
        const c = !isNew && data?.invoice?.invoice_no === invoiceNo ? data?.customer : null;
        if (c && !lookups.customers.some((x) => x.id === c.id)) {
            return { ...lookups, customers: [...lookups.customers, c].sort((a, b) => a.name.localeCompare(b.name)) };
        }
        return lookups;
    }, [lookups, data, isNew, invoiceNo]);

    const current = isNew ? null : data?.invoice?.invoice_no === invoiceNo ? data : null;

    if (error === "404") {
        return (
            <div className="card not-found">
                <div className="nf-code">404</div>
                <h2>Invoice {invoiceNo} not found</h2>
                <p>It may have been deleted, or it belongs to another account.</p>
                <Link to={location.state?.from || "/task/purchases/purchase-orders"} className="btn btn-primary">Back</Link>
            </div>
        );
    }
    if (error || (!ready && lkError)) {
        return (
            <div className="alert-error" role="alert">
                {error || lkError}{" "}
                <button className="btn btn-sm" onClick={() => { refresh(); setReloadKey((n) => n + 1); }}>Try again</button>
            </div>
        );
    }
    if (!ready || (!isNew && !current)) {
        return <InvoiceSkeleton />;
    }

    return (
        <InvoiceForm
            key={`${invoiceNo}-${reloadKey}-${location.state?.scan?.scan_id || ""}`}
            lookups={lk}
            setLookups={setLookups}
            data={current}
            onReload={() => setReloadKey((n) => n + 1)}
        />
    );
}

/* =========================================================
   Form
========================================================= */
function InvoiceForm({ lookups, setLookups, data, onReload }) {
    // starts every time the page loads · skipped / closed → not again for 1 day · the Tour button shows it again
    const tour = useTour("purchase-order-detail", { auto: true });
    const navigate = useNavigate();
    const location = useLocation();
    const notify = useToast();
    const { user } = useAuth();
    const { from, to } = usePeriod();

    const inv = data?.invoice;
    const saved = !!inv;
    const pendingTicket = data?.ticket || null;
    const isBilling = String(inv?.trans_type || "").toLowerCase() === "billing";
    const isAuditor = false; // purchase orders are not audited

    const backTo = location.state?.from || "/task/purchases/purchase-orders";
    const navState = { state: { from: backTo } };

    // data from a scanned receipt (only for a new invoice)
    const scan = !saved ? location.state?.scan || null : null;
    // scanned receipt opened again (from Scanned Receipts / For Collection)
    const scanRec = saved && location.state?.fromScan ? data?.scan || null : null;
    const scanStatus = scan ? 0 : scanRec ? Number(scanRec.trans_status) : null; // same as old TransStatus
    const scanMode = scanStatus !== null;
    // split layout (fields left, file right): scanned receipts, and auditors (5 / 10) on saved invoices
    const splitView = scanMode || (isAuditor && saved);
    const scanFileId = scan?.scan_id || scanRec?.id || null;
    const scanFileName = scan?.filename || scanRec?.filename || "";
    const SCAN_LABEL = { 1: "confirmed", 2: "invalid", 3: "partially invalid" };
    // first line for a scanned receipt: the default item + its GL sales account
    const scanLine = () => {
        const item = lookups.items.find((i) => String(i.id) === String(scan?.default_item_id));
        if (!item) return blankLine();
        const accountCode = item.gl_sales_account || "";
        const acc = (lookups.sales_accounts || []).find((a) => a.account_code === accountCode);
        return {
            ...blankLine(),
            itemId: String(item.id),
            unitTypeId: item.unit_type_id,
            accountCode,
            vatType: acc ? vatTypeOfAccount(acc.account_name) : vatTypeOf(item.tax_type),
        };
    };
    const [f, setF] = useState(() =>
        inv
            ? {
                id: inv.id,
                invoiceNo: inv.invoice_no,
                documentNo: inv.document_no || "",
                date: String(inv.transaction_date || today()).slice(0, 10),
                declaredMonth: inv.declared_month_ym || String(inv.transaction_date || today()).slice(0, 7),
                customerId: inv.customer_id ? String(inv.customer_id) : "",
                currency: inv.currency || "PHP",
                exRate: Number(inv.ex_rate) || 1,
                status: inv.status_name || "UNPAID",
                auditStatus: inv.audit_status_name || "",
                remarks: inv.remarks || "",
                documentTypeId: inv.document_type_id ? String(inv.document_type_id) : "",
                accountCode: inv.account_code || "",
                attachment: inv.attachment || "",
                atcVtId: inv.atc_vt_id ? String(inv.atc_vt_id) : "",
                atcVtMonth: inv.vt_month_ym || "",
                atcItId: inv.atc_it_id ? String(inv.atc_it_id) : "",
                atcItMonth: inv.it_month_ym || "",
                discountTypeId: inv.discount_type_id ? String(inv.discount_type_id) : "",
                discountAmt: Number(inv.discount_amount) || 0,
                shippingTermId: inv.shipping_term_id ? String(inv.shipping_term_id) : "",
                paymentTermId: inv.payment_term_id ? String(inv.payment_term_id) : "",
                shipToId: inv.ship_to_id ? String(inv.ship_to_id) : "",
                deliveryMethodId: inv.delivery_method_id ? String(inv.delivery_method_id) : "",
                lines: data.lines.length
                    ? data.lines.map((l) => ({
                        itemId: l.item_id ? String(l.item_id) : "",
                        unitTypeId: l.unit_type_id,
                        qty: Number(l.quantity) || 0,
                        price: Number(l.unit_price) || 0,
                        discount: Number(l.discount_amount) || 0,
                        vatType: TAX_TYPES.includes(l.vat_type) ? l.vat_type : vatTypeOfLine(l),
                        accountCode: l.account_code || "",
                        taxTypeId: l.tax_type_id ? String(l.tax_type_id) : "",      // the Tax Type picked on this line
                        fromSaved: true,
                    }))
                    : [blankLine()],
            }
            : {
                id: null,
                invoiceNo: "",
                documentNo: scan?.document_no || "",
                date: today(),
                declaredMonth: today().slice(0, 7),
                customerId: scan?.customer_id ? String(scan.customer_id) : "",
                currency: "PHP",
                exRate: 1,
                status: "NEW",
                auditStatus: "",
                remarks: "",
                documentTypeId: "",
                accountCode: "21100",
                attachment: scan?.filename || "",
                atcVtId: "", atcVtMonth: "",
                atcItId: "", atcItMonth: "",
                discountTypeId: "",
                discountAmt: 0,
                shippingTermId: "", paymentTermId: "", shipToId: "", deliveryMethodId: "",
                lines: [scan ? scanLine() : blankLine()],
            }
    );
    const previewSrc = scanMode
        ? `/purchase-orders/scanned/${scanFileId}/file`
        : f.attachment ? `/purchase-orders/${f.id}/attachment` : "/purchase-orders/blank-attachment"; // empty → blank.pdf
    const previewName = scanMode ? scanFileName : f.attachment;
    const [errors, setErrors] = useState({});
    const [saveError, setSaveError] = useState("");
    const [saving, setSaving] = useState(false);
    const [newCustomer, setNewCustomer] = useState(null);
    const [newItem, setNewItem] = useState(null);
    const [showAudit, setShowAudit] = useState(false);
    const [showAttachment, setShowAttachment] = useState(false);
    const [showTicket, setShowTicket] = useState(false);
    const [pendingFile, setPendingFile] = useState(null);
    const [review, setReview] = useState(null);
    const [ticket, setTicket] = useState(null);
    const [confirmVoid, setConfirmVoid] = useState(false);
    const [voiding, setVoiding] = useState(false);
    const [reasonFor, setReasonFor] = useState(null);
    const [confirmPost, setConfirmPost] = useState(false);
    const [atcVTOpen, setAtcVTOpen] = useState(() => !!f.atcVtId);
    const [atcITOpen, setAtcITOpen] = useState(() => !!f.atcItId);
    const fileRef = useRef(null);
    // Attachment: files added / removed, saved on ADD / UPDATE
    const [newImages, setNewImages] = useState([]);
    const [removedFiles, setRemovedFiles] = useState([]);
    const [filesVer, setFilesVer] = useState(0);
    useEffect(() => { setNewImages([]); setRemovedFiles([]); }, [f.id]);   // another record opened
    const saveFiles = async (id) => {
        if (!newImages.length && !removedFiles.length) return;
        try {
            await commitTransFiles("purchase-orders", id, newImages, removedFiles);
        } catch (err) {
            notify(`Saved, but the attachment failed: ${err.message}`, "error");
        }
        setNewImages([]);
        setRemovedFiles([]);
        setFilesVer((v) => v + 1);
    };

    const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
    // Tax Type list = Setup → Products (GET /products-lookups → tax_types: NonVAT, VAT, VAT Exempt, VAT/VAT Exempt, …)
    const [taxTypes, setTaxTypes] = useState([]);
    useEffect(() => { apiFetch("/products-lookups").then((o) => setTaxTypes(o?.tax_types || [])).catch(() => { }); }, []);
    const taxName = (id) => taxTypes.find((t) => String(t.id) === String(id))?.name || "";
    // the item's Tax Type id (tax_type_id, else found by its name)
    const itemTaxId = (item) => {
        if (!item) return "";
        if (item.tax_type_id) return String(item.tax_type_id);
        return String(taxTypes.find((t) => String(t.name).toLowerCase() === String(item.tax_type || "").toLowerCase())?.id || "");
    };
    // a saved line with no Tax Type stored (before the column) → the Tax Type that matches its amount column
    const taxIdOfVat = (vat) => {
        const want = { vatable: /^vat$/i, nonvat: /^non[\s-]*vat$/i, exempt: /^vat[\s-]*exempt$/i, zero: /^zero[\s-]*rated$/i }[vat];
        return want ? String(taxTypes.find((t) => want.test(String(t.name).trim()))?.id || "") : "";
    };
    // the line's own Tax Type first (the item's is only the default)
    const lineTaxId = (l) => l.taxTypeId || (l.fromSaved ? taxIdOfVat(l.vatType) : "") || itemTaxId(itemsById[l.itemId]);

    // Discount Type = Setup → Discount List (GET /discount-list: description · value %)
    const [discounts, setDiscounts] = useState([]);
    const loadDiscounts = () => apiFetch("/discount-list").then((r) => { const list = Array.isArray(r) ? r : []; setDiscounts(list); return list; });
    useEffect(() => { loadDiscounts().catch(() => { }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const [newDiscount, setNewDiscount] = useState(null);   // "+ New Discount" from the Discount Type dropdown (typed text)
    const rateOf = (id) => {
        const d = discounts.find((x) => String(x.id) === String(id));
        return d ? (Number(d.value) || 0) / 100 : 0;
    };
    const discountRate = rateOf(f.discountTypeId);
    // line discount = line amount before discount (net of VAT, like the old SubTotal) × rate
    const discountFor = (l, rate) => {
        if (!(rate > 0) || !l.itemId) return 0;
        const c = lineCalc({ ...l, discount: 0 });
        return r4((c.netOfVat + c.vatExempt + c.nonVat + c.zeroRated) * rate);
    };
    const pickDiscount = (id) => {
        const rate = rateOf(id);
        setF((x) => ({ ...x, discountTypeId: id, lines: x.lines.map((l) => ({ ...l, discount: discountFor(l, rate) })) }));
    };

    const setLine = (i, patch) => setF((x) => ({ ...x, lines: x.lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)) }));

    // no tickets any more: an old pending ticket doesn't lock the PO
    const locked = /VOID|CANCEL|CLOSED/i.test(f.status) || (scanMode && scanStatus !== 0 && scanStatus !== 4);
    // partly received (some, not all) → FORCE CLOSE: the rest won't be received
    const receipt = data?.receipt || null;
    const canForceClose = saved && !locked && (/PARTIAL/i.test(f.status) || (!!receipt && receipt.received > 0 && receipt.left > 0));
    const [confirmClose, setConfirmClose] = useState(false);
    const [showLogs, setShowLogs] = useState(false);
    const [paying, setPaying] = useState(false);   // Advance Payment (same popup as Pay Bill)
    const [closing, setClosing] = useState(false);
    const forceClose = async () => {
        setClosing(true);
        try {
            const r = await apiFetch(`/purchase-orders/${f.id}/force-close`, { method: "POST" });
            notify(r.message);
            setConfirmClose(false);
            onReload();
        } catch (e) {
            notify(e.message || "Couldn't force close the purchase order.", "error");
            setConfirmClose(false);
        } finally {
            setClosing(false);
        }
    };
    const calc = invoiceCalc(f, lookups.atc);

    /* ---------- Shipping Terms · Payment Terms · Ship To · Delivery Method (per client, + Add New) ---------- */
    const [terms, setTerms] = useState({ shipping_terms: [], payment_terms: [], ship_to: [], delivery_methods: [] });
    const [newTerm, setNewTerm] = useState(null);   // { kind, field, label, name }
    useEffect(() => {
        apiFetch("/purchase-orders/terms").then((r) => setTerms((t) => ({ ...t, ...r }))).catch(() => { });
    }, []);
    const termOpts = (kind) => [{ value: "", label: "— None —" }, ...(terms[kind] || []).map((x) => ({ value: String(x.id), label: x.name }))];
    const termSelect = (kind, field, label) => (
        <SearchSelect value={f[field]} onChange={(v) => set(field, v)} options={termOpts(kind)} aria-label={label}
            onAddNew={(typed) => setNewTerm({ kind, field, label, name: typed || "" })} addNewLabel={`New ${label}`} />
    );

    const itemsById = useMemo(() => Object.fromEntries(lookups.items.map((i) => [String(i.id), i])), [lookups.items]);
    const salesAccounts = lookups.sales_accounts || [];
    const cust = lookups.customers.find((c) => String(c.id) === String(f.customerId));

    /* ---------- PRINT: PURCHASE ORDER FORM (PDF from the server, shown in a popup like the other prints) ---------- */
    const [printing, setPrinting] = useState(false);
    const [pdf, setPdf] = useState(null); // { url, name }
    const [sending, setSending] = useState(false); // "Send via" popup
    const printPo = async () => {
        if (!f.invoiceNo) return;
        setPrinting(true);
        try {
            const blob = await apiBlob(`/print/purchase-order/${encodeURIComponent(f.invoiceNo)}`);
            setPdf({ url: URL.createObjectURL(new Blob([blob], { type: "application/pdf" })), name: `PURCHASE-ORDER-${f.invoiceNo}.pdf` });
        } catch (e) {
            notify(e.message || "Couldn't print the purchase order.", "error");
        } finally {
            setPrinting(false);
        }
    };
    const closePdf = () => { if (pdf) URL.revokeObjectURL(pdf.url); setPdf(null); };
    const savePdf = () => {
        const a = Object.assign(document.createElement("a"), { href: pdf.url, download: pdf.name });
        document.body.append(a);
        a.click();
        a.remove();
    };

    const attachmentName = pendingFile?.name || f.attachment || "";
    const hasAttachment = !!attachmentName;

    /* ---------- previous / next invoice (auditors only) ---------- */
    const [nav, setNav] = useState({ prev: null, next: null });
    useEffect(() => {
        if (!isAuditor || !inv?.invoice_no) return;
        apiFetch(`/purchase-orders/invoice/${encodeURIComponent(inv.invoice_no)}/neighbors?from=${from.slice(0, 7)}&to=${to.slice(0, 7)}`)
            .then(setNav)
            .catch(() => setNav({ prev: null, next: null }));
    }, [isAuditor, inv?.invoice_no, from, to]);
    const goTo = (no) => no && navigate(`/task/purchases/purchase-orders/${encodeURIComponent(no)}`, navState);

    /* ---------- dropdown options ---------- */
    const customerOpts = [
        { value: "", label: "— None —" },
        ...lookups.customers.map((c) => ({ value: String(c.id), label: c.name, hint: [c.tin, c.branch_code].filter(Boolean).join(" · ") })),
    ];
    const itemOpts = lookups.items.map((i) => ({ value: String(i.id), label: `${i.description}` }));
    const accountOpts = salesAccounts.map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` }));
    // "+ New Account" from an Accounts dropdown: row null = the header Accounts · a number = that line
    const [newAccount, setNewAccount] = useState(null);
    const debitOpts = [
        { value: "", label: "— None —" },
        ...lookups.accounts
            .filter((a) => String(a.account_code).startsWith("2"))
            .map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` })),
    ];
    const docOpts = [{ value: "", label: "— None —" }, ...lookups.document_types.map((d) => ({ value: String(d.id), label: d.name }))];
    const atcOpts = [
        { value: "", label: "None" },
        ...lookups.atc.map((a) => ({
            value: String(a.id),
            label: `${a.name} (${(atcRate(a) * 100).toFixed(2).replace(/\.00$/, "")}%)`,
        })),
    ];
    const discountOpts = [
        { value: "", label: "None" },
        { value: "1", label: "Senior Citizen" },
        { value: "2", label: "PWD" },
        { value: "3", label: "Others" },
    ];

    /* ---------- lines ---------- */
    // amount column of a line: an Exempt / Zero / Non-VAT account decides, else the line's Tax Type (mixed → Net of VAT)
    const vatTypeForAccount = (code, fallback) => {
        const acc = salesAccounts.find((a) => a.account_code === code);
        const byAccount = acc ? vatTypeOfAccount(acc.account_name) : "vatable";
        return byAccount !== "vatable" ? byAccount : fallback;
    };

    const applyItem = (i, item) => {
        const accountCode = item.gl_sales_account || f.lines[i]?.accountCode || accountOpts[0]?.value || "";
        setLine(i, {
            itemId: String(item.id),
            unitTypeId: item.unit_type_id,
            price: 0,
            accountCode,
            taxTypeId: itemTaxId(item), // default = the item's Tax Type
            vatType: vatTypeForAccount(accountCode, vatTypeOf(item.tax_type)),
        });
    };

    const pickItem = (i, id) => {
        setErrors((e) => ({ ...e, [`line${i}`]: undefined }));
        const item = itemsById[id];
        if (item) applyItem(i, item);
    };

    const changeLine = (i, patch) => {
        const line = f.lines[i] || {};
        if ("taxTypeId" in patch || "accountCode" in patch) {
            const code = "accountCode" in patch ? patch.accountCode : line.accountCode;
            const tid = "taxTypeId" in patch ? patch.taxTypeId : lineTaxId(line);
            const byTax = tid ? vatTypeOf(taxName(tid)) : vatTypeOf(itemsById[line.itemId]?.tax_type);
            patch = { ...patch, vatType: vatTypeForAccount(code, byTax) };
        }
        setLine(i, patch);
    };

    const addItem = () => setF((x) => ({ ...x, lines: [...x.lines, blankLine()] }));
    const removeItem = (i) => setF((x) => ({ ...x, lines: x.lines.length > 1 ? x.lines.filter((_, idx) => idx !== i) : [blankLine()] }));

    const onPickFile = (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) return notify("File is too big (max 10 MB).", "error");
        setPendingFile(file);
    };

    /* ---------- save ---------- */
    const validate = ({ allowZeroPrice = false } = {}) => {
        const e = {};
        if (!f.customerId) e.customerId = "Vendor is required.";
        if (!f.date) e.date = "PO Date is required.";
        if (!/^\d{4}-\d{2}$/.test(f.declaredMonth)) e.declaredMonth = "Declared Month is required.";
        if (!String(f.documentNo || "").trim()) e.documentNo = "PO Number is required.";
        if (!String(f.accountCode || "").trim()) e.accountCode = "Cash / Bank / AP Account is required.";

        const lockedMonths = []; // a PO has no declared month
        if (
            lockedMonths.includes(f.declaredMonth) ||
            (f.atcVtId && lockedMonths.includes(f.atcVtMonth)) ||
            (f.atcItId && lockedMonths.includes(f.atcItMonth))
        ) {
            e.declaredMonth = "Declared Month is disabled.";
        }

        if (f.lines.filter((l) => l.itemId).length === 0) e.lines = "At least one item is required.";
        f.lines.forEach((l, i) => {
            if (!l.itemId) return;
            if (!allowZeroPrice && !(Number(l.price) > 0)) e[`line${i}`] = "Price must be greater than 0.";
        });

        setErrors(e);
        return Object.keys(e).length === 0;
    };

    const buildBody = () => ({
        customer_id: f.customerId ? Number(f.customerId) : null,
        transaction_date: f.date,
        declared_month: f.declaredMonth,
        document_no: f.documentNo || null,
        document_type_id: f.documentTypeId ? Number(f.documentTypeId) : null,
        account_code: f.accountCode || null,
        currency: f.currency,
        ex_rate: Number(f.exRate),
        remarks: f.remarks || null,
        mobile_transaction_id: scan?.scan_id || null,
        attachment: scan?.filename || null,
        atc_vt_id: f.atcVtId ? Number(f.atcVtId) : null,
        atc_it_id: f.atcItId ? Number(f.atcItId) : null,
        vt_month: f.atcVtId && f.atcVtMonth ? f.atcVtMonth : null,
        it_month: f.atcItId && f.atcItMonth ? f.atcItMonth : null,
        discount_type_id: f.discountTypeId ? Number(f.discountTypeId) : null,
        shipping_term_id: f.shippingTermId ? Number(f.shippingTermId) : null,
        payment_term_id: f.paymentTermId ? Number(f.paymentTermId) : null,
        ship_to_id: f.shipToId ? Number(f.shipToId) : null,
        delivery_method_id: f.deliveryMethodId ? Number(f.deliveryMethodId) : null,
        sub_total: calc.subTotal,
        "2307_vt": calc.wtaxVT,
        "2307_it": calc.wtaxIT,
        discount_amount: calc.discount,
        total: calc.total,
        grand_total: calc.grandTotal,
        lines: f.lines.filter((l) => l.itemId).map((l) => ({
            item_id: Number(l.itemId),
            unit_type_id: l.unitTypeId || null,
            qty: Number(l.qty),
            price: Number(l.price),
            discount: Number(l.discount) || 0,
            vat_type: l.vatType,
            account_code: l.accountCode || null,
            tax_type_id: lineTaxId(l) ? Number(lineTaxId(l)) : null,
        })),
    });

    const save = () => {
        setSaveError("");
        if (!validate()) return setSaveError("Please fix the highlighted fields.");
        // saved PO → updated directly (no ticket / admin approval)
        setReview(buildBody());
    };

    const submitNew = async () => {
        setSaving(true);
        // saved PO: PUT /purchase-orders/{id} (direct update, no ticket)
        if (saved) {
            try {
                const res = await apiFetch(`/purchase-orders/${f.id}`, { method: "PUT", body: JSON.stringify(review) });
                await saveFiles(f.id);
                if (pendingFile) {
                    try {
                        await apiUpload(`/purchase-orders/${f.id}/attachment`, pendingFile);
                    } catch (err) {
                        notify(`Purchase order updated, but the attachment failed: ${err.message}`, "error");
                    }
                }
                notify(res.message || `${f.invoiceNo || "Purchase order"} updated`);
                setReview(null);
                setPendingFile(null);
                onReload();
            } catch (e) {
                setSaveError(e.message || "Couldn't update the purchase order.");
                setReview(null);
            } finally {
                setSaving(false);
            }
            return;
        }
        try {
            const res = await apiFetch("/purchase-orders", { method: "POST", body: JSON.stringify(review) });
            await saveFiles(res.id);
            if (pendingFile) {
                try {
                    await apiUpload(`/purchase-orders/${res.id}/attachment`, pendingFile);
                } catch (err) {
                    notify(`Invoice saved, but the attachment failed: ${err.message}`, "error");
                }
            }
            notify(`${res.invoice_no} saved`);
            setReview(null);
            setPendingFile(null);
            navigate(`/task/purchases/purchase-orders/${encodeURIComponent(res.invoice_no)}`, { replace: true, ...navState });
        } catch (e) {
            setSaveError(e.message || "Couldn't save the invoice.");
            setReview(null);
        } finally {
            setSaving(false);
        }
    };

    const submitTicket = async (remarks) => {
        const form = new FormData();
        form.append("data", JSON.stringify({ ...ticket, ticket_remarks: remarks }));
        if (pendingFile) form.append("attachment", pendingFile);

        const res = await apiForm(`/purchase-orders/${f.id}/ticket`, form);
        if (ticket.action === "EDIT") await saveFiles(f.id);
        notify(`${res.message} (${res.ticket_no}) – waiting for admin approval`);
        setTicket(null);
        setPendingFile(null);
        onReload();
    };

    // VOID a saved PO directly (POST /purchase-orders/{id}/void) – no ticket / admin approval
    const voidPo = async () => {
        setVoiding(true);
        try {
            const r = await apiFetch(`/purchase-orders/${f.id}/void`, { method: "POST" });
            notify(r?.message || `${f.invoiceNo} voided`);
            setConfirmVoid(false);
            onReload();
        } catch (e) {
            notify(e.message || "Couldn't void the purchase order.", "error");
            setConfirmVoid(false);
        } finally {
            setVoiding(false);
        }
    };

    // FOR PAYMENT (scan): same review + save, but listed under For Payment
    const forPayment = () => {
        setSaveError("");
        if (!validate()) return setSaveError("Please fix the highlighted fields.");
        setReview({ ...buildBody(), trans_type: "billing" });
    };
    // INVALID / PARTIAL INVALID (reason popup) and CANCEL (no price needed)
    const markInvalid = (action) => {
        setSaveError("");
        if (!validate({ allowZeroPrice: action === "cancel" })) return setSaveError("Please fix the highlighted fields.");
        if (action === "cancel") {
            setReview({ ...buildBody(), trans_type: "invalid", scan_action: "cancel" });
        } else {
            setReasonFor(action); // ask for the reason first
        }
    };

    const submitReason = (reason) => {
        setReview({ ...buildBody(), trans_type: "invalid", scan_action: reasonFor, invalid_reason: reason });
        setReasonFor(null);
    };
    // POST (Partially Invalid → posted)
    const postInvoice = async () => {
        setSaving(true);
        try {
            const res = await apiFetch(`/purchase-orders/${f.id}/post`, { method: "POST" });
            notify(res.message);
            setConfirmPost(false);
            navigate(backTo);
        } catch (e) {
            notify(e.message || "Couldn't post the invoice.", "error");
            setConfirmPost(false);
        } finally {
            setSaving(false);
        }
    };
    // Transfer (scan): move the receipt to Sales or Expense
    const transfer = async (type) => {
        try {
            await apiFetch(`/purchase-orders/scanned/${scan.scan_id}/transfer`, {
                method: "POST",
                body: JSON.stringify({ trans_type: type }),
            });
            notify(`Receipt moved to ${{ "sales": "Sales", "expenses": "Expense" }[type] || type}`);
            navigate(backTo);
        } catch (e) {
            notify(e.message || "Couldn't transfer the receipt.", "error");
        }
    };

    const err = (k) => (errors[k] ? "bad" : "");

    return (
        <>
            <PageTour open={tour.open} onClose={tour.close} steps={PO_DETAIL_TOUR} />
            <div className="inv-shell">
                <section className="card inv-card">
                    {/* ---------- fixed header ---------- */}
                    <header className="inv-head">
                        <h2>Purchase Order</h2>
                        {isAuditor && f.auditStatus && <Badge tone={auditTone(f.auditStatus)}>{f.auditStatus}</Badge>}
                        <div className="inv-head-right">
                            {!isBilling && isAuditor && saved && (
                                <>
                                    <button type="button" className="btn btn-audit btn-sm inv-head-audit" onClick={() => setShowAudit(true)}>
                                        <Icon name="check" size={15} /> Audit
                                    </button>
                                    <div className="inv-nav" role="group" aria-label="Browse invoices">
                                        <button
                                            type="button"
                                            className="icon-btn"
                                            onClick={() => goTo(nav.prev)}
                                            disabled={!nav.prev}
                                            aria-label="Previous invoice"
                                            title={nav.prev ? `Previous: ${nav.prev}` : "No previous invoice"}
                                        >
                                            <Icon name="chevron" size={18} style={{ transform: "rotate(180deg)" }} />
                                        </button>
                                        <button
                                            type="button"
                                            className="icon-btn"
                                            onClick={() => goTo(nav.next)}
                                            disabled={!nav.next}
                                            aria-label="Next invoice"
                                            title={nav.next ? `Next: ${nav.next}` : "No next invoice"}
                                        >
                                            <Icon name="chevron" size={18} />
                                        </button>
                                    </div>
                                </>
                            )}
                            <button type="button" className="btn btn-sm" onClick={tour.start} title="A short tour of this page">Tour</button>
                            <button className="icon-btn ghost" onClick={() => navigate(backTo)} aria-label="Close">
                                <Icon name="x" />
                            </button>
                        </div>
                    </header>

                    {/* ---------- scrollable body ---------- */}
                    <div className="inv-body">
                        {false && pendingTicket ? (   /* tickets removed – banner hidden */
                            <div className="inv-banner ticket-banner">
                                <span>
                                    Ticket <strong>{pendingTicket.ticket_no}</strong> is pending admin approval. This purchase order can't be edited until it's approved.
                                </span>
                                <button type="button" className="btn btn-sm" onClick={() => setShowTicket(true)}>View ticket</button>
                            </div>
                        ) : scanMode && SCAN_LABEL[scanStatus] ? (
                            <div className="inv-banner">This receipt is <strong>{SCAN_LABEL[scanStatus]}</strong> and can't be edited.</div>
                        ) : locked && (
                            <div className="inv-banner">
                                This purchase order is <strong>{f.status.toLowerCase()}</strong> and can't be edited.
                            </div>
                        )}
                        {saveError && <div className="alert-error inv-alert" role="alert">{saveError}</div>}

                        <fieldset className="inv-fields" disabled={locked || saving}>
                            {/* scan: fields on the left, receipt on the right */}
                            <div className={splitView ? "inv-top inv-top-scan" : "inv-top"}>
                                {splitView && <ScanFrame src={previewSrc} name={previewName} />}
                                <div className="inv-col">
                                    <Row label="Vendor" required error={errors.customerId}>
                                        <SearchSelect
                                            value={f.customerId}
                                            onChange={(v) => set("customerId", v)}
                                            options={customerOpts}
                                            onAddNew={(typed) => setNewCustomer(typed)}
                                            addNewLabel="New Vendor"
                                            searchPlaceholder="Search name or TIN..."
                                            aria-label="Vendor"
                                        />
                                    </Row>
                                    <Row label=""><input className="input" readOnly value={cust?.address || ""} aria-label="Address" /></Row>
                                    {/* City / Country and Branch Code: hidden */}
                                    <Row label="TIN"><input className="input" readOnly value={cust?.tin || ""} /></Row>
                                    <Row label="Payment Terms">{termSelect("payment_terms", "paymentTermId", "Payment Terms")}</Row>
                                    <Row label="Shipping Terms">{termSelect("shipping_terms", "shippingTermId", "Shipping Terms")}</Row>
                                </div>

                                <div className="inv-col">
                                    <Row label="PO Date" required error={errors.date}>
                                        <input type="date" className={`input ${err("date")}`} value={f.date} onChange={(e) => set("date", e.target.value)} />
                                    </Row>
                                    <Row label="Currency">
                                        <SearchSelect value={f.currency} onChange={(v) => set("currency", v)} options={CURRENCY_OPTS} aria-label="Currency" />
                                    </Row>
                                    <Row label="Exchange Rate" error={errors.exRate}>
                                        <input type="number" step="0.0001" min="0" className={`input ta-right ${err("exRate")}`} value={f.exRate} onChange={(e) => set("exRate", e.target.value)} />
                                    </Row>
                                    <Row label="PO Status">
                                        <input className="input" readOnly value={String(f.status).toUpperCase()} />
                                    </Row>
                                    <Row label="Remarks">
                                        <input className="input" maxLength={255} value={f.remarks} onChange={(e) => set("remarks", e.target.value)} />
                                    </Row>
                                </div>

                                <div className="inv-col">
                                    {/* Generated No and Document Type: hidden (still saved) */}
                                    <Row label="PO Number" required error={errors.documentNo}>
                                        <input className={`input ${err("documentNo")}`} maxLength={100} value={f.documentNo} onChange={(e) => set("documentNo", e.target.value)} />
                                    </Row>
                                    <Row label="Ship To">{termSelect("ship_to", "shipToId", "Ship To")}</Row>
                                    <Row label="Delivery Method">{termSelect("delivery_methods", "deliveryMethodId", "Delivery Method")}</Row>
                                    <Row label="Cash / Bank / AP" required error={errors.accountCode}>
                                        <div className={err("accountCode")}>
                                            <SearchSelect value={f.accountCode} onChange={(v) => set("accountCode", v)} options={debitOpts} aria-label="Cash / Bank / AP Account"
                                                onAddNew={(typed) => setNewAccount({ row: null, name: typed || "" })} addNewLabel="New Account" />
                                        </div>
                                    </Row>
                                    <Row label="Attachment" as="div">
                                        {scan ? (
                                            <div className="inv-file">
                                                {!scan && (
                                                    <button type="button" className="inv-file-btn" onClick={() => fileRef.current?.click()}>Browse</button>
                                                )}
                                                {hasAttachment ? (
                                                    <button type="button" className="inv-file-name inv-file-link" onClick={() => setShowAttachment(true)} title="View attachment">
                                                        {attachmentName}
                                                    </button>
                                                ) : (
                                                    <span className="inv-file-name">No file chosen</span>
                                                )}
                                                {pendingFile && (
                                                    <button type="button" className="inv-icon danger" onClick={() => setPendingFile(null)} aria-label="Remove new file">
                                                        <Icon name="x" size={16} />
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    className="inv-icon"
                                                    onClick={() => setShowAttachment(true)}
                                                    disabled={!hasAttachment}
                                                    aria-label="View attachment"
                                                    title={hasAttachment ? "View attachment" : "No attachment"}
                                                >
                                                    <Icon name="fileText" size={16} />
                                                </button>
                                                <input ref={fileRef} type="file" hidden accept=".pdf,.doc,.docx,.xls,.xlsx,image/*" onChange={onPickFile} />
                                            </div>
                                        ) : (
                                            <TransImages key={`${f.id || "new"}-${filesVer}`} module="purchase-orders" transId={f.id || null} pending={newImages} setPending={setNewImages} removed={removedFiles} setRemoved={setRemovedFiles} />
                                        )}
                                    </Row>
                                </div>
                            </div>

                            <div className="inv-lines">
                                <InvoiceGrid
                                    lines={f.lines}
                                    errors={errors}
                                    itemsById={itemsById}
                                    itemOpts={itemOpts}
                                    accountOpts={accountOpts}
                                    onChange={changeLine}
                                    taxOpts={[{ value: "", label: "— None —" }, ...taxTypes.map((t) => ({ value: String(t.id), label: t.name }))]}
                                    lineTaxId={lineTaxId}
                                    onAddRow={addItem}
                                    onRemove={removeItem}
                                    onItemPick={pickItem}
                                    onNewItem={(row, typed) => setNewItem({ row, name: typed })}
                                    onNewAccount={(row, typed) => setNewAccount({ row, name: typed || "" })}
                                />
                                {(errors.lines || Object.keys(errors).some((k) => k.startsWith("line") && errors[k])) && (
                                    <div className="field-error inv-line-errors">
                                        {errors.lines ||
                                            Object.entries(errors)
                                                .filter(([k, v]) => k.startsWith("line") && v)
                                                .map(([k, v]) => `Row ${Number(k.slice(4)) + 1}: ${v}`)
                                                .join("  ·  ")}
                                    </div>
                                )}
                            </div>

                            <div className="inv-summary">
                                {/* Sub Total · ATC / 2307 · Discount · Input VAT: hidden only (still computed and saved) */}
                                <div style={{ display: "none" }}>
                                    <SumRow label="Sub Total"><input className="input ta-right" readOnly value={num4(calc.subTotal)} /></SumRow>

                                    {!atcVTOpen ? (
                                        <div className="inv-sum-row">
                                            <span></span>
                                            <button type="button" className="inv-apply-atc" onClick={() => setAtcVTOpen(true)}>+ Apply ATC (VT/PT)</button>
                                        </div>
                                    ) : (
                                        <>
                                            <SumRow label="ATC (VT/PT)">
                                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                                    <SearchSelect value={f.atcVtId} onChange={(v) => set("atcVtId", v)} options={atcOpts} aria-label="ATC (VT/PT)" />
                                                    <button
                                                        type="button"
                                                        className="inv-icon danger"
                                                        onClick={() => { setAtcVTOpen(false); set("atcVtId", ""); set("atcVtMonth", ""); }}
                                                        aria-label="Remove ATC (VT/PT)"
                                                    >
                                                        <Icon name="x" size={16} />
                                                    </button>
                                                </div>
                                            </SumRow>
                                            <SumRow label="2307 (VT/PT)"><input className="input ta-right" readOnly value={num4(calc.wtaxVT)} /></SumRow>
                                            <SumRow label="2307 (VT/PT) Declared Month">
                                                <input type="month" className="input" value={f.atcVtMonth} onChange={(e) => set("atcVtMonth", e.target.value)} disabled={!f.atcVtId} />
                                            </SumRow>
                                        </>
                                    )}

                                    {!atcITOpen ? (
                                        <div className="inv-sum-row">
                                            <span></span>
                                            <button type="button" className="inv-apply-atc" onClick={() => setAtcITOpen(true)}>+ Apply ATC (IT)</button>
                                        </div>
                                    ) : (
                                        <>
                                            <SumRow label="ATC (IT)">
                                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                                    <SearchSelect value={f.atcItId} onChange={(v) => set("atcItId", v)} options={atcOpts} aria-label="ATC (IT)" />
                                                    <button
                                                        type="button"
                                                        className="inv-icon danger"
                                                        onClick={() => { setAtcITOpen(false); set("atcItId", ""); set("atcItMonth", ""); }}
                                                        aria-label="Remove ATC (IT)"
                                                    >
                                                        <Icon name="x" size={16} />
                                                    </button>
                                                </div>
                                            </SumRow>
                                            <SumRow label="2307 (IT)"><input className="input ta-right" readOnly value={num4(calc.wtaxIT)} /></SumRow>
                                            <SumRow label="2307 (IT) Declared Month">
                                                <input type="month" className="input" value={f.atcItMonth} onChange={(e) => set("atcItMonth", e.target.value)} disabled={!f.atcItId} />
                                            </SumRow>
                                        </>
                                    )}
                                    <SumRow label="Discount Type">
                                        <SearchSelect value={f.discountTypeId} onChange={(v) => set("discountTypeId", v)} options={discountOpts} aria-label="Discount Type" />
                                    </SumRow>
                                    <SumRow label="Discount Amt" error={errors.discountAmt}>
                                        <input className="input ta-right" readOnly value={num4(calc.discount)} />
                                    </SumRow>
                                    <SumRow label="Input VAT"><input className="input ta-right" readOnly value={num4(calc.outputVat)} /></SumRow>
                                </div>
                                {/* Net of VAT + Input VAT = Total */}
                                <SumRow label="Net of VAT"><input className="input ta-right" readOnly value={num4(calc.subTotal)} /></SumRow>
                                <SumRow label="Input VAT"><input className="input ta-right" readOnly value={num4(calc.outputVat)} /></SumRow>
                                {/* <SumRow label="Total"><input className="input ta-right inv-total" readOnly value={num4(calc.total)} /></SumRow> */}
                                <SumRow label="Total"><input className="input ta-right inv-total" readOnly value={num4(calc.grandTotal)} /></SumRow>
                            </div>
                        </fieldset>
                    </div>
                </section>

                {/* ---------- fixed footer ---------- */}
                {/* ---------- fixed footer ---------- */}
                <div className="inv-actions">
                    {scanMode ? (
                        /* same as old ButtonScanAttribute(TransStatus) */
                        <>
                            {scanStatus === 0 && <TransferMenu onPick={transfer} disabled={saving} />}
                            <button className="btn" onClick={() => navigate(backTo)}>Close</button>
                            {scanStatus === 3 && (
                                <button className="btn btn-primary" onClick={() => setConfirmPost(true)} disabled={saving}>
                                    {saving ? "POSTING…" : "POST"}
                                </button>
                            )}
                            {(scanStatus === 0 || scanStatus === 4) && (
                                <>
                                    <button className="btn btn-info" onClick={() => setNewCustomer("")} disabled={saving}>ADD VENDOR</button>
                                    <button className="btn btn-info" onClick={addItem} disabled={saving}>ADD ITEM</button>
                                </>
                            )}

                            {scanStatus === 0 && (
                                <>
                                    <button className="btn btn-info" onClick={() => markInvalid("invalid")} disabled={saving}>INVALID</button>
                                    <button className="btn btn-info" onClick={() => markInvalid("partial_invalid")} disabled={saving}>PARTIAL INVALID</button>
                                    <button className="btn btn-info" onClick={() => markInvalid("cancel")} disabled={saving}>CANCEL</button>
                                    <button className="btn btn-info" onClick={forPayment} disabled={saving}>FOR PAYMENT</button>
                                    <button className="btn btn-info" disabled title="Coming soon">PAY BILL</button>
                                </>
                            )}

                            {(scanStatus === 0 || scanStatus === 4) && (
                                <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? "SAVING…" : "SAVE"}</button>
                            )}
                        </>
                    ) : (
                        /* purchase order */
                        <>
                            <button className="btn" onClick={() => navigate(backTo)}>Close</button>
                            <button className="btn btn-warning" disabled={!saved || locked || voiding} onClick={() => setConfirmVoid(true)}>{voiding ? "VOIDING…" : "VOID"}</button>
                            {canForceClose && (
                                <button className="btn btn-danger" onClick={() => setConfirmClose(true)} disabled={closing}
                                    title={receipt?.received > 0 ? `${receipt.received} of ${receipt.ordered} received · ${receipt.left} left` : "Close this partly received PO"}>
                                    {closing ? "CLOSING…" : "FORCE CLOSE"}
                                </button>
                            )}
                            <button className="btn btn-info" onClick={() => setShowLogs(true)} disabled={!saved}>LOGS</button>
                            <button className="btn btn-info" onClick={() => setPaying(true)} disabled={!saved || /VOID|CANCEL/i.test(f.status)}
                                title={saved ? "Pay this PO in advance (same as Pay Bill)" : "Save the purchase order first"}>ADVANCE PAYMENT</button>
                            <button className="btn btn-info" onClick={addItem} disabled={locked || saving}>ADD ITEM</button>
                            <button className="btn btn-info" onClick={printPo} disabled={!saved || printing} title={saved ? "Print the purchase order" : "Save the purchase order first"}>{printing ? "PRINTING…" : "PRINT"}</button>
                            <button
                                className="btn btn-primary inv-actions-left"
                                onClick={() => navigate("/task/purchases/purchase-orders/new", navState)}
                                disabled={!saved}
                                title={saved ? "Start a new purchase order" : "You're already on a new purchase order"}
                            >
                                <Icon name="plus" size={16} /> Add New Purchase Order
                            </button>
                            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "SAVING…" : "SAVE"}</button>
                        </>
                    )}
                </div>
            </div>

            {/* ---------- dialogs ---------- */}
            {paying && (
                <PayBillModal
                    type="po"
                    invoiceNo={f.invoiceNo}
                    accounts={lookups.accounts || []}
                    onClose={() => setPaying(false)}
                    onDone={() => { setPaying(false); onReload?.(); }}
                />
            )}
            {confirmVoid && (
                <ConfirmDialog
                    title={`Void ${f.invoiceNo}?`}
                    message="The purchase order will be voided right away and can't be edited or received after this."
                    confirmLabel={voiding ? "Voiding…" : "Void"}
                    onCancel={() => !voiding && setConfirmVoid(false)}
                    onConfirm={voidPo}
                />
            )}
            {showLogs && <PoLogsModal poNumber={f.invoiceNo} onClose={() => setShowLogs(false)} />}
            {confirmClose && (
                <ConfirmDialog
                    title={`Force close ${f.invoiceNo}?`}
                    message={receipt?.received > 0
                        ? `${receipt.received} of ${receipt.ordered} received. The remaining ${receipt.left} will not be received anymore and the PO can't be edited.`
                        : "What is left on this PO will not be received anymore and the PO can't be edited."}
                    confirmLabel="Force Close"
                    onCancel={() => setConfirmClose(false)}
                    onConfirm={forceClose}
                />
            )}
            {pdf && (
                <Modal
                    title={`Purchase Order · ${f.documentNo || f.invoiceNo}`}
                    onClose={closePdf}
                    size="xxlg"
                    footer={
                        <>
                            <button className="btn" onClick={closePdf}>Close</button>
                            <button className="btn" onClick={() => setSending(true)}>Send via…</button>
                            <button className="btn btn-primary" onClick={savePdf}>Download PDF</button>
                        </>
                    }
                >
                    <iframe className="es-pdf" src={pdf.url} title={pdf.name} style={{ width: "100%", height: "calc(100vh - 220px)", minHeight: 420, border: 0 }} />
                </Modal>
            )}
            {pdf && sending && (
                <SendPoModal
                    poNumber={f.invoiceNo}
                    vendorId={f.customerId}
                    label={f.documentNo || f.invoiceNo}
                    vendor={cust?.name || ""}
                    vendorEmail={cust?.email || cust?.email_address || ""}
                    pdf={pdf}
                    onClose={() => setSending(false)}
                />
            )}
            {showAudit && (
                <AuditModal
                    invoiceId={f.id}
                    invoiceNo={f.invoiceNo}
                    statuses={lookups.audit_statuses || []}
                    current={inv?.audit_status_id}
                    currentRemarks={inv?.audit_remarks || ""}
                    onClose={() => setShowAudit(false)}
                    onSaved={() => {
                        setShowAudit(false);
                        notify(`${f.invoiceNo} audit saved`);
                        onReload();
                    }}
                />
            )}

            {newTerm && (
                <TermModal term={newTerm} onClose={() => setNewTerm(null)}
                    onSaved={(row) => {
                        setTerms((t) => ({ ...t, [newTerm.kind]: [...(t[newTerm.kind] || []).filter((x) => x.id !== row.id), row].sort((a, b) => a.name.localeCompare(b.name)) }));
                        set(newTerm.field, String(row.id));
                        notify(`${newTerm.label} added`);
                        setNewTerm(null);
                    }} />
            )}

            {newCustomer !== null && (
                <ContactForm
                    userType="Vendor"
                    record={null}
                    defaultName={newCustomer}
                    onClose={() => setNewCustomer(null)}
                    onSave={async (body) => {
                        const res = await apiFetch("/contacts/vendor", { method: "POST", body: JSON.stringify(body) });
                        const c = {
                            id: res.id,
                            name: body.name,
                            tin: body.tin,
                            branch_code: body.branch_code,
                            address: body.address,
                            city_country: body.city_country,
                        };
                        setLookups((lk) => ({ ...lk, customers: [...lk.customers, c].sort((a, b) => a.name.localeCompare(b.name)) }));
                        set("customerId", String(res.id));
                        notify(res.message);
                        setNewCustomer(null);
                    }}
                />
            )}

            {newAccount && (
                <NewAccountPopup
                    name={newAccount.name}
                    current={newAccount.row === null ? f.accountCode : f.lines[newAccount.row]?.accountCode}
                    prefix={newAccount.row === null ? "2" : "5"}
                    onClose={() => setNewAccount(null)}
                    onAdded={(acc) => {
                        // shows in the account dropdowns right away, and is picked where it was added
                        const row = { account_code: acc.code, account_name: acc.name, root_name: acc.parent || "1" };
                        setLookups((lk) => ({
                            ...lk,
                            accounts: [...(lk.accounts || []), row],
                            ...(newAccount.row !== null ? { sales_accounts: [...(lk.sales_accounts || []), row] } : {}),
                        }));
                        if (newAccount.row === null) set("accountCode", acc.code);
                        else changeLine(newAccount.row, { accountCode: acc.code });
                        setNewAccount(null);
                    }}
                />
            )}

            {newItem && (
                <ProductForm
                    record={null}
                    defaultName={newItem.name}
                    accounts={lookups.accounts || []}
                    onClose={() => setNewItem(null)}
                    onSaved={(res, data) => {
                        if (res.image_error) notify(res.image_error, "error");
                        const first = data.units?.[0];
                        const item = {
                            id: res.id,
                            item_code: data.item_code,
                            description: data.description,
                            price: first?.price || 0,
                            unit_type_id: first?.unit_type_id || null,
                            gl_sales_account: data.gl_inventory_account || data.gl_cost_of_sales_account || data.gl_sales_account || "", // purchase account = the item's Inventory account
                            tax_type: data.tax_type,
                        };
                        setLookups((lk) => ({ ...lk, items: [...lk.items, item] }));
                        applyItem(newItem.row, item);
                        notify(`${item.item_code} added`);
                        setNewItem(null);
                    }}
                />
            )}

            {showAttachment && hasAttachment && (
                <AttachmentPanel
                    invoiceId={saved ? f.id : null}
                    scanId={scan?.scan_id || null}
                    localFile={pendingFile}
                    name={attachmentName}
                    title={f.documentNo ? `#${f.documentNo}` : f.invoiceNo || "Attachment"}
                    onClose={() => setShowAttachment(false)}
                />
            )}

            {review && (
                <ReviewPanel
                    title={f.documentNo ? `#${f.documentNo}` : "New purchase order"}
                    f={f}
                    calc={calc}
                    lookups={lookups}
                    saving={saving}
                    onClose={() => setReview(null)}
                    onSubmit={submitNew}
                />
            )}

            {ticket && <TicketModal action={ticket.action} onClose={() => setTicket(null)} onSubmit={submitTicket} />}
            {reasonFor && (
                <ReasonModal
                    title={reasonFor === "invalid" ? "Reason – Invalid" : "Reason – Partial Invalid"}
                    onClose={() => setReasonFor(null)}
                    onSubmit={submitReason}
                />
            )}
            {showTicket && pendingTicket && (
                <TicketViewModal ticketNo={pendingTicket.ticket_no} onClose={() => setShowTicket(false)} />
            )}
            {confirmPost && (
                <ConfirmDialog
                    title={`Post ${f.invoiceNo}?`}
                    message="This Partially Invalid record will be posted and will show in Purchases."
                    confirmLabel="Post"
                    onCancel={() => setConfirmPost(false)}
                    onConfirm={postInvoice}
                />
            )}
        </>
    );
}

/* =========================================================
   Spreadsheet grid
   ========================================================= */
function InvoiceGrid({ lines, errors, itemsById, itemOpts, accountOpts, taxOpts = [], lineTaxId = () => "", onChange, onAddRow, onRemove, onItemPick, onNewItem, onNewAccount }) {
    const wrap = useRef(null);

    const focusCell = (r, c) =>
        setTimeout(() => {
            const el = wrap.current?.querySelector(`[data-r="${r}"][data-c="${c}"]`);
            if (el) {
                el.focus();
                el.select?.();
            }
        }, 0);

    const onKeyDown = (e, r, c) => {
        const el = e.target;
        const isSelect = el.tagName === "SELECT" || el.tagName === "BUTTON";
        const pos = EDITABLE.indexOf(c);
        const atStart = isSelect || (el.selectionStart === 0 && el.selectionEnd === 0);
        const atEnd = isSelect || el.selectionEnd === el.value.length;

        if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            if (r < lines.length - 1) focusCell(r + 1, c);
            else if (lines[r]?.itemId) {
                onAddRow();
                focusCell(r + 1, EDITABLE[0]);
            }
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (r > 0) focusCell(r - 1, c);
        } else if (e.key === "ArrowLeft" && atStart) {
            e.preventDefault();
            if (pos > 0) focusCell(r, EDITABLE[pos - 1]);
        } else if (e.key === "ArrowRight" && atEnd) {
            e.preventDefault();
            if (pos < EDITABLE.length - 1) focusCell(r, EDITABLE[pos + 1]);
        } else if (e.key === "Delete" && e.ctrlKey) {
            e.preventDefault();
            onRemove(r);
            focusCell(Math.max(0, r - 1), c);
        }
    };

    const calcs = lines.map(lineCalc);

    // Net of VAT / VAT Exempt / Non VAT / Zero Rated: show only the columns of the lines' Tax Types (default Net of VAT)
    const AMT = { netOfVat: "vatable", vatExempt: "exempt", nonVat: "nonvat", zeroRated: "zero" };
    const shownTypes = new Set();
    lines.forEach((l) => {
        if (!l.itemId) return;
        const tid = lineTaxId(l);
        const name = tid ? taxOpts.find((o) => o.value === tid)?.label || "" : "";
        if (name) allowedTaxTypes(name).forEach((t) => shownTypes.add(t));
        shownTypes.add(l.vatType || "vatable");          // never hide a column that has an amount
    });
    if (!shownTypes.size) shownTypes.add("vatable");
    const vis = (col) => !AMT[col.key] || shownTypes.has(AMT[col.key]);
    const sum = (k) => calcs.reduce((n, x) => n + (x[k] || 0), 0);
    const qtyTotal = lines.reduce((n, l) => n + (Number(l.qty) || 0), 0);

    const cellProps = (r, c) => ({
        "data-r": r,
        "data-c": c,
        onKeyDown: (e) => onKeyDown(e, r, c),
        "aria-label": `${GRID_COLS[c].label} row ${r + 1}`,
    });

    return (
        <div className="xl-wrap" ref={wrap}>
            <div className="xl-scroll">
                <table className="xl">
                    <colgroup>
                        <col style={{ width: "3%" }} />
                        {GRID_COLS.filter(vis).map((c) => <col key={c.key} style={{ width: c.width }} />)}
                        <col style={{ width: "3.5%" }} />
                    </colgroup>
                    <thead>
                        <tr>
                            <th className="xl-rownum">#</th>
                            {GRID_COLS.filter(vis).map((c) => (
                                <th key={c.key} className={c.type === "num" || c.type === "calc" ? "ta-right" : ""} title={c.label}>
                                    {c.label}
                                    {c.required && <span className="required-mark"> *</span>}
                                </th>
                            ))}
                            <th aria-label="Remove" />
                        </tr>
                    </thead>
                    <tbody>
                        {lines.map((l, r) => {
                            const calc = calcs[r];
                            const item = itemsById[l.itemId];
                            const accountLabel = accountOpts.find((o) => o.value === l.accountCode)?.label || "";
                            return (
                                <tr key={r} className={errors[`line${r}`] ? "bad-row" : ""}>
                                    <td className="xl-rownum">{r + 1}</td>
                                    {GRID_COLS.map((col, c) => {
                                        if (!vis(col)) return null;
                                        if (col.type === "calc") {
                                            return <td key={col.key} className="xl-ro">{num4(calc[col.key])}</td>;
                                        }
                                        if (col.type === "item") {
                                            return (
                                                <td key={col.key} title={item?.description || ""}>
                                                    <SearchSelect
                                                        variant="cell"
                                                        value={l.itemId}
                                                        onChange={(v) => onItemPick(r, v)}
                                                        options={itemOpts}
                                                        placeholder="Select item"
                                                        searchPlaceholder="Search item ID or name..."
                                                        onAddNew={(typed) => onNewItem(r, typed)}
                                                        addNewLabel="New Product"
                                                        {...cellProps(r, c)}
                                                    />
                                                </td>
                                            );
                                        }
                                        if (col.type === "tax") {
                                            // same Tax Type list as Setup → Products · default = the item's Tax Type
                                            const tid = lineTaxId(l);
                                            return (
                                                <td key={col.key} title={taxOpts.find((o) => o.value === tid)?.label || ""}>
                                                    <SearchSelect
                                                        variant="cell"
                                                        value={tid}
                                                        onChange={(v) => onChange(r, { taxTypeId: v })}
                                                        options={taxOpts}
                                                        placeholder="— None —"
                                                        searchPlaceholder="Search tax type..."
                                                        {...cellProps(r, c)}
                                                    />
                                                </td>
                                            );
                                        }
                                        if (col.type === "select") {
                                            return (
                                                <td key={col.key} title={accountLabel}>
                                                    <SearchSelect
                                                        variant="cell"
                                                        value={l.accountCode}
                                                        onChange={(v) => onChange(r, { accountCode: v })}
                                                        options={accountOpts}
                                                        onAddNew={onNewAccount ? (typed) => onNewAccount(r, typed) : undefined}
                                                        addNewLabel="New Account"
                                                        placeholder="Select account"
                                                        searchPlaceholder="Search account..."
                                                        {...cellProps(r, c)}
                                                    />
                                                </td>
                                            );
                                        }
                                        return (
                                            <td key={col.key}>
                                                <input
                                                    className="xl-input num"
                                                    inputMode="decimal"
                                                    value={l[col.key] ?? ""}
                                                    onChange={(e) => onChange(r, { [col.key]: cleanNum(e.target.value) })}
                                                    {...cellProps(r, c)}
                                                />
                                            </td>
                                        );
                                    })}
                                    <td className="xl-del">
                                        <button type="button" tabIndex={-1} onClick={() => onRemove(r)} aria-label={`Remove row ${r + 1}`}>
                                            <Icon name="x" size={15} />
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td className="xl-rownum">
                                <button type="button" className="icon-btn ghost" onClick={onAddRow} aria-label="Add row" title="Add row">
                                    <Icon name="plus" size={15} />
                                </button>
                            </td>
                            {GRID_COLS.filter(vis).map((col) => {
                                let v = "";
                                if (col.key === "itemId") v = `${lines.filter((l) => l.itemId).length} item(s)`;
                                else if (col.key === "qty") v = qtyTotal;
                                else if (col.key === "discount") v = num4(sum("discount"));
                                else if (col.type === "calc") v = num4(sum(col.key));
                                return (
                                    <td key={col.key} className={col.type === "num" || col.type === "calc" ? "ta-right" : ""}>{v}</td>
                                );
                            })}
                            <td />
                        </tr>
                    </tfoot>
                </table>
            </div>
            <div className="xl-hint">
                <kbd>Enter</kbd> / <kbd>↓</kbd> next row (adds a row at the end) · <kbd>←</kbd> <kbd>→</kbd> move between cells ·
                <kbd>Ctrl</kbd>+<kbd>Delete</kbd> removes the row
            </div>
        </div>
    );
}

/* =========================================================
   Audit popup
   ========================================================= */
function AuditModal({ invoiceId, invoiceNo, statuses, current, currentRemarks, onClose, onSaved }) {
    const [statusId, setStatusId] = useState(
        AUDIT_CHOICES.some((c) => c.id === Number(current)) ? String(current) : ""
    );
    const [remarks, setRemarks] = useState(currentRemarks);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        if (!statusId) return setError("Choose an audit status.");
        setSaving(true);
        try {
            await apiFetch(`/purchase-orders/${invoiceId}/audit`, {
                method: "POST",
                body: JSON.stringify({ audit_status_id: Number(statusId), audit_remarks: remarks || null }),
            });
            onSaved();
        } catch (e) {
            setError(e.message || "Couldn't save the audit.");
            setSaving(false);
        }
    };

    return (
        <Modal
            title={`Audit ${invoiceNo}`}
            onClose={onClose}
            size="sm"
            footer={
                <>
                    <button className="btn" onClick={onClose} disabled={saving}>Close</button>
                    <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : "Save audit"}</button>
                </>
            }
        >
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
                <div className="field">
                    <span className="field-label">Audit Status</span>
                    <SearchSelect
                        value={statusId}
                        onChange={setStatusId}
                        options={AUDIT_CHOICES.map((c) => ({
                            value: String(c.id),
                            label: statuses.find((s) => Number(s.id) === c.id)?.name || c.name,
                        }))}
                        placeholder="Select status"
                        aria-label="Audit Status"
                    />
                </div>
                <Field label="Audit Remarks">
                    <textarea className="input" rows={3} maxLength={255} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
                </Field>
            </div>
        </Modal>
    );
}

/* =========================================================
   Attachment preview: slides in from the left
   ========================================================= */
function AttachmentPanel({ invoiceId, scanId, localFile, name, title, onClose }) {
    const panelRef = useRef(null);
    const [url, setUrl] = useState("");
    const [type, setType] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        let objectUrl = "";
        let alive = true;
        (async () => {
            try {
                const blob = localFile || (await apiBlob(scanId ? `/purchase-orders/scanned/${scanId}/file` : `/purchase-orders/${invoiceId}/attachment`));
                if (!alive) return;

                if (blob.type === "application/json") {
                    const { url: link } = JSON.parse(await blob.text());
                    setType("link");
                    setUrl(link);
                    return;
                }

                objectUrl = URL.createObjectURL(blob);
                setType(blob.type || "");
                setUrl(objectUrl);
            } catch (e) {
                if (alive) setError(e.message || "Couldn't load the file.");
            }
        })();
        return () => {
            alive = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [invoiceId, scanId, localFile]);

    useEffect(() => {
        const prev = document.activeElement;
        panelRef.current?.focus();
        const onKey = (e) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
            prev?.focus?.();
        };
    }, [onClose]);

    const isImage = type.startsWith("image/");
    const isPdf = type === "application/pdf" || /\.pdf$/i.test(name);

    return (
        <div className="att-backdrop" onMouseDown={onClose}>
            <aside
                ref={panelRef}
                className="att-panel"
                role="dialog"
                aria-modal="true"
                aria-label={`Attachment ${name}`}
                tabIndex={-1}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <header className="att-head">
                    <div className="att-title">
                        <strong>{title}</strong>
                        <span title={name}>{name}</span>
                    </div>
                    {url && (
                        <>
                            <a className="btn btn-sm" href={url} target="_blank" rel="noopener noreferrer">Open in new tab</a>
                            <a className="btn btn-sm" href={url} download={name}>Download</a>
                        </>
                    )}
                    <button type="button" className="icon-btn ghost" onClick={onClose} aria-label="Close attachment">
                        <Icon name="x" />
                    </button>
                </header>

                <div className="att-body">
                    {error ? (
                        <div className="att-msg">{error}</div>
                    ) : !url ? (
                        <div className="att-loading"><span className="sk att-sk" /></div>
                    ) : type === "link" ? (
                        <div className="att-msg">
                            <div>
                                <p>This attachment is a link.</p>
                                <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer">Open link</a>
                            </div>
                        </div>
                    ) : isImage ? (
                        <div className="att-img"><img src={url} alt={name} /></div>
                    ) : isPdf ? (
                        <iframe src={url} title={`Attachment ${name}`} />
                    ) : (
                        <div className="att-msg">
                            This file type can't be previewed. Use <strong>Download</strong>.
                        </div>
                    )}
                </div>
            </aside>
        </div>
    );
}

/* =========================================================
   Split layout: file preview on the right
   (scanned receipt, or the invoice attachment for auditors)
========================================================= */
function ScanFrame({ src, name }) {
    const [url, setUrl] = useState("");
    const [type, setType] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        setUrl("");
        setType("");
        setError("");
        if (!src) return;

        let objectUrl = "";
        let alive = true;
        (async () => {
            try {
                const blob = await apiBlob(src);
                if (!alive) return;

                // attachment saved as a link → { url }
                if (blob.type === "application/json") {
                    const { url: link } = JSON.parse(await blob.text());
                    setType("link");
                    setUrl(link);
                    return;
                }

                objectUrl = URL.createObjectURL(blob);
                setType(blob.type || "");
                setUrl(objectUrl);
            } catch (e) {
                if (alive) setError(e.message || "Couldn't load the file.");
            }
        })();
        return () => {
            alive = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [src]);

    return (
        <div className="scan-frame">
            {error ? (
                <iframe src="about:blank" title="No attachment" />
            ) : !url ? (
                <span className="sk scan-frame-sk" />
            ) : type === "link" ? (
                <div className="att-msg">
                    <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer">Open link</a>
                </div>
            ) : type.startsWith("image/") ? (
                <img src={url} alt={name} />
            ) : (
                <iframe src={url} title={name || "Attachment"} />
            )}
        </div>
    );
}

/* Transfer ▴ (Sales / Expense) */
function TransferMenu({ onPick, disabled }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
        if (!open) return;
        const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);

    const pick = (type) => {
        setOpen(false);
        onPick(type);
    };

    return (
        <div className="dropup inv-actions-left" ref={ref}>
            <button type="button" className="btn btn-info" onClick={() => setOpen((o) => !o)} disabled={disabled} aria-expanded={open}>
                Transfer <Icon name="chevron" size={14} style={{ transform: "rotate(-90deg)" }} />
            </button>
            {open && (
                <div className="dropup-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => pick("sales")}>Sales</button>
                    <button type="button" role="menuitem" onClick={() => pick("expenses")}>Expense</button>
                </div>
            )}
        </div>
    );
}

/* =========================================================
   Loading placeholder
========================================================= */
function InvoiceSkeleton() {
    const SkField = () => (
        <div className="sk-row">
            <span className="sk sk-label" />
            <span className="sk sk-input" />
        </div>
    );

    return (
        <div className="inv-shell" aria-busy="true" aria-label="Loading invoice">
            <section className="card inv-card">
                <header className="inv-head">
                    <span className="sk sk-title" />
                    <span className="sk sk-badge" />
                    <div className="inv-head-right">
                        <span className="sk sk-btn" />
                        <span className="sk sk-btn" />
                    </div>
                </header>

                <div className="inv-body">
                    <div className="inv-top">
                        {[5, 5, 6].map((n, c) => (
                            <div className="inv-col" key={c}>
                                {Array.from({ length: n }).map((_, i) => <SkField key={i} />)}
                            </div>
                        ))}
                    </div>

                    <div className="inv-lines">
                        <div className="sk-table">
                            <span className="sk sk-thead" />
                            {Array.from({ length: 3 }).map((_, i) => <span key={i} className="sk sk-trow" />)}
                        </div>
                    </div>

                    <div className="inv-summary">
                        {Array.from({ length: 5 }).map((_, i) => (
                            <div className="sk-sum" key={i}>
                                <span className="sk sk-label" />
                                <span className="sk sk-input sk-sum-input" />
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <div className="inv-actions">
                {Array.from({ length: 6 }).map((_, i) => <span key={i} className="sk sk-action" />)}
            </div>
        </div>
    );
}

/* =========================================================
   Small layout helpers
   ========================================================= */
/* + Add New: Shipping Terms · Payment Terms · Ship To · Delivery Method */
function TermModal({ term, onClose, onSaved }) {
    const [name, setName] = useState(term.name || "");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const submit = async () => {
        if (!name.trim()) return setError(`${term.label} is required.`);
        setSaving(true);
        setError("");
        try {
            onSaved(await apiFetch(`/purchase-orders/terms/${term.kind}`, { method: "POST", body: JSON.stringify({ name: name.trim() }) }));
        } catch (e) {
            setError(e.message || "Couldn't save.");
            setSaving(false);
        }
    };
    return (
        <Modal title={`New ${term.label}`} onClose={() => !saving && onClose()} size="sm"
            footer={<><button className="btn" onClick={onClose} disabled={saving}>Close</button>
                <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : "Save"}</button></>}>
            {error && <div className="alert-error" role="alert">{error}</div>}
            <Field label={term.label}>
                <input className="input" value={name} maxLength={150} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
            </Field>
        </Modal>
    );
}

function Row({ label, error, required = false, children, as = "label" }) {
    const Tag = as;
    return (
        <Tag className="inv-row">
            <span className="inv-label">
                {label}
                {required && <span className="required-mark"> *</span>}
            </span>
            <div>
                {children}
                {error && <div className="field-error">{error}</div>}
            </div>
        </Tag>
    );
}

function SumRow({ label, error, children }) {
    return (
        <label className="inv-sum-row">
            <span>{label} :</span>
            <div>
                {children}
                {error && <div className="field-error">{error}</div>}
            </div>
        </label>
    );
}

/* =========================================================
   Review panel before saving a NEW invoice
   ========================================================= */
function ReviewPanel({ title, f, calc, lookups, saving, onClose, onSubmit }) {
    const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const allAccounts = [...(lookups.accounts || []), ...(lookups.sales_accounts || [])];
    const accName = (code) => allAccounts.find((a) => a.account_code === code)?.account_name || "";
    const inputVatAcc = allAccounts.find((a) => /input\s*(vat|tax)/i.test(a.account_name));
    const exRate = Number(f.exRate) || 1;

    const rows = [];
    // Debit: purchase / expense account per line
    const byAccount = {};
    f.lines.filter((l) => l.itemId).forEach((l) => {
        const c = lineCalc(l);
        const amt = c.netOfVat + c.vatExempt + c.nonVat + c.zeroRated;
        byAccount[l.accountCode] = (byAccount[l.accountCode] || 0) + amt;
    });
    Object.entries(byAccount).forEach(([code, amt]) => rows.push({ code, name: accName(code), dr: r4(amt * exRate), cr: 0 }));
    // Debit: input VAT
    if (calc.outputVat) rows.push({ code: inputVatAcc?.account_code || "—", name: inputVatAcc?.account_name || "Input VAT", dr: r4(calc.outputVat * exRate), cr: 0 });
    // Credit: payable / cash account, then withholding taxes
    rows.push({ code: f.accountCode || "—", name: accName(f.accountCode) || "No account selected", dr: 0, cr: calc.grandTotal });
    if (calc.wtaxIT) rows.push({ code: "21910", name: "Withholding Tax (IT)", dr: 0, cr: calc.wtaxIT });
    if (calc.wtaxVT) rows.push({ code: "21910", name: "Withholding Tax (VAT)", dr: 0, cr: calc.wtaxVT });

    const totalDr = r4(rows.reduce((n, r) => n + r.dr, 0));
    const totalCr = r4(rows.reduce((n, r) => n + r.cr, 0));
    const balanced = Math.abs(totalDr - totalCr) < 0.01;
    const gross = r4(f.lines.filter((l) => l.itemId).reduce((n, l) => n + lineCalc(l).total, 0));

    const customer = lookups.customers.find((c) => String(c.id) === String(f.customerId))?.name || "—";
    const docType = lookups.document_types.find((d) => String(d.id) === String(f.documentTypeId))?.name || "—";

    useEffect(() => {
        const onKey = (e) => e.key === "Escape" && !saving && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose, saving]);

    return (
        <div className="rv-backdrop" onMouseDown={() => !saving && onClose()}>
            <aside className="rv-panel" role="dialog" aria-modal="true" aria-label="Review before saving" onMouseDown={(e) => e.stopPropagation()}>
                <header className="rv-head"><h3>{title}</h3></header>

                <div className="rv-body">
                    <section>
                        <h4>Journal Entry</h4>
                        <div className="rv-grid rv-je">
                            <span className="rv-th">Account</span><span className="rv-th ta-right">Debit</span><span className="rv-th ta-right">Credit</span>
                            {rows.map((r, i) => (
                                <FragmentRow key={i} label={`${r.code} - ${r.name}`} dr={r.dr ? n2(r.dr) : "-"} cr={r.cr ? n2(r.cr) : "-"} />
                            ))}
                            <FragmentRow label="Balance" dr={n2(totalDr)} cr={n2(totalCr)} className={balanced ? "rv-ok" : "rv-bad"} />
                        </div>
                        {!balanced && <p className="rv-warn">Not balanced: difference of {n2(Math.abs(totalDr - totalCr))}</p>}
                    </section>

                    <section>
                        <h4>Tax Treatment</h4>
                        <ul className="rv-list">
                            <li><span>Gross</span><b>{n2(gross)}</b></li>
                            <li><span>Net</span><b>{n2(calc.subTotal)}</b></li>
                            <li><span>VAT amount</span><b>{n2(calc.outputVat)}</b></li>
                            <li><span>CWT (income)</span><b>{n2(calc.wtaxIT)}</b></li>
                            <li><span>CWT (VAT)</span><b>{n2(calc.wtaxVT)}</b></li>
                        </ul>
                    </section>

                    <section>
                        <h4>Inputs</h4>
                        <ul className="rv-list">
                            <li><span>Vendor</span><b>{customer}</b></li>
                            <li><span>PO Date</span><b>{f.date}</b></li>
                            <li><span>Doc Type</span><b>{docType}</b></li>
                        </ul>
                    </section>
                </div>

                {saving && <div className="rv-progress" aria-hidden="true"><span /></div>}

                <footer className="rv-foot">
                    <button className="btn" onClick={onClose} disabled={saving}>Close</button>
                    <button className="btn btn-primary" onClick={onSubmit} disabled={saving || !balanced}>
                        {saving ? "Saving…" : "Submit"}
                    </button>
                </footer>
            </aside>
        </div>
    );
}

function FragmentRow({ label, dr, cr, className = "" }) {
    return (
        <>
            <span className={`rv-acc ${className}`}>• {label}</span>
            <span className={`ta-right mono ${className}`}>{dr}</span>
            <span className={`ta-right mono ${className}`}>{cr}</span>
        </>
    );
}

/* =========================================================
   Request Ticket (EDIT / VOID / CANCEL)
   ========================================================= */
function TicketModal({ action = "EDIT", onClose, onSubmit }) {
    const [remarks, setRemarks] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    const submit = async () => {
        if (!remarks.trim()) return setError("Remarks / Reason is required.");
        setSaving(true);
        try {
            await onSubmit(remarks.trim());
        } catch (e) {
            setError(e.message || "Couldn't submit the ticket.");
            setSaving(false);
        }
    };

    return (
        <Modal
            title={`Request Ticket – ${action}`}
            onClose={onClose}
            size="sm"
            footer={
                <>
                    <button className="btn" onClick={onClose} disabled={saving}>Close</button>
                    <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Submitting…" : "Submit"}</button>
                </>
            }
        >
            {error && <div className="alert-error" role="alert">{error}</div>}
            <Field label="Remarks / Reason">
                <textarea className="input" rows={4} maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} autoFocus />
            </Field>
            <p className="ticket-note">For admin approval</p>
        </Modal>
    );
}

/* =========================================================
   View a pending ticket
   ========================================================= */
export function TicketViewModal({ ticketNo, onClose }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        apiFetch(`/purchase-orders/ticket/${encodeURIComponent(ticketNo)}`)
            .then(setData)
            .catch((e) => setError(e.message || "Couldn't load the ticket."));
    }, [ticketNo]);

    const m = data?.master || {};
    const t = data?.ticket || {};
    const lines = data?.details || [];
    const n = (v) => num4(v);
    const sum = (k) => lines.reduce((s, l) => s + (Number(l[k]) || 0), 0);
    const requested = String(t.created_at || "").replace("T", " ").slice(0, 16);

    return (
        <Modal title="Ticket details" onClose={onClose} size="lg">
            {error && <div className="alert-error" role="alert">{error}</div>}

            {!data && !error && (
                <div className="tv-skel">
                    <span className="sk" style={{ height: 64 }} />
                    <span className="sk" style={{ height: 160 }} />
                    <span className="sk" style={{ height: 120 }} />
                </div>
            )}

            {data && (
                <div className="tv">
                    <div className="tv-head">
                        <div className="tv-head-main">
                            <span className="tv-no">{t.ticket_no}</span>
                            <span className="tv-sub">
                                For PO <b>{t.reference_no}</b> · Requested {requested}
                            </span>
                        </div>
                        <div className="tv-pills">
                            <span className="tv-pill tv-pill-action">{t.action}</span>
                            <span className="tv-pill tv-pill-pending">
                                <span className="tv-dot" /> Pending approval
                            </span>
                        </div>
                    </div>

                    {t.remarks && (
                        <div className="tv-note">
                            <span className="tv-note-label">Reason</span>
                            <p>{t.remarks}</p>
                        </div>
                    )}

                    <div className="tv-cols">
                        <section className="tv-card">
                            <h4>Invoice details</h4>
                            <dl className="tv-dl">
                                <dt>Vendor</dt><dd>{m.customer_name}</dd>
                                <dt>PO Date</dt><dd>{m.transaction_date}</dd>
                                <dt>PO Number</dt><dd>{m.document_no || "—"}</dd>
                                <dt>Cash / Bank / AP</dt><dd>{m.account_code ? `${m.account_code} - ${m.account_name}` : "—"}</dd>
                                <dt>Attachment</dt><dd className="tv-ellipsis" title={m.attachment || ""}>{m.attachment || "—"}</dd>
                                {m.remarks && (<><dt>Remarks</dt><dd>{m.remarks}</dd></>)}
                            </dl>
                        </section>

                        <section className="tv-card">
                            <h4>Amounts</h4>
                            <dl className="tv-dl tv-amounts">
                                <dt>Sub Total</dt><dd>{n(m.sub_total)}</dd>
                                <dt>Discount</dt><dd>{n(m.discount_amount)}</dd>
                                <dt>2307 (VT/PT)</dt><dd>{n(m["2307_vt"])}</dd>
                                <dt>2307 (IT)</dt><dd>{n(m["2307_it"])}</dd>
                                <dt>Total</dt><dd>{n(m.total)}</dd>
                            </dl>
                            <div className="tv-grand">
                                <span>Grand Total</span>
                                <b>{n(m.grand_total)}</b>
                            </div>
                        </section>
                    </div>

                    <section className="tv-card tv-lines">
                        <h4>Lines <span className="tv-count">{lines.length}</span></h4>
                        <div className="table-scroll">
                            <table className="tv-table">
                                <thead>
                                    <tr>
                                        <th>Item</th>
                                        <th>Purchase Order Account</th>
                                        <th className="ta-right">Qty</th>
                                        <th className="ta-right">Price</th>
                                        <th className="ta-right">Total</th>
                                        <th className="ta-right">Discount</th>
                                        <th className="ta-right">Input VAT</th>
                                        <th className="ta-right">Net of VAT</th>
                                        <th className="ta-right">VAT Exempt</th>
                                        <th className="ta-right">Non VAT</th>
                                        <th className="ta-right">Zero Rated</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {lines.map((l, i) => (
                                        <tr key={i}>
                                            <td><div className="tv-item-sub">{l.description}</div></td>
                                            <td>{l.account_code ? `${l.account_code} - ${l.account_name}` : "—"}</td>
                                            <td className="ta-right mono">{l.quantity}</td>
                                            <td className="ta-right mono">{n(l.unit_price)}</td>
                                            <td className="ta-right mono">{n(l.amount)}</td>
                                            <td className="ta-right mono">{n(l.discount_amount)}</td>
                                            <td className="ta-right mono">{n(l.input_vat)}</td>
                                            <td className="ta-right mono">{n(l.net_of_vat)}</td>
                                            <td className="ta-right mono">{n(l.vat_exempt)}</td>
                                            <td className="ta-right mono">{n(l.non_vat)}</td>
                                            <td className="ta-right mono">{n(l.zero_rated)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colSpan={2}>Total</td>
                                        <td className="ta-right mono">{sum("quantity")}</td>
                                        <td />
                                        <td className="ta-right mono">{n(sum("amount"))}</td>
                                        <td className="ta-right mono">{n(sum("discount_amount"))}</td>
                                        <td className="ta-right mono">{n(sum("input_vat"))}</td>
                                        <td className="ta-right mono">{n(sum("net_of_vat"))}</td>
                                        <td className="ta-right mono">{n(sum("vat_exempt"))}</td>
                                        <td className="ta-right mono">{n(sum("non_vat"))}</td>
                                        <td className="ta-right mono">{n(sum("zero_rated"))}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </section>
                </div>
            )}
        </Modal>
    );
}
/* =========================================================
   Reason popup (INVALID / PARTIAL INVALID)
========================================================= */
function ReasonModal({ title, onClose, onSubmit }) {
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");

    const submit = () => {
        if (!reason.trim()) return setError("Please input reason.");
        onSubmit(reason.trim());
    };

    return (
        <Modal
            title={title}
            onClose={onClose}
            size="sm"
            footer={
                <>
                    <button className="btn" onClick={onClose}>Close</button>
                    <button className="btn btn-primary" onClick={submit}>Submit</button>
                </>
            }
        >
            {error && <div className="alert-error" role="alert">{error}</div>}
            <Field label="Reason">
                <textarea className="input" rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            </Field>
        </Modal>
    );
}


/* =========================================================
   "Send via" — Email · Viber · Messenger · WeChat · WhatsApp · Telegram (tick several at once)
   Email: sent by the server with the PDF attached, to every address typed.
   Chat apps: a download link of the PDF (valid 7 days) is made once; each app opens with the message,
   where you pick one or more contacts. WeChat has no web link → the link is copied, paste it in WeChat.
========================================================= */
const SEND_APPS = [
    { key: "email", label: "Email", color: "#2563eb" },
    { key: "viber", label: "Viber", color: "#7360f2" },
    { key: "messenger", label: "Messenger", color: "#0084ff" },
    { key: "wechat", label: "WeChat", color: "#07c160" },
    { key: "whatsapp", label: "WhatsApp", color: "#25d366" },
    { key: "telegram", label: "Telegram", color: "#229ed9" },
];
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
const appLink = (key, text, url) => {
    const t = encodeURIComponent(`${text}\n${url}`);
    switch (key) {
        case "viber": return `viber://forward?text=${t}`;
        case "messenger": return isMobile() ? `fb-messenger://share/?link=${encodeURIComponent(url)}` : "https://www.messenger.com/";
        case "wechat": return "weixin://";
        case "whatsapp": return `https://wa.me/?text=${t}`;
        case "telegram": return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
        default: return "";
    }
};

// a saved contact of the vendor → a direct chat link (the message is copied first where the app can't take it)
const phoneDigits = (v) => {
    let d = String(v || "").replace(/\D/g, "");
    if (d.startsWith("0") && d.length === 11) d = "63" + d.slice(1);       // 09171234567 → 639171234567
    return d;
};
const contactLink = (key, value, text) => {
    const v = String(value || "").trim();
    const t = encodeURIComponent(text);
    if (key === "whatsapp") return { href: `https://wa.me/${phoneDigits(v)}?text=${t}`, copy: false };
    if (key === "telegram") return /^\+?\d[\d\s-]+$/.test(v) ? { href: `https://t.me/+${phoneDigits(v)}`, copy: true } : { href: `https://t.me/${v.replace(/^@/, "")}`, copy: true };
    if (key === "viber") return { href: `viber://chat?number=%2B${phoneDigits(v)}`, copy: true };
    if (key === "messenger") return { href: /^https?:/i.test(v) ? v.replace(/facebook\.com/i, "m.me").replace(/www\./i, "") : `https://m.me/${v.replace(/^@/, "")}`, copy: true };
    if (key === "wechat") return { href: "weixin://", copy: true };
    return null;
};

function SendPoModal({ poNumber, vendorId, label, vendor, vendorEmail, pdf, onClose }) {
    const notify = useToast();
    const [picked, setPicked] = useState(["email"]);
    const [emails, setEmails] = useState(vendorEmail ? [vendorEmail] : []);
    const [typed, setTyped] = useState("");
    const [subject, setSubject] = useState(`Purchase Order ${label}`);
    const [message, setMessage] = useState(`Good day${vendor ? ` ${vendor}` : ""},\n\nPlease see the attached Purchase Order ${label}.\n\nThank you.`);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [link, setLink] = useState(null);           // { url, expires } after Send
    const [sentEmail, setSentEmail] = useState("");
    // the vendor's saved Email / Viber / … (Setup → Vendors → Contact channels)
    const [saved, setSaved] = useState([]);
    useEffect(() => {
        if (!vendorId) return;
        apiFetch(`/contacts-socials/${vendorId}`).then((list) => {
            const rows = Array.isArray(list) ? list : [];
            setSaved(rows);
            const mails = rows.filter((x) => String(x.name).toLowerCase() === "email").map((x) => x.value);
            if (mails.length) setEmails((e) => [...new Set([...e, ...mails])]);
        }).catch(() => { });
    }, [vendorId]);
    const savedFor = (key) => saved.filter((x) => String(x.name).toLowerCase() === key);
    const chats = picked.filter((k) => k !== "email");
    const canShareFile = typeof navigator !== "undefined" && !!navigator.canShare;

    const toggle = (k) => setPicked((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]));
    // "a@x.com, b@y.com" / Enter → chips
    const addEmails = (txt) => {
        const list = String(txt).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
        if (!list.length) return;
        setEmails((x) => [...new Set([...x, ...list])]);
        setTyped("");
    };
    const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

    const send = async () => {
        setError("");
        const all = [...new Set([...emails, ...String(typed).split(/[\s,;]+/).filter(Boolean)])];
        if (!picked.length) return setError("Pick at least one: Email, Viber, Messenger, WeChat, WhatsApp or Telegram.");
        if (picked.includes("email")) {
            if (!all.length) return setError("Type at least one email address.");
            const bad = all.find((e) => !validEmail(e));
            if (bad) return setError(`Not a valid email: ${bad}`);
        }
        setBusy(true);
        try {
            if (picked.includes("email")) {
                const r = await apiFetch(`/print/purchase-order/${encodeURIComponent(poNumber)}/email`, {
                    method: "POST", body: JSON.stringify({ to: all, subject, message }),
                });
                setEmails(all);
                setTyped("");
                setSentEmail(r.message || `Sent to ${all.length} email address(es).`);
                notify(r.message || "Email sent.");
            }
            if (chats.length && !link) {
                setLink(await apiFetch(`/print/purchase-order/${encodeURIComponent(poNumber)}/link`, { method: "POST" }));
            }
        } catch (e) {
            setError(e.message || "Couldn't send.");
        } finally {
            setBusy(false);
        }
    };

    const chatText = `Purchase Order ${label}${vendor ? ` – ${vendor}` : ""}`;
    const copy = async (txt) => {
        try { await navigator.clipboard.writeText(txt); notify("Link copied"); } catch { notify("Couldn't copy – select the link and copy it."); }
    };
    const openApp = async (key) => {
        if (key === "wechat" || (key === "messenger" && !isMobile())) await copy(`${chatText}\n${link.url}`);
        window.open(appLink(key, chatText, link.url), "_blank", "noopener");
    };
    // the PDF itself through the device share sheet (phones / Windows 11): Viber, WeChat, Messenger … with the file
    const shareFile = async () => {
        try {
            const blob = await (await fetch(pdf.url)).blob();
            const file = new File([blob], pdf.name, { type: "application/pdf" });
            if (!navigator.canShare({ files: [file] })) return notify("This browser can't share files – use the buttons below.");
            await navigator.share({ files: [file], title: chatText, text: chatText });
        } catch (e) {
            if (e?.name !== "AbortError") notify("Couldn't share the file.");
        }
    };

    const box = { border: "1px solid var(--border, #e2e8f0)", borderRadius: 14, padding: 16, background: "var(--surface, transparent)" };
    const step = (n, title, sub) => (
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 12 }}>
            <span style={{ width: 22, height: 22, borderRadius: 99, background: "var(--primary, #2563eb)", color: "#fff", fontSize: 12, fontWeight: 700, display: "grid", placeItems: "center", flex: "0 0 auto" }}>{n}</span>
            <span style={{ fontWeight: 700 }}>{title}</span>
            {sub && <span className="muted small">{sub}</span>}
        </div>
    );
    const glyph = (a, size = 40) => (
        <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 12, background: a.color, color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: size * 0.42, flex: "0 0 auto" }}>
            {a.key === "email"
                ? <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
                : a.label.slice(0, 1)}
        </span>
    );
    const picks = SEND_APPS.filter((a) => chats.includes(a.key));

    return (
        <Modal
            title="Send Purchase Order"
            onClose={() => !busy && onClose()}
            size="lg"
            footer={
                <>
                    {canShareFile && (
                        <button className="btn" style={{ marginRight: "auto" }} onClick={shareFile} title="Send the PDF file itself with any app on this device">
                            Share PDF file…
                        </button>
                    )}
                    <button className="btn" onClick={onClose} disabled={busy}>Close</button>
                    <button className="btn btn-primary" onClick={send} disabled={busy || !picked.length}>
                        {busy ? "Sending…" : picked.length ? `Send (${picked.length})` : "Send"}
                    </button>
                </>
            }
        >
            {/* what is sent */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 12, background: "var(--surface-2, #f1f5f9)", marginBottom: 16 }}>
                <span aria-hidden="true" style={{ width: 36, height: 44, borderRadius: 6, background: "#dc2626", color: "#fff", fontSize: 11, fontWeight: 800, display: "grid", placeItems: "center" }}>PDF</span>
                <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pdf.name}</div>
                    <div className="muted small">Purchase Order {label}{vendor ? ` · ${vendor}` : ""}</div>
                </div>
            </div>

            {error && <div className="alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

            {/* 1. apps */}
            {step(1, "Send via", "pick one or more")}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginBottom: 18 }}>
                {SEND_APPS.map((a) => {
                    const on = picked.includes(a.key);
                    return (
                        <button key={a.key} type="button" onClick={() => toggle(a.key)} aria-pressed={on}
                            style={{
                                position: "relative", display: "flex", alignItems: "center", gap: 10, padding: 10, borderRadius: 14, cursor: "pointer", textAlign: "left",
                                border: `2px solid ${on ? a.color : "var(--border, #e2e8f0)"}`, background: on ? `${a.color}12` : "var(--surface, #fff)",
                                color: "inherit", font: "inherit", transition: "border-color .15s, background .15s, transform .15s",
                                transform: on ? "translateY(-1px)" : "none", boxShadow: on ? `0 6px 16px ${a.color}33` : "none",
                            }}>
                            {glyph(a)}
                            <span style={{ fontWeight: 700 }}>{a.label}</span>
                            <span aria-hidden="true" style={{
                                position: "absolute", top: 6, right: 6, width: 18, height: 18, borderRadius: 99, display: "grid", placeItems: "center",
                                fontSize: 11, fontWeight: 900, color: "#fff", background: on ? a.color : "transparent",
                                border: on ? "none" : "1.5px solid var(--border, #cbd5e1)",
                            }}>{on ? "✓" : ""}</span>
                        </button>
                    );
                })}
            </div>

            {/* 2. email */}
            {picked.includes("email") && (
                <div style={{ ...box, marginBottom: 14 }}>
                    {step(2, "Email", "the PDF is attached")}
                    <div style={{ display: "grid", gap: 10 }}>
                        <div>
                            <span className="field-label">To</span>
                            <div className="input" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", minHeight: 42, height: "auto", padding: 6 }}>
                                {emails.map((e) => (
                                    <span key={e} style={{
                                        display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, fontSize: 13, fontWeight: 600,
                                        background: validEmail(e) ? "rgba(37,99,235,.12)" : "rgba(220,38,38,.14)", color: validEmail(e) ? "#1d4ed8" : "#b91c1c"
                                    }}>
                                        {e}
                                        <button type="button" onClick={() => setEmails((x) => x.filter((y) => y !== e))} aria-label={`Remove ${e}`}
                                            style={{ border: 0, background: "none", cursor: "pointer", padding: 0, lineHeight: 1, color: "inherit", fontSize: 15 }}>×</button>
                                    </span>
                                ))}
                                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={emails.length ? "Add another…" : "name@company.com"}
                                    onKeyDown={(e) => { if (["Enter", ",", ";", " "].includes(e.key)) { e.preventDefault(); addEmails(typed); } else if (e.key === "Backspace" && !typed && emails.length) setEmails((x) => x.slice(0, -1)); }}
                                    onBlur={() => addEmails(typed)} onPaste={(e) => { e.preventDefault(); addEmails(e.clipboardData.getData("text")); }}
                                    style={{ flex: 1, minWidth: 180, border: 0, outline: 0, background: "transparent", font: "inherit", color: "inherit" }} />
                            </div>
                            <span className="muted small">Press Enter or comma after each address.</span>
                        </div>
                        <label><span className="field-label">Subject</span>
                            <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} /></label>
                        <label><span className="field-label">Message</span>
                            <textarea className="input" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={5000} /></label>
                        {sentEmail && (
                            <div style={{ padding: "8px 12px", borderRadius: 10, background: "rgba(22,163,74,.12)", color: "#15803d", fontWeight: 600 }}>✓ {sentEmail}</div>
                        )}
                    </div>
                </div>
            )}

            {/* 3. chat apps */}
            {picks.length > 0 && (
                <div style={box}>
                    {step(picked.includes("email") ? 3 : 2, "Chat apps", link ? `link valid until ${link.expires}` : "a link to the PDF is made when you press Send")}
                    {link ? (
                        <>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginBottom: 12 }}>
                                {picks.map((a) => {
                                    const pasted = a.key === "wechat" || (a.key === "messenger" && !isMobile());
                                    return (
                                        <div key={a.key} style={{ display: "grid", gap: 6, alignContent: "start" }}>
                                            <button type="button" onClick={() => openApp(a.key)}
                                                style={{
                                                    display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 12, border: 0, cursor: "pointer",
                                                    background: a.color, color: "#fff", font: "inherit", textAlign: "left", boxShadow: `0 6px 16px ${a.color}40`
                                                }}>
                                                {glyph({ ...a, color: "rgba(255,255,255,.22)" }, 32)}
                                                <span style={{ display: "grid" }}>
                                                    <b>Open {a.label}</b>
                                                    <small style={{ opacity: 0.85 }}>{pasted ? "link copied · paste it in the chat" : "pick one or more contacts"}</small>
                                                </span>
                                            </button>
                                            {savedFor(a.key).map((c) => {
                                                const l = contactLink(a.key, c.value, `${chatText}\n${link.url}`);
                                                if (!l) return null;
                                                return (
                                                    <button key={c.value} type="button" className="btn btn-sm" title={l.copy ? "The message is copied – paste it in the chat" : "Opens the chat with the message"}
                                                        onClick={async () => { if (l.copy) await copy(`${chatText}\n${link.url}`); window.open(l.href, "_blank", "noopener"); }}
                                                        style={{ justifyContent: "flex-start", gap: 6, borderColor: a.color, color: a.color, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                        → {c.value}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    );
                                })}
                            </div>
                            <div style={{ display: "flex", gap: 8 }}>
                                <input className="input mono" readOnly value={link.url} onFocus={(e) => e.target.select()} style={{ flex: 1, fontSize: 12 }} aria-label="PDF link" />
                                <button type="button" className="btn" onClick={() => copy(`${chatText}\n${link.url}`)}>Copy link</button>
                            </div>
                        </>
                    ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {picks.map((a) => (
                                <span key={a.key} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 10, background: `${a.color}14`, fontWeight: 600 }}>
                                    {glyph(a, 22)} {a.label}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </Modal>
    );
}

/* =========================================================
   PO logs: Force Close history – PO qty vs received qty per item
========================================================= */
const q4 = (n) => (Number(n) || 0).toLocaleString("en-PH", { maximumFractionDigits: 4 });
const when = (d) => {
    if (!d) return "—";
    const x = new Date(String(d).replace(" ", "T"));
    return isNaN(x) ? d : x.toLocaleString("en-US", { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
};
export function PoLogsModal({ poNumber, onClose }) {
    const [rows, setRows] = useState(null);
    const [error, setError] = useState("");
    useEffect(() => {
        apiFetch(`/purchase-orders/${encodeURIComponent(poNumber)}/logs`)
            .then((r) => setRows(r.rows || []))
            .catch((e) => setError(e.message || "Couldn't load the logs."));
    }, [poNumber]);
    const sum = (k) => (rows || []).reduce((n, r) => n + (Number(r[k]) || 0), 0);
    return (
        <Modal title={`Logs · ${poNumber}`} onClose={onClose} size="lg" footer={<button className="btn" onClick={onClose}>Close</button>}>
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="table-scroll">
                <table className="table">
                    <thead>
                        <tr>
                            <th>Date</th><th>Item</th>
                            <th className="ta-right">PO Qty</th><th className="ta-right">Received Qty</th><th className="ta-right">Closed Qty</th>
                            <th>Status</th><th>By</th>
                        </tr>
                    </thead>
                    <tbody>
                        {!rows && !error && <tr><td colSpan={7} className="empty">Loading…</td></tr>}
                        {rows && !rows.length && <tr><td colSpan={7} className="empty">No logs. Logs are saved when the PO is force closed.</td></tr>}
                        {(rows || []).map((r) => (
                            <tr key={r.id}>
                                <td className="nowrap">{when(r.date)}</td>
                                <td>{r.item}</td>
                                <td className="ta-right mono">{q4(r.ordered)}</td>
                                <td className="ta-right mono">{q4(r.received)}</td>
                                <td className="ta-right mono" style={{ color: r.closed > 0 ? "var(--red)" : undefined, fontWeight: r.closed > 0 ? 700 : undefined }}>{q4(r.closed)}</td>
                                <td className="nowrap">{r.old_status} → {r.new_status}</td>
                                <td>{r.closed_by || "—"}</td>
                            </tr>
                        ))}
                    </tbody>
                    {rows && rows.length > 1 && (
                        <tfoot>
                            <tr>
                                <th colSpan={2}>Total</th>
                                <th className="ta-right mono">{q4(sum("ordered"))}</th>
                                <th className="ta-right mono">{q4(sum("received"))}</th>
                                <th className="ta-right mono">{q4(sum("closed"))}</th>
                                <th colSpan={2} />
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
        </Modal>
    );
}

/* =========================================================
   "+ New Account" from an Accounts dropdown (header or lines) – the Charts of Account form (Setup → Charts of Account)
   Opens under the header of the account picked now (else the first header of that group – prefix – with posting accounts).
========================================================= */
function NewAccountPopup({ name, current, prefix = "1", onClose, onAdded }) {
    const notify = useToast();
    const [chart, setChart] = useState(null);
    const [error, setError] = useState("");
    useEffect(() => {
        apiFetch("/accounts")
            .then((r) => setChart(Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : Array.isArray(r?.accounts) ? r.accounts : []))
            .catch((e) => setError(e.message || "Couldn't load the chart of accounts."));
    }, []);
    const byNum = (x, y) => String(x.code).localeCompare(String(y.code), undefined, { numeric: true });
    const byCode = useMemo(() => Object.fromEntries((chart || []).map((a) => [a.code, a])), [chart]);
    const kids = useMemo(() => {
        const m = {};
        (chart || []).forEach((a) => { if (a.parent) (m[a.parent] ??= []).push(a); });
        return m;
    }, [chart]);
    const childrenOf = (code) => kids[code] || [];
    const descendants = (code) => {
        const out = [];
        const walk = (c, d) => { if (d > 20) return; childrenOf(c).forEach((k) => { out.push(k.code); walk(k.code, d + 1); }); };
        walk(code, 0);
        return out;
    };
    const typeOptions = useMemo(() => [...new Set(["Asset", "Liability", "Equity", "Revenue", "Cost of Sales", "Expense", ...(chart || []).map((a) => a.type).filter(Boolean)])], [chart]);
    const parent = useMemo(() => {
        if (!chart) return null;
        const cur = current ? byCode[current] : null;
        if (cur?.parent && byCode[cur.parent]) return cur.parent;
        const heads = chart.filter((a) => a.isGroup && String(a.code).startsWith(prefix)).sort(byNum);
        return (heads.find((h) => childrenOf(h.code).some((k) => !k.isGroup)) || heads[0])?.code || null;
    }, [chart, current, byCode, prefix]); // eslint-disable-line react-hooks/exhaustive-deps

    if (error || !chart) {
        return (
            <Modal title="New Account" onClose={onClose} size="sm" footer={<button className="btn" onClick={onClose}>Close</button>}>
                {error ? <div className="alert-error" role="alert">{error}</div> : <p className="muted">Loading the chart of accounts…</p>}
            </Modal>
        );
    }
    return (
        <AccountForm
            defaultParent={parent}
            defaultName={name}
            accounts={chart}
            byCode={byCode}
            typeOptions={typeOptions}
            childrenOf={childrenOf}
            descendants={descendants}
            onClose={onClose}
            onSave={async (acc) => {
                const res = await apiFetch("/accounts", { method: "POST", body: JSON.stringify(acc) });
                notify(res.message || "Account added.");
                onAdded(acc);
            }}
        />
    );
}