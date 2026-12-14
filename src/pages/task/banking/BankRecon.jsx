// Task → Banking → Bank Reconciliation
//   Pick the bank / cash account, type the statement date and ending balance, tick what is on the statement.
//   Beginning + cleared deposits − cleared payments + interest − service charge = statement balance → Reconcile.
//   Service charge / interest are posted to the General Journal when reconciled.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SearchCard from "../../../components/SearchCard";
import Modal, { Field } from "../../../components/Modal";
import ConfirmDialog from "../../../components/ConfirmDialog";
import SearchSelect from "../../../components/SearchSelect";
import { useToast } from "../../../components/Toast";
import { useAuth, apiFetch, apiForm } from "../../../context/AuthContext";
import { BANKING_TABS, fmtDay, n2, today } from "./bankingShared";
import "./BankRecon.css";
import PageTour, { useTour, byText } from "../../../components/PageTour";

// Bank Reconciliation tour (follows the step on screen; parts that are not on the screen are skipped)
const RECON_TOUR = [
    { target: ".brc-steps", title: "3 steps", text: "1 · enter the statement, 2 · tick the transactions that are on it, 3 · reconciled." },
    { target: ".brc-upbox", title: "Upload the statement", text: "A photo, PDF, CSV or Excel of the passbook / statement: the ending balance and date are filled in and the matching transactions are ticked for you." },
    { target: ".brc-setup-grid", title: "Account and balances", text: "Pick the bank / cash account, then the statement's ending date and ending balance. The beginning balance comes from the last reconciliation." },
    { target: ".brc-check", title: "Bank charges and interest", text: "Tick this when the statement shows a service charge or interest that is not in the books yet; they are posted when you finish." },
    { target: ".brc-go", title: "Start", text: "Goes to the matching step (or back to your saved draft)." },
    { target: ".brc-meter", title: "Difference", text: "Statement balance vs. cleared balance. Keep ticking until the Difference is 0.00." },
    { target: ".brc-match", title: "Tick the transactions", text: "Click each row that is on the statement. Payments / Deposits / All filter the list; type an amount in the search to find it fast." },
    { target: ".brc-foot", title: "Save or finish", text: "Save for later keeps your ticks as a draft. Finish now (only at 0.00 difference) reconciles it." },
    { target: byText('[data-tour="brc-top"] button', "History"), title: "History", text: "Past reconciliations of the account with their report (4 methods) and Undo for the last one." },
];

const API = "/banking/recon";
const cleanAmt = (v) => String(v).replace(/[^\d.-]/g, "").replace(/(?!^)-/g, "").replace(/(\..*)\./g, "$1");
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const TYPE_TONE = { Collection: "#16a34a", Sales: "#16a34a", Payment: "#dc2626", Purchase: "#dc2626", Expense: "#ea580c", Journal: "#6366f1" };

