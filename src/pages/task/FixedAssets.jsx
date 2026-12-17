// Task → Fixed Asset Management
// Asset register · straight-line depreciation schedule · Post Depreciation (writes the entry to General Journal)
import { useCallback, useEffect, useMemo, useState } from "react";
import SearchCard from "../../components/SearchCard";
import DataTable from "../../components/DataTable";
import Badge from "../../components/Badge";
import Modal, { Field } from "../../components/Modal";
import ConfirmDialog from "../../components/ConfirmDialog";
import SearchSelect from "../../components/SearchSelect";
import { useToast } from "../../components/Toast";
import { useAuth, apiFetch, apiForm, apiBlob } from "../../context/AuthContext";
import { ContactForm } from "../setup/Contacts";
import { AccountForm } from "../setup/ChartOfAccounts";
import { ACCOUNT_TYPES } from "../../data/sampleData";
import { useLookups } from "../../context/LookupsContext";
import PageTour, { useTour, byText } from "../../components/PageTour";

// Fixed Asset Management tour (parts that are not on the screen are skipped)
const FA_TOUR = [
  { target: '[data-tour="fa-top"] input', title: "Search", text: "Type an asset no, name, category, location, serial no or vendor." },
  { target: '[data-tour="fa-top"] select', title: "Status", text: "Active assets, disposed ones, or all." },
  { target: byText('[data-tour="fa-top"] button', "Post Depreciation"), title: "Post Depreciation", text: "Pick a month: the depreciation of every active asset is posted as one General Journal entry (Dr Depreciation Expense / Cr Accumulated Depreciation). A month already posted is skipped." },
  { target: byText('[data-tour="fa-top"] button', "Add Asset"), title: "Add Asset", text: "Name, cost, salvage value, useful life (months), the month depreciation starts and the 3 accounts. Monthly depreciation is straight-line." },
  { target: '[data-tour="fa-totals"]', title: "Totals", text: "Cost, accumulated depreciation, book value, and what is due this month." },
  { target: '[data-tour="fa-table"] tbody tr', title: "Schedule", text: "Click a row to see its depreciation schedule month by month and what is already posted." },
  { target: () => document.querySelector('[data-tour="fa-table"] tbody tr td:last-child button'), title: "More", text: "The ⋮ menu has the schedule, Edit, Dispose (or Restore) and Delete." },
];

