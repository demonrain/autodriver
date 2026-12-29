import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  RefreshCw,
  Search,
  UserRound
} from "lucide-react";
import type {
  AdminQueriesDto,
  SafeUserDto
} from "../../../packages/shared/src";
import { api } from "./api";
import { errorMessage } from "./resolve";
import { ReviewDialog } from "./ReviewDialog";

export function RecentQueries({ user }: { user: SafeUserDto }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<AdminQueriesDto | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [magnet, setMagnet] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError("");
    api
      .adminQueries(page, pageSize)
      .then((response) => {
        if (!cancelled) {
          setData(response);
          setPage(response.page);
        }
      })
      .catch((error) => {
        if (!cancelled) setError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, pageSize, refresh]);
  return (
    <section className="list-panel recent-queries">
      <div className="panel-heading">
        <h2>
          <Clock3 size={18} />
          最近查询
        </h2>
        <button
          className="icon-button"
          aria-label="刷新最近查询"
          disabled={busy}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <p className="panel-description">查看用户查询，直接打开弹窗验牌。</p>
      {error ? (
        <p className="error-banner" role="alert">
          {error}
          <button
            className="link-button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            重试
          </button>
        </p>
      ) : null}
      {busy ? (
        <p className="inline-status" role="status">
          正在加载查询记录…
        </p>
      ) : null}
      {!busy && !error && data?.items.length === 0 ? (
        <p className="empty-text">暂无查询</p>
      ) : null}
      <div className="row-list" aria-busy={busy}>
        {!error &&
          data?.items.map((item) => (
            <article className="query-row" key={item.id}>
              <div className="query-row-title">
                <strong>{item.name || item.infoHash}</strong>
                <span className={`status-dot ${item.status}`}>
                  {item.status === "ok"
                    ? "已识别"
                    : item.status === "unknown"
                      ? "未识别"
                      : "查询异常"}
                </span>
              </div>
              <div className="query-row-meta">
                <span>
                  <UserRound size={13} />
                  用户名：{item.username || "游客"}
                </span>
                <time dateTime={new Date(item.queriedAt).toISOString()}>
                  <Clock3 size={13} />
                  {formatQueryDate(item.queriedAt)}
                </time>
                <span>
                  {item.source === "cache"
                    ? "缓存"
                    : item.source === "upstream"
                      ? "上游"
                      : "异常"}
                </span>
              </div>
              <code className="query-hash">{item.infoHash}</code>
              <div className="query-row-actions">
                <button
                  className="secondary-button small"
                  onClick={() => setMagnet(item.magnetLink)}
                >
                  <Search size={15} />
                  一键验牌
                </button>
                <button
                  className="link-button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(item.magnetLink);
                      setCopiedId(item.id);
                    } catch {
                      setError("复制失败，请稍后重试");
                    }
                  }}
                >
                  {copiedId === item.id ? "已复制" : "复制链接"}
                </button>
              </div>
            </article>
          ))}
      </div>
      <div className="pagination">
        <label>
          每页{" "}
          <select
            aria-label="每页记录数"
            value={pageSize}
            disabled={busy}
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(1);
            }}
          >
            {[10, 20, 50].map((size) => (
              <option key={size} value={size}>
                {size} 条
              </option>
            ))}
          </select>
        </label>
        <span aria-live="polite">
          共 {data?.total ?? 0} 条 · 第 {data?.page ?? 1} /{" "}
          {data?.totalPages ?? 1} 页
        </span>
        <div className="pagination-buttons">
          <button
            className="icon-button"
            aria-label="上一页"
            disabled={busy || error !== "" || !data || data.page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="icon-button"
            aria-label="下一页"
            disabled={
              busy || error !== "" || !data || data.page >= data.totalPages
            }
            onClick={() => setPage((value) => value + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      {magnet ? (
        <ReviewDialog
          magnet={magnet}
          user={user}
          onClose={() => setMagnet(null)}
        />
      ) : null}
    </section>
  );
}

function formatQueryDate(value: number) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}
