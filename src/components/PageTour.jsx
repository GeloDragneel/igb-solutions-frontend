// A short guided tour for a page: dims the page, lights up one part at a time, explains it.
//   const tour = useTour("sales-list");                 // remembers that the tour was seen (per browser)
//   <button onClick={tour.start}>Tour</button>
//   <PageTour open={tour.open} onClose={tour.close} steps={[{ target: '[data-tour="x"]', title, text }, …]} />
// target: a CSS selector, or () => element. Steps whose part is not on the screen are skipped.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./PageTour.css";

const seenKey = (k) => `igb-tour-seen:${k}`;
const readSeen = (k) => { try { return localStorage.getItem(seenKey(k)) === "1"; } catch { return true; } };
const writeSeen = (k) => { try { localStorage.setItem(seenKey(k), "1"); } catch { /* storage blocked */ } };
// closed / skipped → it does not start by itself on that page again for 1 day
const SNOOZE_MS = 24 * 60 * 60 * 1000;   // 1 day
const snoozeKey = (k) => `igb-tour-snooze:${k}`;
const snoozed = (k) => { try { return Date.now() < Number(localStorage.getItem(snoozeKey(k)) || 0); } catch { return false; } };
const snooze = (k) => { try { localStorage.setItem(snoozeKey(k), String(Date.now() + SNOOZE_MS)); } catch { /* storage blocked */ } };

/** open / start / close · auto = start when the page loads (not again for 1 day after it was closed) · once = only the first time ever */
export function useTour(key, { auto = true, once = false, delay = 700 } = {}) {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        if (!auto || (once && readSeen(key)) || snoozed(key)) return undefined;
        const t = setTimeout(() => setOpen(true), delay);   // let the page draw first
        return () => clearTimeout(t);
    }, [key, auto, delay]);
    const start = useCallback(() => setOpen(true), []);
    const close = useCallback(() => { writeSeen(key); snooze(key); setOpen(false); }, [key]);
    return { open, start, close };
}

/** first element matching the selector whose text includes … (for buttons without a class / id) */
export const byText = (selector, text) => () =>
    [...document.querySelectorAll(selector)].find((el) => el.textContent.trim().toLowerCase().includes(String(text).toLowerCase())) || null;

const find = (target) => {
    try {
        const el = typeof target === "function" ? target() : document.querySelector(target);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? el : null;          // hidden → skip
    } catch { return null; }
};

const PAD = 8;           // space around the lit part
const GAP = 12;          // between the lit part and the bubble

export default function PageTour({ open, onClose, steps = [] }) {
    const [i, setI] = useState(0);
    const [box, setBox] = useState(null);               // the lit part on screen
    const [pos, setPos] = useState(null);               // where the bubble goes
    const bubble = useRef(null);
    const elRef = useRef(null);

    // the steps that are on this screen now
    const [live, setLive] = useState([]);
    useEffect(() => {
        if (!open) return;
        setLive(steps.filter((s) => find(s.target)));
        setI(0);
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const step = live[i];
    const measure = useCallback(() => {
        const el = elRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
    }, []);

    // light up the part of this step
    useEffect(() => {
        if (!open || !step) return undefined;
        const el = find(step.target);
        elRef.current = el;
        if (!el) { setBox(null); return undefined; }
        // jump straight to the part (no smooth scrolling) and place everything at once
        const r = el.getBoundingClientRect();
        if (r.top < 80 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: "center", inline: "nearest" });
        measure();
        const t = setTimeout(measure, 0);
        const onMove = () => measure();
        window.addEventListener("resize", onMove);
        window.addEventListener("scroll", onMove, true);
        return () => { clearTimeout(t); window.removeEventListener("resize", onMove); window.removeEventListener("scroll", onMove, true); };
    }, [open, step, measure]);

    // the bubble: under the part, else above, else beside; always inside the screen
    useLayoutEffect(() => {
        if (!box || !bubble.current) return;
        const b = bubble.current.getBoundingClientRect();
        const vw = window.innerWidth, vh = window.innerHeight;
        let top, left;
        if (box.top + box.height + GAP + b.height <= vh - 8) top = box.top + box.height + GAP;
        else if (box.top - GAP - b.height >= 8) top = box.top - GAP - b.height;
        else top = Math.max(8, Math.min(vh - b.height - 8, box.top + box.height / 2 - b.height / 2));
        left = Math.max(8, Math.min(vw - b.width - 8, box.left + box.width / 2 - b.width / 2));
        setPos({ top, left });
    }, [box, i]);

    const next = useCallback(() => (i < live.length - 1 ? setI(i + 1) : onClose()), [i, live.length, onClose]);
    const back = useCallback(() => setI((x) => Math.max(0, x - 1)), []);

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); next(); }
            else if (e.key === "ArrowLeft") back();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, next, back, onClose]);

    if (!open) return null;
    if (!live.length) return null;

    return createPortal(
        <div className="ptour" role="dialog" aria-modal="true" aria-label="Page tour">
            {/* the dark page with a hole over the lit part */}
            {box ? <div className="ptour-hole" style={box} /> : <div className="ptour-dim" />}
            <div className="ptour-block" onClick={(e) => e.stopPropagation()} />

            <div ref={bubble} className="ptour-bubble" style={pos ? { top: pos.top, left: pos.left } : { top: "50%", left: "50%", transform: "translate(-50%,-50%)" }}>
                <div className="ptour-head">
                    <span className="ptour-count">{i + 1} / {live.length}</span>
                    <button type="button" className="ptour-x" onClick={onClose} aria-label="Close tour">×</button>
                </div>
                <h4 className="ptour-title">{step.title}</h4>
                <p className="ptour-text">{step.text}</p>
                <div className="ptour-foot">
                    <div className="ptour-dots" aria-hidden="true">
                        {live.map((_, k) => <span key={k} className={k === i ? "is-on" : k < i ? "is-done" : ""} />)}
                    </div>
                    <div className="ptour-btns">
                        {i === 0
                            ? <button type="button" className="btn btn-sm" onClick={onClose}>Skip</button>
                            : <button type="button" className="btn btn-sm" onClick={back}>Back</button>}
                        <button type="button" className="btn btn-sm btn-primary" onClick={next} autoFocus>{i < live.length - 1 ? "Next" : "Done"}</button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}