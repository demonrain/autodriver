// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { api, ApiError } from "./api";
import { BatchView } from "./BatchView";
import { RecentQueries } from "./RecentQueries";
import { PreviewGallery } from "./PreviewGallery";
import type {
  AdminQueriesDto,
  SafeUserDto
} from "../../../packages/shared/src";

const hash = "a".repeat(40);
const otherHash = "b".repeat(40);
const admin: SafeUserDto = {
  id: "admin",
  email: "admin@example.com",
  role: "admin",
  createdAt: 1700000000000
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
    score: 0
  }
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
        size: 1024,
        source: "cache",
        status: "ok",
        magnetLink: `magnet:?xt=urn:btih:${hash}`
      }
    ]
  };
}

beforeEach(() => {
  vi.spyOn(api, "session").mockResolvedValue({ user: null });
  vi.spyOn(api, "health").mockResolvedValue({
    ok: true,
    settings: {
      screenshotsEnabled: true,
      guestRateLimitPerHour: 30,
      userRateLimitPerHour: 120
    }
  });
  vi.spyOn(api, "leaderboard").mockResolvedValue({
    items: [],
    linksVisible: false
  });
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(
    function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    }
  );
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (
    this: HTMLDialogElement
  ) {
    this.removeAttribute("open");
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("App", () => {
  it("renders the search workflow and switches to accessible batch input", async () => {
    render(<App />);
    expect(screen.getByText("窝要验牌")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /先偷看一眼/ })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/磁力链接 \/ Hash/)).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: /批量验牌/ }));
    expect(screen.getByLabelText(/批量链接/)).toBeVisible();
    expect(screen.getByLabelText(/磁力链接 \/ Hash/)).not.toBeVisible();
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalled());
  });

  it("shows the suggestion author account in admin", async () => {
    vi.mocked(api.session).mockResolvedValue({ user: admin });
    vi.spyOn(api, "adminStats").mockResolvedValue({
      stats: {},
      settings: {
        screenshotsEnabled: true,
        guestRateLimitPerHour: 30,
        userRateLimitPerHour: 120
      }
    });
    vi.spyOn(api, "adminUsers").mockResolvedValue({ items: [] });
    vi.spyOn(api, "adminHealth").mockResolvedValue({
      whatslink: { ok: true, latencyMs: 20 }
    });
    vi.spyOn(api, "adminSuggestions").mockResolvedValue({
      items: [
        {
          id: "s1",
          content: "A suggestion",
          email: "writer@example.com",
          username: "writer@example.com",
          actorKey: "user:u1",
          createdAt: 1700000000000
        }
      ]
    });
    vi.spyOn(api, "adminQueries").mockResolvedValue(queryPage(1));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "管理后台" }));
    expect(await screen.findByText(/用户名：writer@example.com/)).toBeVisible();
  });
});

describe("batch inspection", () => {
  it("deduplicates links and continues after an individual failure, retrying only failed items", async () => {
    const resolve = vi
      .spyOn(api, "resolveMagnet")
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        ...resolution,
        data: { ...resolution.data, infoHash: otherHash }
      })
      .mockResolvedValue(resolution);
    render(<BatchView user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/批量链接/), {
      target: { value: `${hash}\nmagnet:?xt=urn:btih:${hash}\n${otherHash}` }
    });
    fireEvent.click(screen.getByRole("button", { name: "开始批量验牌" }));
    await screen.findByText("本批验牌已完成");
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(screen.getByText("请求失败，请稍后重试")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /继续 \/ 重试/ }));
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(screen.queryByText("请求失败，请稍后重试")).not.toBeInTheDocument()
    );
  });

  it("stops after the active request without starting the next one", async () => {
    let finish!: (value: typeof resolution) => void;
    const resolve = vi.spyOn(api, "resolveMagnet").mockImplementation(
      () =>
        new Promise((done) => {
          finish = done;
        })
    );
    render(<BatchView user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/批量链接/), {
      target: { value: `${hash}\n${otherHash}` }
    });
    fireEvent.click(screen.getByRole("button", { name: "开始批量验牌" }));
    fireEvent.click(screen.getByRole("button", { name: "停止队列" }));
    finish(resolution);
    await screen.findByText("队列已暂停");
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid rows before sending requests", async () => {
    const resolve = vi.spyOn(api, "resolveMagnet");
    render(<BatchView user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/批量链接/), {
      target: { value: `${hash}\ninvalid` }
    });
    fireEvent.click(screen.getByRole("button", { name: "开始批量验牌" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "第 2 行格式不正确"
    );
    expect(resolve).not.toHaveBeenCalled();
  });

  it("pauses the queue at the rate limit", async () => {
    const resolve = vi
      .spyOn(api, "resolveMagnet")
      .mockRejectedValue(new ApiError("RATE_LIMITED", 429, {}));
    render(<BatchView user={null} onScoreChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText(/批量链接/), {
      target: { value: `${hash}\n${otherHash}` }
    });
    fireEvent.click(screen.getByRole("button", { name: "开始批量验牌" }));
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
      "2023-11-14T22:13:20.000Z"
    );
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("Resource page 2")).toBeVisible();
    expect(queries).toHaveBeenLastCalledWith(2, 20);
    expect(screen.queryByText("Resource page 1")).not.toBeInTheDocument();
    expect(screen.getByText("用户名：游客")).toBeVisible();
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

describe("preview gallery", () => {
  it("renders every frame and supports large-image next-frame navigation", () => {
    render(
      <PreviewGallery
        infoHash={hash}
        screenshots={Array.from({ length: 12 }, (_, index) => ({
          time: index * 30,
          screenshot: `https://example.test/frame${index}.png`
        }))}
      />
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
