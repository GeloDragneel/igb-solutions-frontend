// Holiday look for the top header (.topbar) and the sidebar (.sidebar). Pages are not touched.
//
//   New Year          Dec 28 – Jan 5
//   Chinese New Year  3 days before – 7 days after the lunar new year (date table below)
//   Valentine's       Feb 10 – Feb 14
//   Holy Week/Easter  Palm Sunday – Easter Monday (worked out every year)
//   Summer            Mar 20 – May 31 (outside Holy Week)
//   Independence Day  Jun 9 – Jun 13 (Philippines, June 12)
//   Rainy Season      Jul 1 – Aug 31
//   Halloween         Oct 19 – Nov 16   (2 weeks before and after Nov 2)
//   Christmas         Dec 1 – Dec 27
//   Seasons: Spring · Summer (auto) · Rainy (auto) · Cloudy · Autumn · Winter – Spring / Cloudy / Autumn / Winter have no date
//   Just for fun (no date – pick them any time from the menu):
//   Reggae · Ocean · Outer Space · Forest · Sakura · Neon City
//
// The title in the middle of the header is a button: pick Auto (by date), any theme to preview it, or Off.
// The choice is kept in this browser (localStorage "igb-season").
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { HalloweenHeader, HalloweenSidebar, Pumpkin } from "./HalloweenTheme";
import "./SeasonTheme.css";
import "./SeasonMenu.css";

const KEY = "igb-season";
const EVT = "igb-season";          // user menu → the theme (same browser tab)

/* lunar new year (Chinese New Year) dates – add a line for later years */
const CNY = { 2025: "01-29", 2026: "02-17", 2027: "02-06", 2028: "01-26", 2029: "02-13", 2030: "02-03", 2031: "01-23", 2032: "02-11", 2033: "01-31", 2034: "02-19", 2035: "02-08" };
const ZODIAC = ["Rat", "Ox", "Tiger", "Rabbit", "Dragon", "Snake", "Horse", "Goat", "Monkey", "Rooster", "Dog", "Pig"];
const dayOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const cnyDate = (y) => (CNY[y] ? new Date(`${y}-${CNY[y]}T00:00:00`) : null);
const zodiacOf = (y) => ZODIAC[(((y - 4) % 12) + 12) % 12];
/** Easter Sunday (Gregorian, "anonymous" algorithm) */
function easterDate(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
}
const inRange = (d, a, b) => d >= a && d <= b;

/** which theme the date asks for (null = none) */
export function seasonFor(d = new Date()) {
    const t = dayOnly(d), y = t.getFullYear();
    const m = t.getMonth() + 1, day = t.getDate();
    const md = m * 100 + day;                                   // 1019 = Oct 19
    if (md >= 1019 && md <= 1116) return "halloween";
    if (md >= 1201 && md <= 1227) return "christmas";
    if (md >= 1228 || md <= 105) return "newyear";
    if (md >= 210 && md <= 214) return "valentines";
    const cny = cnyDate(y);
    if (cny && inRange(t, addDays(cny, -3), addDays(cny, 7))) return "cny";
    const easter = easterDate(y);
    if (inRange(t, addDays(easter, -7), addDays(easter, 1))) return "easter";
    if (md >= 609 && md <= 613) return "independence";
    if (md >= 320 && md <= 531) return "summer";
    if (md >= 701 && md <= 831) return "rainy";
    return null;
}
// the Chinese New Year being shown: this year's, or next year's once this year's has passed (for a preview later in the year)
const cnyYear = (d = new Date()) => { const c = cnyDate(d.getFullYear()); return c && dayOnly(d) > addDays(c, 7) ? d.getFullYear() + 1 : d.getFullYear(); };
// the year being welcomed: Jul–Dec → next year (so a preview in October already says the right year), Jan–Jun → this year
const nyYear = (d = new Date()) => (d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear());

/* ---------------- small pictures ---------------- */
const Tree = ({ w = 90 }) => (
    <svg width={w} height={w * 1.25} viewBox="0 0 80 100" aria-hidden="true" className="sn-tree">
        <path d="M40 4l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="#fde047" className="sn-star" />
        <path d="M40 18L22 44h9L14 66h11L4 90h72L55 66h11L49 44h9z" fill="#15803d" />
        <path d="M40 18L22 44h9L14 66h11L4 90h36z" fill="#166534" />
        <rect x="35" y="90" width="10" height="9" fill="#78350f" />
        <g className="sn-balls">
            <circle cx="33" cy="40" r="2.6" fill="#ef4444" /><circle cx="47" cy="50" r="2.6" fill="#facc15" />
            <circle cx="27" cy="60" r="2.8" fill="#3b82f6" /><circle cx="52" cy="66" r="2.8" fill="#ef4444" />
            <circle cx="20" cy="82" r="3" fill="#facc15" /><circle cx="40" cy="76" r="3" fill="#f472b6" />
            <circle cx="60" cy="84" r="3" fill="#3b82f6" />
        </g>
        <path d="M25 52c8 4 20 4 28-2M17 74c14 6 34 6 46-2" stroke="#fef3c7" strokeWidth="1.2" fill="none" opacity=".7" />
    </svg>
);
const Gift = ({ w = 30, c = "#ef4444", r = "#fde047" }) => (
    <svg width={w} height={w} viewBox="0 0 32 32" aria-hidden="true">
        <rect x="3" y="12" width="26" height="18" rx="2" fill={c} />
        <rect x="1" y="8" width="30" height="6" rx="2" fill={c} />
        <rect x="14" y="8" width="4" height="22" fill={r} />
        <path d="M16 8c-3-6-10-6-9-1 1 3 6 2 9 1zm0 0c3-6 10-6 9-1-1 3-6 2-9 1z" fill={r} />
    </svg>
);
const CandyCane = ({ w = 22 }) => (
    <svg width={w} height={w * 1.6} viewBox="0 0 20 32" aria-hidden="true">
        <defs><pattern id="sn-cane" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="#ef4444" /></pattern></defs>
        <path d="M6 31V10a5 5 0 0 1 10 0v2" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" />
        <path d="M6 31V10a5 5 0 0 1 10 0v2" stroke="url(#sn-cane)" strokeWidth="5" fill="none" strokeLinecap="round" />
    </svg>
);
const Heart = ({ w = 20, c = "#f43f5e" }) => (
    <svg width={w} height={w} viewBox="0 0 24 24" aria-hidden="true"><path fill={c} d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.5 1.1 5.4 3 1.9-1.9 3.3-3 5.4-3 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z" /></svg>
);
const Rose = ({ w = 34 }) => (
    <svg width={w} height={w * 2} viewBox="0 0 30 60" aria-hidden="true">
        <path d="M15 22c1 12-2 24 0 36" stroke="#15803d" strokeWidth="2.4" fill="none" />
        <path d="M15 38c-7-6-12-3-12 0 5 1 8 2 12 0zM15 46c7-6 12-3 12 0-5 1-8 2-12 0z" fill="#16a34a" />
        <path d="M6 12c0-6 5-10 9-10s9 4 9 10c0 7-4 11-9 11S6 19 6 12z" fill="#e11d48" />
        <path d="M10 10c2-4 8-4 10 0-2 3-8 3-10 0zM9 14c3 4 9 4 12 0" stroke="#9f1239" strokeWidth="1.4" fill="none" />
    </svg>
);
const Glass = ({ w = 30, flip }) => (
    <svg width={w} height={w * 1.7} viewBox="0 0 30 52" aria-hidden="true" style={flip ? { transform: "scaleX(-1) rotate(-10deg)" } : { transform: "rotate(-10deg)" }}>
        <path d="M6 2h18l-2 18a7 7 0 0 1-14 0z" fill="rgba(253,224,71,.85)" stroke="#fde68a" strokeWidth="1.2" />
        <path d="M6 2h18l-1 7H7z" fill="rgba(255,255,255,.55)" />
        <circle cx="12" cy="13" r="1" fill="#fff" /><circle cx="17" cy="16" r=".8" fill="#fff" />
        <path d="M15 27v19M8 48h14" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
    </svg>
);
const Burst = ({ w = 90, c = "#fde047" }) => (
    <svg width={w} height={w} viewBox="0 0 100 100" aria-hidden="true" className="sn-burst">
        <g stroke={c} strokeWidth="2.4" strokeLinecap="round">
            {Array.from({ length: 16 }, (_, i) => {
                const a = (i * Math.PI) / 8;
                return <path key={i} d={`M${50 + Math.cos(a) * 14} ${50 + Math.sin(a) * 14}L${50 + Math.cos(a) * 44} ${50 + Math.sin(a) * 44}`} />;
            })}
        </g>
        {Array.from({ length: 16 }, (_, i) => {
            const a = (i * Math.PI) / 8 + 0.2;
            return <circle key={i} cx={50 + Math.cos(a) * 48} cy={50 + Math.sin(a) * 48} r="2" fill={c} />;
        })}
    </svg>
);

