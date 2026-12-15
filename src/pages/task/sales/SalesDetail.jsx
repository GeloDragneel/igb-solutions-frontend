import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ContactForm } from "../../setup/Contacts";
import ConfirmDialog from "../../../components/ConfirmDialog";
import { useToast } from "../../../components/Toast";
import Icon from "../../../components/Icons";
import TransImages, { commitTransFiles } from "../../../components/TransImages";
import "./SalesDetail.css";
import Modal, { Field } from "../../../components/Modal";
import Badge from "../../../components/Badge";
import SearchSelect from "../../../components/SearchSelect";
import { apiFetch as rawFetch, apiBlob, apiForm as rawForm, apiUpload as rawUpload, useAuth } from "../../../context/AuthContext";
import { clearTableCache } from "../../../components/useServerTable";
import { usePeriod } from "../../../context/PeriodContext";
import { useLookups } from "../../../context/LookupsContext";
import { auditTone } from "../Sales";
import { ProductForm } from "../../setup/Product";
import { AccountForm } from "../../setup/ChartOfAccounts";
import ReceiveMoneyModal from "../../../components/payments/ReceiveMoneyModal";
import { isReceivableAccount } from "../../../components/payments/paymentUtils";
import DuplicateDocModal from "../../../components/invoice/DuplicateDocModal";
import PageTour, { useTour } from "../../../components/PageTour";

// Sales invoice tour (parts that are not on the screen are skipped)
const col = (n) => () => document.querySelectorAll(".inv-fields .inv-col")[n] || null;
const INVOICE_TOUR = [
    { target: ".inv-head", title: "The invoice", text: "NEW until it is saved, then SAVED. On a saved one, < and > go to the previous / next sale of the list you came from." },
    { target: col(0), title: "Customer", text: "Pick the customer (type the name or TIN). The address, TIN and branch code fill in by themselves. Not in the list? Use + Add new in the dropdown." },
    { target: col(1), title: "Date and currency", text: "The Invoice Date also sets the declared month. Change the currency and exchange rate only for foreign sales. Remarks are optional." },
    { target: col(2), title: "Document details", text: "Document # is the no printed on your receipt / invoice (it is checked for duplicates). Pick the Document Type and the Cash / Bank / AR account, and attach the file." },
    { target: ".inv-lines", title: "Items", text: "One row per item: pick the item, the unit, qty and price. VAT, net of VAT and the line total are worked out for you." },
    { target: ".inv-summary", title: "Totals", text: "Sub Total, Output VAT and Total. Add the 2307 withholding with Apply ATC, and a PWD / Senior Citizen discount with Discount Type." },
    { target: ".inv-actions", title: "Save", text: "SAVE (or UPDATE) records the sale. On a saved sale: Receive money, VOID, and Add New for the next one." },
];

/* =========================================================
   Helpers
   ========================================================= */

// any save / insert / update / void / audit / ticket / payment here → the Sales lists' cache is cleared,
// so Sales · Sales Order · For Collection · Invalid · Scanned Receipts load fresh when you close this page
const clearSalesLists = () => clearTableCache("/sales");   // "/sales", "/sales/scanned", "/sales-orders"
const changed = (p) => p.then((r) => { clearSalesLists(); return r; });
const apiFetch = (url, opts) => {
    const method = String(opts?.method || "GET").toUpperCase();
    return method === "GET" ? rawFetch(url, opts) : changed(rawFetch(url, opts));
};
const apiForm = (...a) => changed(rawForm(...a));
const apiUpload = (...a) => changed(rawUpload(...a));

const CURRENCY_OPTS = ["PHP", "USD", "EUR", "JPY"].map((c) => ({ value: c, label: c }));
const AUDITOR_DESIGNATIONS = [5, 10];
const FOR_COLLECTION_PATH = "/task/sales/for-collection"; // change if your route is different
// Sales Order: the same form on /task/sales-orders/:id (saves to t_sales_order_master / detail)
export const ORDER_PATH = "/task/sales-orders";

const AUDIT_CHOICES = [
    { id: 2, name: "AUDITED" },
    { id: 3, name: "REVERTED" },
];

const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
const num4 = (n) => (Number(n) || 0).toLocaleString("en-PH", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const cleanNum = (v) => String(v).replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
// "WALK IN", "Walk-in", "walkin", "WALK-IN" … → the default customer of a new invoice
const isWalkIn = (name) => String(name || "").toLowerCase().replace(/[^a-z]/g, "") === "walkin";


const today = () => new Date().toISOString().slice(0, 10);

// item Tax Type (m_item_tax_type name) → the line tax types it allows
//   VAT → Net of VAT · NonVAT → Non VAT · VAT Exempt → VAT Exempt · Zero Rated → Zero Rated
//   VAT/VAT Exempt · VAT/Zero Rated · VAT/VAT Exempt/Zero Rated → those, Net of VAT first · none → all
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
// default line tax type of an item: Net of VAT when the item allows it, else its only / first type
const vatTypeOf = (taxName) => {
    const ok = allowedTaxTypes(taxName);
    return ok.includes("vatable") ? "vatable" : ok[0];
};

const vatTypeOfLine = (l) =>
    Number(l.vat_exempt) > 0 ? "exempt" : Number(l.zero_rated) > 0 ? "zero" : Number(l.non_vat) > 0 ? "nonvat" : "vatable";

const vatTypeOfAccount = (name) => {
    const t = String(name || "").toLowerCase();
    if (t.includes("exempt")) return "exempt";
    if (t.includes("zero")) return "zero";
    if (t.includes("non vat") || t.includes("non-vat") || t.includes("nonvat")) return "nonvat";
    return "vatable";
};

// VAT type of a line: an account that says Exempt / Zero / Non-VAT decides;
// otherwise the item's own Tax Type (NonVAT item → Non VAT column, not VATable)
const lineVatType = (item, accountName) => {
    const byAccount = accountName ? vatTypeOfAccount(accountName) : "vatable";
    if (byAccount !== "vatable") return byAccount;
    return item ? vatTypeOf(item.tax_type) : "vatable";
};

const TAX_TYPES = ["vatable", "exempt", "nonvat", "zero"];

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
    { key: "accountCode", label: "Sales Account", width: "13%", type: "select", required: true },
    { key: "taxTypeId", label: "Tax Type", width: "9%", type: "tax" },
    { key: "qty", label: "Qty", width: "5%", type: "num" },
    { key: "price", label: "Price", width: "8%", type: "num", required: true },
    { key: "total", label: "Total", width: "8%", type: "calc" },
    { key: "discount", label: "Discount", width: "7%", type: "num" },
    { key: "outputVat", label: "Output VAT", width: "7%", type: "calc" },
    { key: "netOfVat", label: "Net of VAT", width: "7.5%", type: "calc" },
    { key: "vatExempt", label: "VAT Exempt", width: "7%", type: "calc" },
    { key: "nonVat", label: "Non VAT", width: "7%", type: "calc" },
    { key: "zeroRated", label: "Zero Rated", width: "7%", type: "calc" },
];
const EDITABLE = GRID_COLS.map((c, i) => (c.type === "calc" || c.type === "ro" ? null : i)).filter((i) => i !== null);

