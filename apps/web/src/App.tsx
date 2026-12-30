import {
  Activity,
  Bookmark,
  Clock3,
  Copy,
  Database,
  Gauge,
  History,
  LogOut,
  Sparkles,
  MessageSquarePlus,
  Search,
  Shield,
  Trophy,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import type {
  LeaderboardItemDto,
  MagnetMetadataDto,
  SafeUserDto,
  SuggestionDto,
} from "../../../packages/shared/src";
import { api } from "./api";
import { errorMessage } from "./resolve";
import { InspectionForm } from "./InspectionForm";
import { RecentQueries } from "./RecentQueries";
import { Dialog } from "./Dialog";

type View = "search" | "library" | "admin";

export default function App() {
  const [user, setUser] = useState<SafeUserDto | null>(null);
  const [view, setView] = useState<View>("search");
  const [authOpen, setAuthOpen] = useState(false);
  const [authPrompt, setAuthPrompt] = useState("");
  const [leaderboardTick, setLeaderboardTick] = useState(0);

  useEffect(() => {
    api
      .session()
      .then((session) => setUser(session.user))
      .catch(() => {
        setUser(null);
      });
  }, []);

  function requestAuth() {
    setAuthPrompt("注册或登录后，即可复制排行榜中的完整磁力链接。");
    setAuthOpen(true);
  }

  async function logout() {
    await api.logout();
    setUser(null);
    setView("search");
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setView("search")}>
          <img
            className="brand-mark"
            src="/favicon.svg"
            alt=""
            width="32"
            height="32"
          />
          <span className="brand-copy">
            <strong>窝要验牌</strong>
            <small>MAGNET INSPECTOR</small>
          </span>
        </button>
        <nav className="nav">
          <button
            className={view === "search" ? "active" : ""}
            onClick={() => setView("search")}
          >
            <Search size={16} />
            验牌
          </button>
          <button
            className={view === "library" ? "active" : ""}
            onClick={() => setView("library")}
          >
            <Bookmark size={16} />
            历史收藏
          </button>
          {user?.role === "admin" ? (
            <button
              className={view === "admin" ? "active" : ""}
              onClick={() => setView("admin")}
            >
              <Shield size={16} />
              管理后台
            </button>
          ) : null}
        </nav>
        <div className="account">
          {user ? (
            <>
              <span className="account-chip">
                <UserRound size={15} />
                {user.email}
              </span>
              <button className="icon-button" onClick={logout} title="退出登录">
                <LogOut size={17} />
              </button>
            </>
          ) : (
            <AuthBox
              onSignedIn={setUser}
              open={authOpen}
              prompt={authPrompt}
              onOpen={() => {
                setAuthPrompt("");
                setAuthOpen(true);
              }}
              onClose={() => setAuthOpen(false)}
            />
          )}
        </div>
      </header>

      <main className="workspace">
        <div hidden={view !== "search"}>
          <SearchView
            user={user}
            leaderboardTick={leaderboardTick}
            onScoreChanged={() => setLeaderboardTick((value) => value + 1)}
            onRequestAuth={requestAuth}
          />
        </div>
        {view === "library" ? <LibraryView user={user} /> : null}
        {view === "admin" ? <AdminView user={user} /> : null}
      </main>
      <footer className="site-footer">
        <span>
          <img src="/favicon.svg" alt="" width="20" height="20" /> 窝要验牌{" "}
          <span className="footer-dot">·</span> 先看清，再下载
        </span>
        <span>
          支持单条与批量查询 <span className="footer-dot">/</span> 仅缓存 Hash
          与资源元数据
        </span>
      </footer>
    </div>
  );
}