const Lantern = ({ w = 34 }) => (
    <svg width={w} height={w * 1.6} viewBox="0 0 40 64" aria-hidden="true" className="sn-lantern">
        <path d="M20 0v7" stroke="#facc15" strokeWidth="1.6" />
        <rect x="12" y="6" width="16" height="4" rx="1" fill="#facc15" />
        <ellipse cx="20" cy="25" rx="17" ry="15" fill="#dc2626" />
        <path d="M20 10c-6 4-6 26 0 30M20 10c6 4 6 26 0 30M8 14c-3 7-3 15 0 22M32 14c3 7 3 15 0 22" stroke="#991b1b" strokeWidth="1.2" fill="none" />
        <rect x="12" y="39" width="16" height="4" rx="1" fill="#facc15" />
        <path d="M17 43v14M20 43v17M23 43v14" stroke="#facc15" strokeWidth="1.4" />
        <text x="20" y="30" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fde68a">福</text>
    </svg>
);
const Egg = ({ w = 26, c = "#c4b5fd", s = "#fff" }) => (
    <svg width={w} height={w * 1.3} viewBox="0 0 30 40" aria-hidden="true">
        <path d="M15 1C7 1 1 15 1 25c0 8 6 14 14 14s14-6 14-14C29 15 23 1 15 1z" fill={c} />
        <path d="M2 21l4-3 4 3 5-3 5 3 4-3 4 3" stroke={s} strokeWidth="2" fill="none" />
        <path d="M2 29h26" stroke={s} strokeWidth="1.6" strokeDasharray="2 3" />
        <circle cx="10" cy="11" r="1.6" fill={s} /><circle cx="19" cy="9" r="1.6" fill={s} />
    </svg>
);
const Lily = ({ w = 30 }) => (
    <svg width={w} height={w * 2} viewBox="0 0 30 60" aria-hidden="true">
        <path d="M15 22c0 14 1 24 0 36" stroke="#16a34a" strokeWidth="2.2" fill="none" />
        <path d="M15 40c-8-7-12-3-12 0 5 1 8 2 12 0z" fill="#22c55e" />
        <path d="M15 4c-3 6-11 9-13 16 6 0 10-2 13-6 3 4 7 6 13 6-2-7-10-10-13-16z" fill="#fefce8" stroke="#e5e7eb" strokeWidth=".8" />
        <path d="M15 14v8" stroke="#facc15" strokeWidth="1.6" />
    </svg>
);
const Sun = ({ w = 60, rays = 12, c = "#fbbf24", core = "#fde047", className = "" }) => (
    <svg width={w} height={w} viewBox="0 0 100 100" aria-hidden="true" className={`sn-sun ${className}`}>
        <g fill={c}>
            {Array.from({ length: rays }, (_, i) => (
                <path key={i} transform={`rotate(${(360 / rays) * i} 50 50)`} d="M46 4h8l-4 22z" />
            ))}
        </g>
        <circle cx="50" cy="50" r="22" fill={core} />
    </svg>
);
const Star5 = ({ w = 14, c = "#facc15" }) => (
    <svg width={w} height={w} viewBox="0 0 24 24" aria-hidden="true"><path fill={c} d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" /></svg>
);
const Palm = ({ w = 90 }) => (
    <svg width={w} height={w * 1.3} viewBox="0 0 80 104" aria-hidden="true" className="sn-palm">
        <path d="M44 34c-2 22 0 46 6 68h-8c-6-22-8-46-4-68z" fill="#92400e" />
        <path d="M42 34C30 22 14 22 4 30c12-2 24 0 38 6zM42 34c4-16 18-26 34-24-12 4-22 12-34 24zM42 34c-14-6-26-20-26-32 6 12 16 20 26 32zM42 34c14-4 28 0 36 10-12-4-24-6-36-10zM42 34c0-14 6-26 16-32-6 10-10 20-16 32z" fill="#16a34a" />
        <circle cx="44" cy="36" r="3" fill="#78350f" /><circle cx="48" cy="38" r="3" fill="#78350f" />
    </svg>
);
/* ---------- Summer: a beach at the bottom of the sidebar ----------
   sea with rolling waves + a sailboat · a swimmer on a float ring · sand with foam at the shore
   a palm tree · a striped umbrella with someone sunbathing on a towel · a kid with a bouncing beach ball
   a sandcastle · a surfboard · shells. Only transform / opacity move (light on the browser). */
const BeachScene = () => (
    <svg className="sn-beach-scene" viewBox="0 0 260 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
            <linearGradient id="snSea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#38bdf8" />
                <stop offset="1" stopColor="#0284c7" />
            </linearGradient>
            <linearGradient id="snSand" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fde68a" />
                <stop offset="1" stopColor="#f5c46b" />
            </linearGradient>
        </defs>

        {/* sea */}
        <rect x="0" y="62" width="260" height="80" fill="url(#snSea)" />
        <g className="sn-bs-boat">
            <path d="M196 66h22l-3 5h-16z" fill="#fff" />
            <path d="M207 44v22" stroke="#334155" strokeWidth="1.2" />
            <path d="M208 46l10 17h-10z" fill="#fff" />
            <path d="M206 49l-8 14h8z" fill="#fb923c" />
        </g>
        <g className="sn-bs-waves">
            <path d="M-60 80q10-5 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0" stroke="#bae6fd" strokeWidth="1.6" fill="none" opacity=".8" />
            <path d="M-50 96q10-5 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0" stroke="#e0f2fe" strokeWidth="1.6" fill="none" opacity=".7" />
        </g>
        {/* swimmer on a float ring */}
        <g className="sn-bs-swim">
            <ellipse cx="62" cy="108" rx="11" ry="4.5" fill="none" stroke="#f472b6" strokeWidth="4" />
            <circle cx="62" cy="100" r="4.5" fill="#f1c27d" />
            <path d="M57.5 98.5a4.6 4.6 0 0 1 9 0z" fill="#1f2937" />
            <path d="M55 104l-5-6M69 104l5-6" stroke="#f1c27d" strokeWidth="2" strokeLinecap="round" />
        </g>

        {/* sand + foam */}
        <path d="M0 132c40-10 90-14 140-8s90 2 120-6v82H0z" fill="url(#snSand)" />
        <path className="sn-bs-foam" d="M0 132c40-10 90-14 140-8s90 2 120-6" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".9" />
        <path d="M20 168h6M70 182h8M120 160h5M200 176h7M236 190h6" stroke="#e7b75f" strokeWidth="1.4" strokeLinecap="round" />

        {/* surfboard stuck in the sand */}
        <g transform="rotate(-12 228 150)">
            <ellipse cx="228" cy="150" rx="6" ry="24" fill="#22d3ee" />
            <path d="M228 128v44" stroke="#0e7490" strokeWidth="1.4" />
        </g>

        {/* umbrella + towel + sunbather */}
        <g>
            <path d="M150 104v70" stroke="#475569" strokeWidth="2" />
            <path d="M116 122Q150 84 184 122z" fill="#ef4444" />
            <path d="M150 99L128 122h11zM150 99L161 122h11z" fill="#fff" />
            <path d="M116 122q8.5-5 17 0q8.5-5 17 0q8.5-5 17 0q8.5-5 17 0" fill="none" stroke="#b91c1c" strokeWidth="1.2" />
            <circle cx="150" cy="99" r="2" fill="#475569" />
            <g transform="translate(14 0)">
                <rect x="118" y="170" width="52" height="11" rx="2" fill="#3b82f6" transform="skewX(-12)" />
                {/* person lying down */}
                <circle cx="104" cy="171" r="5" fill="#e0ac69" />
                <path d="M100 167a5 5 0 0 1 8 1z" fill="#78350f" />
                <rect x="108" y="168" width="22" height="7" rx="3.5" fill="#e0ac69" />
                <rect x="112" y="168" width="8" height="7" rx="2" fill="#f43f5e" />
                <path d="M130 171.5h12" stroke="#e0ac69" strokeWidth="5" strokeLinecap="round" />
                <path d="M100 168h7" stroke="#111827" strokeWidth="2" strokeLinecap="round" />
            </g>
        </g>

        {/* kid + beach ball */}
        <g>
            <circle cx="196" cy="147" r="5" fill="#c68642" />
            <path d="M191.5 145a5 5 0 0 1 9 0z" fill="#111827" />
            <path d="M190 153h12l-1 12h-10z" fill="#facc15" />
            <path d="M192 165v10M200 165v10" stroke="#c68642" strokeWidth="3" strokeLinecap="round" />
            <path d="M190 155l-6-8M202 155l6-8" stroke="#c68642" strokeWidth="2.6" strokeLinecap="round" />
        </g>
        <g className="sn-bs-ball">
            <circle cx="196" cy="126" r="7" fill="#fff" />
            <path d="M196 119a7 7 0 0 1 6.6 4.6L196 126z" fill="#ef4444" />
            <path d="M189.4 128.4A7 7 0 0 1 190 122L196 126z" fill="#3b82f6" />
            <path d="M201 131a7 7 0 0 1-8 1.6L196 126z" fill="#facc15" />
        </g>

        {/* sandcastle */}
        <g fill="#eab364">
            <rect x="62" y="174" width="28" height="14" />
            <rect x="67" y="165" width="18" height="9" />
            <path d="M62 174h3.5v-3.5h3.5v3.5h3.5v-3.5h3.5v3.5h3.5v-3.5h3.5v3.5h3.5v-3.5h3.5v3.5" />
            <rect x="73" y="158" width="6" height="7" />
        </g>
        <path d="M76 158v-10" stroke="#475569" strokeWidth="1" />
        <path className="sn-bs-flag" d="M76 148l8 3-8 3z" fill="#ef4444" />

        {/* shells */}
        <path d="M86 190a5 5 0 0 1 10 0z" fill="#fda4af" />
        <path d="M244 166a4 4 0 0 1 8 0z" fill="#fdba74" />
    </svg>
);
const Umbrella = ({ w = 60 }) => (
    <svg width={w} height={w} viewBox="0 0 64 64" aria-hidden="true" className="sn-umbrella">
        <path d="M4 30C6 14 18 4 32 4s26 10 28 26c-4-4-8-4-12 0-4-4-8-4-12 0-4-4-8-4-12 0-4-4-8-4-12 0-4-4-8-4-12 0z" fill="#f59e0b" />
        <path d="M32 4c-6 6-8 16-8 26M32 4c6 6 8 16 8 26" stroke="#b45309" strokeWidth="1.2" fill="none" />
        <path d="M32 30v24a5 5 0 0 1-10 0" stroke="#1e293b" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </svg>
);
const Cloud = ({ w = 90, c = "#94a3b8" }) => (
    <svg width={w} height={w * 0.55} viewBox="0 0 100 55" aria-hidden="true" className="sn-cloud">
        <path fill={c} d="M22 52C10 52 2 45 2 36s8-15 18-15c3-11 13-19 25-19 13 0 23 9 25 21 2-1 4-1 6-1 11 0 20 8 20 18s-9 12-20 12z" />
    </svg>
);