export default function BankRecon() {
    const { user } = useAuth();
    const notify = useToast();

    const [lk, setLk] = useState(null);                 // { accounts, all_accounts }
    const [account, setAccount] = useState("");
    const [info, setInfo] = useState(null);             // { history, draft, last }
    const [step, setStep] = useState("setup");          // setup → match → done
    const [stmtDate, setStmtDate] = useState(today());
    const [stmtBal, setStmtBal] = useState("");
    const [begin, setBegin] = useState("0");
    const [lines, setLines] = useState([]);
    const [cleared, setCleared] = useState(() => new Set());
    const [charge, setCharge] = useState({ amount: "", account: "", date: "" });
    const [interest, setInterest] = useState({ amount: "", account: "", date: "" });
    const [showAdj, setShowAdj] = useState(false);
    const [q, setQ] = useState("");
    const [side, setSide] = useState("all");            // all | in | out
    const [onlyOpen, setOnlyOpen] = useState(false);    // hide the ticked ones
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [showHistory, setShowHistory] = useState(false);
    const [report, setReport] = useState(null);         // recon id
    const [done, setDone] = useState(null);             // { id, message } after Finish
    const [toUndo, setToUndo] = useState(null);
    // uploaded passbook / bank statement: { lines, ending_balance, ending_date, beginning_balance, name, token }
    const [stmt, setStmt] = useState(null);
    const [reading, setReading] = useState(false);
    const [showStmt, setShowStmt] = useState(true);
    const fileRef = useRef(null);
    // starts on load (after the account is in) · skipped / closed → not again for 1 day · the Tour button shows it again
    const tour = useTour("banking-recon", { auto: !!lk && (!!info || !lk.accounts?.length) });

    // accounts
    useEffect(() => {
        apiFetch(API)
            .then((d) => { setLk(d); setAccount((a) => a || d.accounts?.[0]?.account_code || ""); })
            .catch((e) => setError(e.message || "Couldn't load the accounts."));
    }, [user?.id, user?.caid]);

    // the account's history / draft → fill the form (a saved draft opens straight at the matching step)
    const loadInfo = useCallback(async (acc, keepStep = false) => {
        if (!acc) return;
        setError("");
        try {
            const d = await apiFetch(`${API}?account=${encodeURIComponent(acc)}`);
            setInfo(d);
            const dr = d.draft;
            setStmtDate(dr?.statement_date || today());
            setStmtBal(dr ? String(dr.statement_balance) : "");
            setBegin(String(d.last ? d.last.statement_balance : dr ? dr.beginning_balance : 0));
            setCharge({ amount: dr?.charge_amount ? String(dr.charge_amount) : "", account: dr?.charge_account || "", date: dr?.charge_date || "" });
            setInterest({ amount: dr?.interest_amount ? String(dr.interest_amount) : "", account: dr?.interest_account || "", date: dr?.interest_date || "" });
            setShowAdj(!!(dr?.charge_amount || dr?.interest_amount));
            setCleared(new Set(dr?.cleared || []));
            if (!keepStep) setStep(dr ? "match" : "setup");
        } catch (e) {
            setError(e.message || "Couldn't load the reconciliation.");
        }
    }, []);
    useEffect(() => { setDone(null); loadInfo(account); }, [account, loadInfo]);

    // not-yet-reconciled transactions up to the statement date
    const reqId = useRef(0);
    const loadLines = useCallback(async () => {
        if (!account || !/^\d{4}-\d{2}-\d{2}$/.test(stmtDate)) return;
        const id = ++reqId.current;
        setLoading(true);
        try {
            const d = await apiFetch(`${API}/transactions?account=${encodeURIComponent(account)}&to=${stmtDate}`);
            if (id === reqId.current) setLines(d || []);
        } catch (e) {
            if (id === reqId.current) setError(e.message || "Couldn't load the transactions.");
        } finally {
            if (id === reqId.current) setLoading(false);
        }
    }, [account, stmtDate]);
    useEffect(() => { if (step === "match") loadLines(); }, [step, loadLines]);

    // ---------- math ----------
    const keys = useMemo(() => new Set(lines.map((l) => l.key)), [lines]);
    const isOn = (k) => cleared.has(k) && keys.has(k);
    const sum = (list) => r2(list.reduce((n, l) => n + Math.abs(l.amount), 0));
    const depOn = lines.filter((l) => l.amount > 0 && isOn(l.key));
    const payOn = lines.filter((l) => l.amount < 0 && isOn(l.key));
    const clearedBal = r2((Number(begin) || 0) + sum(depOn) - sum(payOn) + (Number(interest.amount) || 0) - (Number(charge.amount) || 0));
    const hasStmt = stmtBal !== "" && !isNaN(Number(stmtBal));
    const diff = hasStmt ? r2(Number(stmtBal) - clearedBal) : null;
    const balanced = diff !== null && Math.abs(diff) < 0.005;
    const firstRecon = !info?.last;

    const toggle = (k) => setCleared((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
    const setAll = (list, on) => setCleared((s) => { const n = new Set(s); list.forEach((l) => (on ? n.add(l.key) : n.delete(l.key))); return n; });

    const accOpts = (lk?.accounts || []).map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}`, hint: a.suggested ? "bank / cash" : undefined }));
    const allOpts = [{ value: "", label: "— Select —" }, ...(lk?.all_accounts || []).map((a) => ({ value: a.account_code, label: `${a.account_code} - ${a.account_name}` }))];
    const accName = (lk?.accounts || []).find((a) => a.account_code === account)?.account_name || "";

    // what the list shows: search · money in / out · hide ticked
    const shown = lines.filter((l) => {
        if (side === "in" && l.amount < 0) return false;
        if (side === "out" && l.amount > 0) return false;
        if (onlyOpen && isOn(l.key)) return false;
        const t = q.trim().toLowerCase();
        if (!t) return true;
        const amt = String(Math.abs(l.amount));
        return `${l.ref} ${l.party} ${l.memo} ${l.type}`.toLowerCase().includes(t) || amt.includes(t.replace(/,/g, ""));
    });
    const allShownOn = shown.length > 0 && shown.every((l) => isOn(l.key));

    const save = async (finish) => {
        setError("");
        if (!hasStmt) return setError("Type the statement ending balance.");
        if (finish && !balanced) return setError(`Difference is ${n2(diff)} – it must be 0.00 to finish.`);
        setSaving(true);
        try {
            const res = await apiFetch(API, {
                method: "POST",
                body: JSON.stringify({
                    account, statement_date: stmtDate, statement_balance: Number(stmtBal), beginning_balance: Number(begin) || 0,
                    cleared: [...cleared].filter((k) => keys.has(k)),
                    charge_amount: Number(charge.amount) || 0, charge_account: charge.account || null, charge_date: charge.date || null,
                    interest_amount: Number(interest.amount) || 0, interest_account: interest.account || null, interest_date: interest.date || null,
                    finish,
                }),
            });
            notify(res.message);
            if (finish) {
                setDone({ id: res.id, deposits: depOn.length, payments: payOn.length, balance: Number(stmtBal), date: stmtDate });
                setStep("done");
                await loadInfo(account, true);
            } else {
                await loadInfo(account, true);
            }
        } catch (e) {
            setError(e.message || "Couldn't save.");
        } finally {
            setSaving(false);
        }
    };

    const undo = async () => {
        const r = toUndo;
        setToUndo(null);
        try {
            const res = await apiFetch(`${API}/${r.id}`, { method: "DELETE" });
            notify(res.message);
            setDone(null);
            await loadInfo(account);
        } catch (e) {
            notify(e.message || "Couldn't undo.", "error");
        }
    };

    /* ---------- passbook / statement upload ---------- */
    const readStatement = async (file) => {
        if (!file) return;
        setReading(true);
        setError("");
        try {
            const fd = new FormData();
            fd.append("file", file);
            const r = await apiForm(`${API}/statement`, fd);
            if (!r.lines?.length) { setError("No transactions could be read from that file. Try a clearer photo, a PDF, or the CSV / Excel download from your bank."); return; }
            setStmt({ ...r, name: file.name, token: Date.now() });
            setShowStmt(true);
            // fill in what the statement says (only fields still empty)
            if (r.ending_balance != null && stmtBal === "") setStmtBal(String(r.ending_balance));
            if (r.ending_date) setStmtDate((d) => (info?.draft ? d : r.ending_date));
            if (r.beginning_balance != null && firstRecon && (Number(begin) || 0) === 0) setBegin(String(r.beginning_balance));
            notify(`${r.count} transaction(s) read from ${file.name}`);
        } catch (e) {
            setError(e.message || "Couldn't read the statement.");
        } finally {
            setReading(false);
            if (fileRef.current) fileRef.current.value = "";
        }
    };

    // statement line → book transaction: same amount (and direction when known), closest date within 15 days, each used once
    const matchOf = useMemo(() => {
        if (!stmt?.lines?.length || !lines.length) return [];
        const used = new Set();
        return stmt.lines.map((s) => {
            let best = null;
            let bestD = Infinity;
            for (const b of lines) {
                if (used.has(b.key) || Math.abs(Math.abs(b.amount) - s.abs) > 0.005) continue;
                if (s.amount != null && Math.sign(s.amount) !== Math.sign(b.amount)) continue;
                const d = Math.abs((new Date(b.date) - new Date(s.date)) / 864e5);
                if (d <= 15 && d < bestD) { best = b; bestD = d; }
            }
            if (best) used.add(best.key);
            return best;
        });
    }, [stmt, lines]);

    // after an upload: tick the matched transactions once and suggest the bank-only interest / service charge
    const appliedFor = useRef(null);
    useEffect(() => {
        if (!stmt || !lines.length || appliedFor.current === stmt.token || step !== "match") return;
        appliedFor.current = stmt.token;
        setCleared((c) => { const n = new Set(c); matchOf.forEach((b) => b && n.add(b.key)); return n; });
        const extra = stmt.lines.filter((_, i) => !matchOf[i]);
        const intAmt = r2(extra.filter((l) => l.amount > 0 && /\b(int|interest)\b/i.test(l.description)).reduce((n, l) => n + l.abs, 0));
        const scAmt = r2(extra.filter((l) => l.amount < 0 && /\b(sc|service|charge|fee|bank charge)\b/i.test(l.description)).reduce((n, l) => n + l.abs, 0));
        if (intAmt && !Number(interest.amount)) { setInterest((x) => ({ ...x, amount: String(intAmt) })); setShowAdj(true); }
        if (scAmt && !Number(charge.amount)) { setCharge((x) => ({ ...x, amount: String(scAmt) })); setShowAdj(true); }
    }, [stmt, lines, matchOf, step]); // eslint-disable-line react-hooks/exhaustive-deps
    const matchedCount = matchOf.filter(Boolean).length;

    const UploadBtn = ({ label = "Upload passbook / statement" }) => (
        <>
            <input ref={fileRef} type="file" hidden accept=".jpg,.jpeg,.png,.pdf,.csv,.xlsx,.xls" onChange={(e) => readStatement(e.target.files?.[0])} />
            <button type="button" className="btn brc-upload" onClick={() => fileRef.current?.click()} disabled={reading || !account}>
                {reading ? "Reading the statement…" : `⬆ ${label}`}
            </button>
        </>
    );

    const stepNo = { setup: 1, match: 2, done: 3 }[step];
    const status = diff === null ? null
        : balanced ? { tone: "ok", text: "You're balanced! The checked transactions match your statement – press Finish now." }
            : { tone: "bad", text: `Difference of ${n2(Math.abs(diff))} – keep checking off transactions, or check the beginning / ending balance and the amounts.` };

    return (
        <>
            <div data-tour="brc-top" style={{ display: "contents" }}>
                <SearchCard
                    query={q}
                    setQuery={setQ}
                    placeholder={step === "match" ? "Find by reference, payee or amount..." : "Search..."}
                    navTabs={BANKING_TABS}
                    actions={[
                        { label: "Tour", onClick: tour.start },
                        { label: "History by account", icon: "calendar", onClick: () => setShowHistory(true), disabled: !account },
                    ]}
                    sticky
                />
            </div>

            {error && <div className="alert-error" role="alert">{error}</div>}
            {lk && !lk.accounts?.length && <div className="alert-error" role="alert">No bank / cash account yet (1xxxx posting accounts in the Chart of Accounts).</div>}

            {/* ---------- steps ---------- */}
            <ol className="brc-steps" aria-label="Steps">
                {[["1", "Enter your statement"], ["2", "Check off transactions"], ["3", "Reconciled"]].map(([n, label]) => (
                    <li key={n} className={Number(n) < stepNo ? "is-past" : Number(n) === stepNo ? "is-now" : ""}>
                        <i>{Number(n) < stepNo ? "✓" : n}</i><span>{label}</span>
                    </li>
                ))}
            </ol>

            {/* ---------- 1 · statement ---------- */}
            {step === "setup" && (
                <section className="card brc-setup">
                    <h3>Which account do you want to reconcile?</h3>
                    <p className="muted">Get your bank statement (or passbook) ready. You will tick the transactions on it one by one.</p>
                    <div className="brc-upbox">
                        <div>
                            <b>Have a photo, PDF or download of the statement?</b>
                            <small className="muted">Upload it and the ending balance, ending date and the matching transactions are filled in for you. JPG · PNG · PDF · CSV · Excel</small>
                            {stmt && <small className="brc-upok">✓ {stmt.name} · {stmt.count} transaction(s) read{stmt.ending_balance != null ? ` · ending balance ${n2(stmt.ending_balance)}` : ""}</small>}
                        </div>
                        <UploadBtn />
                    </div>
                    <div className="brc-setup-grid">
                        <div className="field brc-span2">
                            <span className="field-label">Bank / cash account</span>
                            <SearchSelect value={account} onChange={setAccount} options={accOpts} searchPlaceholder="Search account..." aria-label="Bank / cash account" />
                            <small className="muted">
                                {info?.last ? `Last statement ending date: ${fmtDay(info.last.statement_date)} · ending balance ${n2(info.last.statement_balance)}` : "This account has not been reconciled yet."}
                            </small>
                        </div>
                        <Field label="Ending date" hint="The last date on your statement">
                            <input type="date" className="input" value={stmtDate} min={info?.last?.statement_date || undefined} onChange={(e) => setStmtDate(e.target.value)} />
                        </Field>
                        <Field label="Ending balance" hint="The balance on that date">
                            <input className="input ta-right mono brc-big" inputMode="decimal" placeholder="0.00" value={stmtBal} onChange={(e) => setStmtBal(cleanAmt(e.target.value))} autoFocus />
                        </Field>
                        <Field label="Beginning balance" hint={firstRecon ? "First time: the bank balance before your oldest transaction here" : "Taken from your last reconciliation"}>
                            <input className="input ta-right mono" inputMode="decimal" readOnly={!firstRecon} value={begin} onChange={(e) => setBegin(cleanAmt(e.target.value))} />
                        </Field>
                    </div>

                    <label className="brc-check">
                        <input type="checkbox" checked={showAdj} onChange={(e) => setShowAdj(e.target.checked)} />
                        My statement shows a <b>bank service charge</b> or <b>interest earned</b> that isn&apos;t in the books yet
                    </label>
                    {showAdj && <AdjBoxes charge={charge} setCharge={setCharge} interest={interest} setInterest={setInterest} stmtDate={stmtDate} allOpts={allOpts} />}

                    <div className="brc-setup-foot">
                        {info?.draft && <span className="muted small">You have a saved draft for this account.</span>}
                        <button className="btn btn-primary brc-go" disabled={!account || !hasStmt} onClick={() => setStep("match")}>
                            {info?.draft ? "Resume reconciling →" : "Start reconciling →"}
                        </button>
                    </div>
                </section>
            )}

            {/* ---------- 2 · match ---------- */}
            {step === "match" && (
                <>
                    <section className={`card brc-meter ${status ? `is-${status.tone}` : ""}`}>
                        <div className="brc-meter-top">
                            <small>{account} · {accName} · statement ending date {fmtDay(stmtDate)}</small>
                            <button type="button" className="link-like" onClick={() => setStep("setup")}>Edit info</button>
                        </div>
                        <div className="brc-qb">
                            <div className="brc-qb-cell">
                                <b className="mono">{n2(stmtBal)}</b><span>Statement ending balance</span>
                            </div>
                            <div className="brc-qb-cell">
                                <b className="mono">{n2(clearedBal)}</b><span>Cleared balance</span>
                                <small className="mono">
                                    {n2(begin)} beginning − {n2(sum(payOn))} ({payOn.length} payments) + {n2(sum(depOn))} ({depOn.length} deposits)
                                    {Number(interest.amount) ? ` + ${n2(interest.amount)} interest` : ""}{Number(charge.amount) ? ` − ${n2(charge.amount)} charge` : ""}
                                </small>
                            </div>
                            <div className="brc-qb-cell is-diff">
                                <b className="mono">{diff === null ? "—" : n2(diff)}</b><span>Difference</span>
                            </div>
                        </div>
                        <p className="brc-meter-msg">{status?.text}</p>
                    </section>

                    {stmt ? (
                        <section className="card brc-stmtp">
                            <header onClick={() => setShowStmt((v) => !v)} role="button" tabIndex={0}>
                                <b>Your statement · {stmt.name}</b>
                                <span className="muted small">{matchedCount} of {stmt.lines.length} matched to your books{stmt.lines.length - matchedCount ? ` · ${stmt.lines.length - matchedCount} not found` : ""}</span>
                                <span style={{ flex: 1 }} />
                                <span onClick={(e) => e.stopPropagation()}><UploadBtn label="Upload another" /></span>
                                <span className="muted small">{showStmt ? "Hide ▲" : "Show ▼"}</span>
                            </header>
                            {showStmt && (
                                <div className="table-scroll" style={{ maxHeight: 260 }}>
                                    <table className="table">
                                        <thead><tr><th>Date</th><th>Description</th><th className="ta-right">Withdrawal</th><th className="ta-right">Deposit</th><th className="ta-right">Balance</th><th>In your books</th></tr></thead>
                                        <tbody>
                                            {stmt.lines.map((l, i) => {
                                                const m = matchOf[i];
                                                return (
                                                    <tr key={i} className={m ? "is-matched" : "is-missing"}>
                                                        <td style={{ whiteSpace: "nowrap" }}>{fmtDay(l.date)}</td>
                                                        <td className="brc-memo">{l.description || "—"}</td>
                                                        <td className="ta-right mono brc-out">{l.amount < 0 ? n2(l.abs) : l.amount == null ? n2(l.abs) : ""}</td>
                                                        <td className="ta-right mono brc-in">{l.amount > 0 ? n2(l.abs) : ""}</td>
                                                        <td className="ta-right mono">{l.balance != null ? n2(l.balance) : ""}</td>
                                                        <td>
                                                            {m
                                                                ? <span className="brc-chip" style={{ "--c": "#16a34a" }}>✓ {m.type} {m.ref}</span>
                                                                : /\b(int|interest)\b/i.test(l.description) ? <span className="brc-chip" style={{ "--c": "#6366f1" }}>Interest – bank only</span>
                                                                    : /\b(sc|service|charge|fee)\b/i.test(l.description) ? <span className="brc-chip" style={{ "--c": "#ea580c" }}>Service charge – bank only</span>
                                                                        : <span className="brc-chip" style={{ "--c": "#dc2626" }}>Not in your books</span>}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>
                    ) : (
                        <section className="card brc-upbox brc-upbox-row">
                            <div><b>Tip:</b> <span className="muted">upload the passbook or statement and the matching transactions are ticked for you.</span></div>
                            <UploadBtn />
                        </section>
                    )}

                    <section className="card brc-match">
                        <header>
                            <div className="brc-seg" role="tablist" aria-label="Show">
                                {[["out", `Payments (${lines.filter((l) => l.amount < 0).length})`], ["in", `Deposits (${lines.filter((l) => l.amount > 0).length})`], ["all", `All (${lines.length})`]].map(([k, label]) => (
                                    <button key={k} type="button" role="tab" aria-selected={side === k} className={side === k ? "on" : ""} onClick={() => setSide(k)}>{label}</button>
                                ))}
                            </div>
                            <label className="brc-check small"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Hide ticked</label>
                            <span style={{ flex: 1 }} />
                            <button className="btn btn-sm" disabled={!shown.length} onClick={() => setAll(shown, !allShownOn)}>{allShownOn ? "Untick all shown" : "Tick all shown"}</button>
                        </header>
                        <p className="brc-tip muted small">Check off each transaction that is on your statement (click the row). Tip: type an amount in the search box to find it fast.</p>
                        <div className="table-scroll" style={{ maxHeight: "52vh" }}>
                            <table className="table brc-table">
                                <thead>
                                    <tr><th>Date</th><th>Type</th><th>Ref No.</th><th>Payee</th><th>Memo</th><th className="ta-right">Payment</th><th className="ta-right">Deposit</th><th className="ta-center" style={{ width: 48 }}>✓</th></tr>
                                </thead>
                                <tbody>
                                    {loading && !lines.length && <tr><td colSpan={8}><span className="sk sk-cell" style={{ width: "60%" }} /></td></tr>}
                                    {!loading && !shown.length && (
                                        <tr><td colSpan={8} className="empty">{lines.length ? "Nothing matches the filter." : `No transactions on this account up to ${fmtDay(stmtDate)} that aren't reconciled yet.`}</td></tr>
                                    )}
                                    {shown.map((l) => {
                                        const on = isOn(l.key);
                                        return (
                                            <tr key={l.key} className={on ? "is-on" : ""} onClick={() => toggle(l.key)}>
                                                <td style={{ whiteSpace: "nowrap" }}>{fmtDay(l.date)}</td>
                                                <td><span className="brc-chip" style={{ "--c": TYPE_TONE[l.type] || "#64748b" }}>{l.type}</span></td>
                                                <td className="mono">{l.ref || "—"}</td>
                                                <td className="brc-memo">{l.party || ""}</td>
                                                <td className="brc-memo muted">{l.memo}</td>
                                                <td className="ta-right mono brc-out">{l.amount < 0 ? n2(-l.amount) : ""}</td>
                                                <td className="ta-right mono brc-in">{l.amount > 0 ? n2(l.amount) : ""}</td>
                                                <td className="ta-center"><span className={`brc-tick ${on ? "on" : ""}`} role="checkbox" aria-checked={on} aria-label={`Cleared ${l.ref}`}>{on ? "✓" : ""}</span></td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <section className="card brc-adj-wrap">
                        <label className="brc-check">
                            <input type="checkbox" checked={showAdj} onChange={(e) => setShowAdj(e.target.checked)} />
                            Bank service charge or interest on the statement?
                            {(Number(charge.amount) || Number(interest.amount)) ? <span className="muted small"> · charge {n2(charge.amount)} · interest {n2(interest.amount)}</span> : null}
                        </label>
                        {showAdj && <AdjBoxes charge={charge} setCharge={setCharge} interest={interest} setInterest={setInterest} stmtDate={stmtDate} allOpts={allOpts} />}
                    </section>

                    <div className="brc-foot">
                        <button className="btn" onClick={() => setStep("setup")} disabled={saving}>← Edit info</button>
                        {info?.draft && <button className="btn" onClick={() => setToUndo({ ...info.draft })} disabled={saving}>Discard draft</button>}
                        <span style={{ flex: 1 }} />
                        <button className="btn" onClick={() => loadInfo(account)} disabled={saving} title="Go back to what was last saved">Close without saving</button>
                        <button className="btn" onClick={() => save(false)} disabled={saving || !hasStmt}>{saving ? "Saving…" : "Save for later"}</button>
                        <button className="btn btn-primary brc-go" onClick={() => save(true)} disabled={saving || !balanced}
                            title={balanced ? "" : "The difference must be 0.00"}>
                            {balanced ? "✓ Finish now" : "Finish now"}
                        </button>
                    </div>
                </>
            )}

            {/* ---------- 3 · done ---------- */}
            {step === "done" && done && (
                <section className="card brc-done">
                    <div className="brc-done-ico" aria-hidden="true">✓</div>
                    <h3>Success! {accName} is reconciled up to {fmtDay(done.date)}</h3>
                    <p className="muted">{done.deposits} deposit(s) and {done.payments} payment(s) matched · ending balance {n2(done.balance)}.</p>
                    <div className="brc-done-actions">
                        <button className="btn btn-primary" onClick={() => setReport(done.id)}>View report</button>
                        <button className="btn" onClick={() => { setDone(null); loadInfo(account); }}>Reconcile the next statement</button>
                        <button className="btn" onClick={() => setShowHistory(true)}>History by account</button>
                    </div>
                </section>
            )}

            {showHistory && (
                <HistoryModal
                    list={info?.history || []}
                    lastId={info?.last?.id}
                    onReport={(id) => { setShowHistory(false); setReport(id); }}
                    onUndo={(r) => { setShowHistory(false); setToUndo(r); }}
                    onClose={() => setShowHistory(false)}
                />
            )}
            {report && <ReportModal id={report} onClose={() => setReport(null)} />}
            <PageTour open={tour.open} onClose={tour.close} steps={RECON_TOUR} />
            {toUndo && (
                <ConfirmDialog
                    title={toUndo.status === "done" ? `Undo the reconciliation of ${fmtDay(toUndo.statement_date)}?` : "Discard the saved draft?"}
                    message={toUndo.status === "done"
                        ? `Its ${toUndo.items} cleared transaction(s) become uncleared again${toUndo.jv_no ? ` and the service charge / interest entry ${toUndo.jv_no} is removed from the General Journal` : ""}.`
                        : "The ticks and amounts you saved for later are removed."}
                    confirmLabel={toUndo.status === "done" ? "Undo" : "Discard"}
                    onCancel={() => setToUndo(null)}
                    onConfirm={undo}
                />
            )}
        </>
    );
}

