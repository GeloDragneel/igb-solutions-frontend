// Header search: type a page name (Sales, VAT Summary, Discount List…) → Enter opens it.
// The list comes from the Sidebar (publishNav) so it shows only the pages this login may open.
// Ctrl + K (⌘ + K on Mac) jumps here from anywhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "./Icons";
import "./NavSearch.css";

const EVT = "igb-nav";
const RECENT = "igb-nav-recent";
let current = [];

/** Sidebar → the allowed menu (NAV sections after the access rules) */
export function publishNav(nav) {
    current = Array.isArray(nav) ? nav : [];
    window.dispatchEvent(new CustomEvent(EVT, { detail: current }));
}

// sections → one flat list: { to, label, where, icon }
const flatten = (nav) => {
    const out = [];
    const seen = new Set();
    nav.forEach((s) => s.entries.forEach((e) => {
        const rows = e.group
            ? e.items.map((i) => ({ to: i.to, label: i.label, where: `${s.section} › ${e.group}`, icon: e.icon }))
            : [{ to: e.to, label: e.label, where: s.section, icon: e.icon }];
        rows.forEach((r) => { if (r.to && !seen.has(r.to)) { seen.add(r.to); out.push(r); } });
    }));
    return out;
};

const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

/* "+" before the search: the same list as the "+ New" button on Home */
const NEW_ITEMS = [
    ["/task/sales/new", "New Sales Invoice", "receipt"],
    ["/task/purchases/new", "New purchase", "cart"],
    ["/task/expenses/new", "New expense", "wallet"],
    ["/setup/product", "New Inventory Item", "box"],
    ["/task/general-journal", "Journal entry", "book"],
];
function QuickNew() {
    const navigate = useNavigate();
    const wrap = useRef(null);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!open) return undefined;
        const off = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
        const esc = (e) => { if (e.key === "Escape") setOpen(false); };
        document.addEventListener("mousedown", off);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
    }, [open]);
    return (
        <div ref={wrap} className="ns-new">
            <button type="button" className={`ns-new-btn${open ? " is-open" : ""}`} onClick={() => setOpen(!open)}
                aria-haspopup="menu" aria-expanded={open} aria-label="New" title="New">
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
            </button>
            {open && (
                <div className="ns-new-menu" role="menu">
                    {NEW_ITEMS.map(([to, label, icon]) => (
                        <button key={to} type="button" role="menuitem" className="ns-new-item" onClick={() => { setOpen(false); navigate(to); }}>
                            <span className="ns-new-ico"><Icon name={icon} size={15} /></span>
                            {label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || "[]") || []; } catch { return []; } };

// bold the typed words in the label
function Mark({ text, words }) {
    if (!words.length) return text;
    const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
    return String(text).split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

export default function NavSearch() {
    const navigate = useNavigate();
    const [nav, setNav] = useState(current);
    const [q, setQ] = useState("");
    const [open, setOpen] = useState(false);
    const [mobile, setMobile] = useState(false);       // phones: the box opens over the header
    const [hi, setHi] = useState(0);
    const box = useRef(null);
    const input = useRef(null);
    const list = useRef(null);

    useEffect(() => {
        const on = (e) => setNav(e.detail || []);
        window.addEventListener(EVT, on);
        setNav(current);
        return () => window.removeEventListener(EVT, on);
    }, []);

    // Ctrl / ⌘ + K → focus the search
    useEffect(() => {
        const on = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setMobile(true);
                setOpen(true);
                setTimeout(() => input.current?.focus(), 0);
            }
        };
        window.addEventListener("keydown", on);
        return () => window.removeEventListener("keydown", on);
    }, []);

    // click outside → close
    useEffect(() => {
        if (!open && !mobile) return undefined;
        const off = (e) => { if (!box.current?.contains(e.target)) { setOpen(false); setMobile(false); } };
        document.addEventListener("mousedown", off);
        return () => document.removeEventListener("mousedown", off);
    }, [open, mobile]);

    const pages = useMemo(() => flatten(nav), [nav]);
    const words = useMemo(() => norm(q).split(" ").filter(Boolean), [q]);

    const results = useMemo(() => {
        if (!words.length) {
            // nothing typed: the pages you opened last from here
            const byTo = new Map(pages.map((p) => [p.to, p]));
            return readRecent().map((to) => byTo.get(to)).filter(Boolean).slice(0, 6).map((p) => ({ ...p, recent: true }));
        }
        return pages
            .map((p) => {
                const label = norm(p.label);
                const all = `${label} ${norm(p.where)}`;
                if (!words.every((w) => all.includes(w))) return null;
                const first = words[0];
                const score = label === norm(q) ? 0 : label.startsWith(first) ? 1 : label.split(" ").some((x) => x.startsWith(first)) ? 2 : label.includes(first) ? 3 : 4;
                return { ...p, score };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label))
            .slice(0, 12);
    }, [pages, words, q]);

    useEffect(() => { setHi(0); }, [q]);
    useEffect(() => {
        list.current?.querySelector(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" });
    }, [hi]);

    const go = (p) => {
        if (!p) return;
        try { localStorage.setItem(RECENT, JSON.stringify([p.to, ...readRecent().filter((x) => x !== p.to)].slice(0, 8))); } catch { /* ignore */ }
        navigate(p.to);
        setQ("");
        setOpen(false);
        setMobile(false);
        input.current?.blur();
    };

    const onKey = (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(results.length - 1, h + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
        else if (e.key === "Enter") { e.preventDefault(); go(results[hi]); }
        else if (e.key === "Escape") { e.stopPropagation(); if (q) setQ(""); else { setOpen(false); setMobile(false); input.current?.blur(); } }
    };

    const showList = open && (words.length > 0 || results.length > 0);

    return (
        <div ref={box} className={`ns${mobile ? " is-m" : ""}`}>
            {/* + New: same list as Home's "+ New" */}
            <QuickNew />
            {/* phones: only a search button in the header */}
            <button type="button" className="icon-btn round ns-mbtn" aria-label="Search the menu"
                onClick={() => { setMobile(true); setOpen(true); setTimeout(() => input.current?.focus(), 0); }}>
                <Icon name="search" />
            </button>

            <div className={`ns-box${open ? " is-open" : ""}`}>
                <svg className="ns-ico" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2.2" fill="none" />
                    <path d="m20 20-3.6-3.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
                <input ref={input} className="ns-input" value={q} placeholder="Search menu…" aria-label="Search the menu"
                    role="combobox" aria-expanded={showList} aria-controls="ns-list" aria-autocomplete="list"
                    onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} />
                {q
                    ? <button type="button" className="ns-clear" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); input.current?.focus(); }} aria-label="Clear">×</button>
                    : <kbd className="ns-kbd">{isMac ? "⌘" : "Ctrl"} K</kbd>}

                {showList && (
                    <div className="ns-pop">
                        {!words.length && <div className="ns-head">Recent</div>}
                        <ul ref={list} id="ns-list" role="listbox" className="ns-list">
                            {results.map((p, i) => (
                                <li key={p.to} data-i={i} role="option" aria-selected={i === hi}
                                    className={`ns-item${i === hi ? " is-hi" : ""}`}
                                    onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => go(p)}>
                                    <span className="ns-item-ico"><Icon name={p.icon || "chevron"} size={16} /></span>
                                    <span className="ns-item-text">
                                        <b><Mark text={p.label} words={words} /></b>
                                        <small>{p.where}</small>
                                    </span>
                                    <span className="ns-enter" aria-hidden="true">↵</span>
                                </li>
                            ))}
                        </ul>
                        {words.length > 0 && !results.length && <div className="ns-none">No page named “{q}”.</div>}
                        <div className="ns-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
                    </div>
                )}
            </div>
        </div>
    );
}