const Vinyl = ({ w = 80 }) => (
    <svg width={w} height={w} viewBox="0 0 100 100" aria-hidden="true" className="sn-vinyl">
        <circle cx="50" cy="50" r="48" fill="#111" />
        {[40, 34, 28].map((r) => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#2a2a2a" strokeWidth="1.2" />)}
        <path d="M50 2a48 48 0 0 1 34 14" stroke="rgba(255,255,255,.18)" strokeWidth="5" fill="none" />
        <circle cx="50" cy="50" r="17" fill="#16a34a" />
        <path d="M33 50a17 17 0 0 1 34 0z" fill="#facc15" />
        <path d="M36 40a17 17 0 0 1 28 0z" fill="#dc2626" />
        <circle cx="50" cy="50" r="2.6" fill="#111" />
    </svg>
);
const Note = ({ w = 18, c = "#facc15" }) => (
    <svg width={w} height={w} viewBox="0 0 24 24" aria-hidden="true"><path fill={c} d="M9 17.5a3.5 3.5 0 1 1-2-3.2V4l12-2v12.5a3.5 3.5 0 1 1-2-3.2V6.3l-8 1.4z" /></svg>
);
const Speaker = ({ w = 44 }) => (
    <svg width={w} height={w * 1.5} viewBox="0 0 40 60" aria-hidden="true" className="sn-speaker">
        <rect x="2" y="2" width="36" height="56" rx="5" fill="#1c1917" stroke="#44403c" strokeWidth="1.5" />
        <circle cx="20" cy="16" r="7" fill="#292524" stroke="#facc15" strokeWidth="1.4" /><circle cx="20" cy="16" r="2.4" fill="#facc15" />
        <circle cx="20" cy="40" r="12" fill="#292524" stroke="#16a34a" strokeWidth="1.6" /><circle cx="20" cy="40" r="4" fill="#dc2626" />
    </svg>
);

const Fish = ({ w = 34, c = "#fb923c", f = "#fdba74" }) => (
    <svg width={w} height={w * 0.6} viewBox="0 0 50 30" aria-hidden="true">
        <path d="M38 15 50 4v22z" fill={f} />
        <ellipse cx="22" cy="15" rx="18" ry="11" fill={c} />
        <path d="M18 5c3 6 3 14 0 20M26 5c3 6 3 14 0 20" stroke="#fff" strokeWidth="2.4" opacity=".85" fill="none" />
        <circle cx="10" cy="12" r="2" fill="#111" />
    </svg>
);
const Jelly = ({ w = 40 }) => (
    <svg width={w} height={w * 1.5} viewBox="0 0 40 60" aria-hidden="true" className="sn-jelly">
        <path d="M2 20a18 18 0 0 1 36 0c0 3-3 4-6 2-3 3-6 3-8 0-3 3-6 3-8 0-3 3-6 3-8 0-3 2-6 1-6-2z" fill="rgba(244,114,182,.75)" />
        <path d="M10 24c-2 10 2 18-1 30M17 25c2 10-2 20 1 32M24 25c-2 10 2 18-1 30M31 24c2 10-2 18 1 28" stroke="rgba(244,114,182,.6)" strokeWidth="1.6" fill="none" />
    </svg>
);
/* a kraken rising from the sea floor: big head, glowing eyes, tentacles curling up (original drawing) */
const Kraken = ({ w = 130 }) => (
    <svg width={w} height={w * 1.1} viewBox="0 0 130 143" aria-hidden="true" className="sn-kraken">
        <defs>
            <radialGradient id="snKrakenSkin" cx="45%" cy="35%" r="70%">
                <stop offset="0" stopColor="#a855f7" />
                <stop offset=".6" stopColor="#7e22ce" />
                <stop offset="1" stopColor="#4c1d95" />
            </radialGradient>
        </defs>
        {/* back tentacles */}
        <g className="sn-kt sn-kt-l" fill="none" stroke="#6d28d9" strokeWidth="9" strokeLinecap="round">
            <path d="M40 120C14 112 4 86 14 64c6-13 20-14 22-4 1 7-8 9-10 3" />
        </g>
        <g className="sn-kt sn-kt-r" fill="none" stroke="#6d28d9" strokeWidth="9" strokeLinecap="round">
            <path d="M92 118c26-6 36-34 26-58-6-14-21-14-22-3-1 7 8 9 10 3" />
        </g>
        {/* suckers on the back tentacles */}
        <g fill="#f0abfc" opacity=".8">
            <circle cx="16" cy="80" r="1.8" /><circle cx="22" cy="97" r="1.8" /><circle cx="114" cy="78" r="1.8" /><circle cx="110" cy="96" r="1.8" />
        </g>
        {/* head */}
        <path d="M65 30c-24 0-38 20-36 46 1 16 6 30 10 44h52c4-14 9-28 10-44 2-26-12-46-36-46z" fill="url(#snKrakenSkin)" />
        <path d="M50 44c4-6 10-8 15-8" stroke="#d8b4fe" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".7" />
        <circle cx="80" cy="52" r="3" fill="#c084fc" opacity=".7" /><circle cx="48" cy="64" r="2.4" fill="#c084fc" opacity=".7" />
        {/* eyes */}
        <g className="sn-k-eyes">
            <ellipse cx="53" cy="86" rx="9" ry="8" fill="#fde047" />
            <ellipse cx="77" cy="86" rx="9" ry="8" fill="#fde047" />
            <rect x="51" y="79" width="4" height="14" rx="2" fill="#111827" />
            <rect x="75" y="79" width="4" height="14" rx="2" fill="#111827" />
        </g>
        <path d="M42 76l18 5M88 76l-18 5" stroke="#3b0764" strokeWidth="3" strokeLinecap="round" />
        {/* front tentacles */}
        <g className="sn-kt sn-kt-fl" fill="none" stroke="#7e22ce" strokeWidth="8" strokeLinecap="round">
            <path d="M50 118c-8 10-22 14-30 8" />
        </g>
        <g className="sn-kt sn-kt-fr" fill="none" stroke="#7e22ce" strokeWidth="8" strokeLinecap="round">
            <path d="M80 118c8 10 22 14 30 8" />
        </g>
        <path d="M58 120c0 10-4 16-10 20M72 120c0 10 4 16 10 20" stroke="#7e22ce" strokeWidth="7" strokeLinecap="round" fill="none" />
    </svg>
);
const Seaweed = ({ h = 90, c = "#15803d" }) => (
    <svg width={h * 0.3} height={h} viewBox="0 0 30 100" aria-hidden="true" className="sn-seaweed">
        <path d="M15 100c-10-14 10-22 0-36s10-22 0-36S20 8 15 0" stroke={c} strokeWidth="6" fill="none" strokeLinecap="round" />
    </svg>
);
const Planet = ({ w = 90 }) => (
    <svg width={w} height={w * 0.7} viewBox="0 0 100 70" aria-hidden="true" className="sn-planet">
        <ellipse cx="50" cy="38" rx="46" ry="11" fill="none" stroke="#fcd34d" strokeWidth="3" opacity=".55" />
        <circle cx="50" cy="35" r="22" fill="#f59e0b" />
        <path d="M30 30c12 4 28 4 40 0M29 40c12 4 30 4 42 0" stroke="#b45309" strokeWidth="3" opacity=".6" fill="none" />
        <path d="M4 38c0 6 20 11 46 11s46-5 46-11" fill="none" stroke="#fde68a" strokeWidth="3" />
    </svg>
);
const Rocket = ({ w = 34 }) => (
    <svg width={w} height={w * 2} viewBox="0 0 30 60" aria-hidden="true" className="sn-rocket">
        <path d="M15 2c8 8 10 20 8 34H7C5 22 7 10 15 2z" fill="#e5e7eb" />
        <circle cx="15" cy="20" r="4.5" fill="#38bdf8" stroke="#64748b" strokeWidth="1.5" />
        <path d="M7 30 1 42l7-2zM23 30l6 12-7-2z" fill="#ef4444" />
        <path d="M10 36h10l-2 6h-6z" fill="#64748b" />
        <path d="M12 42c0 6 3 10 3 14 0-4 3-8 3-14z" fill="#fb923c" className="sn-flame" />
    </svg>
);
const Moon = ({ w = 50, c = "#e2e8f0" }) => (
    <svg width={w} height={w} viewBox="0 0 50 50" aria-hidden="true">
        <circle cx="25" cy="25" r="22" fill={c} />
        <circle cx="17" cy="18" r="4" fill="#cbd5e1" /><circle cx="31" cy="30" r="5" fill="#cbd5e1" /><circle cx="30" cy="14" r="2.4" fill="#cbd5e1" />
    </svg>
);
const Pine = ({ w = 60, c = "#14532d" }) => (
    <svg width={w} height={w * 1.6} viewBox="0 0 50 80" aria-hidden="true">
        <path d="M25 2 6 30h9L2 52h12L0 72h50L36 52h12L35 30h9z" fill={c} /><rect x="22" y="72" width="6" height="8" fill="#3f2a14" />
    </svg>
);
const Blossom = ({ w = 16, c = "#f9a8d4" }) => (
    <svg width={w} height={w} viewBox="0 0 24 24" aria-hidden="true">
        {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="12" cy="6" rx="4" ry="5.5" fill={c} transform={`rotate(${a} 12 12)`} />)}
        <circle cx="12" cy="12" r="2.6" fill="#fde047" />
    </svg>
);
const Branch = ({ w = 200 }) => (
    <svg width={w} height={w * 0.5} viewBox="0 0 200 100" aria-hidden="true" className="sn-branch">
        <path d="M200 10C160 18 130 30 104 54 86 70 60 76 30 74M140 26c-6 14-4 26 6 34M100 56c10 6 14 18 12 30" stroke="#3f1d1d" strokeWidth="5" fill="none" strokeLinecap="round" />
        {[[170, 14], [150, 30], [128, 24], [112, 48], [94, 60], [70, 70], [46, 72], [146, 58], [112, 82], [184, 22]].map(([x, y], i) => (
            <g key={i} transform={`translate(${x - 9} ${y - 9})`}><Blossom w={18} c={i % 3 ? "#f9a8d4" : "#fbcfe8"} /></g>
        ))}
    </svg>
);

const Snowman = ({ w = 60 }) => (
    <svg width={w} height={w * 1.4} viewBox="0 0 60 84" aria-hidden="true" className="sn-snowman">
        <circle cx="30" cy="62" r="20" fill="#f8fafc" /><circle cx="30" cy="33" r="14" fill="#f8fafc" />
        <path d="M17 22h26v-3H17zM21 19V6h18v13z" fill="#1e293b" /><rect x="21" y="15" width="18" height="3" fill="#dc2626" />
        <circle cx="25" cy="30" r="1.8" fill="#1e293b" /><circle cx="35" cy="30" r="1.8" fill="#1e293b" />
        <path d="M30 34l9 2-9 2z" fill="#f97316" />
        <path d="M20 43c6 4 14 4 20 0l2 4c-8 4-16 4-24 0z" fill="#dc2626" /><path d="M36 45l4 12-5-1z" fill="#dc2626" />
        <circle cx="30" cy="55" r="1.8" fill="#1e293b" /><circle cx="30" cy="63" r="1.8" fill="#1e293b" /><circle cx="30" cy="71" r="1.8" fill="#1e293b" />
        <path d="M12 52 2 44M48 52l10-8" stroke="#78350f" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
);
const Tulip = ({ w = 22, c = "#f43f5e" }) => (
    <svg width={w} height={w * 2.6} viewBox="0 0 22 58" aria-hidden="true" className="sn-tulip">
        <path d="M11 18v40" stroke="#16a34a" strokeWidth="2.2" />
        <path d="M11 40c-7-6-11-4-11 0 4 1 7 2 11 0zM11 46c7-6 11-4 11 0-4 1-7 2-11 0z" fill="#22c55e" />
        <path d="M2 4l4 4 5-7 5 7 4-4c1 10-3 16-9 16S1 14 2 4z" fill={c} />
    </svg>
);
const Butterfly = ({ w = 26, a = "#f472b6", b = "#a78bfa" }) => (
    <svg width={w} height={w * 0.8} viewBox="0 0 30 24" aria-hidden="true" className="sn-butterfly">
        <path d="M15 12C11 2 2 0 2 7s7 8 13 5zM15 12c4-10 13-12 13-5s-7 8-13 5z" fill={a} />
        <path d="M15 12c-4 2-10 4-9 9 1 4 7 0 9-9zM15 12c4 2 10 4 9 9-1 4-7 0-9-9z" fill={b} />
        <path d="M15 6v14" stroke="#1e293b" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
);
const AutumnTree = ({ w = 110 }) => (
    <svg width={w} height={w} viewBox="0 0 100 100" aria-hidden="true" className="sn-autumn-tree">
        <path d="M47 100V62l-10-12 3-2 9 10V44h4v16l9-10 3 2-10 12v38z" fill="#5b3a1e" />
        <circle cx="50" cy="34" r="22" fill="#ea580c" /><circle cx="32" cy="44" r="16" fill="#f59e0b" /><circle cx="68" cy="44" r="16" fill="#dc2626" />
        <circle cx="40" cy="22" r="14" fill="#f97316" /><circle cx="62" cy="24" r="14" fill="#b45309" />
    </svg>
);

/* falling (or rising) bits: snow, confetti, hearts, rain, petals, gold, music notes, bubbles, stars, fireflies. Fixed positions so they don't jump on re-render. */
/* ---------------- extra pictures (all original drawings) ---------------- */
// Valentine's: a little cupid drawing his bow
const Cupid = ({ w = 90 }) => (
    <svg width={w} height={w * 0.9} viewBox="0 0 100 90" aria-hidden="true" className="sn-cupid">
        {/* wings */}
        <g className="sn-cupid-wing" fill="#fff" opacity=".95">
            <path d="M40 34c-14-14-30-14-36-6 8-2 14 2 16 6-8-2-14 2-14 8 8-4 18-2 26 0z" />
        </g>
        {/* body */}
        <circle cx="50" cy="26" r="11" fill="#fcd9b6" />
        <path d="M40 20c2-8 16-10 21-2-3-2-7-2-9 0-3-2-8-1-12 2z" fill="#f59e0b" />
        <circle cx="46" cy="27" r="1.4" fill="#1f2937" /><circle cx="54" cy="27" r="1.4" fill="#1f2937" />
        <path d="M46 31q4 3 8 0" stroke="#be123c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <circle cx="43" cy="30" r="2" fill="#fda4af" opacity=".8" /><circle cx="57" cy="30" r="2" fill="#fda4af" opacity=".8" />
        <ellipse cx="50" cy="50" rx="12" ry="14" fill="#fcd9b6" />
        <path d="M38 52q12 10 24 0v6q-12 8-24 0z" fill="#fff" />
        <path d="M44 62l-4 12M56 62l4 12" stroke="#fcd9b6" strokeWidth="6" strokeLinecap="round" />
        {/* bow + arrow */}
        <path d="M70 26q14 20 0 44" stroke="#b45309" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M70 26L60 48 70 70" stroke="#fde68a" strokeWidth="1" fill="none" />
        <path d="M60 48h34" stroke="#92400e" strokeWidth="2" />
        <path d="M94 48l-7-4v8z" fill="#e11d48" />
        <path d="M60 48l-4-3m4 3l-4 3" stroke="#f43f5e" strokeWidth="2" strokeLinecap="round" />
        <path d="M60 48l-12-4" stroke="#fcd9b6" strokeWidth="5" strokeLinecap="round" />
    </svg>
);
const LoveArrow = ({ w = 70 }) => (
    <svg width={w} height={w * 0.3} viewBox="0 0 70 20" aria-hidden="true">
        <path d="M4 10h56" stroke="#fde68a" strokeWidth="2" />
        <path d="M60 10l-8-5v10z" fill="#e11d48" />
        <path d="M4 10l6-6M4 10l6 6M10 10l6-6M10 10l6 6" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" />
    </svg>
);

// Easter: eggs with faces
const EggFace = ({ w = 30, c = "#c4b5fd", s = "#fff", mood = "smile" }) => (
    <svg width={w} height={w * 1.25} viewBox="0 0 40 50" aria-hidden="true" className="sn-eggface">
        <path d="M20 2C9 2 2 20 2 32c0 10 8 16 18 16s18-6 18-16C38 20 31 2 20 2z" fill={c} />
        <path d="M3 30q8-5 17 0t17 0" stroke={s} strokeWidth="2.4" fill="none" opacity=".9" />
        <circle cx="14" cy="22" r="2.4" fill="#1f2937" /><circle cx="26" cy="22" r="2.4" fill="#1f2937" />
        <circle cx="14.8" cy="21.2" r=".8" fill="#fff" /><circle cx="26.8" cy="21.2" r=".8" fill="#fff" />
        <circle cx="10" cy="28" r="2.6" fill="#fb7185" opacity=".55" /><circle cx="30" cy="28" r="2.6" fill="#fb7185" opacity=".55" />
        {mood === "smile" && <path d="M15 28q5 5 10 0" stroke="#1f2937" strokeWidth="1.8" fill="none" strokeLinecap="round" />}
        {mood === "open" && <ellipse cx="20" cy="30" rx="3" ry="2.6" fill="#be123c" />}
        {mood === "wink" && <path d="M15 28q5 4 10 0M23 22h6" stroke="#1f2937" strokeWidth="1.8" fill="none" strokeLinecap="round" />}
    </svg>
);

// Halloween: a sheet ghost
const Ghost = ({ w = 50 }) => (
    <svg width={w} height={w * 1.2} viewBox="0 0 50 60" aria-hidden="true" className="sn-ghost">
        <path d="M25 2C12 2 4 12 4 26v30l7-6 7 6 7-6 7 6 7-6 7 6V26C46 12 38 2 25 2z" fill="#f8fafc" opacity=".92" />
        <ellipse cx="18" cy="24" rx="3.2" ry="4.6" fill="#1e1b4b" /><ellipse cx="32" cy="24" rx="3.2" ry="4.6" fill="#1e1b4b" />
        <ellipse cx="25" cy="35" rx="4" ry="5" fill="#1e1b4b" />
        <path d="M4 32c-4 2-6 6-4 9M46 32c4 2 6 6 4 9" stroke="#f8fafc" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".9" />
    </svg>
);

// Christmas: Santa with his sack, waving
const Santa = ({ w = 70 }) => (
    <svg width={w} height={w * 1.3} viewBox="0 0 70 91" aria-hidden="true" className="sn-santa">
        {/* sack */}
        <path d="M2 60c0-12 8-20 16-20 4 0 6 4 6 8 0 6 4 10 4 18 0 10-6 16-14 16S2 74 2 60z" fill="#a16207" />
        <path d="M14 40q4-4 8 0" stroke="#713f12" strokeWidth="2" fill="none" />
        {/* body */}
        <path d="M22 52c0-10 6-18 14-18h4c8 0 14 8 14 18v22H22z" fill="#dc2626" />
        <rect x="22" y="62" width="32" height="6" fill="#111827" />
        <rect x="34" y="61" width="8" height="8" rx="1" fill="none" stroke="#facc15" strokeWidth="2" />
        <path d="M38 34v28" stroke="#fff" strokeWidth="3" />
        <path d="M22 74h32" stroke="#fff" strokeWidth="4" />
        {/* legs + boots */}
        <rect x="26" y="74" width="9" height="10" fill="#b91c1c" /><rect x="41" y="74" width="9" height="10" fill="#b91c1c" />
        <path d="M24 84h13v6H22zM39 84h13l2 6H39z" fill="#111827" />
        {/* waving arm */}
        <g className="sn-santa-arm">
            <path d="M52 44l10-12" stroke="#dc2626" strokeWidth="7" strokeLinecap="round" />
            <circle cx="63" cy="30" r="3.6" fill="#fff" />
        </g>
        <path d="M24 44l-6 10" stroke="#dc2626" strokeWidth="7" strokeLinecap="round" />
        {/* head */}
        <circle cx="38" cy="22" r="10" fill="#fcd9b6" />
        <path d="M27 24c0 12 6 18 11 18s11-6 11-18c-3 4-7 5-11 5s-8-1-11-5z" fill="#fff" />
        <path d="M33 27q5-3 10 0" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" />
        <circle cx="34" cy="20" r="1.4" fill="#1f2937" /><circle cx="42" cy="20" r="1.4" fill="#1f2937" />
        <circle cx="38" cy="24" r="2" fill="#fb7185" />
        {/* hat */}
        <path d="M27 16c2-10 10-14 18-10 4 2 8 8 10 14-4-2-6-6-8-8-2 2-12 4-20 4z" fill="#dc2626" />
        <rect x="26" y="13" width="24" height="5" rx="2.5" fill="#fff" />
        <circle cx="56" cy="20" r="3.4" fill="#fff" />
    </svg>
);

// Rainy: lightning bolt
const Bolt = ({ w = 40 }) => (
    <svg width={w} height={w * 2} viewBox="0 0 40 80" aria-hidden="true" className="sn-bolt-svg">
        <path d="M24 0L6 44h14L12 80 36 30H22L30 0z" fill="#fde047" stroke="#fef9c3" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
);

// Cloudy: a bird flapping (wings move up and down)
const FlyBird = ({ w = 26, c = "#334155" }) => (
    <svg width={w} height={w * 0.6} viewBox="0 0 40 24" aria-hidden="true" className="sn-flybird">
        <g className="sn-wing-l"><path d="M20 14C14 4 6 4 1 8c6 0 11 2 19 6z" fill={c} /></g>
        <g className="sn-wing-r"><path d="M20 14c6-10 14-10 19-6-6 0-11 2-19 6z" fill={c} /></g>
        <ellipse cx="20" cy="15" rx="4" ry="2.6" fill={c} />
    </svg>
);

// Outer space: half of the Earth at the bottom (land drifts slowly – the planet turns)
const EarthHalf = () => (
    <svg className="sn-earth" viewBox="0 0 260 130" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
            <clipPath id="snEarthClip"><circle cx="130" cy="210" r="170" /></clipPath>
            <radialGradient id="snEarthSea" cx="40%" cy="20%" r="80%">
                <stop offset="0" stopColor="#60a5fa" />
                <stop offset=".55" stopColor="#1d4ed8" />
                <stop offset="1" stopColor="#1e3a8a" />
            </radialGradient>
            <radialGradient id="snEarthGlow" cx="50%" cy="100%" r="70%">
                <stop offset=".72" stopColor="rgba(125,211,252,0)" />
                <stop offset=".8" stopColor="rgba(125,211,252,.55)" />
                <stop offset="1" stopColor="rgba(125,211,252,0)" />
            </radialGradient>
        </defs>
        <ellipse cx="130" cy="210" rx="190" ry="190" fill="url(#snEarthGlow)" />
        <circle cx="130" cy="210" r="170" fill="url(#snEarthSea)" />
        <g clipPath="url(#snEarthClip)">
            <g className="sn-earth-land" fill="#22c55e">
                <path d="M-40 70c20-14 50-10 60 6 8 12-4 24-20 26-14 2-18 14-34 10-16-4-20-28-6-42z" />
                <path d="M60 52c18-8 40-4 46 8 6 10-6 18-20 16-10-2-14 8-26 6-12-2-14-22 0-30z" fill="#16a34a" />
                <path d="M150 64c22-10 52-6 62 10 6 10-8 20-24 18-12-2-18 10-32 6-14-4-18-24-6-34z" />
                <path d="M240 50c14-6 30-2 36 8 4 8-6 14-16 12-8-2-12 6-22 4-10-2-8-18 2-24z" fill="#16a34a" />
                <path d="M320 70c20-14 50-10 60 6 8 12-4 24-20 26-14 2-18 14-34 10-16-4-20-28-6-42z" />
                <path d="M420 52c18-8 40-4 46 8 6 10-6 18-20 16-10-2-14 8-26 6-12-2-14-22 0-30z" fill="#16a34a" />
            </g>
            <g className="sn-earth-clouds" fill="#fff" opacity=".75">
                <path d="M20 60c10-4 24-2 30 2-8 2-20 2-30-2zM120 46c14-4 30-2 38 2-10 2-26 2-38-2zM200 88c12-4 26-2 32 2-8 2-22 2-32-2z" />
                <path d="M380 60c10-4 24-2 30 2-8 2-20 2-30-2zM480 46c14-4 30-2 38 2-10 2-26 2-38-2z" />
            </g>
        </g>
        <circle cx="130" cy="210" r="170" fill="none" stroke="rgba(186,230,253,.6)" strokeWidth="2" />
    </svg>
);

// Neon: a disco ball (mirror tiles)
const DiscoBall = ({ w = 70 }) => (
    <svg width={w} height={w * 1.4} viewBox="0 0 70 98" aria-hidden="true" className="sn-discoball">
        <path d="M35 0v26" stroke="#94a3b8" strokeWidth="1.5" />
        <defs>
            <clipPath id="snDiscoClip"><circle cx="35" cy="60" r="32" /></clipPath>
            <radialGradient id="snDiscoShade" cx="35%" cy="30%" r="75%">
                <stop offset="0" stopColor="#f8fafc" />
                <stop offset=".6" stopColor="#94a3b8" />
                <stop offset="1" stopColor="#334155" />
            </radialGradient>
        </defs>
        <circle cx="35" cy="60" r="32" fill="url(#snDiscoShade)" />
        <g clipPath="url(#snDiscoClip)" className="sn-disco-tiles">
            {Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => (
                <rect key={`${r}-${c}`} x={3 + c * 8} y={28 + r * 8} width="7" height="7"
                    fill={["#e2e8f0", "#cbd5e1", "#f472b6", "#a5f3fc", "#e2e8f0", "#c4b5fd"][(r * 3 + c * 5) % 6]} opacity=".55" />
            )))}
        </g>
        <circle cx="25" cy="48" r="4" fill="#fff" opacity=".9" />
    </svg>
);