const API = "/fixed-assets";
const ROUTE = "/task/fixed-assets";
const TABLE_HEIGHT = "calc(100vh - 375px)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => today().slice(0, 7);
const lastDayOf = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const fmtDay = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${String(d).padStart(2, "0")} ${y}`;
};
const fmtMonth = (ym) => {
  if (!ym || !/^\d{4}-\d{2}/.test(ym)) return ym || "—";
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};
const n2 = (v) => (Number(v) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cleanNum = (v) => String(v).replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");

export default function FixedAssets() {
  const { user } = useAuth();
  const notify = useToast();

  const [rows, setRows] = useState([]);
  const [accounts, setAccounts] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [edit, setEdit] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [dispose, setDispose] = useState(null);
  const [post, setPost] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  // starts on load (after the list is in) · skipped / closed → not again for 1 day · the Tour button shows it again
  const tour = useTour("fixed-assets", { auto: loadedOnce });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await apiFetch(API));
    } catch (e) {
      setError(e.message || "Couldn't load assets.");
      setRows([]);
    } finally {
      setLoading(false);
      setLoadedOnce(true);
    }
  }, []);

  useEffect(() => { load(); }, [load, user?.id, user?.caid]);
  useEffect(() => { apiFetch(`${API}/accounts`).then(setAccounts).catch(() => setAccounts([])); }, [user?.id, user?.caid]);
  useEffect(() => { apiFetch(`${API}/vendors`).then((v) => setVendors(v || [])).catch(() => setVendors([])); }, [user?.id, user?.caid]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) =>
      (!status || r.status === status) &&
      (!q || [r.asset_no, r.name, r.category, r.location, r.serial_no, r.vendor_name].join(" ").toLowerCase().includes(q))
    );
  }, [rows, query, status]);

  const totals = useMemo(() => ({
    cost: filtered.reduce((n, r) => n + Number(r.cost), 0),
    acc: filtered.reduce((n, r) => n + Number(r.accumulated), 0),
    book: filtered.reduce((n, r) => n + Number(r.book_value), 0),
    due: filtered.reduce((n, r) => n + (r.status === "active" ? Number(r.due_this_month) : 0), 0),
  }), [filtered]);

  const openNew = () => setEdit({
    id: null, name: "", category: "", description: "", location: "", serial_no: "", vendor_id: "",
    acquisition_date: today(), depreciation_start: thisMonth(), cost: "", salvage_value: "0", useful_life_months: "60",
    asset_account: "", accum_dep_account: "", dep_expense_account: "", remarks: "", locked: false,
  });
  const openEdit = (r) => setEdit({
    ...r, vendor_id: r.vendor_id ? String(r.vendor_id) : "", cost: String(r.cost), salvage_value: String(r.salvage_value), useful_life_months: String(r.useful_life_months),
    locked: !!r.last_posted,
  });

  const remove = async () => {
    try {
      const res = await apiFetch(`${API}/${toDelete.id}`, { method: "DELETE" });
      notify(res.message);
      setToDelete(null);
      load();
    } catch (e) {
      notify(e.message || "Couldn't delete.", "error");
      setToDelete(null);
    }
  };

  const restore = async (r) => {
    try { const res = await apiFetch(`${API}/${r.id}/restore`, { method: "POST" }); notify(res.message); load(); }
    catch (e) { notify(e.message || "Couldn't restore.", "error"); }
  };

  const columns = [
    { key: "asset_no", label: "Asset No", render: (r) => <span className="mono">{r.asset_no}</span> },
    {
      key: "name", label: "Asset", render: (r) => (
        <div>
          <div className="strong">{r.name}</div>
          <div className="muted small">
            {[r.category, r.location, r.vendor_name].filter(Boolean).join(" · ")}
            {Number(r.attachments) > 0 && <span title={`${r.attachments} attachment(s)`}>{[r.category, r.location, r.vendor_name].some(Boolean) ? " · " : ""}📎 {r.attachments}</span>}
          </div>
        </div>
      )
    },
    { key: "acquisition_date", label: "Acquired", render: (r) => fmtDay(r.acquisition_date) },
    { key: "cost", label: "Cost", align: "right", value: (r) => Number(r.cost), render: (r) => <span className="mono">{n2(r.cost)}</span> },
    { key: "life", label: "Life", align: "right", value: (r) => Number(r.useful_life_months), render: (r) => `${r.useful_life_months} mo` },
    { key: "monthly", label: "Monthly", align: "right", value: (r) => Number(r.monthly), render: (r) => <span className="mono">{n2(r.monthly)}</span> },
    { key: "accumulated", label: "Accum. Dep.", align: "right", value: (r) => Number(r.accumulated), render: (r) => <span className="mono">{n2(r.accumulated)}</span> },
    { key: "book_value", label: "Book Value", align: "right", value: (r) => Number(r.book_value), render: (r) => <span className="mono strong">{n2(r.book_value)}</span> },
    { key: "last_posted", label: "Posted Until", render: (r) => (r.last_posted ? fmtMonth(r.last_posted) : "—") },
    { key: "status", label: "Status", render: (r) => <Badge tone={r.status === "active" ? "green" : "gray"}>{r.status === "active" ? "Active" : "Disposed"}</Badge> },
  ];

  const rowActions = (r) => [
    { label: "Depreciation Schedule", onClick: () => setSchedule(r) },
    { label: "Edit", onClick: () => openEdit(r) },
    { label: "Attachments", onClick: () => openEdit(r) },
    r.status === "active"
      ? { label: "Dispose", onClick: () => setDispose({ id: r.id, name: r.name, disposed_date: today(), disposal_amount: "", remarks: "" }) }
      : { label: "Restore (undo disposal)", onClick: () => restore(r) },
    { label: "Delete", onClick: () => setToDelete(r) },
  ];

  return (
    <>
      <div data-tour="fa-top" style={{ display: "contents" }}>
        <SearchCard
          query={query}
          setQuery={setQuery}
          placeholder="Search asset no, name, category, location..."
          navTabs={[{ to: ROUTE, label: "Fixed Assets", end: true }]}
          actions={[
            { label: "Tour", onClick: tour.start },
            { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
            { label: "Post Depreciation", icon: "calendar", onClick: () => setPost(true) },
            { label: "Add Asset", icon: "plus", variant: "primary", onClick: openNew, disabled: !accounts },
          ]}
          extra={
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" style={{ width: 140 }}>
              <option value="active">Active</option>
              <option value="disposed">Disposed</option>
              <option value="">All</option>
            </select>
          }
          sticky
        />
      </div>

      {error && <div className="alert-error" role="alert">{error} <button className="btn btn-sm" onClick={load}>Try again</button></div>}

      <div className="card" data-tour="fa-totals" style={{ display: "flex", flexWrap: "wrap", gap: "8px 28px", padding: "10px 16px", marginBottom: 10, fontSize: 13.5 }}>
        <span><b>{filtered.length}</b> asset{filtered.length === 1 ? "" : "s"}</span>
        <span>Cost <b className="mono">{n2(totals.cost)}</b></span>
        <span>Accumulated <b className="mono">{n2(totals.acc)}</b></span>
        <span>Book value <b className="mono">{n2(totals.book)}</b></span>
        <span>Due {fmtMonth(thisMonth())} <b className="mono">{n2(totals.due)}</b></span>
      </div>

      <div className="sales-table" data-tour="fa-table">
        <DataTable
          bodyHeight={TABLE_HEIGHT}
          columns={columns}
          rows={loading ? [] : filtered}
          rowKey="id"
          exportName="fixed-assets"
          showToolbar={false}
          emptyText={loading ? "Loading…" : "No fixed assets yet. Click Add Asset."}
          onRowClick={(r) => setSchedule(r)}
          rowActions={rowActions}
        />
      </div>

      <PageTour open={tour.open} onClose={tour.close} steps={FA_TOUR} />
      {edit && accounts && (
        <AssetModal
          initial={edit}
          accounts={accounts}
          vendors={vendors}
          onAccountAdded={(a) => setAccounts((list) => (list || []).some((x) => x.account_code === a.account_code) ? list
            : [...(list || []), a].sort((x, y) => String(x.account_code).localeCompare(String(y.account_code), undefined, { numeric: true })))}
          onVendorAdded={(v) => setVendors((list) => [...list, v].sort((a, b) => String(a.name).localeCompare(String(b.name))))}
          onClose={() => setEdit(null)}
          onSaved={(m) => { setEdit(null); notify(m); load(); }}
        />
      )}
      {schedule && <ScheduleModal asset={schedule} onClose={() => setSchedule(null)} />}
      {dispose && <DisposeModal initial={dispose} onClose={() => setDispose(null)} onSaved={(m) => { setDispose(null); notify(m); load(); }} />}
      {post && <PostModal onClose={() => setPost(false)} onPosted={(m) => { setPost(false); notify(m); load(); }} />}
      {toDelete && (
        <ConfirmDialog title={`Delete ${toDelete.name}?`} message="Only assets without posted depreciation can be deleted."
          confirmLabel="Delete" onCancel={() => setToDelete(null)} onConfirm={remove} />
      )}
    </>
  );
}

/* ---------- Add / Edit asset ---------- */
function AssetModal({ initial, accounts, vendors, onAccountAdded, onVendorAdded, onClose, onSaved }) {
  const notify = useToast();
  const lookups = useLookups();
  const [f, setF] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const [pending, setPending] = useState([]);              // files picked before a new asset is saved

  /* ---------- + New Vendor (same popup as Expenses) ---------- */
  const [newVendor, setNewVendor] = useState(null);       // typed name
  const vendorOpts = [{ value: "", label: "— None —" }, ...vendors.map((v) => ({
    value: String(v.id), label: v.name, hint: [v.tin, v.branch_code].filter(Boolean).join(" · ") || undefined,
  }))];

  /* ---------- + New Account (same popup as Setup → Charts of Account) ---------- */
  const [adding, setAdding] = useState(null);             // { field, name }
  const [coa, setCoa] = useState(null);                   // /accounts – full chart (types, parents)
  const coaTree = useMemo(() => {
    const list = coa || [];
    const byCode = Object.fromEntries(list.map((a) => [a.code, a]));
    const kids = {};
    list.forEach((a) => { if (a.parent && byCode[a.parent]) (kids[a.parent] ??= []).push(a); });
    const descendants = (code) => {
      const out = [];
      const walk = (c) => (kids[c] || []).forEach((k) => { out.push(k.code); walk(k.code); });
      walk(code);
      return out;
    };
    const typeOptions = [...new Set([...(ACCOUNT_TYPES || []), ...list.map((a) => a.type).filter(Boolean)])];
    return { byCode, childrenOf: (c) => kids[c] || [], descendants, typeOptions };
  }, [coa]);
  // where the new account goes: under the header of an account like the one this dropdown is for
  const FIELD_HINT = { asset_account: /equipment|property|furniture|vehicle|building|machinery|fixed/i, accum_dep_account: /accum/i, dep_expense_account: /deprec/i };
  const suggestParent = (field) => {
    const list = coa || [];
    const current = list.find((a) => a.code === f[field]);
    if (current?.parent) return current.parent;
    const like = list.find((a) => !a.isGroup && a.parent && FIELD_HINT[field]?.test(a.name));
    return like?.parent || "";
  };
  const openNewAccount = async (field, typed) => {
    try {
      const list = coa || await apiFetch("/accounts");
      setCoa(list);
      setAdding({ field, name: typed || "" });
    } catch (e) {
      notify(e.message || "Couldn't load the chart of accounts.", "error");
    }
  };
  const saveNewAccount = async (acc) => {
    const res = await apiFetch("/accounts", { method: "POST", body: JSON.stringify(acc) });
    setCoa((list) => [...(list || []), { ...acc, isGroup: false }]);
    onAccountAdded({ account_code: acc.code, account_name: acc.name });
    set(adding.field, acc.code);
    notify(res.message || `${acc.code} – ${acc.name} added`);
    lookups?.refresh?.();
    setAdding(null);
  };

  const opts = (pred) => [{ value: "", label: "— Select —" }, ...accounts.filter(pred).map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` }))];
  const allOpts = opts(() => true);
  const accumOpts = opts((a) => /accum|depreciation/i.test(a.account_name)).length > 1 ? opts((a) => /accum|depreciation/i.test(a.account_name)) : allOpts;
  const expOpts = opts((a) => /deprec/i.test(a.account_name)).length > 1 ? opts((a) => /deprec/i.test(a.account_name)) : allOpts;

  const cost = Number(f.cost) || 0;
  const salvage = Number(f.salvage_value) || 0;
  const life = Number(f.useful_life_months) || 0;
  const monthly = life > 0 ? Math.round(((cost - salvage) / life) * 100) / 100 : 0;

  const submit = async () => {
    setError("");
    if (!f.name.trim()) return setError("Asset name is required.");
    if (!(cost > 0)) return setError("Cost is required.");
    if (salvage > cost) return setError("Salvage value can't be more than the cost.");
    if (!(life >= 1)) return setError("Useful life (months) is required.");
    if (!f.asset_account || !f.accum_dep_account || !f.dep_expense_account) return setError("Pick the asset, accumulated depreciation and depreciation expense accounts.");
    setSaving(true);
    try {
      const body = {
        name: f.name.trim(), vendor_id: f.vendor_id ? Number(f.vendor_id) : null, category: f.category || null, description: f.description || null, location: f.location || null,
        serial_no: f.serial_no || null, acquisition_date: f.acquisition_date, depreciation_start: f.depreciation_start,
        cost, salvage_value: salvage, useful_life_months: life,
        asset_account: f.asset_account, accum_dep_account: f.accum_dep_account, dep_expense_account: f.dep_expense_account, remarks: f.remarks || null,
      };
      const res = await apiFetch(f.id ? `${API}/${f.id}` : API, { method: f.id ? "PUT" : "POST", body: JSON.stringify(body) });
      // new asset: the files picked before saving go up now (S3 Fixed_Asset)
      if (!f.id && pending.length && res.id) {
        try { await uploadFiles(res.id, pending); }
        catch (e) { notify(`Saved, but the attachments failed: ${e.message || "upload error"}`, "error"); }
      }
      onSaved(res.message || "Asset saved");
    } catch (e) {
      setError(e.message || "Couldn't save.");
      setSaving(false);
    }
  };

  return (
    <Modal
      title={f.id ? `Edit ${f.asset_no}` : "Add Fixed Asset"}
      onClose={() => !saving && onClose()}
      size="lg"
      footer={<><button className="btn" onClick={onClose} disabled={saving}>Close</button><button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : "Save"}</button></>}
    >
      {error && <div className="alert-error" role="alert">{error}</div>}
      {f.locked && <div className="inv-banner" style={{ marginBottom: 10 }}>Depreciation is already posted, so cost, salvage, life, start month and depreciation accounts are locked.</div>}

      <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
        <Field label="Asset name *"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="Category"><input className="input" placeholder="e.g. Office Equipment" value={f.category || ""} onChange={(e) => set("category", e.target.value)} /></Field>
        <Field label="Location"><input className="input" value={f.location || ""} onChange={(e) => set("location", e.target.value)} /></Field>
        <div className="field" style={{ gridColumn: "1 / -1" }}><span className="field-label">Vendor</span>
          <SearchSelect value={f.vendor_id || ""} onChange={(v) => set("vendor_id", v)} options={vendorOpts} placeholder="— None —"
            searchPlaceholder="Search name or TIN..." aria-label="Vendor" onAddNew={(typed) => setNewVendor(typed)} addNewLabel="New Vendor" /></div>
        <Field label="Serial No"><input className="input" value={f.serial_no || ""} onChange={(e) => set("serial_no", e.target.value)} /></Field>
        <Field label="Acquisition date *"><input type="date" className="input" value={f.acquisition_date} onChange={(e) => set("acquisition_date", e.target.value)} /></Field>
        <Field label="Depreciation starts *"><input type="month" className="input" value={f.depreciation_start} disabled={f.locked} onChange={(e) => set("depreciation_start", e.target.value)} /></Field>
        <Field label="Cost *"><input className="input ta-right" inputMode="decimal" value={f.cost} disabled={f.locked} onChange={(e) => set("cost", cleanNum(e.target.value))} /></Field>
        <Field label="Salvage value"><input className="input ta-right" inputMode="decimal" value={f.salvage_value} disabled={f.locked} onChange={(e) => set("salvage_value", cleanNum(e.target.value))} /></Field>
        <Field label="Useful life (months) *"><input className="input ta-right" inputMode="numeric" value={f.useful_life_months} disabled={f.locked} onChange={(e) => set("useful_life_months", e.target.value.replace(/\D/g, ""))} /></Field>
      </div>

      <p className="muted small" style={{ margin: "4px 0 10px" }}>
        Straight-line: ({n2(cost)} − {n2(salvage)}) ÷ {life || 0} months = <b>{n2(monthly)}</b> per month
        {life ? ` (${(life / 12).toFixed(life % 12 ? 1 : 0)} years)` : ""}
      </p>

      <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
        <div className="field"><span className="field-label">Asset account *</span>
          <SearchSelect value={f.asset_account || ""} onChange={(v) => set("asset_account", v)} options={allOpts} searchPlaceholder="Search account..." aria-label="Asset account"
            onAddNew={(typed) => openNewAccount("asset_account", typed)} addNewLabel="New Account" /></div>
        <div className="field"><span className="field-label">Accumulated depreciation *</span>
          {f.locked ? <input className="input" readOnly value={f.accum_dep_account} /> :
            <SearchSelect value={f.accum_dep_account || ""} onChange={(v) => set("accum_dep_account", v)} options={accumOpts} searchPlaceholder="Search account..." aria-label="Accumulated depreciation account"
              onAddNew={(typed) => openNewAccount("accum_dep_account", typed)} addNewLabel="New Account" />}</div>
        <div className="field"><span className="field-label">Depreciation expense *</span>
          {f.locked ? <input className="input" readOnly value={f.dep_expense_account} /> :
            <SearchSelect value={f.dep_expense_account || ""} onChange={(v) => set("dep_expense_account", v)} options={expOpts} searchPlaceholder="Search account..." aria-label="Depreciation expense account"
              onAddNew={(typed) => openNewAccount("dep_expense_account", typed)} addNewLabel="New Account" />}</div>
      </div>
      <Field label="Remarks"><input className="input" value={f.remarks || ""} onChange={(e) => set("remarks", e.target.value)} /></Field>

      <AssetFiles assetId={f.id} pending={pending} setPending={setPending} />

      {newVendor !== null && (
        <ContactForm
          userType="Vendor"
          record={null}
          defaultName={newVendor}
          onClose={() => setNewVendor(null)}
          onSave={async (body) => {
            const res = await apiFetch("/contacts/vendor", { method: "POST", body: JSON.stringify(body) });
            onVendorAdded({ id: res.id, name: body.name, tin: body.tin, branch_code: body.branch_code });
            set("vendor_id", String(res.id));
            notify(res.message || `${body.name} added`);
            setNewVendor(null);
          }}
        />
      )}
      {adding && coa && (
        <AccountForm
          defaultParent={suggestParent(adding.field) || null}
          defaultName={adding.name}
          accounts={coa}
          byCode={coaTree.byCode}
          typeOptions={coaTree.typeOptions}
          childrenOf={coaTree.childrenOf}
          descendants={coaTree.descendants}
          onClose={() => setAdding(null)}
          onSave={saveNewAccount}
        />
      )}
    </Modal>
  );
}

