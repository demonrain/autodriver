import { useState } from "react";
import { Bookmark, UserRound } from "lucide-react";
import type { SafeUserDto } from "../../../packages/shared/src";
import { api } from "./api";
import { PagedList } from "./PagedList";
import { Dialog } from "./Dialog";
import { ResourceList } from "./ResourceList";

export function AdminUsers({ user }: { user: SafeUserDto }) {
  const [owner, setOwner] = useState<SafeUserDto | null>(null);
  return <>
    <PagedList title="用户" icon={<UserRound size={18} />} empty="暂无用户"
      searchPlaceholder="搜索用户名 / 邮箱" load={api.adminUsers} itemKey={(item) => item.id}
      renderItem={(item) => <article className="user-row">
        <strong>{item.email}</strong>
        <span className="resource-meta">{item.role === "admin" ? "管理员" : "用户"} · {new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false })}</span>
        <button className="secondary-button small" onClick={() => setOwner(item)}>
          <Bookmark size={14} />查看收藏（{item.favoriteCount}）
        </button>
      </article>} />
    {owner ? <Dialog title="用户收藏" description={`用户名：${owner.email}`} onClose={() => setOwner(null)}>
      <ResourceList key={owner.id} kind="favorites" owner={owner} viewer={user} />
    </Dialog> : null}
  </>;
}