// Independence Day: the Philippine flag in paint splashes (blue on top, red below, white triangle with the sun and 3 stars)
const SPLAT = (cx, cy, r, n, seed) =>
    Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + seed;
        const d = r * (0.9 + ((i * 37 + seed * 11) % 7) / 10);
        return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, s: 2 + ((i * 13 + seed) % 5) };
    });
const FlagSplash = () => (
    <svg className="sn-ph-splash" viewBox="0 0 260 300" preserveAspectRatio="xMinYMin slice" aria-hidden="true">
        {/* blue splash (top) */}
        <g fill="#1d4ed8">
            <path d="M40 30c40-24 120-30 190-8 20 6 26 30 20 50-6 22-4 44-30 54-50 18-120 10-170 0-26-6-34-30-30-52 3-18 4-34 20-44z" />
            {SPLAT(140, 70, 112, 18, 1).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.s} />)}
            <path d="M228 40l26-14M240 92l22 6M30 26l-18-14" stroke="#1d4ed8" strokeWidth="4" strokeLinecap="round" />
        </g>
        {/* red splash (bottom) */}
        <g fill="#dc2626">
            <path d="M34 150c50-12 130-14 196 0 22 4 30 28 22 50-8 20-6 40-32 48-56 16-124 10-176-2-24-6-30-28-24-48 4-18 0-40 14-48z" />
            {SPLAT(140, 196, 116, 18, 3).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.s} />)}
            <path d="M236 236l22 12M26 244l-20 10M250 160l10-6" stroke="#dc2626" strokeWidth="4" strokeLinecap="round" />
        </g>
        {/* white triangle splash */}
        <g fill="#fff">
            <path d="M0 4c40 50 90 96 128 130C90 170 40 220 0 270z" opacity=".96" />
            {SPLAT(52, 136, 70, 12, 5).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.s * 0.8} />)}
        </g>
        {/* sun + stars */}
        <g className="sn-ph-splash-sun" fill="#facc15">
            {Array.from({ length: 8 }, (_, i) => (
                <path key={i} transform={`rotate(${i * 45} 46 136)`} d="M43 106h6l-3 14zM44 104h4l-2-6z" />
            ))}
            <circle cx="46" cy="136" r="14" />
        </g>
        <g fill="#facc15">
            <path d="M14 30l3 7 7 .6-5.4 4.6 1.7 7L14 45.5 8 49.2l1.6-7L4.2 37.6l7-.6z" />
            <path d="M14 222l3 7 7 .6-5.4 4.6 1.7 7L14 237.5 8 241.2l1.6-7-5.4-4.6 7-.6z" />
            <path d="M98 126l3 7 7 .6-5.4 4.6 1.7 7L98 141.5 92 145.2l1.6-7-5.4-4.6 7-.6z" />
        </g>
    </svg>
);

