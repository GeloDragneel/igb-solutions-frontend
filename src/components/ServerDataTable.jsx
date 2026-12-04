import { useEffect, useState } from "react";
import Icon from "./Icons";
import RowMenu from "./RowMenu";

/*
  Same look as DataTable, but the paging / search / sort are done by the backend.
    rows       = only the rows of this page
    total      = all matching rows (from the backend)
    page, pageSize, onPage(n), onPageSize(n)
    sort = { key, dir }, onSort(key)
    onExport() = parent downloads every matching row
    selectable / onSelectionChange(keys) / resetSelection – ticks (kept when you change page)
*/
export default function ServerDataTable({
    columns,
    rows,
    rowKey,
    total = 0,
    page = 1,
    pageSize = 10,
    onPage,
    onPageSize,
    sort = { key: null, dir: "asc" },
    onSort,
    onExport,
    exporting = false,
    loading = false,
    emptyText = "No records found.",
    rowActions,
    onRowClick,
    bodyHeight,
    selectable = false,
    onSelectionChange,
    resetSelection,
}) {
    const [selected, setSelected] = useState([]);
    useEffect(() => { onSelectionChange?.(selected); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { setSelected([]); }, [resetSelection]);
    const keyOf = (r) => (typeof rowKey === "function" ? rowKey(r) : r[rowKey]);
    const valueOf = (col, r) => (col.value ? col.value(r) : r[col.key]);

    const pages = Math.max(1, Math.ceil(total / pageSize));
    const current = Math.min(page, pages);
    const start = (current - 1) * pageSize;

    const pageList = [];
    for (let n = 1; n <= pages; n++) {
        if (n === 1 || n === pages || Math.abs(n - current) <= 1) pageList.push(n);
        else if (pageList[pageList.length - 1] !== "…") pageList.push("…");
    }

    const colCount = columns.length + (rowActions ? 1 : 0) + (selectable ? 1 : 0);
    const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(keyOf(r)));
    const togglePage = () => {
        const keys = rows.map(keyOf);
        setSelected((sel) => (allOnPage ? sel.filter((k) => !keys.includes(k)) : [...new Set([...sel, ...keys])]));
    };
    const toggleOne = (k) => setSelected((sel) => (sel.includes(k) ? sel.filter((x) => x !== k) : [...sel, k]));

    return (
        <section className="card table-card" aria-busy={loading}>
            <div className={`table-scroll ${bodyHeight ? "scroll-body" : ""}`} style={bodyHeight ? { maxHeight: bodyHeight } : undefined}>
                <table className="table" style={loading ? { opacity: 0.6 } : undefined}>
                    <thead>
                        <tr>
                            {selectable && (
                                <th className="col-check">
                                    <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select all on this page" />
                                </th>
                            )}
                            {columns.map((c) => (
                                <th key={c.key} className={c.align ? `ta-${c.align}` : ""}
                                    aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                                    {c.sortable === false || !onSort ? c.label : (
                                        <button className="th-sort" onClick={() => onSort(c.key)}>
                                            {c.label}
                                            <span className={`sort-arrow ${sort.key === c.key ? "on" : ""}`} aria-hidden="true">
                                                {sort.key === c.key && sort.dir === "desc" ? "▼" : "▲"}
                                            </span>
                                        </button>
                                    )}
                                </th>
                            ))}
                            {rowActions && <th className="ta-center">Action</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length === 0 && (
                            <tr><td colSpan={colCount} className="empty"><div>{loading ? "Loading…" : emptyText}</div></td></tr>
                        )}
                        {rows.map((r) => (
                            <tr
                                key={keyOf(r)}
                                className={`${selected.includes(keyOf(r)) ? "selected" : ""} ${onRowClick ? "clickable" : ""}`}
                                onClick={onRowClick ? (e) => { if (e.target.closest("input, button, a, label")) return; onRowClick(r); } : undefined}
                            >
                                {selectable && (
                                    <td className="col-check">
                                        <input type="checkbox" checked={selected.includes(keyOf(r))} onChange={() => toggleOne(keyOf(r))} aria-label={`Select ${keyOf(r)}`} />
                                    </td>
                                )}
                                {columns.map((c) => (
                                    <td key={c.key} className={c.align ? `ta-${c.align}` : ""}>{c.render ? c.render(r) : valueOf(c, r)}</td>
                                ))}
                                {rowActions && (
                                    <td className="ta-center"><RowMenu extra={rowActions(r)} /></td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="table-foot">
                <div className="foot-left">
                    <label className="inline-label">
                        Results:
                        <select className="input input-sm" value={pageSize} onChange={(e) => onPageSize?.(Number(e.target.value))}>
                            {[10, 15, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                    </label>
                    {onExport && (
                        <button className="btn btn-sm" onClick={onExport} disabled={!total || exporting}>
                            <Icon name="download" size={15} /> {exporting ? "Exporting…" : "Export CSV"}
                        </button>
                    )}
                </div>
                <span>Showing {total === 0 ? 0 : start + 1} to {Math.min(start + rows.length, total)} of {total} entries</span>
                <nav className="pager" aria-label="Pagination">
                    <button onClick={() => onPage?.(current - 1)} disabled={current === 1 || loading}>Previous</button>
                    {pageList.map((n, i) => n === "…" ? (
                        <span key={`e${i}`} className="pager-gap">…</span>
                    ) : (
                        <button key={n} className={n === current ? "on" : ""} onClick={() => onPage?.(n)} disabled={loading} aria-current={n === current ? "page" : undefined}>{n}</button>
                    ))}
                    <button onClick={() => onPage?.(current + 1)} disabled={current === pages || loading}>Next</button>
                </nav>
            </div>
        </section>
    );
}