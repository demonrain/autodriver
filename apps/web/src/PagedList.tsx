import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import type { PageDto } from "../../../packages/shared/src";
import { errorMessage } from "./resolve";

export function Pagination({ data, busy, error, pageSize, onPage, onPageSize }: {
  data: Omit<PageDto<unknown>, "items"> | null;
  busy: boolean;
  error: string;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  return <div className="pagination">
    <label>每页 <select aria-label="每页记录数" value={pageSize} disabled={busy}
      onChange={(event) => onPageSize(Number(event.target.value))}>
      {[10, 20, 50].map((size) => <option key={size} value={size}>{size} 条</option>)}
    </select></label>
    <span aria-live="polite">共 {data?.total ?? 0} 条 · 第 {data?.page ?? 1} / {data?.totalPages ?? 1} 页</span>
    <div className="pagination-buttons">
      <button className="icon-button" aria-label="上一页" disabled={busy || !!error || !data || data.page <= 1}
        onClick={() => onPage(data!.page - 1)}><ChevronLeft size={18} /></button>
      <button className="icon-button" aria-label="下一页" disabled={busy || !!error || !data || data.page >= data.totalPages}
        onClick={() => onPage(data!.page + 1)}><ChevronRight size={18} /></button>
    </div>
  </div>;
}

export function SearchForm({ label, placeholder, onSearch }: {
  label: string;
  placeholder: string;
  onSearch: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return <form className="list-search" role="search" aria-label={label} onSubmit={(event) => {
    event.preventDefault();
    onSearch(value.trim());
  }}>
    <input type="search" aria-label={label} placeholder={placeholder} value={value} maxLength={200}
      onChange={(event) => {
        setValue(event.target.value);
        if (!event.target.value) onSearch("");
      }} />
    <button className="secondary-button small" type="submit"><Search size={15} />搜索</button>
  </form>;
}

export function PagedList<T>({ title, icon, empty, searchPlaceholder, load, renderItem, itemKey }: {
  title: string;
  icon?: ReactNode;
  empty: string;
  searchPlaceholder: string;
  load: (page: number, pageSize: number, search: string) => Promise<PageDto<T>>;
  renderItem: (item: T) => ReactNode;
  itemKey: (item: T) => string;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<PageDto<T> | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError("");
    load(page, pageSize, search).then((response) => {
      if (!cancelled) {
        setData(response);
        setPage(response.page);
      }
    }).catch((error) => {
      if (!cancelled) setError(errorMessage(error));
    }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [load, page, pageSize, search, refresh]);
  return <section className="list-panel paged-list" aria-label={title}>
    <div className="panel-heading">
      <h2>{icon}{title}</h2>
      <button className="icon-button" aria-label={`刷新${title}`} disabled={busy}
        onClick={() => setRefresh((value) => value + 1)}><RefreshCw size={16} /></button>
    </div>
    <SearchForm label={`搜索${title}`} placeholder={searchPlaceholder} onSearch={(term) => {
      setSearch(term); setPage(1); setRefresh((value) => value + 1);
    }} />
    {error ? <p className="error-banner" role="alert">{error}<button className="link-button"
      onClick={() => setRefresh((value) => value + 1)}>重试</button></p> : null}
    {busy ? <p className="inline-status" role="status">正在加载…</p> : null}
    {!busy && !error && data?.items.length === 0 ? <p className="empty-text">{search ? "没有找到匹配结果" : empty}</p> : null}
    <div className="row-list" aria-busy={busy}>
      {!busy && !error && data?.items.map((item) => <div key={itemKey(item)}>{renderItem(item)}</div>)}
    </div>
    <Pagination data={data} busy={busy} error={error} pageSize={pageSize} onPage={setPage}
      onPageSize={(size) => { setPageSize(size); setPage(1); }} />
  </section>;
}