/* ---------- service charge / interest boxes ---------- */
function AdjBoxes({ charge, setCharge, interest, setInterest, stmtDate, allOpts }) {
    return (
        <div className="brc-adj">
            <div className="brc-adj-box">
                <span className="brc-adj-h">Bank service charge <small className="muted">– recorded as an expense when you finish</small></span>
                <div className="brc-adj-row">
                    <input className="input ta-right mono" inputMode="decimal" placeholder="0.00" value={charge.amount} onChange={(e) => setCharge((c) => ({ ...c, amount: cleanAmt(e.target.value) }))} aria-label="Service charge amount" />
                    <input type="date" className="input" value={charge.date || stmtDate} onChange={(e) => setCharge((c) => ({ ...c, date: e.target.value }))} aria-label="Service charge date" />
                </div>
                <SearchSelect value={charge.account} onChange={(v) => setCharge((c) => ({ ...c, account: v }))} options={allOpts} searchPlaceholder="Expense account (e.g. Bank Charges)..." aria-label="Service charge account" />
            </div>
            <div className="brc-adj-box">
                <span className="brc-adj-h">Interest earned <small className="muted">– recorded as income when you finish</small></span>
                <div className="brc-adj-row">
                    <input className="input ta-right mono" inputMode="decimal" placeholder="0.00" value={interest.amount} onChange={(e) => setInterest((c) => ({ ...c, amount: cleanAmt(e.target.value) }))} aria-label="Interest amount" />
                    <input type="date" className="input" value={interest.date || stmtDate} onChange={(e) => setInterest((c) => ({ ...c, date: e.target.value }))} aria-label="Interest date" />
                </div>
                <SearchSelect value={interest.account} onChange={(v) => setInterest((c) => ({ ...c, account: v }))} options={allOpts} searchPlaceholder="Income account (e.g. Interest Income)..." aria-label="Interest account" />
            </div>
        </div>
    );
}

