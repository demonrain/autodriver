// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { api, ApiError } from "./api";
import { InspectionForm } from "./InspectionForm";
import { RecentQueries } from "./RecentQueries";
import { ResourceList } from "./ResourceList";
import { AdminUsers } from "./AdminUsers";
import { AdminSuggestions } from "./AdminSuggestions";
import { PreviewGallery } from "./PreviewGallery";
import type {
  AdminQueriesDto,
  SafeUserDto,
} from "../../../packages/shared/src";

const hash = "a".repeat(40);
const otherHash = "b".repeat(40);
const admin: SafeUserDto = {
  id: "admin",
  email: "admin@example.com",
  role: "admin",
  createdAt: 1700000000000,
};
const resolution = {
  source: "cache" as const,
  screenshotsEnabled: true,
  data: {
    infoHash: hash,
    status: "ok" as const,
    type: "VIDEO",
    fileType: "mp4",
    name: "Example resource",
    size: 1024,
    count: 1,
    screenshots: [],
    fetchedAt: 1700000000000,
    expiresAt: 1800000000000,
    score: 0,
  },
};

HTMLDialogElement.prototype.showModal ??= function () {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
};

function queryPage(page: number): AdminQueriesDto {
  return {
    page,
    pageSize: 20,
    total: 21,
    totalPages: 2,
    items: [
      {
        id: `q${page}`,
        infoHash: page === 1 ? hash : otherHash,
        name: `Resource page ${page}`,
        username: page === 1 ? "member@example.com" : null,
        actorKey: "guest:1.2.3.4",
        queriedAt: 1700000000000,
        queryCount: 7,
        size: 1024,
        source: "cache",
        status: "ok",
        magnetLink: `magnet:?xt=urn:btih:${hash}`,
      },
    ],
  };
}

beforeEach(() => {
  vi.spyOn(api, "session").mockResolvedValue({ user: null });
  vi.spyOn(api, "health").mockResolvedValue({
    ok: true,
    settings: {
      screenshotsEnabled: true,
      guestRateLimitPerHour: 30,
      userRateLimitPerHour: 120,
    },
  });
  vi.spyOn(api, "leaderboard").mockResolvedValue({
    items: [],
    linksVisible: false,
  });
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
    function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  );
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.removeAttribute("open");
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("App", () => {
  it("uses one input for single and batch inspections without mode tabs", async () => {
    render(<App />);
    expect(screen.getAllByText("窝要验牌").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /先验一下牌/ })).toBeVisible();
    const input = screen.getByLabelText(/磁力链接 \/ Hash/);
    expect(input).toBeVisible();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.getByText(/支持批量验牌，每行一条/)).toBeVisible();
    fireEvent.change(input, { target: { value: `${hash}\n${otherHash}` } });
    expect(
      screen.getByRole("button", { name: "开始验牌（2 条）" }),
    ).toBeEnabled();
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalled());
  });

  it("prompts guests to register or log in when opening a leaderboard resource", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.mocked(api.leaderboard).mockResolvedValue({
      linksVisible: false,
      items: [
        {
          infoHash: "rank-1",
          name: "Ranked resource",
          status: "ok",
          size: 1024,
          count: 1,
          score: 5,
          voteCount: 7,
        },
      ],
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "让我康康" }));
    const dialog = screen.getByRole("dialog", { name: "欢迎回来" });
    expect(
      within(dialog).getByText(
        "注册或登录后，即可查看排行榜中的资源详情与预览。",
      ),
    ).toBeVisible();
    expect(screen.queryByText("注册 / 登录解锁完整链接")).not.toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("magnet:?xt=");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "还没有账号？注册" }),
    );
    expect(screen.getByRole("dialog", { name: "创建账号" })).toBeVisible();
  });

  it("opens a history-free review for signed-in users", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.mocked(api.session).mockResolvedValue({ user: admin });
    vi.mocked(api.leaderboard).mockResolvedValue({
      linksVisible: true,
      items: [
        {
          infoHash: hash,
          name: "Ranked resource",
          status: "ok",
          size: 1024,
          count: 1,
          score: 5,
          voteCount: 7,
          magnetLink: `magnet:?xt=urn:btih:${hash}`,
        },
      ],
    });
    render(<App />);
    const regular = vi.spyOn(api, "resolveMagnet");
    const recheck = vi.spyOn(api, "reviewMagnet").mockResolvedValue(resolution);
    fireEvent.click(await screen.findByRole("button", { name: "让我康康" }));
    const dialog = await screen.findByRole("dialog", { name: "让我康康" });
    expect(await within(dialog).findByText("Example resource")).toBeVisible();
    expect(recheck).toHaveBeenCalledWith(`magnet:?xt=urn:btih:${hash}`);
    expect(regular).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();

  });

  it("shows the suggestion author account in admin", async () => {
    vi.mocked(api.session).mockResolvedValue({ user: admin });
    vi.spyOn(api, "adminStats").mockResolvedValue({
      stats: {},
      settings: {
        screenshotsEnabled: true,
        guestRateLimitPerHour: 30,
        userRateLimitPerHour: 120,
      },
    });
    vi.spyOn(api, "adminUsers").mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 1 });
    vi.spyOn(api, "adminHealth").mockResolvedValue({
      whatslink: { ok: true, latencyMs: 20 },
    });
    vi.spyOn(api, "adminSuggestions").mockResolvedValue({
      items: [
        {
          id: "s1",
          content: "A suggestion",
          email: "writer@example.com",
          username: "writer@example.com",
          actorKey: "user:u1",
          createdAt: 1700000000000,
        },
      ],
    });
    vi.spyOn(api, "adminQueries").mockResolvedValue(queryPage(1));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "管理后台" }));
    expect(await screen.findByText(/用户名：writer@example.com/)).toBeVisible();
  });
});

