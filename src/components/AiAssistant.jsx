// Header → AI Assistant: a robot button beside the theme toggle that opens a popup (centre of the screen).
// Pick an agent first:
//   Jelltrod · Data Analyst → pending scanned receipts (Sales / Purchases / Expenses)   GET /ai/agents/analyst
//   Angie · Auditor      → entries pending audit (Sales / Purchases / Expenses)      GET /ai/agents/auditor
//   Grace · Ask IGB     → the chat (/ai/messages, AiAssistantController) – the API key stays on the server.
import { Fragment, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth, apiFetch } from "../context/AuthContext";
import { usePeriod } from "../context/PeriodContext";
import "./AiAssistant.css";

const SUGGESTIONS = [
    "How do I record a purchase with VAT?",
    "When is the 2550Q deadline?",
    "Explain input VAT vs output VAT",
    "How do I fix a reverted invoice?",
];

/* small robot (header button + avatars) */
export const Robot = ({ size = 20 }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2.5v3" />
        <circle cx="12" cy="2.5" r=".6" fill="currentColor" />
        <rect x="4.5" y="5.5" width="15" height="11" rx="4" />
        <circle cx="9.3" cy="11" r="1.3" fill="currentColor" stroke="none" />
        <circle cx="14.7" cy="11" r="1.3" fill="currentColor" stroke="none" />
        <path d="M10 14h4" />
        <path d="M2.5 10v3M21.5 10v3" />
        <path d="M8 16.5v2.5a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-2.5" />
    </svg>
);