function SearchView(props: {
  user: SafeUserDto | null;
  leaderboardTick: number;
  onScoreChanged: () => void;
  onRequestAuth: () => void;
}) {
  return (
    <section className="search-grid">
      <div className="query-panel">
        <div className="section-title">
          <span className="eyebrow">
            <Sparkles size={14} /> 磁力资源，一眼看清
          </span>
          <h1>
            <span>先偷看一眼，</span>
            <span>再决定要不要下</span>
          </h1>
          <p>
            贴上磁力链接或 Hash
            验一验牌面；游客可直接查询，登录后可保存历史与收藏。
          </p>
        </div>
        <div className="product-features" aria-label="验牌功能">
          <span>Hash 自动识别</span>
          <span>最多 20 条批量</span>
          <span>资源预览与评分</span>
        </div>
        <InspectionForm
          user={props.user}
          onScoreChanged={props.onScoreChanged}
        />
        <SuggestionBox />
      </div>

      <aside className="summary-rail">
        <LeaderboardPanel
          refreshKey={props.leaderboardTick}
          user={props.user}
          onRequestAuth={props.onRequestAuth}
        />
        <Metric icon={<Gauge size={18} />} label="游客额度" value="30 / 小时" />
        <Metric icon={<Clock3 size={18} />} label="成功缓存" value="7 天" />
        <Metric
          icon={<Database size={18} />}
          label="存储策略"
          value="仅保存 Hash"
        />
        <div className="rail-note">
          <strong>隐私默认值</strong>
          <span>
            系统只缓存 Hash 与元数据；完整磁力链接仅对登录用户在排行榜中展示。
          </span>
        </div>
        <p className="data-attribution">
          资源信息与预览来自{" "}
          <a href="https://whatslink.info" target="_blank" rel="noreferrer">
            whatslink.info
          </a>
        </p>
      </aside>
    </section>
  );
}

function SuggestionBox() {
  const [content, setContent] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const trimmed = content.trim();
    if (trimmed.length < 2) {
      setStatus("请至少写两个字");
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      await api.submitSuggestion(trimmed);
      setContent("");
      setStatus("感谢反馈，已提交给管理员");
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="suggestion-box">
      <div className="suggestion-head">
        <MessageSquarePlus size={18} />
        <div>
          <strong>产品建议</strong>
          <span>有想法或吐槽都可以留在这里，管理后台可见。</span>
        </div>
      </div>
      <textarea
        value={content}
        onChange={(event) => setContent(event.target.value)}
        placeholder="使用中有哪里不顺手？告诉我们你的想法…"
        maxLength={2000}
      />
      <div className="actions-row">
        <button className="secondary-button" disabled={busy} onClick={submit}>
          提交建议
        </button>
        <span className="inline-status">{status}</span>
      </div>
    </div>
  );
}