describe("batch inspection", () => {
  it("automatically opens a single result and normalizes a bare hash", async () => {
    const resolve = vi
      .spyOn(api, "resolveMagnet")
      .mockResolvedValue(resolution);
    render(<InspectionForm user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/磁力链接 \/ Hash/), {
      target: { value: hash },
    });
    fireEvent.click(screen.getByRole("button", { name: "开始验牌" }));
    expect(
      await screen.findByRole("heading", { name: "Example resource" }),
    ).toBeVisible();
    expect(resolve).toHaveBeenCalledWith(`magnet:?xt=urn:btih:${hash}`);
    expect(screen.getByLabelText(/磁力链接 \/ Hash/)).toHaveValue(
      `magnet:?xt=urn:btih:${hash}`,
    );
    expect(
      screen.queryByRole("button", { name: "查看结果 1" }),
    ).not.toBeInTheDocument();
  });

  it("keeps entered links when visiting another page", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/磁力链接 \/ Hash/), {
      target: { value: hash },
    });
    fireEvent.click(screen.getByRole("button", { name: "历史收藏" }));
    fireEvent.click(screen.getByRole("button", { name: "验牌" }));
    expect(screen.getByLabelText(/磁力链接 \/ Hash/)).toHaveValue(hash);
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalled());
  });

  it("deduplicates links and continues after an individual failure, retrying only failed items", async () => {
    const resolve = vi
      .spyOn(api, "resolveMagnet")
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ...resolution,
        data: { ...resolution.data, infoHash: otherHash },
      })
      .mockResolvedValue(resolution);
    render(<InspectionForm user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/磁力链接 \/ Hash/), {
      target: { value: `${hash}\nmagnet:?xt=urn:btih:${hash}\n${otherHash}` },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始验牌/ }));
    await screen.findByText("本批验牌已完成");
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(screen.getByText("请求失败，请稍后重试")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /继续 \/ 重试/ }));
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(
        screen.queryByText("请求失败，请稍后重试"),
      ).not.toBeInTheDocument(),
    );
  });

  it("stops after the active request without starting the next one", async () => {
    let finish!: (value: typeof resolution) => void;
    const resolve = vi.spyOn(api, "resolveMagnet").mockImplementation(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    render(<InspectionForm user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/磁力链接 \/ Hash/), {
      target: { value: `${hash}\n${otherHash}` },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始验牌/ }));
    fireEvent.click(screen.getByRole("button", { name: "停止队列" }));
    finish(resolution);
    await screen.findByText("队列已暂停");
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid rows before sending requests", async () => {
    const resolve = vi.spyOn(api, "resolveMagnet");
    render(<InspectionForm user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/磁力链接 \/ Hash/), {
      target: { value: `${hash}\ninvalid` },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始验牌/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "第 2 行格式不正确",
    );
    expect(resolve).not.toHaveBeenCalled();
  });

  it("pauses the queue at the rate limit", async () => {
    const resolve = vi
      .spyOn(api, "resolveMagnet")
      .mockRejectedValue(new ApiError("RATE_LIMITED", 429, {}));
    render(<InspectionForm user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/磁力链接 \/ Hash/), {
      target: { value: `${hash}\n${otherHash}` },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始验牌/ }));
    await screen.findByText("队列已暂停");
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("已达到查询频率限制");
  });
});

