// Setup → Courier: Code · Courier
import { useCallback, useEffect, useMemo, useState } from "react";
import SearchCard from "../../components/SearchCard";
import DataTable from "../../components/DataTable";
import Modal, { Field } from "../../components/Modal";
import ConfirmDialog from "../../components/ConfirmDialog";
import { useToast } from "../../components/Toast";
import { useAuth, apiFetch } from "../../context/AuthContext";

const API = "/couriers";
const ROUTE = "/setup/couriers";
const TABLE_HEIGHT = "calc(100vh - 330px)";
const EMPTY = { id: null, code: "", description: "" };
const stamp = (v) => {
    if (!v) return "";
    const d = new Date(String(v).replace(" ", "T"));
    return isNaN(d) ? v : d.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(" at ", " ");
};

export default function Courier() {
    const { user } = useAuth();
    const notify = useToast();
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [form, setForm] = useState(null);
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [toDelete, setToDelete] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try { setRows(await apiFetch(API)); }
        catch (e) { setError(e.message || "Couldn't load couriers."); setRows([]); }
        finally { setLoading(false); }
    }, []);
    useEffect(() => { load(); }, [load, user?.id, user?.caid]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? rows.filter((r) => `${r.code || ""} ${r.description}`.toLowerCase().includes(q)) : rows;
    }, [rows, query]);

    const open = (r) => { setFormError(""); setForm(r ? { ...EMPTY, ...r, code: r.code || "" } : { ...EMPTY }); };

    const save = async () => {
        if (!form.description.trim()) return setFormError("Description is required.");
        setSaving(true);
        setFormError("");
        try {
            const res = await apiFetch(form.id ? `${API}/${form.id}` : API, {
                method: form.id ? "PUT" : "POST",
                body: JSON.stringify({ code: form.code.trim() || null, description: form.description.trim() }),
            });
            notify(res.message || "Courier successfully saved");
            setForm(null);
            load();
        } catch (e) {
            setFormError(e.message || "Couldn't save.");
        } finally {
            setSaving(false);
        }
    };

    const remove = async () => {
        const r = toDelete;
        setToDelete(null);
        try {
            const res = await apiFetch(`${API}/${r.id}`, { method: "DELETE" });
            notify(res.message || "Courier successfully deleted");
            setForm(null);
            load();
        } catch (e) {
            notify(e.message || "Couldn't delete.", "error");
        }
    };

    const columns = [
        { key: "code", label: "Code", render: (r) => (r.code ? <span className="mono">{r.code}</span> : <span className="muted">—</span>) },
        { key: "description", label: "Courier", render: (r) => <span className="strong">{r.description}</span> },
        { key: "timestamp", label: "Last Updated", render: (r) => <span className="muted">{stamp(r.timestamp)}</span> },
    ];

    return (
        <>
            <SearchCard
                query={query}
                setQuery={setQuery}
                placeholder="Search code or courier..."
                navTabs={[{ to: ROUTE, label: "Courier", end: true }]}
                actions={[
                    { label: loading ? "Loading…" : "Refresh", icon: "refresh", onClick: load, disabled: loading },
                    { label: "Add New", icon: "plus", variant: "primary", onClick: () => open(null) },
                ]}
                sticky
            />

            {error && <div className="alert-error" role="alert">{error} <button className="btn btn-sm" onClick={load}>Try again</button></div>}

            <div className="sales-table">
                <DataTable
                    bodyHeight={TABLE_HEIGHT}
                    columns={columns}
                    rows={loading ? [] : filtered}
                    rowKey="id"
                    exportName="couriers"
                    emptyText={loading ? "Loading…" : "No couriers yet. Click Add New."}
                    onRowClick={(r) => open(r)}
                    rowActions={(r) => [{ label: "Edit", onClick: () => open(r) }, { label: "Delete", onClick: () => setToDelete(r) }]}
                />
            </div>

            {form && (
                <Modal
                    title={form.id ? "Edit Courier" : "Add Courier"}
                    onClose={() => !saving && setForm(null)}
                    size="sm"
                    footer={
                        <>
                            {form.id && <button className="btn btn-danger" style={{ marginRight: "auto" }} onClick={() => setToDelete(form)} disabled={saving}>Delete</button>}
                            <button className="btn" onClick={() => setForm(null)} disabled={saving}>Close</button>
                            <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : form.id ? "Update" : "Add"}</button>
                        </>
                    }
                >
                    {formError && <div className="alert-error" role="alert">{formError}</div>}
                    <Field label="Code">
                        <input className="input mono" value={form.code} maxLength={30} onChange={(e) => setForm({ ...form, code: e.target.value })} autoFocus />
                    </Field>
                    <Field label="Description *">
                        <input className="input" value={form.description} maxLength={150} onChange={(e) => setForm({ ...form, description: e.target.value })} onKeyDown={(e) => e.key === "Enter" && save()} />
                    </Field>
                </Modal>
            )}

            {toDelete && (
                <ConfirmDialog
                    title={`Delete ${toDelete.description}?`}
                    message="This courier will be removed permanently."
                    confirmLabel="Delete"
                    onCancel={() => setToDelete(null)}
                    onConfirm={remove}
                />
            )}
        </>
    );
}