function LeaderboardPanel(props: {
  refreshKey: number;
  user: SafeUserDto | null;
  onRequestAuth: () => void;
}) {
  const [items, setItems] = useState<LeaderboardItemDto[]>([]);
  const [linksVisible, setLinksVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .leaderboard(15)
      .then((response) => {
        if (!cancelled) {
          setItems(Array.isArray(response.items) ? response.items : []);
          setLinksVisible(Boolean(response.linksVisible));
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setItems([]);
          setLinksVisible(false);
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.refreshKey, props.user?.id]);

  const list = Array.isArray(items) ? items : [];
  const canSeeLinks = Boolean(props.user) && linksVisible;

  async function copyMagnet(item: LeaderboardItemDto) {
    if (!props.user) {
      props.onRequestAuth();
      return;
    }
    if (!item.magnetLink) return;
    try {
      await navigator.clipboard.writeText(item.magnetLink);
      setCopiedHash(item.infoHash);
      window.setTimeout(() => {
        setCopiedHash((current) =>
          current === item.infoHash ? null : current,
        );
      }, 1600);
    } catch {
      setError("复制失败，请手动选择链接");
    }
  }

  return (
    <div className="leaderboard-panel">
      <div className="leaderboard-head">
        <Trophy size={18} />
        <div>
          <strong>验牌排行榜</strong>
          <span>按社区反馈分数排序</span>
        </div>
      </div>
      <div
        className={`leaderboard-hint ${canSeeLinks ? "unlocked" : "locked"}`}
      >
        {canSeeLinks
          ? "已登录：可查看并复制完整磁力链接"
          : "点击复制链接，注册或登录后即可使用"}
      </div>
      {loading ? <p className="empty-text">加载排行榜…</p> : null}
      {!loading && error ? <p className="inline-status">{error}</p> : null}
      {!loading && !error && list.length === 0 ? (
        <p className="empty-text">还没有评分，验完牌来第一票吧</p>
      ) : null}
      {!loading && list.length > 0 ? (
        <ol className="leaderboard-list">
          {list.map((item, index) => (
            <li key={`${item.infoHash}-${index}`}>
              <span className={`rank-badge rank-${Math.min(index + 1, 3)}`}>
                {index + 1}
              </span>
              <div className="leaderboard-item">
                <strong title={item.name || item.infoHash}>
                  {item.name || shortHash(item.infoHash)}
                </strong>
                <span>
                  {formatBytes(item.size)} · {item.voteCount} 票
                </span>
                <div className="leaderboard-link-row">
                  {canSeeLinks && item.magnetLink ? (
                    <code className="leaderboard-link" title={item.magnetLink}>
                      {item.magnetLink}
                    </code>
                  ) : (
                    <span className="leaderboard-locked-link">
                      注册 / 登录解锁完整链接
                    </span>
                  )}
                  <button
                    className="link-button copy-link-button"
                    type="button"
                    onClick={() => copyMagnet(item)}
                    title={
                      props.user
                        ? "复制完整磁力链接"
                        : "注册或登录后复制完整磁力链接"
                    }
                    disabled={Boolean(props.user) && !item.magnetLink}
                  >
                    <Copy size={14} />
                    {copiedHash === item.infoHash ? "已复制" : "复制链接"}
                  </button>
                </div>
              </div>
              <span
                className={`leaderboard-score ${
                  item.score > 0 ? "positive" : item.score < 0 ? "negative" : ""
                }`}
              >
                {formatScore(item.score)}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function AuthBox({
  onSignedIn,
  open,
  prompt,
  onOpen,
  onClose,
}: {
  onSignedIn: (user: SafeUserDto) => void;
  open: boolean;
  prompt: string;
  onOpen: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response =
        mode === "login"
          ? await api.login(email, password)
          : await api.register(email, password);
      onSignedIn(response.user);
      setPassword("");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="primary-button small" onClick={onOpen}>
        <UserRound size={15} />
        登录 / 注册
      </button>
      {open ? (
        <Dialog
          title={mode === "login" ? "欢迎回来" : "创建账号"}
          description={prompt || "登录后保存验牌历史、收藏与社区反馈。"}
          className="auth-dialog"
          onClose={onClose}
        >
          <form className="auth-form" onSubmit={submit}>
            <label>
              邮箱 / 用户名
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="邮箱"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              密码
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="至少 8 位密码"
                type="password"
                minLength={8}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                required
              />
            </label>
            {error ? (
              <span className="auth-error" role="alert">
                {error}
              </span>
            ) : null}
            <button className="primary-button" disabled={busy} type="submit">
              {busy ? "请稍候…" : mode === "login" ? "登录" : "注册"}
            </button>
            <button
              className="link-button"
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError("");
              }}
            >
              {mode === "login" ? "还没有账号？注册" : "已有账号？登录"}
            </button>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}

function LibraryView({ user }: { user: SafeUserDto | null }) {
  const [history, setHistory] = useState<
    Array<{
      queriedAt: number;
      source: string;
      magnetLink: string;
      data: MagnetMetadataDto;
    }>
  >([]);
  const [favorites, setFavorites] = useState<
    Array<{ favoritedAt: number; data: MagnetMetadataDto }>
  >([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!user) return;
    Promise.all([api.history(), api.favorites()])
      .then(([historyResponse, favoritesResponse]) => {
        setHistory(historyResponse.items);
        setFavorites(favoritesResponse.items);
      })
      .catch((error) => setMessage(errorMessage(error)));
  }, [user]);

  if (!user) {
    return <Gate title="登录后查看历史与收藏" />;
  }

  return (
    <section className="two-column">
      <ListPanel
        title="查询历史"
        icon={<History size={18} />}
        empty="还没有查询记录"
        items={history.map((item) => ({
          id: `${item.queriedAt}-${item.data.infoHash}`,
          title: item.data.name || item.data.infoHash,
          meta: `${formatDate(item.queriedAt)} · ${item.source} · ${formatScore(item.data.score)} 分`,
          status: item.data.status,
          magnetLink: item.magnetLink,
        }))}
      />
      <ListPanel
        title="收藏"
        icon={<Bookmark size={18} />}
        empty="还没有收藏"
        items={favorites.map((item) => ({
          id: `${item.favoritedAt}-${item.data.infoHash}`,
          title: item.data.name || item.data.infoHash,
          meta: `${formatDate(item.favoritedAt)} · ${formatBytes(item.data.size)} · ${formatScore(item.data.score)} 分`,
          status: item.data.status,
        }))}
      />
      {message ? <p className="inline-status">{message}</p> : null}
    </section>
  );
}

function AdminView({ user }: { user: SafeUserDto | null }) {
  const [message, setMessage] = useState("");
  const [stats, setStats] = useState<Record<string, number>>({});
  const [settings, setSettings] = useState({
    screenshotsEnabled: true,
    guestRateLimitPerHour: 30,
    userRateLimitPerHour: 120,
  });
  const [users, setUsers] = useState<SafeUserDto[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionDto[]>([]);
  const [health, setHealth] = useState<{
    ok: boolean;
    latencyMs: number;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (user?.role !== "admin") return;
    Promise.all([api.adminStats(), api.adminUsers(), api.adminSuggestions()])
      .then(([statsResponse, usersResponse, suggestionsResponse]) => {
        setStats(statsResponse.stats);
        setSettings(statsResponse.settings);
        setUsers(usersResponse.items);
        setSuggestions(suggestionsResponse.items);
      })
      .catch((error) => setMessage(errorMessage(error)));
    api
      .adminHealth()
      .then((response) => setHealth(response.whatslink))
      .catch(() => setHealth(null));
  }, [user]);

  async function updateScreenshots(enabled: boolean) {
    try {
      const response = await api.updateSettings({
        screenshotsEnabled: enabled,
      });
      setSettings(response.settings);
      setMessage("");
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  if (user?.role !== "admin") {
    return <Gate title="需要管理员权限" />;
  }

  return (
    <section className="admin-grid">
      {message ? (
        <p className="error-banner" role="alert">
          {message}
        </p>
      ) : null}
      <div className="stats-row">
        <Metric
          icon={<UserRound size={18} />}
          label="用户"
          value={String(stats.users ?? 0)}
        />
        <Metric
          icon={<Activity size={18} />}
          label="查询"
          value={String(stats.queries ?? 0)}
        />
        <Metric
          icon={<Bookmark size={18} />}
          label="收藏"
          value={String(stats.favorites ?? 0)}
        />
        <Metric
          icon={<Gauge size={18} />}
          label="API"
          value={health?.ok ? `${health.latencyMs}ms` : "异常"}
        />
      </div>
      <div className="settings-panel">
        <div>
          <h2>系统配置</h2>
          <p>截图预览会影响前端展示，关闭后历史数据仍保留。</p>
        </div>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.screenshotsEnabled}
            onChange={(event) => updateScreenshots(event.target.checked)}
          />
          默认展示截图预览
        </label>
      </div>
      <div className="admin-content">
        <div className="admin-side">
          <ListPanel
            title="用户"
            empty="暂无用户"
            items={users.map((item) => ({
              id: item.id,
              title: item.email,
              meta: `${item.role} · ${formatDate(item.createdAt)}`,
              status: item.role,
            }))}
          />
          <ListPanel
            title="用户建议"
            icon={<MessageSquarePlus size={18} />}
            empty="暂无建议"
            items={suggestions.map((item) => ({
              id: item.id,
              title: item.content,
              meta: `用户名：${item.username || item.email || "游客"} · ${formatDate(item.createdAt)}`,
              status: "suggestion",
            }))}
          />
        </div>
        <RecentQueries user={user} />
      </div>
    </section>
  );
}

function ListPanel(props: {
  title: string;
  icon?: React.ReactNode;
  empty: string;
  items: Array<{
    id: string;
    title: string;
    meta: string;
    status: string;
    magnetLink?: string;
  }>;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function copyMagnet(id: string, magnetLink: string) {
    try {
      await navigator.clipboard.writeText(magnetLink);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1600);
    } catch {
      // ignore
    }
  }

  return (
    <section className="list-panel">
      <h2>
        {props.icon}
        {props.title}
      </h2>
      {props.items.length === 0 ? (
        <p className="empty-text">{props.empty}</p>
      ) : (
        <div className="row-list">
          {props.items.map((item) => (
            <div className="data-row" key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <span>{item.meta}</span>
                {item.magnetLink ? (
                  <div className="leaderboard-link-row">
                    <code className="leaderboard-link" title={item.magnetLink}>
                      {item.magnetLink}
                    </code>
                    <button
                      className="link-button copy-link-button"
                      type="button"
                      onClick={() => copyMagnet(item.id, item.magnetLink!)}
                      title="复制完整磁力链接"
                    >
                      <Copy size={14} />
                      {copiedId === item.id ? "已复制" : "复制"}
                    </button>
                  </div>
                ) : null}
              </div>
              <span className={`status-dot ${item.status}`}>{item.status}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Gate({ title }: { title: string }) {
  return (
    <div className="gate">
      <Shield size={28} />
      <h1>{title}</h1>
    </div>
  );
}

function Metric(props: {
  icon?: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="metric">
      {props.icon ? <span className="metric-icon">{props.icon}</span> : null}
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
}

function formatBytes(value: number): string {
  if (!value) return "-";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unit]}`;
}

function formatDate(value: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatScore(value: number | null | undefined): string {
  const score = typeof value === "number" && Number.isFinite(value) ? value : 0;
  if (score > 0) return `+${score}`;
  return String(score);
}

function shortHash(hash: string): string {
  if (hash.length <= 12) return hash;
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}
