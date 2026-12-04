import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../context/AuthContext";
import { downloadCSV } from "../utils/format";

/*
  Backend paging for a list page (used with <ServerDataTable />).
    path       "/sales"            the list API
    params     { from, to, trans_type, status … }   extra query values (a change → page 1)
    query      the search text (sent 300 ms after typing stops)
    stateKey   page size / sort kept per browser tab
    match      (row, text) => bool  only for an old backend that still sends every row
  The API answers { data, total, page } when ?page= is sent (or a plain array = old backend).

  Cache: every page / search / sort already loaded is kept (memory + this browser tab, survives F5)
         and shown again WITHOUT asking the server. Refresh → clears this list's cache and loads again.
*/
const STORE = "srv-table-cache";
const cache = new Map((() => { try { return JSON.parse(sessionStorage.getItem(STORE) || "[]"); } catch { return []; } })());
const persist = () => {
    try { sessionStorage.setItem(STORE, JSON.stringify([...cache])); }
    catch { /* tab storage full → keep only the newest 50 pages */
        try { sessionStorage.setItem(STORE, JSON.stringify([...cache].slice(-50))); } catch { /* ignore */ }
    }
};
const putCache = (k, v) => { cache.delete(k); cache.set(k, v); persist(); };
// clear the cached pages of one list (path + account), or of a path for every account
export const clearTableCache = (prefix) => {
    [...cache.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => cache.delete(k));
    persist();
};

export default function useServerTable({ path, params = {}, query = "", stateKey, match, scope = "" }) {
    const read = () => { try { return JSON.parse(sessionStorage.getItem(`${stateKey}.paging`) || "null") || {}; } catch { return {}; } };

    const [q, setQ] = useState(() => query.trim());
    useEffect(() => { const t = setTimeout(() => setQ(query.trim()), 300); return () => clearTimeout(t); }, [query]);

    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(() => read().pageSize || 10);
    const [sort, setSort] = useState(() => read().sort || { key: null, dir: "asc" });
    useEffect(() => {
        try { sessionStorage.setItem(`${stateKey}.paging`, JSON.stringify({ pageSize, sort })); } catch { /* ignore */ }
    }, [stateKey, pageSize, sort]);
    const onSort = useCallback((key) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" })), []);

    const p = JSON.stringify(params);
    // new search / filter / account / size / sort → page 1
    useEffect(() => { setPage(1); }, [q, p, scope, pageSize, sort.key, sort.dir]);

    const listKey = `${path}|${scope}|`;
    const key = `${listKey}${p}|${page}|${pageSize}|${q}|${sort.key}|${sort.dir}`;
    const [result, setResult] = useState(() => cache.get(key) || { data: [], total: 0 });
    const [loading, setLoading] = useState(() => !cache.has(key));
    const [loadedOnce, setLoadedOnce] = useState(() => cache.has(key));
    const [error, setError] = useState("");
    const reqId = useRef(0);

    const load = useCallback(async (force = false) => {
        const id = ++reqId.current;
        // already loaded → from the cache, no server call
        if (!force && cache.has(key)) {
            setResult(cache.get(key));
            setLoading(false);
            setLoadedOnce(true);
            setError("");
            return;
        }
        setLoading(true);
        setError("");
        try {
            const qs = new URLSearchParams();
            Object.entries(params).forEach(([k, v]) => v !== "" && v != null && qs.set(k, v));
            qs.set("page", String(page));
            qs.set("per_page", String(pageSize));
            if (q) qs.set("q", q);
            if (sort.key) { qs.set("sort", sort.key); qs.set("dir", sort.dir); }
            const res = await apiFetch(`${path}?${qs}`);
            if (id !== reqId.current) return;           // an older request finished late
            let data;
            if (Array.isArray(res)) {
                // old backend: every row came back → page it here
                const t = q.toLowerCase();
                const list = match && t ? res.filter((r) => match(r, t)) : res;
                data = { data: list.slice((page - 1) * pageSize, page * pageSize), total: list.length };
            } else {
                data = { data: res?.data || [], total: Number(res?.total) || 0 };
                if (res?.page && res.page !== page) setPage(res.page);   // past the last page
            }
            putCache(key, data);
            setResult(data);
        } catch (e) {
            if (id !== reqId.current) return;
            setError(e.message || "Couldn't load the list.");
        } finally {
            if (id === reqId.current) { setLoading(false); setLoadedOnce(true); }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    useEffect(() => { load(); }, [load]);

    // Refresh button: drop every cached page of this list, load this page again
    const refresh = useCallback(() => {
        clearTableCache(listKey);
        return load(true);
    }, [listKey, load]);

    // Export CSV: every matching row (not only this page)
    const [exporting, setExporting] = useState(false);
    const exportAll = useCallback(async (columns, fileName) => {
        setExporting(true);
        try {
            const qs = new URLSearchParams();
            Object.entries(params).forEach(([k, v]) => v !== "" && v != null && qs.set(k, v));
            if (q) qs.set("q", q);
            if (sort.key) { qs.set("sort", sort.key); qs.set("dir", sort.dir); }
            qs.set("page", "1");
            qs.set("per_page", String(Math.max(result.total, 1)));
            const res = await apiFetch(`${path}?${qs}`);
            const t = q.toLowerCase();
            const list = Array.isArray(res) ? (match && t ? res.filter((r) => match(r, t)) : res) : res?.data || [];
            const cols = columns.filter((c) => c.csv !== false && c.label);
            downloadCSV(`${fileName}.csv`, cols.map((c) => c.label), list.map((r) => cols.map((c) => (c.value ? c.value(r) : r[c.key]))));
        } catch (e) {
            setError(e.message || "Couldn't export.");
        } finally {
            setExporting(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path, p, q, sort.key, sort.dir, result.total]);

    return {
        rows: result.data, total: result.total, q,
        page, setPage, pageSize, setPageSize, sort, onSort,
        loading, loadedOnce, error, load, refresh, exportAll, exporting,
    };
}