function Particles({ n = 22, kind = "snow" }) {
    return (
        <span className={`sn-fall is-${kind}`} aria-hidden="true">
            {Array.from({ length: n }, (_, i) => {
                const style = {
                    left: `${(i * 37 + 11) % 100}%`,
                    animationDelay: `${-((i * 1.7) % 12).toFixed(1)}s`,
                    animationDuration: `${9 + ((i * 7) % 8)}s`,
                    "--sn-size": `${kind === "heart" ? 10 + (i % 4) * 3 : 3 + (i % 4)}px`,
                    "--sn-drift": `${(i % 2 ? 1 : -1) * (10 + (i * 3) % 18)}px`,
                };
                if (kind === "confetti") style.background = ["#fde047", "#f472b6", "#60a5fa", "#34d399", "#f97316"][i % 5];
                if (kind === "gold") style.background = ["#fde047", "#f59e0b", "#ef4444", "#facc15"][i % 4];
                if (kind === "petal") style.background = ["#fbcfe8", "#ddd6fe", "#fef9c3", "#bbf7d0", "#fecdd3"][i % 5];
                if (kind === "rain") style.animationDuration = `${(1 + ((i * 7) % 9) / 10).toFixed(1)}s`;
                if (kind === "autumn") style.background = ["#ea580c", "#dc2626", "#f59e0b", "#b45309"][i % 4];
                if (kind === "leaf") style.background = ["#65a30d", "#ca8a04", "#15803d", "#a16207"][i % 4];
                if (kind === "sakura") style.background = ["#fbcfe8", "#f9a8d4", "#fce7f3"][i % 3];
                if (kind === "star" || kind === "firefly") { style.top = `${(i * 53 + 7) % 100}%`; style.animationDuration = `${2 + (i % 5) * 0.7}s`; }
                return (
                    <i key={i} style={style}>
                        {kind === "heart" && <Heart w={20} c={i % 3 ? "#fb7185" : "#fda4af"} />}
                        {kind === "note" && <Note w={20} c={["#dc2626", "#facc15", "#22c55e"][i % 3]} />}
                    </i>
                );
            })}
        </span>
    );
}

