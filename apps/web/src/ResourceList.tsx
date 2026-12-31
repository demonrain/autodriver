import { useCallback, useState } from "react";
import { Bookmark, Copy, History, Search } from "lucide-react";
import type { FavoriteItemDto, HistoryItemDto, SafeUserDto } from "../../../packages/shared/src";
import { api } from "./api";
import { PagedList } from "./PagedList";
import { formatBytes, formatScore } from "./format";
import { ReviewDialog } from "./ReviewDialog";

type ResourceListProps =
  | { kind: "history" | "favorites"; owner?: never; viewer?: never }
  | { kind: "favorites"; owner: SafeUserDto; viewer: SafeUserDto };

export function ResourceList({ kind, owner, viewer }: ResourceListProps) {
  const [magnet, setMagnet] = useState<string | null>(null);
  const load = useCallback((page: number, pageSize: number, search: string) => {
    if (owner) return api.adminUserFavorites(owner.id, page, pageSize, search);
    return kind === "history" ? api.history(page, pageSize, search) : api.favorites(page, pageSize, search);
  }, [kind, owner?.id]);
  const title = kind === "history" ? "查询历史" : "收藏";
  return <><PagedList<HistoryItemDto | FavoriteItemDto> title={title}
    icon={kind === "history" ? <History size={18} /> : <Bookmark size={18} />}
    empty={kind === "history" ? "还没有查询记录" : "还没有收藏"}
    searchPlaceholder="搜索资源名称或 Hash" load={load} itemKey={(item) => item.id}
    renderItem={(item) => <ResourceRow item={item}
      onReview={owner ? () => setMagnet(item.magnetLink) : undefined} />} />
    {magnet && viewer ? <ReviewDialog magnet={magnet} user={viewer}
      onClose={() => setMagnet(null)} /> : null}
  </>;
}

function ResourceRow({ item, onReview }: {
  item: HistoryItemDto | FavoriteItemDto;
  onReview?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const time = "queriedAt" in item ? item.queriedAt : item.favoritedAt;
  return <article className="resource-row">
    <div className="query-row-title">
      <strong>{item.data.name || item.data.infoHash}</strong>
      <span className={`status-dot ${item.data.status}`}>{item.data.status === "ok" ? "已识别" : item.data.status === "unknown" ? "未识别" : "查询异常"}</span>
    </div>
    <div className="resource-meta">
      <time dateTime={new Date(time).toISOString()}>{"queriedAt" in item ? "最近查询：" : ""}{new Date(time).toLocaleString("zh-CN", { hour12: false })}</time>
      <span>{formatBytes(item.data.size)} · {formatScore(item.data.score)} 分</span>
      {"queryCount" in item ? <span>查询 {item.queryCount} 次</span> : null}
    </div>
    {onReview ? <>
      <code className="query-hash">{item.data.infoHash}</code>
      <div className="query-row-actions">
        <button className="secondary-button small" type="button" onClick={onReview}>
          <Search size={15} />一键验牌
        </button>
      </div>
    </> : <div className="leaderboard-link-row">
      <code className="leaderboard-link" title={item.magnetLink}>{item.magnetLink}</code>
      <button className="link-button copy-link-button" type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(item.magnetLink); setCopied(true); setError(""); }
        catch { setError("复制失败，请手动选择链接"); }
      }}><Copy size={14} />{copied ? "已复制" : "复制链接"}</button>
    </div>}
    {error ? <p role="alert" className="inline-status">{error}</p> : null}
  </article>;
}
