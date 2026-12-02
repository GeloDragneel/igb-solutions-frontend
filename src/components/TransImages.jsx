// Attachment (many files) for Sales / Purchases / Expenses / Purchase Orders
//   images, PDF, Word, Excel · nothing is saved here: added / removed files are kept until ADD / UPDATE,
//   then the page calls commitTransFiles(module, id, pending, removed)
//   files: t_transaction_images only (S3 Transaction_Files/…)
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icons";
import ConfirmDialog from "./ConfirmDialog";
import { useToast } from "./Toast";
import { apiFetch, apiBlob, apiForm } from "../context/AuthContext";
import "./TransImages.css";

const MAX = 30;
const MAX_MB = 10;
const ACCEPT = "image/*,.pdf,.doc,.docx,.xls,.xlsx";
const OK_EXT = /\.(jpe?g|png|gif|webp|bmp|pdf|docx?|xlsx?)$/i;
const extOf = (name) => (String(name || "").match(/\.([a-z0-9]+)$/i)?.[1] || "").toLowerCase();
const isImg = (name) => /^(jpe?g|png|gif|webp|bmp)$/.test(extOf(name));
const kindOf = (name) => (isImg(name) ? "img" : extOf(name) === "pdf" ? "pdf" : "file");

/** ADD / UPDATE: remove the files marked for removal, then upload the new ones */
export async function commitTransFiles(module, id, pending = [], removed = []) {
    if (!id) return;
    const errors = [];
    for (const fileId of removed) {
        try { await apiFetch(`/trans-images/${module}/${id}/${fileId}`, { method: "DELETE" }); }
        catch (e) { errors.push(e.message); }
    }
    if (pending.length) {
        try { await uploadTransImages(module, id, pending); }
        catch (e) { errors.push(e.message); }
    }
    if (errors.length) throw new Error(errors.join(" · "));
}

export async function uploadTransImages(module, id, files) {
    if (!id || !files?.length) return null;
    const form = new FormData();
    files.forEach((f) => form.append("images[]", f));
    return apiForm(`/trans-images/${module}/${id}`, form);
}

export default function TransImages({ module, transId, pending = [], setPending, removed = [], setRemoved, disabled = false }) {
    const notify = useToast();
    const inputRef = useRef(null);
    const [saved, setSaved] = useState([]);      // [{ id, file_name, url? }]
    const [loading, setLoading] = useState(!!transId);
    const [view, setView] = useState(null);      // index in `all`
    const [toRemove, setToRemove] = useState(null);
    const urlsRef = useRef([]);

    const fetchUrl = useCallback(async (r) => {
        const blob = await apiBlob(`/trans-images/${module}/${transId}/${r.id}`);
        const url = URL.createObjectURL(blob);
        urlsRef.current.push(url);
        return { url };
    }, [module, transId]);

    const load = useCallback(async () => {
        if (!transId) { setSaved([]); setLoading(false); return; }
        setLoading(true);
        try {
            const list = await apiFetch(`/trans-images/${module}/${transId}`);
            // images load now (previews); PDF / Word / Excel load when opened
            const rows = await Promise.all((list || []).map(async (r) => {
                if (!isImg(r.file_name)) return r;
                try { return { ...r, ...(await fetchUrl(r)) }; } catch { return r; }
            }));
            setSaved(rows);
        } catch { setSaved([]); }
        finally { setLoading(false); }
    }, [module, transId, fetchUrl]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

    const [pendUrls, setPendUrls] = useState([]);
    useEffect(() => {
        const urls = pending.map((f) => URL.createObjectURL(f));
        setPendUrls(urls);
        return () => urls.forEach((u) => URL.revokeObjectURL(u));
    }, [pending]);

    const all = [
        ...saved.filter((s) => !removed.includes(s.id)).map((s) => ({ key: `s${s.id}`, id: s.id, name: s.file_name || "File", url: s.url })),
        ...pending.map((f, i) => ({ key: `p${i}`, pendIdx: i, name: f.name, url: pendUrls[i], isNew: true })),
    ];

    // open a file that isn't loaded yet (PDF / Word / Excel)
    const open = async (i) => {
        setView(i);
        const im = all[i];
        if (!im || im.isNew || im.url) return;
        try {
            const got = await fetchUrl(im);
            setSaved((l) => l.map((s) => (s.id === im.id ? { ...s, ...got } : s)));
        } catch (e) {
            notify(e.message || "Couldn't load the file.", "error");
        }
    };

    const pick = (e) => {
        const files = [...(e.target.files || [])];
        e.target.value = "";
        addFiles(files);
    };
    // drag & drop onto the field
    const [over, setOver] = useState(false);
    const onDrop = (e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) addFiles([...(e.dataTransfer?.files || [])]);
    };
    const addFiles = (files) => {
        if (!files.length) return;
        const bad = files.find((f) => !OK_EXT.test(f.name));
        if (bad) return notify(`${bad.name}: only images, PDF, Word or Excel files.`, "error");
        const big = files.find((f) => f.size > MAX_MB * 1024 * 1024);
        if (big) return notify(`${big.name} is too big (max ${MAX_MB} MB).`, "error");
        if (all.length + files.length > MAX) return notify(`Up to ${MAX} files only.`, "error");
        setPending?.([...pending, ...files]);          // saved on ADD / UPDATE
    };

    // removed on ADD / UPDATE (new files just drop off)
    const remove = (img) => {
        setToRemove(null);
        setView(null);
        if (img.isNew) setPending?.(pending.filter((_, i) => i !== img.pendIdx));
        else setRemoved?.([...removed, img.id]);
    };

    return (
        <div
            className={`ti ${over ? "is-over" : ""} ${disabled ? "is-disabled" : ""}`}
            onDragOver={(e) => { if (!disabled) { e.preventDefault(); setOver(true); } }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
        >
            {!disabled && (
                <button type="button" className="ti-attach" onClick={() => inputRef.current?.click()} title="Attach files (images, PDF, Word, Excel)">
                    <Clip />
                    <span>Attach</span>
                </button>
            )}
            {loading ? (
                <span className="ti-sk sk" />
            ) : all.length === 0 ? (
                <span className="ti-empty">{disabled ? "No files" : "Drop files here or click Attach"}</span>
            ) : (
                <div className={`ti-chips ${all.length > 2 ? "is-compact" : ""}`}>
                    {/* 1–2 files: name chips · more: small previews */}
                    {all.slice(0, all.length > 2 ? 5 : 2).map((im, i) => (
                        <button type="button" key={im.key} className={`ti-chip ${im.isNew ? "is-new" : ""}`} onClick={() => open(i)}
                            title={im.isNew ? `${im.name} (saved on ADD / UPDATE)` : im.name}>
                            <span className="ti-chip-thumb"><Thumb im={im} /></span>
                            {all.length <= 2 && <span className="ti-chip-name">{im.name}</span>}
                        </button>
                    ))}
                    {all.length > 5 && (
                        <button type="button" className="ti-chip ti-chip-more" onClick={() => open(5)} title="View all files">+{all.length - 5}</button>
                    )}
                </div>
            )}
            {!loading && all.length > 0 && (
                <span className={`ti-count ${pending.length || removed.length ? "is-unsaved" : ""}`}
                    title={pending.length || removed.length ? "Not saved yet. Press ADD / UPDATE." : `${all.length} file${all.length === 1 ? "" : "s"}`}>
                    {all.length}
                </span>
            )}
            <input ref={inputRef} type="file" accept={ACCEPT} multiple hidden onChange={pick} />

            {view !== null && all[view] && (
                <Viewer
                    items={all}
                    index={view}
                    setIndex={(fn) => open(typeof fn === "function" ? fn(view) : fn)}
                    onClose={() => setView(null)}
                    onRemove={disabled ? null : (im) => { if (im.isNew) return remove(im); setView(null); setToRemove(im); }}
                />
            )}
            {toRemove && (
                <ConfirmDialog
                    title="Remove this file?"
                    message={`${toRemove.name} will be removed when you press UPDATE.`}
                    confirmLabel="Remove"
                    onCancel={() => setToRemove(null)}
                    onConfirm={() => remove(toRemove)}
                />
            )}
        </div>
    );
}

function Clip() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21.44 11.05 12.25 20.24a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
    );
}