/* ---------------- each theme: header + sidebar ---------------- */
const THEMES = {
    halloween: {
        label: "Halloween", title: "Happy Halloween",
        icon: <Pumpkin w={26} />,
        header: () => (
            <>
                <HalloweenHeader />
                <span className="hw-top" aria-hidden="true">
                    <span className="sn-ghost-head"><Ghost w={26} /></span>
                </span>
            </>
        ),
        sidebar: () => (
            <>
                <HalloweenSidebar />
                <span className="hw-side sn-ghosts" aria-hidden="true">
                    <span className="g1"><Ghost w={46} /></span>
                    <span className="g2"><Ghost w={32} /></span>
                    <span className="g3"><Ghost w={38} /></span>
                </span>
            </>
        ),
    },
    christmas: {
        label: "Christmas", title: "Merry Christmas",
        icon: <Tree w={20} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={26} kind="snow" />
                <Lights />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <Particles n={30} kind="snow" />
                <span className="sn-bigstar">★</span>
                <span className="hw-bottom sn-ground">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 80c50-20 90-18 140-6s90 6 120-6v52H0z" fill="#e0f2fe" /><path d="M0 96c60-14 120-10 170 0s70 2 90-4v28H0z" fill="#f8fafc" /></svg>
                    <span className="sn-tree-wrap"><Tree w={86} /></span>
                    <span className="sn-santa-wrap"><Santa w={58} /></span>
                    <span className="sn-gifts"><Gift w={30} /><Gift w={24} c="#16a34a" r="#fef08a" /><Gift w={20} c="#2563eb" r="#fca5a5" /></span>
                </span>
            </span>
        ),
    },
    newyear: {
        label: "New Year", title: () => `Happy New Year ${nyYear()}`,
        icon: <Glass w={14} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-bursts"><Burst w={46} /><Burst w={36} c="#f472b6" /><Burst w={40} c="#60a5fa" /></span>
                <Particles n={20} kind="confetti" />
                <span className="sn-gold" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-sky-bursts"><Burst w={110} /><Burst w={80} c="#f472b6" /><Burst w={90} c="#60a5fa" /><Burst w={70} c="#34d399" /></span>
                <Particles n={28} kind="confetti" />
                <span className="hw-bottom sn-city">
                    <svg className="sn-skyline" viewBox="0 0 260 120" preserveAspectRatio="none">
                        <path fill="#161c3a" d="M0 120V84h14V64h12v20h10V50h16v34h8V70h14v14h10V40l8-8 8 8v44h12V60h18v24h8V72h12v12h10V54h14v30h12V66h16v54z" />
                        <g fill="#fde68a" opacity=".7">{Array.from({ length: 22 }, (_, i) => <rect key={i} x={6 + ((i * 23) % 245)} y={70 + ((i * 7) % 36)} width="3" height="3" />)}</g>
                    </svg>
                    <span className="sn-year">{nyYear()}</span>
                    <span className="sn-glasses"><Glass w={28} /><Glass w={28} flip /></span>
                </span>
            </span>
        ),
    },
    valentines: {
        label: "Valentine's", title: "Happy Valentine's Day",
        icon: <Heart w={20} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={14} kind="heart" />
                <span className="sn-hearts-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-bigheart"><Heart w={64} c="#fb7185" /></span>
                <span className="sn-cupid-wrap"><Cupid w={84} /></span>
                <span className="sn-love-arrow"><LoveArrow w={64} /></span>
                <Particles n={20} kind="heart" />
                <span className="hw-bottom sn-love">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 84c50-18 100-16 150-4s80 4 110-6v46H0z" fill="#4c0519" /><path d="M0 100c60-12 120-8 170 2s70 0 90-6v24H0z" fill="#3b0414" /></svg>
                    <span className="sn-roses"><Rose w={30} /><Rose w={36} /><Rose w={28} /></span>
                    <span className="sn-balloon"><Heart w={46} c="#f43f5e" /><i /></span>
                </span>
            </span>
        ),
    },
    cny: {
        short: "Chinese NY", label: "Chinese New Year", title: () => `Gong Xi Fa Cai ${cnyYear()}`,
        icon: <Lantern w={14} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-lanterns"><Lantern w={20} /><Lantern w={16} /><Lantern w={20} /><Lantern w={16} /><Lantern w={20} /></span>
                <Particles n={16} kind="gold" />
                <span className="sn-redgold" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-biglantern"><Lantern w={58} /></span>
                <Particles n={22} kind="gold" />
                <span className="hw-bottom sn-cny">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 86c50-16 100-16 150-4s80 4 110-6v44H0z" fill="#450a0a" /><path d="M0 102c60-10 120-8 170 2s70 0 90-6v22H0z" fill="#2d0606" /></svg>
                    <span className="sn-zodiac"><b>{cnyYear()}</b><small>Year of the {zodiacOf(cnyYear())}</small></span>
                    <span className="sn-fu">福</span>
                </span>
            </span>
        ),
    },
    easter: {
        short: "Easter", label: "Holy Week & Easter", title: "Happy Easter",
        icon: <Egg w={14} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-eggs-line">
                    {["#c4b5fd", "#f9a8d4", "#86efac", "#fde68a", "#93c5fd", "#c4b5fd", "#f9a8d4"].map((c, i) => <EggFace key={i} w={15} c={c} mood={["smile", "open", "wink"][i % 3]} />)}
                </span>
                <Particles n={14} kind="petal" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-dawn" />
                <Particles n={18} kind="petal" />
                <span className="hw-bottom sn-easter">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 84c50-18 100-16 150-4s80 4 110-6v46H0z" fill="#166534" /><path d="M0 100c60-12 120-8 170 2s70 0 90-6v24H0z" fill="#14532d" /></svg>
                    <span className="sn-lilies"><Lily w={28} /><Lily w={34} /><Lily w={26} /></span>
                    <span className="sn-egg-basket"><EggFace w={28} c="#f9a8d4" mood="open" /><EggFace w={34} c="#c4b5fd" /><EggFace w={26} c="#fde68a" mood="wink" /><EggFace w={22} c="#86efac" /></span>
                </span>
            </span>
        ),
    },
    summer: {
        label: "Summer", title: "Summer Vibes",
        icon: <Sun w={18} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-head-sun"><Sun w={40} /></span>
                <span className="sn-wave-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-bigsun"><Sun w={80} /></span>
                <span className="sn-birds"><i /><i /><i /></span>
                <span className="hw-bottom sn-beach">
                    <BeachScene />
                    <span className="sn-palm-wrap"><Palm w={92} /></span>
                </span>
            </span>
        ),
    },
    independence: {
        short: "Independence", label: "Independence Day", title: "Happy Independence Day",
        icon: <Sun w={18} rays={8} c="#facc15" core="#facc15" />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-head-sun"><Sun w={34} rays={8} c="#facc15" core="#facc15" /></span>
                <Particles n={16} kind="confetti" />
                <span className="sn-flag-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-ph-splash-wrap"><FlagSplash /></span>
                <Particles n={14} kind="confetti" />
                <span className="hw-bottom sn-ph">
                    <span className="sn-mabuhay">Mabuhay! <small>June 12 · Araw ng Kalayaan</small></span>
                </span>
            </span>
        ),
    },
    rainy: {
        short: "Rainy", label: "Rainy Season", title: "Stay Dry",
        icon: <Umbrella w={18} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-head-clouds"><Cloud w={60} c="#cbd5e1" /><Cloud w={44} c="#e2e8f0" /></span>
                <span className="sn-bolt sn-bolt-head"><Bolt w={14} /></span>
                <Particles n={30} kind="rain" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-flash" />
                <span className="sn-side-clouds"><Cloud w={120} c="#475569" /><Cloud w={90} c="#334155" /></span>
                <span className="sn-bolt b1"><Bolt w={34} /></span>
                <span className="sn-bolt b2"><Bolt w={22} /></span>
                <Particles n={40} kind="rain" />
                <span className="hw-bottom sn-rain">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 100c60-8 130-10 180-4s60 4 80 0v24H0z" fill="#1e293b" /><ellipse cx="90" cy="108" rx="60" ry="6" fill="#38bdf8" opacity=".35" /></svg>
                    <span className="sn-umbrella-wrap"><Umbrella w={70} /></span>
                </span>
            </span>
        ),
    },
    cloudy: {
        short: "Cloudy", label: "Cloudy", title: "Cloudy Skies",
        icon: <span style={{ fontSize: 15 }}>⛅</span>,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-cloudy-head">
                    <Cloud w={70} c="#e2e8f0" /><Cloud w={48} c="#cbd5e1" /><Cloud w={58} c="#f1f5f9" /><Cloud w={40} c="#e2e8f0" />
                </span>
                <span className="sn-flock sn-flock-head"><span className="b1"><FlyBird w={16} c="#64748b" /></span><span className="b2"><FlyBird w={12} c="#94a3b8" /></span></span>
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-cloudy-side">
                    <Cloud w={130} c="#64748b" /><Cloud w={96} c="#475569" /><Cloud w={110} c="#94a3b8" /><Cloud w={80} c="#64748b" />
                </span>
                <span className="sn-wind"><i /><i /><i /><i /></span>
                <span className="sn-flock">
                    <span className="b1"><FlyBird w={26} c="#e2e8f0" /></span>
                    <span className="b2"><FlyBird w={18} c="#cbd5e1" /></span>
                    <span className="b3"><FlyBird w={22} c="#f1f5f9" /></span>
                </span>
                <span className="hw-bottom sn-cloudy">
                    <span className="sn-cloudy-sun"><Sun w={64} c="#fcd34d" core="#fde68a" /></span>
                    <span className="sn-cloudy-front"><Cloud w={120} c="#cbd5e1" /><Cloud w={90} c="#e2e8f0" /></span>
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 92c50-14 110-16 160-6s70 6 100-2v36H0z" fill="#334155" /><path d="M0 106c70-10 130-8 180 0s60 2 80-2v18H0z" fill="#1e293b" /></svg>
                </span>
            </span>
        ),
    },
    reggae: {
        label: "Reggae", title: "Good Vibes",
        icon: <Note w={18} c="#16a34a" />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={12} kind="note" />
                <span className="sn-rasta-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-rasta-glow" />
                <span className="sn-bigvinyl"><Vinyl w={92} /></span>
                <Particles n={16} kind="note" />
                <span className="hw-bottom sn-reggae">
                    <span className="sn-rasta-stripes"><i /><i /><i /></span>
                    <span className="sn-speakers"><Speaker w={34} /><Speaker w={42} /></span>
                    <span className="sn-palm-wrap sn-reggae-palm"><Palm w={74} /></span>
                </span>
            </span>
        ),
    },
    ocean: {
        label: "Ocean", title: "Deep Blue",
        icon: <Fish w={20} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={14} kind="bubble" />
                <span className="sn-wave-line sn-ocean-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-rays" />
                <Particles n={20} kind="bubble" />
                <span className="sn-fishes">
                    <span className="f1"><Fish w={36} /></span>
                    <span className="f2"><Fish w={26} c="#facc15" f="#fde68a" /></span>
                    <span className="f3"><Fish w={30} c="#38bdf8" f="#7dd3fc" /></span>
                </span>
                <span className="sn-jelly-wrap"><Jelly w={36} /></span>
                <span className="hw-bottom sn-seabed">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 100c50-10 110-12 160-4s70 2 100-2v26H0z" fill="#d6b97a" /></svg>
                    <span className="sn-kraken-wrap"><Kraken w={124} /></span>
                    <span className="sn-weeds"><Seaweed h={96} /><Seaweed h={70} c="#16a34a" /><Seaweed h={84} c="#166534" /></span>
                    <span className="sn-starfish">★</span>
                </span>
            </span>
        ),
    },
    space: {
        short: "Space", label: "Outer Space", title: "To the Stars",
        icon: <Rocket w={12} />,
        header: () => (
            <span className="hw-top sn-space-top" aria-hidden="true">
                <Particles n={26} kind="star" />
                <span className="sn-shoot" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-nebula" />
                <Particles n={40} kind="star" />
                <span className="sn-shoot sn-shoot-side" />
                <span className="sn-planet-wrap"><Planet w={100} /></span>
                <span className="sn-moon-wrap"><Moon w={40} /></span>
                <span className="hw-bottom sn-space">
                    <EarthHalf />
                    <span className="sn-rocket-wrap"><Rocket w={34} /></span>
                </span>
            </span>
        ),
    },
    forest: {
        label: "Forest", title: "Into the Woods",
        icon: <Pine w={14} c="#16a34a" />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={12} kind="leaf" />
                <span className="sn-forest-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-forest-moon"><Moon w={46} c="#fef9c3" /></span>
                <Particles n={22} kind="firefly" />
                <Particles n={10} kind="leaf" />
                <span className="hw-bottom sn-forest">
                    <span className="sn-pines back"><Pine w={56} c="#1a3d2b" /><Pine w={70} c="#1a3d2b" /><Pine w={50} c="#1a3d2b" /><Pine w={64} c="#1a3d2b" /></span>
                    <span className="sn-pines front"><Pine w={64} c="#0b2417" /><Pine w={48} c="#0b2417" /><Pine w={76} c="#0b2417" /></span>
                </span>
            </span>
        ),
    },
    sakura: {
        label: "Sakura", title: "Cherry Blossom",
        icon: <Blossom w={18} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={16} kind="sakura" />
                <span className="sn-sakura-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-sakura-moon" />
                <span className="sn-branch-wrap"><Branch w={230} /></span>
                <Particles n={26} kind="sakura" />
                <span className="hw-bottom sn-sakura">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 120V96l40-8 30-30 22 18 18-10 40 34 30-14 40 20 40-10v24z" fill="#3b1d32" /><path d="M70 58l10 10h-20z" fill="#fff" opacity=".7" /></svg>
                </span>
            </span>
        ),
    },
    neon: {
        short: "Neon", label: "Neon City", title: "Neon Nights",
        icon: <span style={{ fontSize: 16 }}>🌆</span>,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <span className="sn-neon-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <Particles n={24} kind="star" />
                <span className="sn-beams"><i /><i /><i /><i /></span>
                <span className="sn-disco-wrap"><DiscoBall w={64} /></span>
                <span className="sn-sparkles"><i /><i /><i /><i /><i /><i /></span>
                <span className="hw-bottom sn-neon">
                    <span className="sn-floor">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ animationDelay: `${-((i * 7) % 12) * 0.25}s` }} />)}</span>
                </span>
            </span>
        ),
    },
};
// seasons (Spring / Autumn / Winter have no date – the Philippines has no such season; Summer and Rainy go by date)
Object.assign(THEMES, {
    spring: {
        label: "Spring", title: "Hello Spring",
        icon: <Tulip w={10} />,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={12} kind="petal" />
                <span className="sn-spring-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-spring-sun"><Sun w={64} c="#fde68a" core="#fef08a" /></span>
                <span className="sn-butterflies"><span className="b1"><Butterfly /></span><span className="b2"><Butterfly w={20} a="#fde047" b="#fb923c" /></span></span>
                <Particles n={16} kind="petal" />
                <span className="hw-bottom sn-spring">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 92c50-16 100-14 150-4s80 4 110-6v38H0z" fill="#4d7c0f" /><path d="M0 104c60-10 120-8 170 2s70 0 90-6v20H0z" fill="#3f6212" /></svg>
                    <span className="sn-tulips"><Tulip w={20} /><Tulip w={24} c="#facc15" /><Tulip w={20} c="#a78bfa" /><Tulip w={24} c="#fb7185" /><Tulip w={20} c="#f97316" /></span>
                </span>
            </span>
        ),
    },
    autumn: {
        label: "Autumn", title: "Hello Autumn",
        icon: <span style={{ fontSize: 15 }}>🍁</span>,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={14} kind="autumn" />
                <span className="sn-autumn-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-autumn-sun" />
                <Particles n={22} kind="autumn" />
                <span className="hw-bottom sn-autumn">
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 96c50-12 100-12 150-4s80 4 110-4v32H0z" fill="#7c2d12" /><path d="M0 108c60-8 120-6 170 2s70 0 90-4v14H0z" fill="#431407" /></svg>
                    <span className="sn-autumn-tree-wrap"><AutumnTree w={110} /></span>
                    <span className="sn-leaf-pile">🍂</span>
                </span>
            </span>
        ),
    },
    winter: {
        label: "Winter", title: "Winter Wonderland",
        icon: <span style={{ fontSize: 15 }}>❄️</span>,
        header: () => (
            <span className="hw-top" aria-hidden="true">
                <Particles n={28} kind="snow" />
                <span className="sn-frost-line" />
            </span>
        ),
        sidebar: () => (
            <span className="hw-side" aria-hidden="true">
                <span className="sn-aurora" />
                <Particles n={36} kind="snow" />
                <span className="hw-bottom sn-winter">
                    <span className="sn-pines back"><Pine w={50} c="#1e3a5f" /><Pine w={64} c="#1e3a5f" /><Pine w={46} c="#1e3a5f" /></span>
                    <svg className="sn-hills" viewBox="0 0 260 120" preserveAspectRatio="none"><path d="M0 88c50-18 100-16 150-4s80 4 110-6v42H0z" fill="#e0f2fe" /><path d="M0 102c60-12 120-8 170 2s70 0 90-6v22H0z" fill="#f8fafc" /></svg>
                    <span className="sn-snowman-wrap"><Snowman w={52} /></span>
                </span>
            </span>
        ),
    },
});
const SEASONS = ["spring", "summer", "rainy", "cloudy", "autumn", "winter"];
// shown under "Just for fun" in the menu (no date – Auto never picks them)
const FUN = ["reggae", "ocean", "space", "forest", "sakura", "neon"];
const titleOf = (k) => (typeof THEMES[k]?.title === "function" ? THEMES[k].title() : THEMES[k]?.title);