/* =========================================================
   Page
   ========================================================= */
export default function SalesDetail() {
    const { id } = useParams();
    const location = useLocation();
    const invoiceNo = decodeURIComponent(id || "");
    const isNew = invoiceNo === "new";
    const isOrder = location.pathname.startsWith(ORDER_PATH);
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
        apiFetch(isOrder ? `/sales-orders/order/${encodeURIComponent(invoiceNo)}` : `/sales/invoice/${encodeURIComponent(invoiceNo)}`)
            .then((inv) => alive && setData(inv))
            .catch((e) => alive && setError(e.status === 404 ? "404" : e.message || "Couldn't load the invoice."));
        return () => { alive = false; };
    }, [invoiceNo, isNew, reloadKey, isOrder]);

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
                <h2>{isOrder ? "Sales order" : "Invoice"} {invoiceNo} not found</h2>
                <p>It may have been deleted, or it belongs to another account.</p>
                <Link to={location.state?.from || (isOrder ? ORDER_PATH : "/task/sales")} className="btn btn-primary">Back</Link>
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
            key={`${isOrder ? "so" : "inv"}-${invoiceNo}-${reloadKey}-${location.state?.scan?.scan_id || ""}`}
            isOrder={isOrder}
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
function InvoiceForm({ lookups, setLookups, data, onReload, isOrder = false }) {
    const tour = useTour(isOrder ? "sales-order-detail" : "sales-detail", { auto: true });
    const navigate = useNavigate();
    const location = useLocation();
    const notify = useToast();
    const { user } = useAuth();
    const { from, to } = usePeriod();

    const inv = data?.invoice;
    const saved = !!inv;
    const pendingTicket = data?.ticket || null;
    const isBilling = String(inv?.trans_type || "").toLowerCase() === "billing";
    const isAuditor = !isOrder && AUDITOR_DESIGNATIONS.includes(Number(user?.designation_id));
    const detailPath = isOrder ? ORDER_PATH : "/task/sales";
    const linkedInvoice = isOrder ? inv?.linked_invoice_no || "" : "";   // the sales invoice made from this order

    const backTo = location.state?.from || (isOrder ? ORDER_PATH : isBilling ? FOR_COLLECTION_PATH : "/task/sales");
    // invoice list from the Sales page (search result) → the < > buttons follow it
    const navList = Array.isArray(location.state?.list) ? location.state.list : null;
    const navState = { state: { from: backTo, ...(navList ? { list: navList } : {}) } };

    // data from a scanned receipt (only for a new invoice)
    const scan = !saved && !isOrder ? location.state?.scan || null : null;
    // scanned receipt opened again (from Scanned Receipts / For Collection)
    const scanRec = saved && !isOrder && location.state?.fromScan ? data?.scan || null : null;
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
            vatType: lineVatType(item, acc?.account_name),
        };
    };
    // new invoice defaults: Accounts = Cash / Cash on Hand · first line = the "sales" item (e.g. VARIOUS SALES - VT)
    // IGB Receipt Reader (scan.reader): one line per item read on the receipt – your product when the name matches,
    // else the default sales item; nothing read → one line with the receipt total
    const scanLines = () => {
        const rd = scan?.reader;
        const base = scanLine();
        const key = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
        const own = (desc) => {
            const k = key(desc);
            if (!k) return null;
            return lookups.items.find((i) => key(i.description) === k)
                || lookups.items.find((i) => key(i.description).length >= 4 && (k.includes(key(i.description)) || key(i.description).includes(k)));
        };
        const items = Array.isArray(rd?.items) ? rd.items.filter((it) => Number(it.amount) > 0) : [];
        if (items.length) {
            return items.map((it) => {
                const item = own(it.description);
                const line = item ? (() => {
                    const accountCode = item.gl_sales_account || "";
                    const acc = (lookups.sales_accounts || []).find((a) => a.account_code === accountCode);
                    return { ...blankLine(), itemId: String(item.id), unitTypeId: item.unit_type_id, accountCode, vatType: lineVatType(item, acc?.account_name) };
                })() : base;
                const qty = Number(it.qty) || 1;
                return { ...line, qty, price: Number(it.unit_price) || Number(it.amount) / qty || 0 };
            });
        }
        const total = Number(rd?.total) || 0;
        return [total > 0 ? { ...base, qty: 1, price: total } : base];
    };
    const defaultCashAccount = () => {
        const list = lookups.accounts || [];
        const name = (a) => String(a.account_name || "").trim();
        const hit = list.find((a) => /^cash on hand$/i.test(name(a)))
            || list.find((a) => /^cash$/i.test(name(a)))
            || list.find((a) => /cash on hand/i.test(name(a)))
            || list.find((a) => /^cash\b/i.test(name(a)) && !/bank|receivable|payable|advance/i.test(name(a)));
        return hit?.account_code || "";
    };
    const salesLine = () => {
        const desc = (i) => String(i.description || "").trim();
        const item = lookups.items.find((i) => /^various\s+sales/i.test(desc(i)))
            || lookups.items.find((i) => /\bsales?\b/i.test(desc(i)));
        if (!item) return blankLine();
        const accountCode = item.gl_sales_account || "";
        const acc = (lookups.sales_accounts || []).find((a) => a.account_code === accountCode);
        return {
            ...blankLine(),
            itemId: String(item.id),
            unitTypeId: item.unit_type_id,
            price: Number(item.price) || 0,
            accountCode,
            vatType: lineVatType(item, acc?.account_name),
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
                // the receipt's date (IGB Receipt Reader), else today
                date: scan?.reader?.date || today(),
                declaredMonth: (scan?.reader?.date || today()).slice(0, 7),
                // new invoice → the WALK IN customer (any spelling), unless the scan found the customer
                customerId: scan?.customer_id
                    ? String(scan.customer_id)
                    : String((lookups.customers || []).find((c) => isWalkIn(c.name))?.id || ""),
                currency: "PHP",
                exRate: 1,
                status: "NEW",
                auditStatus: "",
                remarks: "",
                // the title on the receipt (IGB Receipt Reader) → Document Type
                documentTypeId: scan?.document_type_id ? String(scan.document_type_id) : "",
                accountCode: scan ? "12102" : defaultCashAccount(),
                attachment: scan?.filename || "",
                atcVtId: "", atcVtMonth: "",
                atcItId: "", atcItMonth: "",
                discountTypeId: "",
                discountAmt: 0,
                lines: scan ? scanLines() : [salesLine()],
            }
    );
    const previewSrc = scanMode
        ? `/sales/scanned/${scanFileId}/file`
        : f.attachment ? `/sales/${f.id}/attachment` : "/sales/blank-attachment"; // empty → blank.pdf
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
    const [payOpen, setPayOpen] = useState(false);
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
            await commitTransFiles("sales", id, newImages, removedFiles);
        } catch (err) {
            notify(`Saved, but the attachment failed: ${err.message}`, "error");
        }
        setNewImages([]);
        setRemovedFiles([]);
        setFilesVer((v) => v + 1);
    };

    const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

    // 2307 (VT/PT) / 2307 (IT) Declared Month follow the Invoice Date (same as Declared Month)
    useEffect(() => {
        const m = /^\d{4}-\d{2}/.test(f.date || "") ? f.date.slice(0, 7) : "";
        setF((x) => {
            const vt = x.atcVtId ? m : "";
            const it = x.atcItId ? m : "";
            return x.atcVtMonth === vt && x.atcItMonth === it ? x : { ...x, atcVtMonth: vt, atcItMonth: it };
        });
    }, [f.date, f.atcVtId, f.atcItId]);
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

    const setLine = (i, patch) => setF((x) => ({
        ...x,
        lines: x.lines.map((l, idx) => {
            if (idx !== i) return l;
            const n = { ...l, ...patch };
            // a Discount Type is picked → the line discount follows qty / price / item / tax type
            if (discountRate > 0 && !("discount" in patch) && ["qty", "price", "itemId", "vatType"].some((k) => k in patch)) {
                n.discount = discountFor(n, discountRate);
            }
            return n;
        }),
    }));

    const locked = /VOID|CANCEL/i.test(f.status) || (scanMode && scanStatus !== 0 && scanStatus !== 4) || !!linkedInvoice;
    const calc = invoiceCalc(f, lookups.atc);

    const itemsById = useMemo(() => Object.fromEntries(lookups.items.map((i) => [String(i.id), i])), [lookups.items]);
    const salesAccounts = lookups.sales_accounts || [];
    const cust = lookups.customers.find((c) => String(c.id) === String(f.customerId));
    const selectedAccount = (lookups.accounts || []).find((a) => a.account_code === f.accountCode);
    const isReceivable = /receivable/i.test(selectedAccount?.account_name || "");
    const attachmentName = pendingFile?.name || f.attachment || "";
    const hasAttachment = !!attachmentName;

    /* ---------- previous / next invoice (auditors only) ---------- */
    const [nav, setNav] = useState({ prev: null, next: null });
    useEffect(() => {
        if (!isAuditor || !inv?.invoice_no) return;
        // opened from the Sales list → previous / next = the row above / below in that list
        if (navList) {
            const i = navList.indexOf(inv.invoice_no);
            setNav({
                prev: i > 0 ? navList[i - 1] : null,
                next: i >= 0 && i < navList.length - 1 ? navList[i + 1] : null,
            });
            return;
        }
        apiFetch(`/sales/invoice/${encodeURIComponent(inv.invoice_no)}/neighbors?from=${from.slice(0, 7)}&to=${to.slice(0, 7)}`)
            .then(setNav)
            .catch(() => setNav({ prev: null, next: null }));
    }, [isAuditor, inv?.invoice_no, from, to, navList]);
    const goTo = (no) => no && navigate(`${detailPath}/${encodeURIComponent(no)}`, navState);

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
        // header Accounts: only codes starting with 1 or 2 (the invoice's saved account stays in the list)
        ...lookups.accounts
            .filter((a) => /^[12]/.test(String(a.account_code || "").trim()) || a.account_code === f.accountCode)
            .map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` })),
    ];
    const docOpts = [{ value: "", label: "— None —" }, ...lookups.document_types.map((d) => ({ value: String(d.id), label: d.name }))];
    // m_atc.category: 1 = ATC (VT/PT) · 2 = ATC (IT)
    const atcOptsOf = (cat) => [
        { value: "", label: "None" },
        ...lookups.atc.filter((a) => Number(a.category) === cat).map((a) => ({
            value: String(a.id),
            label: `${a.name} (${(atcRate(a) * 100).toFixed(2).replace(/\.00$/, "")}%)`,
        })),
    ];
    const atcVtOpts = atcOptsOf(1);
    const [atcInfo, setAtcInfo] = useState(null);   // ⓘ popup: 1 = ATC (VT/PT) · 2 = ATC (IT)
    const atcItOpts = atcOptsOf(2);
    const discountOpts = [
        { value: "", label: "None" },
        ...discounts.map((d) => ({ value: String(d.id), label: `${d.description} - ${Number(d.value) || 0} %` })),
    ];

    /* ---------- lines ---------- */
    // amount column of a line: an Exempt / Zero / Non-VAT account decides, else the line's Tax Type (mixed → Net of VAT)
    const vatTypeForAccount = (code, item, taxTypeId) => {
        const acc = salesAccounts.find((a) => a.account_code === code);
        const tt = taxTypeId ? { tax_type: taxName(taxTypeId) } : item;
        return lineVatType(tt, acc?.account_name);
    };

    const applyItem = (i, item) => {
        const accountCode = item.gl_sales_account || f.lines[i]?.accountCode || accountOpts[0]?.value || "";
        setLine(i, {
            itemId: String(item.id),
            unitTypeId: item.unit_type_id,
            price: Number(item.price) || 0,
            accountCode,
            taxTypeId: itemTaxId(item),                       // default = the item's Tax Type
            vatType: vatTypeForAccount(accountCode, item),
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
            patch = { ...patch, vatType: vatTypeForAccount(code, itemsById[line.itemId], tid) };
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
    // the locked months, asked from the server right when SAVE is pressed (the lookups list can be old:
    // a month locked by the admin after this page was opened was not in it, so the save went through)
    const [checking, setChecking] = useState(false);
    const freshLocked = async () => {
        setChecking(true);
        try {
            const r = await apiFetch("/declared-months/locked");
            const list = (r.locked || []).map((m) => String(m).slice(0, 7));
            return list;
        } catch {
            return (lookups.locked_months || []).map((m) => String(m).slice(0, 7));   // server checks again on save
        } finally {
            setChecking(false);
        }
    };
    const monthName = (ym) => { const [y, m] = String(ym).split("-"); return new Date(+y, +m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }); };

    const validate = ({ allowZeroPrice = false, locked = null } = {}) => {
        const e = {};
        if (!f.customerId) e.customerId = "Customer ID is required.";
        if (!f.date) e.date = "Invoice Date is required.";
        if (!/^\d{4}-\d{2}$/.test(f.declaredMonth)) e.declaredMonth = "Declared Month is required.";
        if (!String(f.documentNo || "").trim()) e.documentNo = "Document # is required.";
        if (!String(f.accountCode || "").trim()) e.accountCode = "Cash / Bank / AR Account is required.";

        // locked (closed) months: the Declared Month and the 2307 months
        const lockedMonths = (locked || lookups.locked_months || []).map((m) => String(m).slice(0, 7));
        // each month gets its own message on its own field (a locked 2307 month must not make Declared Month red)
        // only the months being SAVED are checked (moving an invoice out of a locked month into an open one is allowed)
        if (lockedMonths.includes(f.declaredMonth)) e.declaredMonth = `Declared Month is disabled – ${monthName(f.declaredMonth)} is locked.`;
        if (f.atcVtId && f.atcVtMonth && lockedMonths.includes(f.atcVtMonth)) e.atcVtMonth = `2307 (VT/PT) Declared Month is disabled – ${monthName(f.atcVtMonth)} is locked.`;
        if (f.atcItId && f.atcItMonth && lockedMonths.includes(f.atcItMonth)) e.atcItMonth = `2307 (IT) Declared Month is disabled – ${monthName(f.atcItMonth)} is locked.`;

        if (f.lines.filter((l) => l.itemId).length === 0) e.lines = "At least one item is required.";
        f.lines.forEach((l, i) => {
            if (!l.itemId) return;
            if (!allowZeroPrice && !(Number(l.price) > 0)) e[`line${i}`] = "Price must be greater than 0.";
        });

        setErrors(e);
        const monthErr = [e.declaredMonth, e.atcVtMonth, e.atcItMonth].filter((x) => x && /is disabled|is locked/.test(x));
        if (monthErr.length) notify(monthErr.join(" "), "error");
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

    // Document No. already used (123 vs 123-155-125 …) → popup with the matches + supervisor override, before the review
    const [dupFor, setDupFor] = useState(null);   // { body, matches }
    const openReview = async (body) => {
        if (!isOrder && body.document_no && !body.scan_action && !body.doc_override_token) {
            try {
                const r = await apiFetch(`/sales/document-check?document_no=${encodeURIComponent(body.document_no)}`);
                if (r.matches?.length) { setDupFor({ body, matches: r.matches }); return; }
            } catch { /* the server checks again on save */ }
        }
        setReview(body);
    };

    const save = async () => {
        setSaveError("");
        const locked = await freshLocked();
        if (!validate({ locked })) return setSaveError("Please fix the highlighted fields.");
        if (saved && isOrder) return updateOrder(buildBody());
        if (saved) return updateInvoice(buildBody());      // no ticket: saved invoices update right away
        openReview(buildBody());
    };

    // update a saved invoice directly (PUT /sales/{id}) – no ticket / admin approval
    const updateInvoice = async (body) => {
        setSaving(true);
        try {
            await apiFetch(`/sales/${f.id}`, { method: "PUT", body: JSON.stringify(body) });
            await saveFiles(f.id);
            if (pendingFile) {
                try {
                    await apiUpload(`/sales/${f.id}/attachment`, pendingFile);
                } catch (err) {
                    notify(`Invoice saved, but the attachment failed: ${err.message}`, "error");
                }
            }
            notify(`${f.invoiceNo} updated`);
            setPendingFile(null);
            onReload();
        } catch (e) {
            setSaveError(e.message || "Couldn't update the invoice.");
        } finally {
            setSaving(false);
        }
    };

    // VOID a saved invoice directly (POST /sales/{id}/status) – no ticket / admin approval; the stock comes back
    const [confirmVoid, setConfirmVoid] = useState(false);
    const [voiding, setVoiding] = useState(false);
    const voidInvoice = async () => {
        setVoiding(true);
        try {
            await apiFetch(`/sales/${f.id}/status`, { method: "POST", body: JSON.stringify({ status: "VOID" }) });
            notify(`${f.invoiceNo} voided`);
            setConfirmVoid(false);
            onReload();
        } catch (e) {
            notify(e.message || "Couldn't void the invoice.", "error");
            setConfirmVoid(false);
        } finally {
            setVoiding(false);
        }
    };

    /* ---------- Sales Order: edit · void · Create Invoice ---------- */
    const [orderBusy, setOrderBusy] = useState("");
    const [confirmOrderVoid, setConfirmOrderVoid] = useState(false);
    const [confirmCreateInvoice, setConfirmCreateInvoice] = useState(false);
    const updateOrder = async (body) => {
        setSaving(true);
        try {
            await apiFetch(`/sales-orders/${f.id}`, { method: "PUT", body: JSON.stringify(body) });
            notify(`${f.invoiceNo} saved`);
            onReload();
        } catch (e) {
            setSaveError(e.message || "Couldn't save the sales order.");
        } finally {
            setSaving(false);
        }
    };
    const voidOrder = async () => {
        setOrderBusy("void");
        try {
            const r = await apiFetch(`/sales-orders/${f.id}/void`, { method: "POST" });
            notify(r.message);
            onReload();
        } catch (e) {
            notify(e.message || "Couldn't void the sales order.", "error");
        } finally {
            setOrderBusy("");
            setConfirmOrderVoid(false);
        }
    };
    const createInvoice = async () => {
        setOrderBusy("invoice");
        try {
            const r = await apiFetch(`/sales-orders/${f.id}/create-invoice`, { method: "POST" });
            notify(r.message);
            setConfirmCreateInvoice(false);
            navigate(`/task/sales/${encodeURIComponent(r.invoice_no)}`, { state: { from: `${ORDER_PATH}/${encodeURIComponent(f.invoiceNo)}` } });
        } catch (e) {
            notify(e.message || "Couldn't create the invoice.", "error");
            setConfirmCreateInvoice(false);
        } finally {
            setOrderBusy("");
        }
    };

    const submitNew = async () => {
        setSaving(true);
        try {
            const res = await apiFetch(isOrder ? "/sales-orders" : "/sales", { method: "POST", body: JSON.stringify(review) });
            if (!isOrder) await saveFiles(res.id);
            if (pendingFile && !isOrder) {
                try {
                    await apiUpload(`/sales/${res.id}/attachment`, pendingFile);
                } catch (err) {
                    notify(`Invoice saved, but the attachment failed: ${err.message}`, "error");
                }
            }
            notify(`${res.invoice_no} created`);
            setReview(null);
            setPendingFile(null);
            navigate(`${detailPath}/${encodeURIComponent(res.invoice_no)}`, { replace: true, ...navState });
        } catch (e) {
            // document no. already used → the supervisor override popup (also when the check before the review couldn't run)
            if (/supervisor override/i.test(e.message || "") && !review?.doc_override_token) {
                const { doc_override_token, ...body } = review || {};
                setReview(null);
                setDupFor({ body, matches: [] });
                try {
                    const r = await apiFetch(`/sales/document-check?document_no=${encodeURIComponent(body.document_no || "")}`);
                    setDupFor((x) => x && { ...x, matches: r.matches || [] });
                } catch { /* the popup still asks for the supervisor */ }
                return;
            }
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

        const res = await apiForm(`/sales/${f.id}/ticket`, form);
        notify(`${res.message} (${res.ticket_no}) – waiting for admin approval`);
        setTicket(null);
        setPendingFile(null);
        onReload();
    };

    // FOR COLLECTION (scan): same review + save, but as a billing record
    const forCollection = async () => {
        setSaveError("");
        const locked = await freshLocked();
        if (!validate({ locked })) return setSaveError("Please fix the highlighted fields.");
        openReview({ ...buildBody(), trans_type: "billing" });
    };
    // INVALID / PARTIAL INVALID (reason popup) and CANCEL (no price needed)
    const markInvalid = async (action) => {
        setSaveError("");
        const locked = await freshLocked();
        if (!validate({ allowZeroPrice: action === "cancel", locked })) return setSaveError("Please fix the highlighted fields.");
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
        const locked = await freshLocked();
        if (locked.includes(f.declaredMonth)) {
            setConfirmPost(false);
            setErrors((x) => ({ ...x, declaredMonth: `Declared Month is disabled – ${monthName(f.declaredMonth)} is locked.` }));
            return notify(`Declared Month is disabled – ${monthName(f.declaredMonth)} is locked.`, "error");
        }
        setSaving(true);
        try {
            const res = await apiFetch(`/sales/${f.id}/post`, { method: "POST" });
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
    // Transfer (scan): move the receipt to Purchases or Expenses
    const transfer = async (type) => {
        try {
            await apiFetch(`/sales/scanned/${scan.scan_id}/transfer`, {
                method: "POST",
                body: JSON.stringify({ trans_type: type }),
            });
            notify(`Receipt moved to ${type === "purchases" ? "Purchases" : "Expenses"}`);
            navigate(backTo);
        } catch (e) {
            notify(e.message || "Couldn't transfer the receipt.", "error");
        }
    };

    const err = (k) => (errors[k] ? "bad" : "");

    return (
        <>
            <PageTour open={tour.open} onClose={tour.close} steps={INVOICE_TOUR} />
            <div className="inv-shell">
                <section className="card inv-card">
                    {/* ---------- fixed header ---------- */}
                    <header className="inv-head">
                        <h2>{isOrder ? "Sales / Sales Order" : "Sales / Invoicing"}</h2>
                        <Badge tone={saved ? "green" : "blue"}>{saved ? "SAVED" : "NEW"}</Badge>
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
                        {pendingTicket ? (
                            <div className="inv-banner ticket-banner">
                                <span>
                                    Ticket <strong>{pendingTicket.ticket_no}</strong> is pending admin approval.
                                </span>
                                <button type="button" className="btn btn-sm" onClick={() => setShowTicket(true)}>View ticket</button>
                            </div>
                        ) : scanMode && SCAN_LABEL[scanStatus] ? (
                            <div className="inv-banner">This receipt is <strong>{SCAN_LABEL[scanStatus]}</strong> and can't be edited.</div>
                        ) : linkedInvoice ? (
                            <div className="inv-banner ticket-banner">
                                <span>This order was invoiced as <strong>{linkedInvoice}</strong> and can't be edited.</span>
                                <button type="button" className="btn btn-sm" onClick={() => navigate(`/task/sales/${encodeURIComponent(linkedInvoice)}`, { state: { from: `${ORDER_PATH}/${encodeURIComponent(f.invoiceNo)}` } })}>Open invoice</button>
                            </div>
                        ) : locked && (
                            <div className="inv-banner">
                                This invoice is <strong>{f.status.toLowerCase()}</strong> and can't be edited.
                            </div>
                        )}
                        {saveError && <div className="alert-error inv-alert" role="alert">{saveError}</div>}

                        <fieldset className="inv-fields" disabled={locked || saving}>
                            {/* scan: fields on the left, receipt on the right */}
                            <div className={splitView ? "inv-top inv-top-scan" : "inv-top"}>
                                {splitView && <ScanFrame src={previewSrc} name={previewName} />}
                                <div className="inv-col">
                                    <Row label="Customer ID" required error={errors.customerId}>
                                        <SearchSelect
                                            value={f.customerId}
                                            onChange={(v) => set("customerId", v)}
                                            options={customerOpts}
                                            onAddNew={(typed) => setNewCustomer(typed)}
                                            addNewLabel="New Customer"
                                            searchPlaceholder="Search name or TIN..."
                                            aria-label="Customer ID"
                                        />
                                    </Row>
                                    <Row label=""><input className="input" readOnly value={cust?.address || ""} aria-label="Address" /></Row>
                                    <Row label=""><input className="input" readOnly value={cust?.city_country || ""} aria-label="City / Country" /></Row>
                                    <Row label="TIN"><input className="input" readOnly value={cust?.tin || ""} /></Row>
                                    <Row label="Branch Code"><input className="input" readOnly value={cust?.branch_code || ""} /></Row>
                                </div>

                                <div className="inv-col">
                                    <Row label={isOrder ? "Order Date" : "Invoice Date"} required error={errors.date || errors.declaredMonth}>
                                        <input type="date" className={`input ${err("date")}`} value={f.date}
                                            onChange={(e) => {
                                                const d = e.target.value;
                                                // Declared Month follows the Invoice Date (Oct 1 2026 → Oct 2026)
                                                setF((x) => ({ ...x, date: d, declaredMonth: /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : x.declaredMonth }));
                                            }} />
                                    </Row>
                                    <Row label="Currency">
                                        <SearchSelect value={f.currency} onChange={(v) => set("currency", v)} options={CURRENCY_OPTS} aria-label="Currency" />
                                    </Row>
                                    <Row label="Exchange Rate" error={errors.exRate}>
                                        <input type="number" step="0.0001" min="0" className={`input ta-right ${err("exRate")}`} value={f.exRate} onChange={(e) => set("exRate", e.target.value)} />
                                    </Row>
                                    <Row label={isOrder ? "Order Status" : "Invoice Status"}>
                                        <input className="input" readOnly value={String(f.status).toUpperCase()} />
                                    </Row>
                                    <Row label="Remarks">
                                        <input className="input" maxLength={255} value={f.remarks} onChange={(e) => set("remarks", e.target.value)} />
                                    </Row>
                                </div>

                                <div className="inv-col">
                                    {/* Declared Month: hidden, follows the Invoice Date, still saved */}
                                    <Row label={isOrder ? "SO No" : "Invoice No"}>
                                        <input className="input" readOnly value={f.invoiceNo || "(assigned when saved)"} />
                                    </Row>
                                    {isOrder && (
                                        <Row label="Generated No">
                                            <input className="input" readOnly value={linkedInvoice || "(not invoiced yet)"} />
                                        </Row>
                                    )}
                                    <Row label="Document #" required error={errors.documentNo}>
                                        <input className={`input ${err("documentNo")}`} maxLength={100} value={f.documentNo} onChange={(e) => set("documentNo", e.target.value)} />
                                    </Row>
                                    <Row label="Document Type">
                                        <SearchSelect value={f.documentTypeId} onChange={(v) => set("documentTypeId", v)} options={docOpts} aria-label="Document Type" />
                                    </Row>
                                    <Row label="Cash / Bank / AR" required error={errors.accountCode}>
                                        <div className={err("accountCode")}>
                                            <SearchSelect value={f.accountCode} onChange={(v) => set("accountCode", v)} options={debitOpts} aria-label="Cash / Bank / AR Account"
                                                onAddNew={(typed) => setNewAccount({ row: null, name: typed || "" })} addNewLabel="New Account" />
                                        </div>
                                    </Row>
                                    {!isOrder && <Row label="Attachment" as="div">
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
                                            <TransImages key={`${f.id || "new"}-${filesVer}`} module="sales" transId={f.id || null} pending={newImages} setPending={setNewImages} removed={removedFiles} setRemoved={setRemovedFiles} />
                                        )}
                                    </Row>}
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
                                <SumRow label="Sub Total"><input className="input ta-right" readOnly value={num4(calc.subTotal)} /></SumRow>

                                {!atcVTOpen ? (
                                    <div className="inv-sum-row">
                                        <span></span>
                                        <button type="button" className="inv-atc-add" onClick={() => setAtcVTOpen(true)}>
                                            <span className="inv-atc-plus" aria-hidden="true">+</span>
                                            <span className="inv-atc-text"><b>Apply ATC (VT/PT)</b><small>2307 · VAT / PT withheld</small></span>
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <SumRow label="ATC (VT/PT)">
                                            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                                <SearchSelect value={f.atcVtId} onChange={(v) => set("atcVtId", v)} options={atcVtOpts} aria-label="ATC (VT/PT)" />
                                                <button type="button" className="inv-icon" onClick={() => setAtcInfo(1)} aria-label="ATC (VT/PT) – all ATC with description" title="Show all ATC with description">
                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                                                </button>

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
                                        {/* 2307 (VT/PT) Declared Month: hidden, follows the Invoice Date, still saved */}
                                    </>
                                )}

                                {!atcITOpen ? (
                                    <div className="inv-sum-row">
                                        <span></span>
                                        <button type="button" className="inv-atc-add" onClick={() => setAtcITOpen(true)}>
                                            <span className="inv-atc-plus" aria-hidden="true">+</span>
                                            <span className="inv-atc-text"><b>Apply ATC (IT)</b><small>2307 · income tax withheld</small></span>
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <SumRow label="ATC (IT)">
                                            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                                <SearchSelect value={f.atcItId} onChange={(v) => set("atcItId", v)} options={atcItOpts} aria-label="ATC (IT)" />
                                                <button type="button" className="inv-icon" onClick={() => setAtcInfo(2)} aria-label="ATC (IT) – all ATC with description" title="Show all ATC with description">
                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                                                </button>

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
                                        {/* 2307 (IT) Declared Month: hidden, follows the Invoice Date, still saved */}
                                    </>
                                )}
                                <SumRow label="Discount Type">
                                    <SearchSelect value={f.discountTypeId} onChange={pickDiscount} options={discountOpts} aria-label="Discount Type"
                                        onAddNew={(typed) => setNewDiscount(typed || "")} addNewLabel="New Discount" />
                                </SumRow>
                                <SumRow label="Discount Amt" error={errors.discountAmt}>
                                    <input className="input ta-right" readOnly value={num4(calc.discount)} />
                                </SumRow>
                                <SumRow label="Output VAT"><input className="input ta-right" readOnly value={num4(calc.outputVat)} /></SumRow>
                                <SumRow label="Total"><input className="input ta-right inv-total" readOnly value={num4(calc.total)} /></SumRow>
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
                                    <button className="btn btn-info" onClick={() => setNewCustomer("")} disabled={saving}>ADD CUSTOMER</button>
                                    <button className="btn btn-info" onClick={addItem} disabled={saving}>ADD ITEM</button>
                                </>
                            )}

                            {scanStatus === 0 && (
                                <>
                                    <button className="btn btn-info" onClick={() => markInvalid("invalid")} disabled={saving}>INVALID</button>
                                    <button className="btn btn-info" onClick={() => markInvalid("partial_invalid")} disabled={saving}>PARTIAL INVALID</button>
                                    {/* <button className="btn btn-info" onClick={() => markInvalid("cancel")} disabled={saving}>CANCEL</button> */}
                                    <button className="btn btn-info" onClick={forCollection} disabled={saving}>FOR COLLECTION</button>
                                    <button className="btn btn-info" disabled title="Coming soon">RECEIVE COLLECTION</button>
                                </>
                            )}

                            {(scanStatus === 0 || scanStatus === 4) && (
                                <button className="btn btn-primary" onClick={save} disabled={saving || checking}>{saving || checking ? (saved ? "UPDATING…" : "ADDING…") : (saved ? "UPDATE" : "ADD")}</button>
                            )}
                        </>
                    ) : isOrder ? (
                        /* sales order */
                        <>
                            <button
                                className="btn btn-primary inv-actions-left"
                                onClick={() => navigate(`${ORDER_PATH}/new`, navState)}
                                disabled={!saved}
                                title={saved ? "Start a new sales order" : "You're already on a new order"}
                            >
                                <Icon name="plus" size={16} /> Add New Order
                            </button>
                            <button className="btn" onClick={() => navigate(backTo)}>Close</button>
                            <button className="btn btn-warning" disabled={!saved || locked || !!orderBusy} onClick={() => setConfirmOrderVoid(true)}>VOID</button>
                            {linkedInvoice ? (
                                <button className="btn btn-info" onClick={() => navigate(`/task/sales/${encodeURIComponent(linkedInvoice)}`, { state: { from: `${ORDER_PATH}/${encodeURIComponent(f.invoiceNo)}` } })}>
                                    OPEN {linkedInvoice}
                                </button>
                            ) : (
                                <button className="btn btn-primary" disabled={!saved || locked || !!orderBusy || saving}
                                    title={saved ? "Make a sales invoice from this order" : "Save the order first"}
                                    onClick={() => setConfirmCreateInvoice(true)}>
                                    {orderBusy === "invoice" ? "CREATING…" : "CREATE INVOICE"}
                                </button>
                            )}
                            <button className="btn btn-primary" disabled={locked || saving || checking} onClick={save}>{saving || checking ? (saved ? "UPDATING…" : "ADDING…") : (saved ? "UPDATE" : "ADD")}</button>
                        </>
                    ) : (
                        /* normal sales invoice */
                        <>
                            <button className="btn" onClick={() => navigate(backTo)}>Close</button>
                            {isBilling && saved && isReceivableAccount(lookups.accounts || [], f.accountCode) && (
                                <button className="btn btn-primary" onClick={() => setPayOpen(true)}>RECEIVE MONEY</button>
                            )}
                            {!isBilling && (
                                <>
                                    {/* <button className="btn btn-warning" disabled={!saved || locked || !!pendingTicket} onClick={() => setTicket({ ...buildBody(), action: "VOID" })}>VOID</button>  (old: ticket) */}
                                    <button className="btn btn-warning" disabled={!saved || locked || voiding} onClick={() => setConfirmVoid(true)}>{voiding ? "VOIDING…" : "VOID"}</button>
                                    {/* <button className="btn btn-danger" disabled={!saved || locked || !!pendingTicket} onClick={() => setTicket({ ...buildBody(), action: "CANCEL" })}>CANCEL</button> */}
                                    {isReceivable && (
                                        <button
                                            className="btn btn-info"
                                            disabled={!saved || /VOID|CANCEL/i.test(f.status) || !isReceivableAccount(lookups.accounts || [], f.accountCode)}
                                            title={isReceivableAccount(lookups.accounts || [], f.accountCode) ? "" : "Only for Accounts Receivable invoices"}
                                            onClick={() => setPayOpen(true)}
                                        >
                                            RECEIVE MONEY
                                        </button>
                                    )}

                                    <button
                                        className="btn btn-primary inv-actions-left"
                                        onClick={() => navigate("/task/sales/new", navState)}
                                        disabled={!saved}
                                        title={saved ? "Start a new sales invoice" : "You're already on a new invoice"}
                                    >
                                        <Icon name="plus" size={16} /> Add New Sales
                                    </button>
                                    <button className="btn btn-primary" disabled={locked || saving || checking} onClick={save}>{saving || checking ? (saved ? "UPDATING…" : "ADDING…") : (saved ? "UPDATE" : "ADD")}</button>
                                </>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* ---------- dialogs ---------- */}
            {confirmVoid && (
                <ConfirmDialog
                    title={`Void ${f.invoiceNo}?`}
                    message="The invoice becomes VOID right away and its stock comes back. You can't undo this."
                    confirmLabel="Void"
                    onCancel={() => setConfirmVoid(false)}
                    onConfirm={voidInvoice}
                />
            )}
            {confirmOrderVoid && (
                <ConfirmDialog
                    title={`Void ${f.invoiceNo}?`}
                    message="The sales order can't be edited or invoiced after this."
                    confirmLabel="Void"
                    onCancel={() => setConfirmOrderVoid(false)}
                    onConfirm={voidOrder}
                />
            )}
            {confirmCreateInvoice && (
                <ConfirmDialog
                    title={`Create an invoice from ${f.invoiceNo}?`}
                    message={`A sales invoice is saved with the same customer, items and amounts (total ${num4(calc.grandTotal)}). The order then can't be edited.`}
                    confirmLabel="Create Invoice"
                    onCancel={() => setConfirmCreateInvoice(false)}
                    onConfirm={createInvoice}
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

            {newCustomer !== null && (
                <ContactForm
                    userType="Customer"
                    record={null}
                    defaultName={newCustomer}
                    onClose={() => setNewCustomer(null)}
                    onSave={async (body) => {
                        const res = await apiFetch("/contacts/customer", { method: "POST", body: JSON.stringify(body) });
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

            {atcInfo && (
                <AtcPicker
                    title={atcInfo === 1 ? "ATC (VT/PT)" : "ATC (IT)"}
                    list={lookups.atc.filter((a) => Number(a.category) === atcInfo)}
                    value={atcInfo === 1 ? f.atcVtId : f.atcItId}
                    readOnly={locked}
                    onPick={(id) => { set(atcInfo === 1 ? "atcVtId" : "atcItId", id); setAtcInfo(null); }}
                    onClose={() => setAtcInfo(null)}
                />
            )}

            {newDiscount !== null && (
                <DiscountForm
                    defaultName={newDiscount}
                    onClose={() => setNewDiscount(null)}
                    onSaved={async (res, body) => {
                        // same as Setup → Discount List; the new one is picked right away
                        const list = await loadDiscounts().catch(() => discounts);
                        const hit = (res?.id && list.find((d) => String(d.id) === String(res.id)))
                            || list.find((d) => String(d.description).trim().toLowerCase() === body.description.toLowerCase());
                        if (hit) {
                            const rate = (Number(hit.value) || 0) / 100;      // from the fresh list (the state isn't updated yet)
                            setF((x) => ({ ...x, discountTypeId: String(hit.id), lines: x.lines.map((l) => ({ ...l, discount: discountFor(l, rate) })) }));
                        }
                        notify(res?.message || "Discount successfully saved");
                        setNewDiscount(null);
                    }}
                />
            )}

            {newAccount && (
                <NewAccountPopup
                    name={newAccount.name}
                    current={newAccount.row === null ? f.accountCode : f.lines[newAccount.row]?.accountCode}
                    prefix={newAccount.row === null ? "1" : "4"}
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
                            gl_sales_account: data.gl_sales_account || "",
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

            {dupFor && (
                <DuplicateDocModal
                    module="sales"
                    docNo={dupFor.body.document_no}
                    matches={dupFor.matches}
                    partyLabel="Customer"
                    onCancel={() => setDupFor(null)}
                    onApproved={(token) => { const body = { ...dupFor.body, doc_override_token: token }; setDupFor(null); setReview(body); }}
                />
            )}
            {review && (
                <ReviewPanel
                    title={f.documentNo ? `#${f.documentNo}` : isOrder ? "New sales order" : "New invoice"}
                    f={f}
                    calc={calc}
                    lookups={lookups}
                    saving={saving}
                    onClose={() => setReview(null)}
                    onSubmit={submitNew}
                />
            )}
            {payOpen && inv && (
                <ReceiveMoneyModal
                    invoiceNo={inv.invoice_no}
                    accounts={lookups.accounts || []}
                    atc={lookups.atc || []}
                    declaredMonth={f.declaredMonth}
                    onClose={() => setPayOpen(false)}
                    onDone={(...a) => { clearSalesLists(); return onReload(...a); }}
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
                    message="This Partially Invalid record will be posted and will show in Sales."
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
            await apiFetch(`/sales/${invoiceId}/audit`, {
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

function QuickItem({ defaultName, onClose, onCreated }) {
    const [f, setF] = useState({ item_code: "", description: defaultName || "", price: "", cost: "" });
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

    const submit = async () => {
        if (!f.item_code.trim()) return setError("Enter the item ID.");
        if (!f.description.trim()) return setError("Enter the description.");
        if (f.price === "" || !(Number(f.price) >= 0)) return setError("Enter the price.");
        setSaving(true);
        try {
            onCreated(await apiFetch("/items", {
                method: "POST",
                body: JSON.stringify({ ...f, price: Number(f.price), cost: Number(f.cost) || 0 }),
            }));
        } catch (e) {
            setError(e.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            title="New Product"
            onClose={onClose}
            size="sm"
            footer={
                <>
                    <button className="btn" onClick={onClose}>Close</button>
                    <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
                </>
            }
        >
            {error && <div className="alert-error" role="alert">{error}</div>}
            <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
                <Field label="Item ID"><input className="input" value={f.item_code} onChange={(e) => set("item_code", e.target.value)} /></Field>
                <Field label="Description"><input className="input" value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
                <Field label="Price (VAT inclusive)"><input type="number" min="0" step="0.0001" className="input" value={f.price} onChange={(e) => set("price", e.target.value)} /></Field>
                <Field label="Cost"><input type="number" min="0" step="0.0001" className="input" value={f.cost} onChange={(e) => set("cost", e.target.value)} /></Field>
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
                const blob = localFile || (await apiBlob(scanId ? `/sales/scanned/${scanId}/file` : `/sales/${invoiceId}/attachment`));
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
   Scan layout: receipt preview on the right
   ========================================================= */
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

/* Transfer ▴ (Purchase / Expense) */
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
                    <button type="button" role="menuitem" onClick={() => pick("purchases")}>Purchase</button>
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
    const outputVatAcc = allAccounts.find((a) => /output\s*(vat|tax)/i.test(a.account_name));
    // the journal is in pesos: every line amount × exchange rate (the debit / grand total already is)
    const exRate = Number(f.exRate) || 1;

    const rows = [];
    rows.push({ code: f.accountCode || "—", name: accName(f.accountCode) || "No account selected", dr: calc.grandTotal, cr: 0 });
    if (calc.wtaxIT) rows.push({ code: "21910", name: "Withholding Tax (IT)", dr: calc.wtaxIT, cr: 0 });
    if (calc.wtaxVT) rows.push({ code: "21910", name: "Withholding Tax (VAT)", dr: calc.wtaxVT, cr: 0 });
    if (calc.outputVat) rows.push({ code: outputVatAcc?.account_code || "—", name: outputVatAcc?.account_name || "Output VAT", dr: 0, cr: r4(calc.outputVat * exRate) });

    const byAccount = {};
    f.lines.filter((l) => l.itemId).forEach((l) => {
        const c = lineCalc(l);
        const amt = c.netOfVat + c.vatExempt + c.nonVat + c.zeroRated;
        byAccount[l.accountCode] = (byAccount[l.accountCode] || 0) + amt;
    });
    Object.entries(byAccount).forEach(([code, amt]) => rows.push({ code, name: accName(code), dr: 0, cr: r4(amt * exRate) }));

    const totalDr = r4(rows.reduce((n, r) => n + r.dr, 0));
    const totalCr = r4(rows.reduce((n, r) => n + r.cr, 0));
    const balanced = Math.abs(totalDr - totalCr) < 0.01;
    const gross = r4(f.lines.filter((l) => l.itemId).reduce((n, l) => n + lineCalc(l).total, 0) * exRate);

    const customer = f.customerId ? lookups.customers.find((c) => String(c.id) === String(f.customerId))?.name : "WALK IN";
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
                            <li><span>VAT amount</span><b>{n2(calc.outputVat * exRate)}</b></li>
                            <li><span>CWT (income)</span><b>{n2(calc.wtaxIT)}</b></li>
                            <li><span>CWT (VAT)</span><b>{n2(calc.wtaxVT)}</b></li>
                        </ul>
                    </section>

                    <section>
                        <h4>Inputs</h4>
                        <ul className="rv-list">
                            <li><span>Customer</span><b>{customer || "WALK IN"}</b></li>
                            <li><span>Invoice Date</span><b>{f.date}</b></li>
                            <li><span>Declared Month</span><b>{f.declaredMonth}</b></li>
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
        apiFetch(`/sales/ticket/${encodeURIComponent(ticketNo)}`)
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
                                For invoice <b>{t.reference_no}</b> · Requested {requested}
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
                                <dt>Customer</dt><dd>{m.customer_name}</dd>
                                <dt>Invoice Date</dt><dd>{m.transaction_date}</dd>
                                <dt>Declared Month</dt><dd>{m.declared_month}</dd>
                                <dt>Document #</dt><dd>{m.document_no || "—"}</dd>
                                <dt>Cash / Bank / AR</dt><dd>{m.account_code ? `${m.account_code} - ${m.account_name}` : "—"}</dd>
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
                                        <th>Sales Account</th>
                                        <th className="ta-right">Qty</th>
                                        <th className="ta-right">Price</th>
                                        <th className="ta-right">Total</th>
                                        <th className="ta-right">Discount</th>
                                        <th className="ta-right">Output VAT</th>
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
   "+ New Discount" from the Discount Type dropdown – same fields as Setup → Discount List
   ========================================================= */
function DiscountForm({ defaultName = "", onClose, onSaved }) {
    const [form, setForm] = useState({ description: defaultName, value: "" });
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const save = async () => {
        const description = form.description.trim();
        if (!description) return setError("Description is required.");
        if (Number(form.value) > 100) return setError("Value is a percent (0–100).");
        setSaving(true);
        setError("");
        try {
            const body = { description, value: Number(form.value) || 0 };
            const res = await apiFetch("/discount-list", { method: "POST", body: JSON.stringify(body) });
            await onSaved(res, body);
        } catch (e) {
            setError(e.message || "Couldn't save.");
            setSaving(false);
        }
    };
    return (
        <Modal title="Add Discount" onClose={() => !saving && onClose()} size="sm"
            footer={<>
                <button className="btn" onClick={onClose} disabled={saving}>Close</button>
                <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Add"}</button>
            </>}>
            {error && <div className="alert-error" role="alert">{error}</div>}
            <Field label="Description *">
                <input className="input" value={form.description} maxLength={150} autoFocus onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label="Value (%)">
                <input className="input ta-right" inputMode="decimal" placeholder="e.g. 20" value={form.value} onChange={(e) => setForm({ ...form, value: cleanNum(e.target.value) })} />
            </Field>
        </Modal>
    );
}

/* =========================================================
   ⓘ ATC popup: every ATC of the field with its full description · click a row to select it
   ========================================================= */
function AtcPicker({ title, list, value, readOnly = false, onPick, onClose }) {
    const [q, setQ] = useState("");
    const rows = useMemo(() => {
        const t = q.trim().toLowerCase();
        return t ? list.filter((a) => `${a.name} ${a.description}`.toLowerCase().includes(t)) : list;
    }, [list, q]);
    const th = { textAlign: "left", fontSize: 12, fontWeight: 700, opacity: 0.7, padding: "8px 10px", position: "sticky", top: 0, background: "var(--surface, #fff)", zIndex: 1 };
    const td = { padding: "10px", borderTop: "1px solid var(--border, #e2e8f0)", verticalAlign: "top" };
    return (
        <Modal title={`${title} · all ATC`} onClose={onClose} size="lg" footer={<button className="btn" onClick={onClose}>Close</button>}>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ATC or description..." autoFocus style={{ marginBottom: 10 }} />
            <div className="table-scroll" style={{ maxHeight: "60vh" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr>
                        <th style={{ ...th, width: 90 }}>ATC</th>
                        <th style={th}>Description</th>
                        <th style={{ ...th, width: 70, textAlign: "right" }}>Rate</th>
                        {!readOnly && <th style={{ ...th, width: 90 }} />}
                    </tr></thead>
                    <tbody>
                        {rows.map((a) => {
                            const on = String(a.id) === String(value);
                            return (
                                <tr key={a.id} onClick={() => !readOnly && onPick(String(a.id))}
                                    style={{ cursor: readOnly ? "default" : "pointer", background: on ? "rgba(37, 99, 235, .08)" : undefined }}
                                    onMouseEnter={(e) => { if (!on && !readOnly) e.currentTarget.style.background = "rgba(148, 163, 184, .12)"; }}
                                    onMouseLeave={(e) => { if (!on) e.currentTarget.style.background = ""; }}>
                                    <td style={{ ...td, fontWeight: 700, whiteSpace: "nowrap" }}>{a.name}</td>
                                    <td style={{ ...td, whiteSpace: "normal", lineHeight: 1.45 }}>{String(a.description || "—").trim()}</td>
                                    <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{(atcRate(a) * 100).toFixed(2).replace(/\.00$/, "")}%</td>
                                    {!readOnly && (
                                        <td style={{ ...td, textAlign: "right" }}>
                                            {on ? <span style={{ color: "#2563eb", fontWeight: 700, whiteSpace: "nowrap" }}>✓ Selected</span>
                                                : <button type="button" className="btn btn-sm btn-primary" onClick={(e) => { e.stopPropagation(); onPick(String(a.id)); }}>Select</button>}
                                        </td>
                                    )}
                                </tr>
                            );
                        })}
                        {!rows.length && <tr><td colSpan={4} style={{ ...td, textAlign: "center", opacity: 0.7 }}>No ATC found.</td></tr>}
                    </tbody>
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