/* full-body robots for the agent cards (Jelltrod = guy, Angie & Grace = girls). head={true} → face only (popup header) */
function RobotFace({ tone, head = false }) {
    const c = { a: ["#818cf8", "#4f46e5"], b: ["#f9a8d4", "#db2777"], c: ["#a78bfa", "#7c3aed"] }[tone];
    const g = `url(#aiBot-${tone}${head ? "-h" : ""})`;
    const girl = tone === "b" || tone === "c";
    const stroke = { stroke: "#1e1b4b", strokeWidth: 2.5, strokeLinejoin: "round" };
    return (
        <svg className={`ai-face is-${tone}`} viewBox={head ? "8 0 124 90" : "-14 0 168 214"} aria-hidden="true">
            <defs>
                <linearGradient id={`aiBot-${tone}${head ? "-h" : ""}`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor={c[0]} />
                    <stop offset="1" stopColor={c[1]} />
                </linearGradient>
            </defs>
            {!head && <ellipse className="ai-bot-shadow" cx="70" cy="206" rx="38" ry="6" />}
            <g className="ai-face-all">
                {!head && (
                    <g className="ai-bot-body">
                        {/* legs + feet */}
                        {girl ? (
                            <>
                                <rect x="55" y="148" width="11" height="40" rx="5.5" fill={g} {...stroke} />
                                <rect x="74" y="148" width="11" height="40" rx="5.5" fill={g} {...stroke} />
                                <path d="M47 190h20v7a3 3 0 0 1-3 3H50a3 3 0 0 1-3-3z" fill="#be185d" {...stroke} />
                                <path d="M73 190h20v7a3 3 0 0 1-3 3H76a3 3 0 0 1-3-3z" fill="#be185d" {...stroke} />
                            </>
                        ) : (
                            <>
                                <rect x="51" y="140" width="15" height="46" rx="7" fill={g} {...stroke} />
                                <rect x="74" y="140" width="15" height="46" rx="7" fill={g} {...stroke} />
                                <rect x="44" y="186" width="25" height="12" rx="6" fill="#312e81" {...stroke} />
                                <rect x="71" y="186" width="25" height="12" rx="6" fill="#312e81" {...stroke} />
                            </>
                        )}
                        {/* left arm (Grace waves with it) */}
                        <g className={tone === "c" ? "ai-bot-wave" : ""}>
                            <rect x="22" y="94" width="13" height="44" rx="6.5" fill={g} {...stroke} />
                            <circle cx="28.5" cy="140" r="7" fill="#e0e7ff" {...stroke} />
                        </g>
                        {/* torso: suit for the guys, dress for Angie */}
                        {girl ? (
                            <path d="M50 86h40q8 0 9.5 8l12 52q1.5 7-5.5 7H34q-7 0-5.5-7l12-52Q42 86 50 86z" fill={g} {...stroke} />
                        ) : (
                            <rect x="36" y="86" width="68" height="60" rx="18" fill={g} {...stroke} />
                        )}
                        <rect x="62" y="80" width="16" height="9" rx="3" fill="#c7d2fe" {...stroke} />
                        <circle className="ai-bot-core" cx="70" cy={girl ? 112 : 114} r="7.5" {...stroke} />
                        {tone === "a" && <path d="M70 90l5 7-5 18-5-18z" fill="#fbbf24" {...stroke} strokeWidth="2" />}
                        {girl && <path d="M44 128q26 10 52 0" stroke="#fff" strokeWidth="3" fill="none" opacity=".6" />}
                        {/* right arm + what each one holds */}
                        <g className="ai-bot-arm-r">
                            <rect x="105" y="94" width="13" height="40" rx="6.5" fill={g} {...stroke} />
                            {tone === "a" && (   /* Jelltrod: tablet with a chart */
                                <g>
                                    <rect x="100" y="116" width="34" height="40" rx="5" fill="#fff" {...stroke} />
                                    <rect x="106" y="138" width="5" height="11" rx="1" fill="#6366f1" />
                                    <rect x="114" y="132" width="5" height="17" rx="1" fill="#818cf8" />
                                    <rect x="122" y="125" width="5" height="24" rx="1" fill="#4f46e5" />
                                </g>
                            )}
                            {tone === "b" && (   /* Angie: magnifier */
                                <g>
                                    <line x1="113" y1="134" x2="121" y2="152" stroke="#92400e" strokeWidth="5" strokeLinecap="round" />
                                    <circle cx="111" cy="126" r="12" fill="rgba(125,249,255,.35)" stroke="#fbbf24" strokeWidth="4.5" />
                                </g>
                            )}
                            {tone === "c" && <circle cx="111.5" cy="136" r="7" fill="#e0e7ff" {...stroke} />}
                        </g>
                        {tone === "a" && <circle cx="111.5" cy="136" r="7" fill="#e0e7ff" {...stroke} />}
                    </g>
                )}

                {/* head */}
                <g className="ai-bot-head">
                    <line x1="70" y1="12" x2="70" y2="3" stroke="#cbd5ff" strokeWidth="3.5" strokeLinecap="round" />
                    <circle className="ai-face-light" cx="70" cy="4" r="4.5" />
                    <rect x="16" y="36" width="11" height="22" rx="5.5" fill={g} {...stroke} />
                    <rect x="113" y="36" width="11" height="22" rx="5.5" fill={g} {...stroke} />
                    {girl && <circle cx="21.5" cy="64" r="3.5" fill="#fbbf24" {...stroke} strokeWidth="1.5" />}
                    {girl && <circle cx="118.5" cy="64" r="3.5" fill="#fbbf24" {...stroke} strokeWidth="1.5" />}
                    <rect x="24" y="12" width="92" height="70" rx="26" fill={g} {...stroke} />
                    <rect x="34" y="26" width="72" height="40" rx="18" fill="#0b1020" />
                    <g className="ai-face-eyes">
                        <ellipse cx="55" cy="45" rx="7" ry="8.5" fill="#7df9ff" />
                        <ellipse cx="85" cy="45" rx="7" ry="8.5" fill="#7df9ff" />
                        <circle cx="57.5" cy="41.5" r="2" fill="#fff" />
                        <circle cx="87.5" cy="41.5" r="2" fill="#fff" />
                    </g>
                    {girl && (   /* lashes */
                        <g stroke="#fff" strokeWidth="2" strokeLinecap="round">
                            <path d="M46 37l-4-4M50 34.5l-2-5M92 33l1.5-5M95 36l4-3.5" />
                        </g>
                    )}
                    <path d="M61 57q9 6 18 0" stroke={girl ? "#fda4af" : "#7df9ff"} strokeWidth="3" fill="none" strokeLinecap="round" />
                    <circle cx="38" cy="72" r="4.5" fill={girl ? "#fda4af" : "#fff"} opacity={girl ? ".9" : ".25"} />
                    <circle cx="102" cy="72" r="4.5" fill={girl ? "#fda4af" : "#fff"} opacity={girl ? ".9" : ".25"} />
                    {tone === "a" && (   /* Jelltrod: neat side-part */
                        <path d="M30 26q10-16 40-14q-18 4-24 14z" fill="#312e81" opacity=".85" />
                    )}
                    {tone === "b" && (   /* Angie: bow */
                        <g transform="translate(92 14) rotate(18)">
                            <path d="M0 0L-14 -9V9z" fill="#fb7185" {...stroke} strokeWidth="2" />
                            <path d="M0 0L14 -9V9z" fill="#fb7185" {...stroke} strokeWidth="2" />
                            <circle r="4" fill="#be123c" {...stroke} strokeWidth="2" />
                        </g>
                    )}
                    {tone === "c" && (   /* Grace: headset */
                        <g fill="none" stroke="#e0e7ff" strokeWidth="4.5" strokeLinecap="round">
                            <path d="M17 44Q17 2 70 2Q123 2 123 44" />
                            <path d="M121 58Q120 78 98 78" strokeWidth="3" />
                            <circle cx="96" cy="78" r="3.5" fill="#e0e7ff" stroke="none" />
                        </g>
                    )}
                </g>
            </g>
        </svg>
    );
}

const AGENTS = [
    { key: "analyst", name: "Jelltrod", role: "Data Analyst", tone: "a", text: "Goes through your pending scanned receipts.", unit: "pending scan" },
    { key: "auditor", name: "Angie", role: "Auditor", tone: "b", text: "Checks entries still waiting for audit.", unit: "pending audit" },
    { key: "chat", name: "Grace", role: "Ask IGB", tone: "c", text: "Questions on IGB, bookkeeping and BIR tax." },
];
const MODULES = [
    { key: "sales", label: "Sales", to: "/task/sales" },
    { key: "purchases", label: "Purchases", to: "/task/purchases" },
    { key: "expenses", label: "Expenses", to: "/task/expenses" },
];
const peso = (n) => "₱" + Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const total = (d) => (d ? MODULES.reduce((s, m) => s + (d[m.key]?.count || 0), 0) : null);

const time = (t) => {
    const d = t ? new Date(String(t).replace(" ", "T")) : new Date();
    return isNaN(d) ? "" : d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
};

/* **bold**, `code`, "- " / "1. " lists, blank lines – no HTML from the AI is ever injected */
function inline(text) {
    return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
        return <Fragment key={i}>{part}</Fragment>;
    });
}
function Rich({ text }) {
    const blocks = [];
    let list = null;
    String(text).split("\n").forEach((raw, i) => {
        const line = raw.replace(/^#{1,6}\s+/, "");          // headings → plain bold-ish line
        const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
        if (m) {
            const ordered = /^\s*\d/.test(line);
            if (!list || list.ordered !== ordered) { list = { ordered, items: [] }; blocks.push(list); }
            list.items.push(m[1]);
            return;
        }
        list = null;
        if (line.trim()) blocks.push({ p: line, heading: raw !== line, key: i });
    });
    return blocks.map((b, i) => b.items
        ? (b.ordered ? <ol key={i}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>
            : <ul key={i}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>)
        : <p key={i} className={b.heading ? "ai-h" : ""}>{inline(b.p)}</p>);
}

export default function AiAssistant() {
    const { user } = useAuth();
    const period = usePeriod();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [view, setView] = useState("home");              // home | analyst | auditor | chat
    const [tab, setTab] = useState("sales");
    const [agentData, setAgentData] = useState({});        // { analyst: {...}, auditor: {...} }
    const [agentBusy, setAgentBusy] = useState(false);
    const [agentErr, setAgentErr] = useState("");
    const [msgs, setMsgs] = useState([]);
    const [loaded, setLoaded] = useState(false);
    const [ready, setReady] = useState(true);
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [unread, setUnread] = useState(false);
    const body = useRef(null);
    const input = useRef(null);

    // agents: counts when the popup opens, fresh again each time
    const loadAgents = () => {
        setAgentBusy(true);
        setAgentErr("");
        Promise.allSettled([apiFetch("/ai/agents/analyst"), apiFetch("/ai/agents/auditor")])
            .then(([a, b]) => {
                setAgentData({
                    analyst: a.status === "fulfilled" ? a.value : null,
                    auditor: b.status === "fulfilled" ? b.value : null,
                });
                if (a.status === "rejected" && b.status === "rejected") setAgentErr(a.reason?.message || "Couldn't load the agents.");
            })
            .finally(() => setAgentBusy(false));
    };
    useEffect(() => { if (open) loadAgents(); }, [open, user?.caid]);   // eslint-disable-line react-hooks/exhaustive-deps

    // first time the chat is opened → the saved conversation
    useEffect(() => {
        if (!open || view !== "chat" || loaded) return;
        apiFetch("/ai/messages")
            .then((r) => { setMsgs(r.messages || []); setReady(r.ready !== false); })
            .catch((e) => setError(e.message || "Couldn't load the chat."))
            .finally(() => setLoaded(true));
    }, [open, view, loaded]);

    // new login → fresh chat
    useEffect(() => { setMsgs([]); setLoaded(false); setOpen(false); setView("home"); setAgentData({}); }, [user?.login_id, user?.type]);

    // stay at the newest message
    useEffect(() => {
        if (body.current) body.current.scrollTop = body.current.scrollHeight;
    }, [msgs, busy, open]);

    useEffect(() => {
        if (open && view === "chat") { setUnread(false); setTimeout(() => input.current?.focus(), 50); }
    }, [open, view]);

    // tell the Messenger dock to move left while this window is open
    useEffect(() => {
        document.body.classList.toggle("ai-chat-open", open);
        return () => document.body.classList.remove("ai-chat-open");
    }, [open]);

    // Esc closes
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => { if (e.key === "Escape") { if (view !== "home") setView("home"); else setOpen(false); } };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, view]);

    const send = async (msg = text) => {
        const m = msg.trim();
        if (!m || busy) return;
        setError("");
        setText("");
        const temp = { id: `t${Date.now()}`, role: "user", content: m, created_at: null, pending: true };
        setMsgs((list) => [...list, temp]);
        setBusy(true);
        try {
            const r = await apiFetch("/ai/messages", {
                method: "POST",
                body: JSON.stringify({
                    message: m,
                    context: {
                        page: pathname,
                        branch: [user?.branch_code, user?.business_name].filter(Boolean).join(" "),
                        period: period?.from && period?.to ? `${period.from} to ${period.to}` : "",
                        role: user?.role || "",
                    },
                }),
            });
            setMsgs((list) => [...list.filter((x) => x.id !== temp.id), r.user, r.reply]);
            if (!open || view !== "chat") setUnread(true);
        } catch (e) {
            setMsgs((list) => list.filter((x) => x.id !== temp.id));
            setText(m);                                            // give the text back to resend
            setError(e.message || "The assistant couldn't answer.");
        } finally {
            setBusy(false);
            input.current?.focus();
        }
    };

    const clear = async () => {
        if (!msgs.length) return;
        try { await apiFetch("/ai/messages", { method: "DELETE" }); setMsgs([]); setError(""); }
        catch (e) { setError(e.message || "Couldn't clear the chat."); }
    };

    const first = (user?.name || "").split(" ").slice(-1)[0] || "there";

    const agent = AGENTS.find((a) => a.key === view);
    const data = agentData[view];
    const goAgent = (k) => { setView(k); setTab("sales"); };
    const openModule = (to) => { setOpen(false); navigate(to); };

    const backBtn = (
        <button className="ai-head-btn" onClick={() => setView("home")} title="All agents" aria-label="All agents">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
    );
    const closeBtn = (
        <button className="ai-head-btn" onClick={() => setOpen(false)} title="Close" aria-label="Close">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
    );
    const refreshBtn = (
        <button className="ai-head-btn" onClick={loadAgents} disabled={agentBusy} title="Refresh" aria-label="Refresh">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={agentBusy ? "ai-spin" : ""}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
    );

    return (
        <>
            <button className={`icon-btn round ai-trigger${open ? " is-on" : ""}`} onClick={() => setOpen(!open)}
                aria-label="AI Assistant" aria-expanded={open} title="AI Assistant">
                <Robot size={20} />
                {unread && <span className="ai-dot" aria-hidden="true" />}
            </button>

            {open && <div className="ai-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}

            {open && view === "home" && (
                <section className="ai-chat is-modal is-home" role="dialog" aria-label="AI team">
                    <header className="ai-home-head">
                        <div>
                            <strong>Meet your AI team</strong>
                            <small>Hi {first}! Who do you want to work with?</small>
                        </div>
                        {refreshBtn}
                        {closeBtn}
                    </header>
                    <div className="ai-cards">
                        {AGENTS.map((a) => {
                            const n = a.key === "chat" ? null : total(agentData[a.key]);
                            return (
                                <button key={a.key} className={`ai-card is-${a.tone}`} onClick={() => goAgent(a.key)}>
                                    {a.key !== "chat" && (
                                        <span className={`ai-card-n${n ? " has" : ""}`}>
                                            {agentBusy && n == null ? "…" : n ?? "–"} <small>{a.unit}{n === 1 ? "" : "s"}</small>
                                        </span>
                                    )}
                                    {a.key === "chat" && <span className={`ai-card-n${unread ? " has" : " is-ok"}`}>{unread ? "New reply" : "● Online"}</span>}
                                    <span className="ai-card-bot"><RobotFace tone={a.tone} /></span>
                                    <span className="ai-tag">
                                        <span className="ai-tag-top">HELLO, I'M</span>
                                        <span className="ai-tag-name">{a.name}</span>
                                        <span className="ai-tag-role">{a.role}</span>
                                    </span>
                                    <span className="ai-card-text">{a.text}</span>
                                    <span className="ai-card-go">{a.key === "chat" ? "Start chatting" : "Open"} →</span>
                                </button>
                            );
                        })}
                    </div>
                    {agentErr && <div className="ai-error">{agentErr}</div>}
                </section>
            )}

            {open && (view === "analyst" || view === "auditor") && (
                <section className="ai-chat is-modal" role="dialog" aria-label={`${agent.name} · ${agent.role}`}>
                    <header className={`ai-head is-${agent.tone}`}>
                        {backBtn}
                        <span className="ai-avatar is-face"><RobotFace tone={agent.tone} head /></span>
                        <div className="ai-title">
                            <strong>{agent.name} · {agent.role}</strong>
                            <small>{agentBusy ? "Checking…" : `${total(data) ?? 0} ${agent.unit}${total(data) === 1 ? "" : "s"}`}</small>
                        </div>
                        {refreshBtn}
                        {closeBtn}
                    </header>
                    <nav className="ai-tabs" role="tablist">
                        {MODULES.map((m) => (
                            <button key={m.key} role="tab" aria-selected={tab === m.key} className={tab === m.key ? "on" : ""} onClick={() => setTab(m.key)}>
                                {m.label} <span>{data?.[m.key]?.count ?? 0}</span>
                            </button>
                        ))}
                    </nav>
                    <div className="ai-body ai-list">
                        {agentBusy && !data && <div className="ai-empty">Loading…</div>}
                        {!agentBusy && !data && <div className="ai-empty">Couldn't load this list.</div>}
                        {data && (data[tab]?.rows || []).length === 0 && (
                            <div className="ai-done">
                                <span className="ai-avatar is-big"><Robot size={26} /></span>
                                <strong>All clear!</strong>
                                <small>No {agent.unit}s in {MODULES.find((m) => m.key === tab).label}.</small>
                            </div>
                        )}
                        {data && (data[tab]?.rows || []).map((r) => (
                            view === "analyst" ? (
                                <div className="ai-row" key={r.id}>
                                    <span className="ai-row-ic is-file">{(r.filename || "").split(".").pop()?.slice(0, 3).toUpperCase() || "DOC"}</span>
                                    <span className="ai-row-main">
                                        <b>{r.filename}</b>
                                        <small>{[r.reference, r.date].filter(Boolean).join(" · ")}</small>
                                    </span>
                                    <span className="ai-pill is-wait">Pending</span>
                                </div>
                            ) : (
                                <div className="ai-row" key={r.id}>
                                    <span className="ai-row-ic">{(r.name || "?").slice(0, 1).toUpperCase()}</span>
                                    <span className="ai-row-main">
                                        <b>{r.invoice_no}{r.name ? ` · ${r.name}` : ""}</b>
                                        <small>{r.date} · {peso(r.amount)}</small>
                                    </span>
                                    <span className="ai-pill is-audit">Pending audit</span>
                                </div>
                            )
                        ))}
                        {data && data[tab]?.count > (data[tab]?.rows || []).length && (
                            <div className="ai-more">Showing the latest {data[tab].rows.length} of {data[tab].count}.</div>
                        )}
                    </div>
                    <footer className="ai-foot">
                        <button onClick={() => openModule(MODULES.find((m) => m.key === tab).to)}>
                            Open {MODULES.find((m) => m.key === tab).label} →
                        </button>
                    </footer>
                </section>
            )}

            {open && view === "chat" && (
                <section className="ai-chat is-modal" role="dialog" aria-label="AI Assistant">
                    <header className="ai-head is-c">
                        {backBtn}
                        <span className="ai-avatar is-face"><RobotFace tone="c" head /></span>
                        <div className="ai-title">
                            <strong>Grace · Ask IGB</strong>
                            <small>{busy ? "Typing…" : ready ? "Online · AI can make mistakes" : "Not set up"}</small>
                        </div>
                        <button className="ai-head-btn" onClick={clear} disabled={!msgs.length || busy} title="New conversation" aria-label="New conversation">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
                        </button>
                        {closeBtn}
                    </header>

                    <div className="ai-body" ref={body}>
                        {!loaded && <div className="ai-empty">Loading…</div>}

                        {loaded && msgs.length === 0 && (
                            <div className="ai-welcome">
                                <span className="ai-avatar is-big"><Robot size={26} /></span>
                                <h4>Hi {first}! How can I help?</h4>
                                <p>Ask about using IGB, bookkeeping, or BIR tax.</p>
                                <div className="ai-suggest">
                                    {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} disabled={busy || !ready}>{s}</button>)}
                                </div>
                            </div>
                        )}

                        {msgs.map((m) => (
                            <div key={m.id} className={`ai-msg is-${m.role}${m.pending ? " is-pending" : ""}`}>
                                {m.role === "assistant" && <span className="ai-avatar is-sm"><Robot size={14} /></span>}
                                <div className="ai-bubble">
                                    {m.role === "assistant" ? <Rich text={m.content} /> : <p>{m.content}</p>}
                                    <time>{m.pending ? "Sending…" : time(m.created_at)}</time>
                                </div>
                            </div>
                        ))}

                        {busy && (
                            <div className="ai-msg is-assistant">
                                <span className="ai-avatar is-sm"><Robot size={14} /></span>
                                <div className="ai-bubble ai-typing" aria-label="Typing"><i /><i /><i /></div>
                            </div>
                        )}
                    </div>

                    {error && <div className="ai-error" role="alert">{error}</div>}
                    {!ready && loaded && <div className="ai-error">AI_API_KEY is not set on the server yet.</div>}

                    <form className="ai-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
                        <textarea
                            ref={input}
                            rows={1}
                            value={text}
                            maxLength={4000}
                            placeholder="Type a message…"
                            onChange={(e) => setText(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                            aria-label="Message"
                        />
                        <button type="submit" disabled={!text.trim() || busy || !ready} aria-label="Send">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" /></svg>
                        </button>
                    </form>
                </section>
            )}
        </>
    );
}