/* header: a row of blinking Christmas lights */
const LIGHT = ["#ef4444", "#facc15", "#22c55e", "#3b82f6", "#f472b6"];
function Lights() {
    return (
        <span className="sn-lights">
            <svg width="100%" height="22" preserveAspectRatio="none" viewBox="0 0 100 22"><path d="M0 4 Q2.5 12 5 4 T10 4 T15 4 T20 4 T25 4 T30 4 T35 4 T40 4 T45 4 T50 4 T55 4 T60 4 T65 4 T70 4 T75 4 T80 4 T85 4 T90 4 T95 4 T100 4" stroke="#14532d" strokeWidth=".6" fill="none" vectorEffect="non-scaling-stroke" /></svg>
            {Array.from({ length: 20 }, (_, i) => (
                <i key={i} style={{ left: `${i * 5 + 2.5}%`, background: LIGHT[i % 5], color: LIGHT[i % 5], animationDelay: `${(i % 4) * 0.4}s` }} />
            ))}
        </span>
    );
}

/* ---------------- runtime ---------------- */
/** the header and sidebar are rendered by other components: find them and put the pictures inside */
function useHost(selector) {
    const [el, setEl] = useState(null);
    useEffect(() => {
        let cur = null;
        const find = () => {
            const n = document.querySelector(selector);
            if (n === cur) return;
            cur = n;
            if (n && getComputedStyle(n).position === "static") n.style.position = "relative";
            setEl(n);
        };
        // a light check every second instead of watching every DOM change on the page
        // (a page-wide MutationObserver ran on every row a big page like Billing rendered)
        find();
        const t = setInterval(find, 1000);
        return () => clearInterval(t);
    }, [selector]);
    return el;
}

const readChoice = () => {
    try {
        const v = localStorage.getItem(KEY);
        return v && (v === "auto" || v === "off" || THEMES[v]) ? v : "auto";
    } catch { return "auto"; }
};

/* ---------------- full-height grid pages: NO theme there at all ----------------
   Billing, Reconciliation, Audit, Efficiency, Scan, Collection, Retainers Fee, VAT Summary, Reports…
   ("the page never scrolls, only the grid does"). With the theme on, those pages hung – even with the theme standing
   still – and they were fine as soon as the theme was not there. So on those pages the theme removes itself
   completely (nothing added, nothing changed – exactly like having no <SeasonTheme /> in Layout) and comes back on
   every other page. Nothing in the pages' CSS is touched. */
let lockSels = [], sheetsSeen = -1;
function lockSelectors() {                                          // read-only: html:has(X) { overflow: hidden } rules
    if (sheetsSeen === document.styleSheets.length) return lockSels;
    sheetsSeen = document.styleSheets.length;
    const out = new Set();
    const walk = (rules) => [...rules].forEach((r) => {
        if (r.cssRules && !r.selectorText) { walk(r.cssRules); return; }
        if (!r.selectorText || !r.style || !/hidden|clip/.test(`${r.style.overflow} ${r.style.overflowY}`)) return;
        r.selectorText.split(",").map((x) => x.trim()).forEach((x) => {
            const m = /^(?:html|body)\s*:has\((.+)\)\s*$/.exec(x);
            if (m) out.add(m[1]);
        });
    });
    [...document.styleSheets].forEach((sh) => { try { walk(sh.cssRules); } catch { /* other-origin sheet */ } });
    return (lockSels = [...out]);
}
function visibleBigGrid() {
    const page = document.querySelector(".ka-page:not([data-hidden])") || document.querySelector("main.content, .content");
    if (!page) return false;
    // only pages whose CSS still has the "html:has(...) { overflow: hidden }" rule – a page whose CSS no longer has it
    // (Billing, Collection, Reconciliation, Audit… once updated) gets the theme like every other page
    return lockSelectors().some((sel) => { try { return !!page.querySelector(sel); } catch { return false; } });
}

export default function SeasonTheme() {
    const { pathname } = useLocation();
    const [grid, setGrid] = useState(false);
    useEffect(() => {
        const check = () => setGrid(visibleBigGrid());
        check();
        const t1 = setTimeout(check, 0), t2 = setTimeout(check, 250);
        const t = setInterval(check, 700);
        return () => { clearTimeout(t1); clearTimeout(t2); clearInterval(t); };
    }, [pathname]);
    return grid ? null : <SeasonThemeOn />;
}

function SeasonThemeOn() {
    const [choice, setChoice] = useState(readChoice);
    const [today, setToday] = useState(() => seasonFor());
    useEffect(() => {                                                 // date may change while the app stays open
        const t = setInterval(() => setToday(seasonFor()), 60 * 60 * 1000);
        return () => clearInterval(t);
    }, []);
    const active = choice === "auto" ? today : choice === "off" ? null : choice;

    useEffect(() => {
        try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
    }, [choice]);
    // picked in the user menu (Header → SeasonMenuItem)
    useEffect(() => {
        const on = (e) => setChoice(e.detail);
        window.addEventListener(EVT, on);
        return () => window.removeEventListener(EVT, on);
    }, []);
    const top = useHost(".topbar");
    const side = useHost(".sidebar");

    // The theme classes go on the header and the sidebar themselves – NOT on <html>.
    // Pages like Billing use "html:has(.bd) { overflow: hidden }": every hover / change inside the page makes the browser
    // re-check <html>, and with theme rules hanging off <html> it had to restyle the whole app each time → Billing hung.
    const classes = useMemo(() => (active ? ["sx-season", `sx-${active}`] : []), [active]);
    useEffect(() => {
        const els = [top, side].filter(Boolean);
        // add only the classes that are MISSING: classList.add() of a class that is already there still counts as a
        // class change for the browser – every second on the header + sidebar, and on pages with html:has(...) rules
        // each one made the browser restyle the whole app (that was the hang)
        const put = () => els.forEach((el) => classes.forEach((c) => { if (!el.classList.contains(c)) el.classList.add(c); }));
        put();
        const t = setInterval(put, 1000);        // the sidebar re-sets its className when opened / collapsed
        return () => { clearInterval(t); els.forEach((el) => classes.length && el.classList.remove(...classes)); };
    }, [top, side, classes]);
    const t = active ? THEMES[active] : null;

    return (
        <>
            {top && createPortal(
                <>
                    {t && <t.header key={active} />}
                    {/* the title in the middle of the header moved to the user menu (SeasonMenuItem) – the header has the menu search there now
                    <Switcher active={active} choice={choice} today={today} onPick={setChoice} /> */}
                </>, top)}
            {side && t && createPortal(<SidePin side={side}><t.sidebar key={active} /></SidePin>, side)}
            {/* floating cog on the right edge – hidden (the theme is in the user menu now)
            <SettingsDock choice={choice} today={today} onPick={setChoice} classes={classes} /> */}
        </>
    );
}