/* ---------- history ---------- */
function HistoryModal({ list, lastId, onReport, onUndo, onClose }) {
    return (
        <Modal title="Reconciliation history" onClose={onClose} size="lg" footer={<button className="btn" onClick={onClose}>Close</button>}>
            <div className="table-scroll">
                <table className="table">
                    <thead><tr><th>Statement date</th><th className="ta-right">Statement balance</th><th className="ta-right">Cleared</th><th>Status</th><th>Reconciled</th><th /></tr></thead>
                    <tbody>
                        {!list.length && <tr><td colSpan={6} className="empty">No reconciliation yet.</td></tr>}
                        {list.map((r) => (
                            <tr key={r.id}>
                                <td>{fmtDay(r.statement_date)}</td>
                                <td className="ta-right mono">{n2(r.statement_balance)}</td>
                                <td className="ta-right">{r.items}</td>
                                <td>{r.status === "done"
                                    ? <span className="brc-pill is-ok">Reconciled</span>
                                    : <span className="brc-pill">Draft</span>}</td>
                                <td className="muted small">{r.finished_at ? r.finished_at.slice(0, 16) : "—"}</td>
                                <td className="ta-right" style={{ whiteSpace: "nowrap" }}>
                                    <button className="btn btn-sm" onClick={() => onReport(r.id)}>Report</button>{" "}
                                    {r.status === "done" && r.id === lastId && <button className="btn btn-sm btn-danger" onClick={() => onUndo(r)}>Undo</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Modal>
    );
}

/* ---------- report: reconciliation method ----------
   Adjusted Balance : bank + deposits in transit − outstanding checks  =  book + credit memos (interest) − debit memos (service charge)
   Book to Bank     : book + outstanding checks − deposits in transit + interest − service charge  =  bank
   Bank to Book     : bank + deposits in transit − outstanding checks − interest + service charge  =  book */
const METHODS = [["summary", "Summary"], ["adjusted", "Adjusted Balance"], ["book2bank", "Book to Bank"], ["bank2book", "Bank to Book"]];

function ReportModal({ id, onClose }) {
    const [d, setD] = useState(null);
    const [error, setError] = useState("");
    const [method, setMethod] = useState(() => { try { return localStorage.getItem("brc.method") || "summary"; } catch { return "adjusted"; } });
    const pick = (m) => { setMethod(m); try { localStorage.setItem("brc.method", m); } catch { /* ignore */ } };
    useEffect(() => {
        apiFetch(`${API}/${id}`).then(setD).catch((e) => setError(e.message || "Couldn't load the report."));
    }, [id]);
    const r = d?.recon;
    const outIn = (d?.outstanding || []).filter((l) => l.amount > 0);
    const outOut = (d?.outstanding || []).filter((l) => l.amount < 0);
    const s = (list) => r2(list.reduce((n, l) => n + Math.abs(l.amount), 0));

    const bank = r ? r.statement_balance : 0;
    const book = d ? d.book_balance : 0;
    const dit = s(outIn), oc = s(outOut), cm = r ? r.interest_amount : 0, dm = r ? r.charge_amount : 0;
    const adjBank = r2(bank + dit - oc);
    const adjBook = r2(book + cm - dm);
    const toBank = r2(book + oc - dit + cm - dm);
    const toBook = r2(bank + dit - oc - cm + dm);

    // one statement: rows [label, amount, kind] · kind: head | add | less | total
    const Statement = ({ rows, check }) => (
        <table className="table brc-stmt">
            <tbody>
                {rows.map(([label, amt, kind], i) => (
                    <tr key={i} className={`is-${kind}`}>
                        <td>{kind === "add" ? <span className="brc-op">Add:</span> : kind === "less" ? <span className="brc-op">Less:</span> : null}{label}</td>
                        <td className="ta-right mono">{kind === "less" ? `(${n2(amt)})` : n2(amt)}</td>
                    </tr>
                ))}
            </tbody>
            {check && (
                <tfoot>
                    <tr className={Math.abs(check.diff) < 0.005 ? "is-ok" : "is-bad"}>
                        <td>{Math.abs(check.diff) < 0.005 ? `✓ ${check.ok}` : `Unreconciled difference (${check.bad})`}</td>
                        <td className="ta-right mono">{n2(check.diff)}</td>
                    </tr>
                </tfoot>
            )}
        </table>
    );

    const List = ({ title, list }) => (
        <section style={{ marginTop: 14 }}>
            <b style={{ display: "block", marginBottom: 6 }}>{title} <span className="muted small">· {list.length} · {n2(s(list))}</span></b>
            <div className="table-scroll" style={{ maxHeight: 220 }}>
                <table className="table">
                    <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Payee / memo</th><th className="ta-right">Amount</th></tr></thead>
                    <tbody>
                        {!list.length && <tr><td colSpan={5} className="empty">None.</td></tr>}
                        {list.map((l) => (
                            <tr key={l.key}>
                                <td>{fmtDay(l.date)}</td><td>{l.type}</td><td className="mono">{l.ref}</td>
                                <td>{l.party}{l.party && l.memo ? " · " : ""}<span className="muted">{l.memo}</span></td>
                                <td className="ta-right mono">{n2(Math.abs(l.amount))}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );

    return (
        <Modal title={r ? `Bank Reconciliation · ${r.account_code} ${r.account_name}` : "Bank Reconciliation"} onClose={onClose} size="xlg"
            footer={<button className="btn" onClick={onClose}>Close</button>}>
            {error && <div className="alert-error" role="alert">{error}</div>}
            {!d && !error && <p className="muted">Loading…</p>}
            {r && (
                <>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                        <span className="muted small">
                            As of {fmtDay(r.statement_date)} · {r.status === "done" ? `reconciled ${r.finished_at?.slice(0, 16) || ""}` : "draft – not reconciled yet"}{r.jv_no ? ` · journal ${r.jv_no}` : ""}
                        </span>
                        <div style={{ display: "inline-flex", gap: 6 }} role="tablist" aria-label="Reconciliation method">
                            {METHODS.map(([k, label]) => (
                                <button key={k} type="button" role="tab" aria-selected={method === k} className={`btn btn-sm${method === k ? " btn-primary" : ""}`} onClick={() => pick(k)}>{label}</button>
                            ))}
                        </div>
                    </div>

                    {method === "summary" && (() => {
                        const clrPay = (d.cleared || []).filter((l) => l.amount < 0);
                        const clrDep = (d.cleared || []).filter((l) => l.amount > 0);
                        return (
                            <Statement rows={[
                                ["Statement beginning balance", r.beginning_balance, "head"],
                                [`Checks and payments cleared (${clrPay.length})`, s(clrPay), "less"],
                                [`Deposits and other credits cleared (${clrDep.length})`, s(clrDep), "add"],
                                ["Statement ending balance", r.statement_balance, "total"],
                                [`Uncleared checks and payments as of ${fmtDay(r.statement_date)} (${outOut.length})`, oc, "less"],
                                [`Uncleared deposits and other credits as of ${fmtDay(r.statement_date)} (${outIn.length})`, dit, "add"],
                                [`Register balance as of ${fmtDay(r.statement_date)}`, r2(r.statement_balance - oc + dit), "total"],
                            ]} />
                        );
                    })()}

                    {method === "adjusted" && (
                        <div className="brc-two">
                            <div>
                                <h4>Balance per bank statement</h4>
                                <Statement rows={[
                                    ["Balance per bank, " + fmtDay(r.statement_date), bank, "head"],
                                    ["Deposits in transit", dit, "add"],
                                    ["Outstanding checks / payments", oc, "less"],
                                    ["Adjusted bank balance", adjBank, "total"],
                                ]} />
                            </div>
                            <div>
                                <h4>Balance per books</h4>
                                <Statement rows={[
                                    ["Balance per books, " + fmtDay(r.statement_date), book, "head"],
                                    ["Credit memo – interest earned", cm, "add"],
                                    ["Debit memo – bank service charge", dm, "less"],
                                    ["Adjusted book balance", adjBook, "total"],
                                ]} />
                            </div>
                            <div style={{ gridColumn: "1 / -1" }}>
                                <Statement rows={[]} check={{ diff: r2(adjBank - adjBook), ok: "Adjusted bank balance = adjusted book balance", bad: "adjusted bank − adjusted book" }} />
                            </div>
                        </div>
                    )}

                    {method === "book2bank" && (
                        <Statement
                            rows={[
                                ["Balance per books, " + fmtDay(r.statement_date), book, "head"],
                                ["Outstanding checks / payments", oc, "add"],
                                ["Credit memo – interest earned", cm, "add"],
                                ["Deposits in transit", dit, "less"],
                                ["Debit memo – bank service charge", dm, "less"],
                                ["Balance per bank statement (computed)", toBank, "total"],
                                ["Balance per bank statement (actual)", bank, "head"],
                            ]}
                            check={{ diff: r2(bank - toBank), ok: "Book reconciles to the bank statement", bad: "actual − computed bank" }}
                        />
                    )}

                    {method === "bank2book" && (
                        <Statement
                            rows={[
                                ["Balance per bank statement, " + fmtDay(r.statement_date), bank, "head"],
                                ["Deposits in transit", dit, "add"],
                                ["Debit memo – bank service charge", dm, "add"],
                                ["Outstanding checks / payments", oc, "less"],
                                ["Credit memo – interest earned", cm, "less"],
                                ["Balance per books (computed)", toBook, "total"],
                                ["Balance per books (actual)", book, "head"],
                            ]}
                            check={{ diff: r2(book - toBook), ok: "Bank statement reconciles to the books", bad: "actual − computed book" }}
                        />
                    )}

                    <p className="muted small" style={{ margin: "8px 0 0" }}>
                        Balance per books = the account&apos;s beginning balance{d.book_beginning?.month ? ` (${d.book_beginning.month}: ${n2(d.book_beginning.amount)})` : " (none set)"} + every transaction on it up to the statement date,
                        before this reconciliation&apos;s service charge / interest entry.
                    </p>
                    <List title="Deposits in transit (outstanding deposits)" list={outIn} />
                    <List title="Outstanding checks & payments" list={outOut} />
                    <List title="Cleared in this reconciliation" list={d.cleared} />
                </>
            )}
        </Modal>
    );
}