describe("recent queries", () => {
  it("shows usernames and times, pages on the server and opens a dedicated admin dialog", async () => {
    const queries = vi
      .spyOn(api, "adminQueries")
      .mockResolvedValueOnce(queryPage(1))
      .mockResolvedValue(queryPage(2));
    const regular = vi.spyOn(api, "resolveMagnet");
    const recheck = vi
      .spyOn(api, "adminResolveMagnet")
      .mockResolvedValue(resolution);
    render(<RecentQueries user={admin} />);
    expect(await screen.findByText("用户名：member@example.com")).toBeVisible();
    expect(screen.getByText(/2023/).closest("time")).toHaveAttribute(
      "datetime",
      "2023-11-14T22:13:20.000Z",
    );
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("Resource page 2")).toBeVisible();
    expect(queries).toHaveBeenLastCalledWith(2, 20, "");
    expect(screen.queryByText("Resource page 1")).not.toBeInTheDocument();
    expect(screen.getByText("用户名：游客")).toBeVisible();
    expect(screen.getByText("查询次数：7")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "一键验牌" }));
    const dialog = screen.getByRole("dialog", { name: "一键验牌" });
    expect(await within(dialog).findByText("Example resource")).toBeVisible();
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(regular).not.toHaveBeenCalled();
    expect(queries).toHaveBeenCalledTimes(2);
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭对话框" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("searchable paginated lists", () => {
  it.each(["history", "favorites"] as const)("paginates %s independently and resets to page one when searching", async (kind) => {
    const load = vi.spyOn(api, kind).mockImplementation(async (page = 1, pageSize = 20, search = "") => ({
      page, pageSize, total: 21, totalPages: 2,
      items: [{ id: `${kind}-${page}`, queriedAt: 1700000000000, source: "cache", queryCount: 9, favoritedAt: 1700000000000,
        magnetLink: `magnet:?xt=urn:btih:${hash}`, data: { ...resolution.data, name: search || `Page ${page}` } }]
    }));
    render(<ResourceList kind={kind} />);
    await screen.findByText("Page 1");
    if (kind === "history") expect(screen.getByText("查询 9 次")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("Page 2");
    expect(load).toHaveBeenLastCalledWith(2, 20, "");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    await screen.findByText("Alpha");
    expect(load).toHaveBeenLastCalledWith(1, 20, "Alpha");
    fireEvent.change(screen.getByLabelText("每页记录数"), { target: { value: "10" } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith(1, 10, "Alpha"));
  });

  it("opens the selected user's favorites in a searchable paginated admin dialog", async () => {
    const users = vi.spyOn(api, "adminUsers").mockImplementation(async (page = 1, pageSize = 20) => ({
      page, pageSize, total: 21, totalPages: 2,
      items: [{ ...admin, id: `user-${page}`, email: `member${page}@example.com`, favoriteCount: 31 }]
    }));
    const favorites = vi.spyOn(api, "adminUserFavorites").mockImplementation(async (_id, page = 1, pageSize = 20, search = "") => ({
      page, pageSize, total: 31, totalPages: 2, user: admin,
      items: [{ id: hash, favoritedAt: 1700000000000, magnetLink: `magnet:?xt=urn:btih:${hash}`, data: { ...resolution.data, name: search || `Favorite ${page}` } }]
    }));
    render(<AdminUsers user={admin} />);
    await screen.findByText("member1@example.com");
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("member2@example.com");
    expect(users).toHaveBeenLastCalledWith(2, 20, "");
    fireEvent.click(screen.getByRole("button", { name: "查看收藏（31）" }));
    const dialog = screen.getByRole("dialog", { name: "用户收藏" });
    expect(within(dialog).getByText("用户名：member2@example.com")).toBeVisible();
    await within(dialog).findByText("Favorite 1");
    expect(favorites).toHaveBeenLastCalledWith("user-2", 1, 20, "");
    expect(within(dialog).queryByRole("button", { name: "复制链接" })).not.toBeInTheDocument();
    const recheck = vi.spyOn(api, "adminResolveMagnet").mockResolvedValue(resolution);
    const regular = vi.spyOn(api, "resolveMagnet");
    fireEvent.click(within(dialog).getByRole("button", { name: "一键验牌" }));
    const review = screen.getByRole("dialog", { name: "一键验牌" });
    expect(await within(review).findByText("Example resource")).toBeVisible();
    expect(recheck).toHaveBeenCalledWith(`magnet:?xt=urn:btih:${hash}`);
    expect(regular).not.toHaveBeenCalled();
    fireEvent(review, new Event("cancel", { bubbles: true, cancelable: true }));
    expect(screen.queryByRole("dialog", { name: "一键验牌" })).not.toBeInTheDocument();
    expect(dialog).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "下一页" }));
    await within(dialog).findByText("Favorite 2");
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "Match" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "搜索" }));
    await within(dialog).findByText("Match");
    expect(favorites).toHaveBeenLastCalledWith("user-2", 1, 20, "Match");
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭对话框" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("member2@example.com")).toBeVisible();
  });

  it("resets recent queries to the first page and submits the search term", async () => {
    const queries = vi.spyOn(api, "adminQueries").mockImplementation(async (page = 1) => queryPage(page));
    render(<RecentQueries user={admin} />);
    await screen.findByText("Resource page 1");
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("Resource page 2");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "member" } });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    await screen.findByText("Resource page 1");
    expect(queries).toHaveBeenLastCalledWith(1, 20, "member");
  });
});