/* ---------- Depreciation schedule ---------- */
function ScheduleModal({ asset, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiFetch(`${API}/${asset.id}/schedule`).then(setData).catch((e) => setError(e.message || "Couldn't load the schedule."));
  }, [asset.id]);
  const now = thisMonth();

  return (
    <Modal title={`Depreciation Schedule · ${asset.name}`} onClose={onClose} size="lg">
      <p className="muted small" style={{ marginTop: 0 }}>
        {asset.asset_no} · Cost {n2(asset.cost)} · Salvage {n2(asset.salvage_value)} · {asset.useful_life_months} months from {fmtMonth(asset.depreciation_start)}
      </p>
      {error && <div className="alert-error" role="alert">{error}</div>}
      <div className="table-scroll" style={{ maxHeight: "60vh" }}>
        <table className="table">
          <thead>
            <tr><th>Month</th><th className="ta-right">Depreciation</th><th className="ta-right">Accumulated</th><th className="ta-right">Book Value</th><th>Posted</th></tr>
          </thead>
          <tbody>
            {!data && !error && <tr><td colSpan={5}><span className="sk sk-cell" style={{ width: "60%" }} /></td></tr>}
            {data?.rows.map((r) => (
              <tr key={r.period} style={r.period === now ? { background: "rgba(37,99,235,.06)" } : undefined}>
                <td>{r.label}</td>
                <td className="ta-right mono">{n2(r.amount)}</td>
                <td className="ta-right mono">{n2(r.accumulated)}</td>
                <td className="ta-right mono strong">{n2(r.book_value)}</td>
                <td>{r.posted ? <Badge tone="green">{r.jv_no}</Badge> : r.period <= now && r.amount > 0 ? <Badge tone="orange">Not posted</Badge> : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

/* ---------- Post Depreciation for a month ---------- */
function PostModal({ onClose, onPosted }) {
  const [period, setPeriod] = useState(thisMonth());
  const [date, setDate] = useState(lastDayOf(thisMonth()));
  const [run, setRun] = useState(null);
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    if (!period) return;
    setRun(null);
    setError("");
    setDate(lastDayOf(period));
    apiFetch(`${API}/depreciation/preview?period=${period}`).then(setRun).catch((e) => setError(e.message || "Couldn't load."));
  }, [period]);

  const submit = async () => {
    setPosting(true);
    setError("");
    try {
      const res = await apiFetch(`${API}/depreciation/post`, { method: "POST", body: JSON.stringify({ period, transaction_date: date }) });
      onPosted(res.message);
    } catch (e) {
      setError(e.message || "Couldn't post.");
      setPosting(false);
    }
  };

  const dr = (run?.lines || []).reduce((n, l) => n + l.debit, 0);
  const cr = (run?.lines || []).reduce((n, l) => n + l.credit, 0);

  return (
    <Modal
      title="Post Depreciation"
      onClose={() => !posting && onClose()}
      size="lg"
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={posting}>Close</button>
          <button className="btn btn-primary" onClick={submit} disabled={posting || !run?.items.length}>
            {posting ? "Posting…" : `Post ${n2(run?.total || 0)}`}
          </button>
        </>
      }
    >
      <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <Field label="Month"><input type="month" className="input" value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
        <Field label="Journal date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {error && <div className="alert-error" role="alert">{error}</div>}
      {!run && !error && <span className="sk" style={{ display: "block", height: 120, borderRadius: 10 }} />}
      {run && (
        <>
          {run.already_posted > 0 && <p className="muted small">{run.already_posted} asset(s) were already posted for {fmtMonth(period)} and are skipped.</p>}
          {run.items.length === 0 ? (
            <div className="card" style={{ padding: 20, textAlign: "center" }}>Nothing to post for {fmtMonth(period)}.</div>
          ) : (
            <>
              <h4 style={{ margin: "10px 0 6px" }}>Assets ({run.items.length})</h4>
              <div className="table-scroll" style={{ maxHeight: 220 }}>
                <table className="table">
                  <thead><tr><th>Asset No</th><th>Asset</th><th className="ta-right">Amount</th></tr></thead>
                  <tbody>
                    {run.items.map((it) => (
                      <tr key={it.asset_id}><td className="mono">{it.asset_no}</td><td>{it.name}</td><td className="ta-right mono">{n2(it.amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h4 style={{ margin: "14px 0 6px" }}>General Journal entry · {run.jv_no}</h4>
              <table className="table journal-table">
                <thead><tr><th>Account</th><th className="ta-right">Debit</th><th className="ta-right">Credit</th></tr></thead>
                <tbody>
                  {run.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.account_code} - {l.account_name}</td>
                      <td className="ta-right mono">{l.debit ? n2(l.debit) : ""}</td>
                      <td className="ta-right mono">{l.credit ? n2(l.credit) : ""}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td /><td className="ta-right mono strong">{n2(dr)}</td><td className="ta-right mono strong">{n2(cr)}</td></tr></tfoot>
              </table>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

/* ---------- Dispose ---------- */
function DisposeModal({ initial, onClose, onSaved }) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      const res = await apiFetch(`${API}/${f.id}/dispose`, {
        method: "POST",
        body: JSON.stringify({ disposed_date: f.disposed_date, disposal_amount: Number(f.disposal_amount) || 0, remarks: f.remarks || null }),
      });
      onSaved(res.message);
    } catch (e) {
      setError(e.message || "Couldn't save.");
      setSaving(false);
    }
  };
  return (
    <Modal
      title={`Dispose · ${f.name}`}
      onClose={onClose}
      size="sm"
      footer={<><button className="btn" onClick={onClose} disabled={saving}>Close</button><button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? "Saving…" : "Dispose"}</button></>}
    >
      {error && <div className="alert-error" role="alert">{error}</div>}
      <p className="muted small" style={{ marginTop: 0 }}>No more depreciation after the disposal month.</p>
      <Field label="Disposal date"><input type="date" className="input" value={f.disposed_date} onChange={(e) => setF({ ...f, disposed_date: e.target.value })} /></Field>
      <Field label="Proceeds (if sold)"><input className="input ta-right" inputMode="decimal" value={f.disposal_amount} onChange={(e) => setF({ ...f, disposal_amount: cleanNum(e.target.value) })} /></Field>
      <Field label="Remarks"><input className="input" value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
    </Modal>
  );
}

/* ---------- Attachments (several per asset · S3 folder Fixed_Asset) ---------- */
const MAX_MB = 10;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt";
const fileSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
async function uploadFiles(assetId, files) {
  const fd = new FormData();
  files.forEach((file) => fd.append("files[]", file));
  return apiForm(`${API}/${assetId}/attachments`, fd);
}

function AssetFiles({ assetId, pending, setPending }) {
  const notify = useToast();
  const [files, setFiles] = useState(assetId ? null : []);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [toRemove, setToRemove] = useState(null);

  useEffect(() => {
    if (!assetId) return;
    apiFetch(`${API}/${assetId}/attachments`).then(setFiles).catch(() => setFiles([]));
  }, [assetId]);

  const pick = async (list) => {
    const all = Array.from(list || []);
    const big = all.filter((x) => x.size > MAX_MB * 1048576);
    if (big.length) notify(`${big.map((x) => x.name).join(", ")}: over ${MAX_MB} MB, not added.`, "error");
    const ok = all.filter((x) => x.size <= MAX_MB * 1048576);
    if (!ok.length) return;
    if (!assetId) { setPending((p) => [...p, ...ok]); return; }        // new asset: uploaded on Save
    setBusy(true);
    try {
      const res = await uploadFiles(assetId, ok);
      setFiles((x) => [...(x || []), ...(res.files || [])]);
      notify(res.message || "Attached");
    } catch (e) {
      notify(e.message || "Couldn't upload.", "error");
    } finally {
      setBusy(false);
    }
  };

  // opens in a viewer popup – ‹ › (or ← →) slide through all the files of this asset
  const [view, setView] = useState(null);                  // index in files
  const open = (file) => setView(Math.max(0, (files || []).findIndex((y) => y.id === file.id)));

  const remove = async () => {
    const file = toRemove;
    setToRemove(null);
    try {
      const res = await apiFetch(`${API}/${assetId}/attachments/${file.id}`, { method: "DELETE" });
      setFiles((x) => (x || []).filter((y) => y.id !== file.id));
      notify(res.message || "Removed");
    } catch (e) { notify(e.message || "Couldn't remove.", "error"); }
  };

  const count = (files?.length || 0) + pending.length;
  return (
    <div className="field" style={{ marginTop: 6 }}>
      <span className="field-label">Attachments {count > 0 && <span className="muted">({count})</span>}</span>
      <label
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}
        style={{
          display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: `1px dashed ${drag ? "var(--primary, #2563eb)" : "var(--border, #cbd5e1)"}`,
          borderRadius: 10, cursor: busy ? "wait" : "pointer", background: drag ? "rgba(37,99,235,.06)" : "transparent"
        }}>
        <span className="btn btn-sm" style={{ pointerEvents: "none" }}>{busy ? "Uploading…" : "📎 Attach files"}</span>
        <span className="muted small">Drop files here or click · several at once · PDF, images, Word, Excel · up to {MAX_MB} MB each</span>
        <input type="file" multiple hidden accept={ACCEPT} disabled={busy} onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      </label>

      {files === null && <span className="sk sk-cell" style={{ display: "block", width: "50%", marginTop: 8 }} />}
      {count > 0 && (
        <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: 4 }}>
          {(files || []).map((x) => (
            <li key={`s${x.id}`} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <button type="button" className="link-btn" onClick={() => open(x)} title="Open"
                style={{ border: 0, background: "none", padding: 0, color: "var(--primary, #2563eb)", textDecoration: "underline", cursor: "pointer", textAlign: "left" }}>{x.name}</button>
              <span className="muted small">{fileSize(x.size)} · {fmtDay(x.date)}{x.uploaded_by ? ` · ${x.uploaded_by}` : ""}</span>
              <button type="button" className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => setToRemove(x)} aria-label={`Remove ${x.name}`}>✕</button>
            </li>
          ))}
          {pending.map((x, i) => (
            <li key={`p${i}`} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <span>{x.name}</span>
              <span className="muted small">{fileSize(x.size)} · uploaded on Save</span>
              <button type="button" className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => setPending((p) => p.filter((_, j) => j !== i))} aria-label={`Remove ${x.name}`}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {view !== null && files?.length > 0 && (
        <FileViewer assetId={assetId} files={files} index={Math.min(view, files.length - 1)} setIndex={setView} onClose={() => setView(null)} />
      )}
      {toRemove && (
        <ConfirmDialog title={`Remove ${toRemove.name}?`} message="The file is deleted from storage." confirmLabel="Remove"
          onCancel={() => setToRemove(null)} onConfirm={remove} />
      )}
    </div>
  );
}

/* ---------- viewer: PDF / image in the popup, ‹ › to slide, Download ---------- */
const kindOf = (file) => {
  const n = String(file.name || "").toLowerCase();
  const m = String(file.mime || "").toLowerCase();
  if (m.includes("pdf") || n.endsWith(".pdf")) return "pdf";
  if (m.startsWith("image/") || /\.(jpe?g|png|gif|webp)$/.test(n)) return "image";
  if (m.startsWith("text/") || /\.(txt|csv)$/.test(n)) return "text";
  return "other";
};

function FileViewer({ assetId, files, index, setIndex, onClose }) {
  const [urls, setUrls] = useState({});                    // file id → object URL (kept while the viewer is open)
  const [error, setError] = useState("");
  const file = files[index];
  const kind = kindOf(file);
  const many = files.length > 1;
  const go = useCallback((d) => setIndex((i) => (i + d + files.length) % files.length), [files.length, setIndex]);

  useEffect(() => {
    if (!file || urls[file.id]) return;
    let alive = true;
    setError("");
    apiBlob(`${API}/${assetId}/attachments/${file.id}`)
      .then((b) => {
        const typed = kind === "pdf" ? new Blob([b], { type: "application/pdf" }) : b;
        if (alive) setUrls((u) => ({ ...u, [file.id]: URL.createObjectURL(typed) }));
      })
      .catch((e) => alive && setError(e.message || "Couldn't load the file."));
    return () => { alive = false; };
  }, [assetId, file, kind, urls]);

  // free the files when the viewer closes
  const urlsRef = useMemo(() => ({ current: {} }), []);
  urlsRef.current = urls;
  useEffect(() => () => Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u)), [urlsRef]);

  // ← → slide · Esc is handled by the Modal
  useEffect(() => {
    const k = (e) => {
      if (!many) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [go, many]);

  const url = urls[file.id];
  const download = () => {
    if (!url) return;
    const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
  };
  const arrow = (side) => ({
    position: "absolute", top: "50%", [side]: 10, transform: "translateY(-50%)", zIndex: 2,
    width: 42, height: 42, borderRadius: "50%", border: 0, cursor: "pointer", fontSize: 24, lineHeight: "42px",
    background: "rgba(15,23,42,.55)", color: "#fff", boxShadow: "0 2px 8px rgba(0,0,0,.25)",
  });

  return (
    <Modal
      title={`${file.name}${many ? ` · ${index + 1} / ${files.length}` : ""}`}
      onClose={onClose}
      size="xxlg"
      footer={
        <>
          {many && <button className="btn" onClick={() => go(-1)}>‹ Previous</button>}
          {many && <button className="btn" onClick={() => go(1)}>Next ›</button>}
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" onClick={download} disabled={!url}>Download</button>
        </>
      }
    >
      <div style={{ position: "relative", height: "72vh", borderRadius: 10, overflow: "hidden", background: "var(--bg, #f1f5f9)", display: "grid", placeItems: "center" }}>
        {many && <button type="button" style={arrow("left")} onClick={() => go(-1)} aria-label="Previous file">‹</button>}
        {many && <button type="button" style={arrow("right")} onClick={() => go(1)} aria-label="Next file">›</button>}

        {error ? <div className="alert-error" role="alert">{error}</div>
          : !url ? <span className="muted">Loading…</span>
            : kind === "image" ? <img src={url} alt={file.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
              : kind === "pdf" || kind === "text" ? <iframe src={url} title={file.name} style={{ width: "100%", height: "100%", border: 0, background: "#fff" }} />
                : (
                  <div style={{ textAlign: "center", padding: 20 }}>
                    <div style={{ fontSize: 44 }}>📄</div>
                    <p className="strong" style={{ margin: "8px 0 4px" }}>{file.name}</p>
                    <p className="muted small" style={{ margin: "0 0 12px" }}>This file type can't be shown here (Word / Excel). Download it to open it.</p>
                    <button className="btn btn-primary" onClick={download}>Download</button>
                  </div>
                )}
      </div>

      {/* thumbnails strip: click to jump */}
      {many && (
        <div style={{ display: "flex", gap: 6, marginTop: 10, overflowX: "auto" }}>
          {files.map((x, i) => (
            <button key={x.id} type="button" onClick={() => setIndex(i)} title={x.name}
              style={{
                flex: "0 0 auto", maxWidth: 180, padding: "6px 10px", borderRadius: 8, cursor: "pointer", fontSize: 12,
                border: `1px solid ${i === index ? "var(--primary, #2563eb)" : "var(--border, #e2e8f0)"}`,
                background: i === index ? "rgba(37,99,235,.08)" : "var(--card, #fff)", color: "inherit",
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"
              }}>
              {kindOf(x) === "image" ? "🖼" : kindOf(x) === "pdf" ? "📕" : "📄"} {x.name}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}