function Thumb({ im }) {
    const k = kindOf(im.name);
    if (k === "img" && im.url) return <img src={im.url} alt="" />;
    return <span className={`ti-ext ti-ext-${k}`}>{extOf(im.name).toUpperCase().slice(0, 4) || "FILE"}</span>;
}

function Viewer({ items, index, setIndex, onClose, onRemove }) {
    const cur = items[index];
    const n = items.length;
    const go = useCallback((d) => setIndex((i) => (i + d + n) % n), [n, setIndex]);
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowLeft") go(-1);
            else if (e.key === "ArrowRight") go(1);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [go, onClose]);

    const k = kindOf(cur.name);
    return (
        <div className="ti-backdrop" onMouseDown={onClose}>
            <div className="ti-viewer" role="dialog" aria-modal="true" aria-label="Attachments" onMouseDown={(e) => e.stopPropagation()}>
                <header className="ti-head">
                    <div className="ti-title">
                        <strong>{index + 1} / {n}</strong>
                        <span title={cur.name}>{cur.name}{cur.isNew ? " · saved on ADD / UPDATE" : ""}</span>
                    </div>
                    {cur.url && <a className="btn btn-sm" href={cur.url} target="_blank" rel="noopener noreferrer">Open in new tab</a>}
                    {cur.url && <a className="btn btn-sm" href={cur.url} download={cur.name}>Download</a>}
                    {onRemove && <button type="button" className="btn btn-sm btn-danger" onClick={() => onRemove(cur)}>Remove</button>}
                    <button type="button" className="icon-btn ghost" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
                </header>
                <div className={`ti-stage ${k !== "img" ? "is-doc" : ""}`}>
                    {!cur.url ? (
                        <span className="sk ti-stage-sk" />
                    ) : k === "img" ? (
                        <img src={cur.url} alt={cur.name} />
                    ) : k === "pdf" ? (
                        <iframe src={cur.url} title={cur.name} />
                    ) : (
                        <div className="ti-msg"><p>No preview for this file type.</p><a className="btn btn-primary" href={cur.url} download={cur.name}>Download {cur.name}</a></div>
                    )}
                    {n > 1 && (
                        <>
                            <button type="button" className="ti-nav ti-prev" onClick={() => go(-1)} aria-label="Previous file">‹</button>
                            <button type="button" className="ti-nav ti-next" onClick={() => go(1)} aria-label="Next file">›</button>
                        </>
                    )}
                </div>
                {n > 1 && (
                    <div className="ti-reel">
                        {items.map((im, i) => (
                            <button type="button" key={im.key} className={`ti-thumb ${i === index ? "is-active" : ""} ${im.isNew ? "is-new" : ""}`} onClick={() => setIndex(i)} title={im.name}>
                                <Thumb im={im} />
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}