// Classification bracket warning – put once in the layout (under the top bar): <ClassificationGuard />
//   yearly sales above the client's classification (m_classification.sales_max) →
//   · client owner: a popup that can't be closed until a higher classification is saved
//   · staff / client staff: a red banner with "Update" (popup can be closed)
import { useCallback, useEffect, useState } from "react";
import { useToast } from "./Toast";
import { useAuth, apiFetch } from "../context/AuthContext";
import "./ClassificationGuard.css";

const peso = (n) => `₱${(Number(n) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const range = (b) => (!b ? "" : b.max == null ? `${peso(b.min)} and above` : `${peso(b.min)} to below ${peso(b.max)}`);

export default function ClassificationGuard() {
    const { user } = useAuth();
    const notify = useToast();
    const [cc, setCc] = useState(null);
    const [open, setOpen] = useState(false);
    const [pick, setPick] = useState(null);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState("");

    const load = useCallback(async () => {
        try {
            const r = await apiFetch("/classification-check");
            setCc(r);
            const bad = r?.exceeds || r?.missing;
            if (bad) setPick((p) => p ?? r.suggested?.id ?? r.choices?.[0]?.id ?? null);
            if (bad && r.force) setOpen(true);
            if (!bad) setOpen(false);
        } catch { /* no warning if it can't be checked */ }
    }, []);

    // on sign-in / client change, then every 10 minutes
    useEffect(() => {
        if (!user) return undefined;
        load();
        const t = setInterval(load, 10 * 60 * 1000);
        return () => clearInterval(t);
    }, [user?.id, user?.caid, load]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!cc || !(cc.exceeds || cc.missing)) return null;

    const save = async () => {
        if (!pick || saving) return;
        setSaving(true);
        setErr("");
        try {
            const r = await apiFetch("/classification-check", { method: "POST", body: JSON.stringify({ classification_id: pick }) });
            notify(r.message || "Classification updated.");
            setOpen(false);
            await load();
        } catch (e) {
            setErr(e.message || "Couldn't update the classification.");
        } finally {
            setSaving(false);
        }
    };

    const headline = cc.missing
        ? "No classification yet"
        : `Your ${cc.year} sales are above your classification`;
    const detail = cc.missing
        ? `Your ${cc.year} gross sales so far: ${peso(cc.sales)}. Pick the classification that fits.`
        : `${cc.year} gross sales so far: ${peso(cc.sales)} · ${cc.current?.name} is only ${range(cc.current)}.`;

    return (
        <>
            <div className="cg-banner" role="alert">
                <span className="cg-ic" aria-hidden="true">!</span>
                <div className="cg-txt">
                    <b>{headline}</b>
                    <span>{detail}{cc.suggested ? ` Should be ${cc.suggested.name}.` : ""}</span>
                </div>
                <button type="button" className="cg-btn" onClick={() => setOpen(true)}>Update classification</button>
            </div>

            {open && (
                <div className="cg-back" role="dialog" aria-modal="true" aria-label="Update classification"
                    onClick={(e) => { if (e.target === e.currentTarget && !cc.force) setOpen(false); }}>
                    <div className="cg-pop">
                        <div className="cg-head">
                            <span className="cg-ic is-big" aria-hidden="true">!</span>
                            <div>
                                <h3>{cc.missing ? "Pick your classification" : "Update your classification"}</h3>
                                <p>{detail}</p>
                            </div>
                            {!cc.force && <button type="button" className="cg-x" onClick={() => setOpen(false)} aria-label="Close">×</button>}
                        </div>

                        <div className="cg-stats">
                            <div><span>{cc.year} gross sales</span><b>{peso(cc.sales)}</b></div>
                            <div><span>Current</span><b className={cc.exceeds ? "is-bad" : ""}>{cc.current?.name || "—"}</b></div>
                            <div><span>Should be</span><b className="is-ok">{cc.suggested?.name || "—"}</b></div>
                        </div>

                        <div className="cg-list" role="radiogroup">
                            {(cc.choices || []).map((b) => (
                                <label key={b.id} className={`cg-opt${pick === b.id ? " is-on" : ""}`}>
                                    <input type="radio" name="cg-class" checked={pick === b.id} onChange={() => setPick(b.id)} />
                                    <div>
                                        <b>{b.name}{cc.suggested?.id === b.id && <em>Recommended</em>}</b>
                                        <span>Gross sales {range(b)}</span>
                                        {b.taxpayer_type && <small>Taxpayer type: {b.taxpayer_type}</small>}
                                    </div>
                                </label>
                            ))}
                        </div>

                        {cc.suggested?.taxpayer_type && cc.current?.taxpayer_type && cc.suggested.taxpayer_type !== cc.current.taxpayer_type && (
                            <div className="cg-note">Your taxpayer type changes to <b>{cc.suggested.taxpayer_type}</b>. Talk to your IGB team about the BIR registration update.</div>
                        )}
                        {err && <div className="alert-error">{err}</div>}

                        <div className="cg-foot">
                            {!cc.force && <button type="button" className="btn" onClick={() => setOpen(false)}>Later</button>}
                            <button type="button" className="btn btn-primary" onClick={save} disabled={!pick || saving}>
                                {saving ? "Saving…" : "Save classification"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}