/* ---------- user menu item (Header): "Theme · Merry Christmas" → the theme list opens beside the menu ---------- */
export function SeasonMenuItem({ onDone }) {
    const [choice, setChoiceState] = useState(readChoice);
    const today = useMemo(() => seasonFor(), []);
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState(null);
    const btn = useRef(null);
    const pop = useRef(null);

    useLayoutEffect(() => {
        if (!open) return undefined;
        const place = () => {
            const r = btn.current?.getBoundingClientRect();
            if (!r) return;
            const w = Math.min(344, window.innerWidth - 16);
            // beside the user menu (left of it); no room → under the item
            const left = r.left - w - 10 >= 8 ? r.left - w - 10 : Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
            const top = r.left - w - 10 >= 8 ? Math.max(8, r.top - 8) : r.bottom + 6;
            setPos({ top, left, maxHeight: `calc(100vh - ${Math.round(top) + 12}px)` });
        };
        place();
        const off = (e) => !pop.current?.contains(e.target) && !btn.current?.contains(e.target) && setOpen(false);
        const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
        document.addEventListener("mousedown", off);
        document.addEventListener("keydown", esc, true);
        window.addEventListener("resize", place);
        return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc, true); window.removeEventListener("resize", place); };
    }, [open]);

    const pick = (v) => {
        try { localStorage.setItem(KEY, v); } catch { /* ignore */ }
        window.dispatchEvent(new CustomEvent(EVT, { detail: v }));
        setChoiceState(v);
        setOpen(false);
        onDone?.();
    };
    const active = choice === "auto" ? today : choice === "off" ? null : choice;

    return (
        <>
            <button ref={btn} type="button" role="menuitem" className={`user-menu-item sn-um${open ? " is-open" : ""}`}
                onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
                <span className="sn-um-ico" aria-hidden="true">{active ? TILE_ICON[active] || THEMES[active].icon : "🎨"}</span>
                <span className="sn-um-text">Theme</span>
                <span className="sn-um-val">{active ? titleOf(active) : "Off"}{choice === "auto" && active ? " · Auto" : ""}</span>
                <svg className="sn-um-caret" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            {open && pos && createPortal(
                <div ref={pop} className="sn-menu sn-menu-um" role="menu" style={pos}>
                    <ThemeOptions choice={choice} today={today} onPick={pick} />
                    <p className="sn-menu-note">Only changes this browser.</p>
                </div>, document.body)}
        </>
    );
}

/* the title in the middle of the header = the theme switch */
function Switcher({ active, choice, today, onPick }) {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState(null);
    const btn = useRef(null);
    const pop = useRef(null);

    useLayoutEffect(() => {
        if (!open) return;
        const place = () => {
            const r = btn.current?.getBoundingClientRect();
            if (r) setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(window.innerWidth - 324, r.left + r.width / 2 - 158)) });
        };
        place();
        const off = (e) => !pop.current?.contains(e.target) && !btn.current?.contains(e.target) && setOpen(false);
        const esc = (e) => e.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", off);
        document.addEventListener("keydown", esc);
        window.addEventListener("resize", place);
        return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); window.removeEventListener("resize", place); };
    }, [open]);

    const pick = (v) => { onPick(v); setOpen(false); };
    const t = active ? THEMES[active] : null;

    return (
        <>
            <button ref={btn} type="button" className={`sn-switch${t ? "" : " is-plain"}`} onClick={() => setOpen(!open)}
                aria-haspopup="menu" aria-expanded={open} title="Change the holiday theme">
                {t ? (
                    <>
                        <span className="sn-ico">{t.icon}</span>
                        <b className={`sn-title is-${active}`}>{titleOf(active)}</b>
                        <span className="sn-ico">{t.icon}</span>
                    </>
                ) : (
                    <><span className="sn-ico sn-palette">🎨</span><b className="sn-title-plain">Theme</b></>
                )}
                <svg className="sn-caret" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" /></svg>
            </button>
            {open && pos && createPortal(
                <div ref={pop} className="sn-menu" role="menu" style={pos}>
                    <ThemeOptions choice={choice} today={today} onPick={pick} />
                    <p className="sn-menu-note">Only changes this browser.</p>
                </div>, document.body)}
        </>
    );
}
// the menu lists the themes in calendar order
const ORDER = ["newyear", "cny", "valentines", "easter", "independence", "halloween", "christmas"];
/** Auto + every theme + Off (used by the header menu and the settings panel) */
// big picker icons – one picture that says what the theme is
const PhFlag = () => (
    <svg width="34" height="24" viewBox="0 0 36 24" aria-hidden="true">
        <rect width="36" height="12" fill="#1d4ed8" /><rect y="12" width="36" height="12" fill="#dc2626" />
        <path d="M0 0l18 12L0 24z" fill="#fff" />
        <circle cx="6.5" cy="12" r="2.6" fill="#facc15" />
        <g stroke="#facc15" strokeWidth=".9">{[0, 45, 90, 135].map((a) => <path key={a} d="M2.5 12h8" transform={`rotate(${a} 6.5 12)`} />)}</g>
        <circle cx="2.2" cy="3" r=".9" fill="#facc15" /><circle cx="2.2" cy="21" r=".9" fill="#facc15" /><circle cx="15" cy="12" r=".9" fill="#facc15" />
    </svg>
);
const TILE_ICON = {
    newyear: "🎆", cny: "🏮", valentines: "💝", easter: "🐣", summer: "🏖️", independence: <PhFlag />, rainy: "🌧️", cloudy: "⛅",
    halloween: "🎃", christmas: "🎄", spring: "🌷", autumn: "🍁", winter: "⛄", reggae: "🎶", ocean: "🐠", space: "🚀", forest: "🌲", sakura: "🌸", neon: "🌃",
};

function ThemeOptions({ choice, today, onPick }) {
    // compact: Auto + Off on one row, then every theme as a small preview card (its colours + one big icon)
    const tile = (k) => (
        <button key={k} type="button" role="menuitemradio" aria-checked={choice === k} title={`${THEMES[k].label} · ${RANGES[k] || "Any time"}`}
            className={`sn-tile is-${k}${choice === k ? " is-on" : ""}${today === k ? " is-today" : ""}`} onClick={() => onPick(k)}>
            <span className={`sn-swatch sw-${k}`}>
                <span className="sn-tile-ico">{TILE_ICON[k] || THEMES[k].icon}</span>
                {choice === k && <span className="sn-tile-check" aria-hidden="true">✓</span>}
                {today === k && <span className="sn-tile-today">Today</span>}
            </span>
            <span className="sn-tile-name">{THEMES[k].short || THEMES[k].label}</span>
        </button>
    );
    return (
        <div className="sn-opts">
            <div className="sn-opts-top">
                <button type="button" role="menuitemradio" aria-checked={choice === "auto"} className={`sn-chip${choice === "auto" ? " is-on" : ""}`} onClick={() => onPick("auto")}>
                    <span className="sn-chip-ico">📅</span><span><b>Auto</b><small>{today ? `Today: ${THEMES[today].label}` : "No holiday today"}</small></span>
                </button>
                <button type="button" role="menuitemradio" aria-checked={choice === "off"} className={`sn-chip sn-chip-off${choice === "off" ? " is-on" : ""}`} onClick={() => onPick("off")}>
                    <span className="sn-chip-ico">🚫</span><span><b>Off</b><small>Normal look</small></span>
                </button>
            </div>
            <div className="sn-menu-head">Holidays</div>
            <div className="sn-tiles">{ORDER.map(tile)}</div>
            <div className="sn-menu-head">Seasons</div>
            <div className="sn-tiles">{SEASONS.map(tile)}</div>
            <div className="sn-menu-head">Just for fun</div>
            <div className="sn-tiles">{FUN.map(tile)}</div>
        </div>
    );
}

/* ---------- floating settings button (right edge): open the theme panel any time ---------- */
function SettingsDock({ choice, today, onPick, classes = [] }) {
    const [open, setOpen] = useState(false);
    const box = useRef(null);
    useEffect(() => {
        if (!open) return;
        const off = (e) => !box.current?.contains(e.target) && setOpen(false);
        const esc = (e) => e.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", off);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
    }, [open]);
    return createPortal(
        <div ref={box} className={`sn-dock${open ? " is-open" : ""} ${classes.join(" ")}`}>
            <button type="button" className="sn-dock-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Theme settings" title="Theme settings">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                </svg>
            </button>
            {open && (
                <div className="sn-panel" role="dialog" aria-label="Theme settings">
                    <header>
                        <b>Theme settings</b>
                        <button type="button" onClick={() => setOpen(false)} aria-label="Close">✕</button>
                    </header>
                    <div role="menu" className="sn-panel-list">
                        <ThemeOptions choice={choice} today={today} onPick={onPick} />
                    </div>
                    <p className="sn-menu-note">Only changes this browser. Auto follows the calendar.</p>
                </div>
            )}
        </div>,
        document.body
    );
}

const fmtDay = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const RANGES = (() => {
    const y = new Date().getFullYear(), cy = cnyYear(), c = cnyDate(cy), e = easterDate(y >= 0 && dayOnly(new Date()) > addDays(easterDate(y), 1) ? y + 1 : y);
    return {
        halloween: "Oct 19 – Nov 16", christmas: "Dec 1 – 27", newyear: "Dec 28 – Jan 5", valentines: "Feb 10 – 14",
        cny: c ? `${fmtDay(addDays(c, -3))} – ${fmtDay(addDays(c, 7))}, ${cy}` : "Lunar New Year",
        easter: `${fmtDay(addDays(e, -7))} – ${fmtDay(addDays(e, 1))}, ${e.getFullYear()}`,
        summer: "Mar 20 – May 31", independence: "Jun 9 – 13", rainy: "Jul 1 – Aug 31",
        spring: "Flowers & butterflies", cloudy: "Grey skies & drifting clouds", autumn: "Falling leaves", winter: "Snow & a snowman",
        reggae: "Red, gold & green", ocean: "Fish, bubbles & seaweed", space: "Planets, stars & a rocket",
        forest: "Pines, fireflies & leaves", sakura: "Cherry blossoms", neon: "Synthwave city",
    };
})();

/* Sidebar pictures pinned to what you SEE of the sidebar: the sidebar scrolls (long menus), and pictures placed
   "at the bottom" used to scroll up with the menu. A sticky 0-height pin at the end of the sidebar stays at the
   bottom of the visible sidebar; the pictures hang from it, as tall and wide as the visible sidebar. */
function SidePin({ side, children }) {
    const pin = useRef(null);
    useLayoutEffect(() => {
        const fit = () => {
            const p = pin.current;
            if (!p || !side) return;
            const sr = side.getBoundingClientRect(), pr = p.getBoundingClientRect();
            const cs = getComputedStyle(side);
            const bl = parseFloat(cs.borderLeftWidth) || 0, bb = parseFloat(cs.borderBottomWidth) || 0;
            const next = {
                "--sx-h": `${side.clientHeight}px`,
                "--sx-w": `${side.clientWidth}px`,
                "--sx-l": `${Math.round(pr.left - sr.left - bl)}px`,
                "--sx-b": `${Math.round(sr.bottom - bb - pr.bottom)}px`,      // gap under the pin (sidebar padding)
            };
            // write only what changed – a style change every few seconds made pages with html:has(...) rules re-check everything
            Object.entries(next).forEach(([k, v]) => { if (p.style.getPropertyValue(k) !== v) p.style.setProperty(k, v); });
        };
        fit();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
        ro?.observe(side);
        window.addEventListener("resize", fit);
        const t = setInterval(fit, 1500);
        return () => { ro?.disconnect(); window.removeEventListener("resize", fit); clearInterval(t); };
    }, [side]);
    return <span ref={pin} className="sx-pin" aria-hidden="true">{children}</span>;
}