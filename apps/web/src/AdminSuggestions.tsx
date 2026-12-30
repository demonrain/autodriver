import { useEffect, useState } from "react";
import { MessageSquarePlus, RefreshCw, Trash2 } from "lucide-react";
import type { SuggestionDto } from "../../../packages/shared/src";
import { api } from "./api";
import { Dialog } from "./Dialog";
import { errorMessage } from "./resolve";

export function AdminSuggestions() {
  const [items, setItems] = useState<SuggestionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<SuggestionDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api.adminSuggestions()
      .then((response) => { if (!cancelled) setItems(response.items); })
      .catch((error) => { if (!cancelled) setError(errorMessage(error)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refresh]);

  async function remove() {
    if (!pending || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api.deleteSuggestion(pending.id);
      setItems((current) => current.filter((item) => item.id !== pending.id));
      setPending(null);
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  return <section className="list-panel" aria-label="用户建议">
    <div className="panel-heading">
      <h2><MessageSquarePlus size={18} />用户建议</h2>
      <button className="icon-button" aria-label="刷新用户建议" disabled={loading || deleting}
        onClick={() => setRefresh((value) => value + 1)}><RefreshCw size={16} /></button>
    </div>
    {error ? <p className="error-banner" role="alert">{error}</p> : null}
    {loading ? <p className="inline-status" role="status">正在加载建议…</p> : null}
    {!loading && !error && items.length === 0 ? <p className="empty-text">暂无建议</p> : null}
    <div className="row-list" aria-busy={loading}>
      {!loading && !error && items.map((item) => <article className="suggestion-row" key={item.id}>
        <p>{item.content}</p>
        <div className="resource-meta">
          <span>用户名：{item.username || item.email || "游客"}</span>
          <time dateTime={new Date(item.createdAt).toISOString()}>
            {new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false })}
          </time>
        </div>
        <button className="link-button danger-button" aria-label="删除这条建议" onClick={() => {
          setDeleteError("");
          setPending(item);
        }}><Trash2 size={14} />删除</button>
      </article>)}
    </div>
    {pending ? <Dialog title="删除建议" description="删除后无法恢复，请确认要删除这条建议。"
      onClose={() => { if (!deleting) setPending(null); }} className="confirm-dialog">
      <p className="suggestion-content">{pending.content}</p>
      {deleteError ? <p className="error-banner" role="alert">{deleteError}</p> : null}
      <div className="actions-row">
        <button className="secondary-button" disabled={deleting} onClick={() => setPending(null)}>取消</button>
        <button className="secondary-button danger-button" disabled={deleting} onClick={remove}>
          {deleting ? "正在删除…" : "确认删除"}
        </button>
      </div>
    </Dialog> : null}
  </section>;
}
