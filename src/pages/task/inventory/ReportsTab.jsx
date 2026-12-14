// Inventory → "Reports" on the tabs row, right side (same look as the tabs), on every Inventory page.
//   <ReportsTab within='[data-tour="rcv-top"]' />   (within = the wrapper around the page's SearchCard)
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

export default function ReportsTab({ within, to = "/other/inventory" }) {
    const [spot, setSpot] = useState(null);   // { card, className, top }

    useLayoutEffect(() => {
        let frame = 0;
        const place = () => {
            const card = document.querySelector(`${within} .search-card`) || document.querySelector(within)?.firstElementChild;
            const tab = card?.querySelector("a");
            if (!card || !tab) { frame = requestAnimationFrame(place); return; }
            if (getComputedStyle(card).position === "static") card.style.position = "relative";
            // same class as a tab that is not the current one; same height as the tabs
            const className = String(tab.className || "").split(/\s+/).filter((c) => c && !/^(active|on|is-active|current)$/.test(c)).join(" ");
            const top = Math.round(tab.getBoundingClientRect().top - card.getBoundingClientRect().top);
            setSpot({ card, className, top });
        };
        place();
        return () => cancelAnimationFrame(frame);
    }, [within]);

    if (!spot) return null;
    return createPortal(
        <Link to={to} className={spot.className} style={{ position: "absolute", top: spot.top, right: 24, zIndex: 1 }}>
            Reports
        </Link>,
        spot.card,
    );
}