describe("admin suggestion deletion", () => {
  it("requires confirmation, keeps feedback on failure and removes only the selected item after retry", async () => {
    vi.spyOn(api, "adminSuggestions").mockResolvedValue({ items: ["one", "two"].map((id) => ({
      id, content: `Feedback ${id}`, username: "writer@example.com", email: "writer@example.com",
      actorKey: "user:writer", createdAt: 1700000000000
    })) });
    const remove = vi.spyOn(api, "deleteSuggestion")
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue({ ok: true });
    render(<AdminSuggestions />);
    await screen.findByText("Feedback one");
    const firstRow = screen.getByText("Feedback one").closest("article")!;
    fireEvent.click(within(firstRow).getByRole("button", { name: "删除这条建议" }));
    expect(remove).not.toHaveBeenCalled();
    let dialog = screen.getByRole("dialog", { name: "删除建议" });
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Feedback one")).toBeVisible();
    fireEvent.click(within(firstRow).getByRole("button", { name: "删除这条建议" }));
    dialog = screen.getByRole("dialog", { name: "删除建议" });
    fireEvent.click(within(dialog).getByRole("button", { name: "确认删除" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("请求失败，请稍后重试");
    expect(within(firstRow).getByText("Feedback one")).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(remove).toHaveBeenNthCalledWith(1, "one");
    expect(remove).toHaveBeenNthCalledWith(2, "one");
    expect(screen.queryByText("Feedback one")).not.toBeInTheDocument();
    expect(screen.getByText("Feedback two")).toBeVisible();
  });
});

describe("preview gallery", () => {
  it("renders every frame and supports large-image next-frame navigation", () => {
    render(
      <PreviewGallery
        infoHash={hash}
        screenshots={Array.from({ length: 12 }, (_, index) => ({
          time: index * 30,
          screenshot: `https://example.test/frame${index}.png`,
        }))}
      />,
    );
    expect(screen.getAllByRole("img")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "显示全部预览" }));
    fireEvent.click(screen.getByRole("button", { name: "放大第 1 帧" }));
    expect(screen.getByRole("dialog", { name: "预览 1 / 12" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "下一帧" }));
    expect(screen.getByRole("dialog", { name: "预览 2 / 12" })).toBeVisible();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByRole("dialog", { name: "预览 1 / 12" })).toBeVisible();
  });
});
