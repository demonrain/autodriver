import Database from "better-sqlite3";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createDatabase, ensureSchema } from "./db";
import type { WhatslinkClient } from "./whatslink";

const magnet =
  "magnet:?xt=urn:btih:7c1da06ef6898eaf9cabf879e44450417f5ae63f&dn=ROYD-327-C";

describe("app API", () => {
  let sqlite: Database.Database;
  let client: Pick<WhatslinkClient, "resolve" | "healthcheck">;

  beforeEach(() => {
    sqlite = new Database(":memory:");
    const db = createDatabase(sqlite);
    ensureSchema(sqlite);
    client = {
      resolve: vi.fn(async () => ({
        status: "ok" as const,
        type: "FOLDER",
        fileType: "folder",
        name: "ROYD-327-C",
        size: 6321789982,
        count: 5,
        screenshots: [{ time: 0, screenshot: "https://whatslink.info/image/a" }]
      })),
      healthcheck: vi.fn(async () => ({ ok: true, latencyMs: 20 }))
    };
    app = createApp({
      db,
      sqlite,
      whatslink: client,
      config: {
        appOrigin: "http://localhost:3000",
        sessionSecret: "test-secret",
        screenshotsEnabledDefault: true
      }
    });
  });

  afterEach(() => {
    sqlite.close();
  });

  let app: ReturnType<typeof createApp>;

  it("allows both configured site origins and does not reflect unconfigured origins", async () => {
    const origins = [
      "https://magnet.demonrain.top",
      "https://woyaoyanpai.demonrain.top",
    ];
    const multiDomainApp = createApp({
      db: createDatabase(sqlite),
      sqlite,
      whatslink: client,
      config: {
        appOrigin: origins.join(", "),
        sessionSecret: "test-secret",
        screenshotsEnabledDefault: true,
      },
    });
    for (const origin of origins) {
      const response = await multiDomainApp.request("/api/auth/session", {
        headers: { origin },
      });
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-credentials")).toBe(
        "true",
      );
      const preflight = await multiDomainApp.request("/api/magnets/resolve", {
        method: "OPTIONS",
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
    }
    const rejected = await multiDomainApp.request("/api/auth/session", {
      headers: { origin: "https://unconfigured.example" },
    });
    expect(rejected.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("serves root-level product assets instead of the SPA shell, while unknown APIs stay JSON", async () => {
    const root = mkdtempSync(join(tmpdir(), "yanpai-static-"));
    try {
      writeFileSync(join(root, "index.html"), "<html>App shell</html>");
      writeFileSync(
        join(root, "favicon.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      );
      writeFileSync(join(root, "site.webmanifest"), '{"name":"窝要验牌"}');
      const staticApp = createApp({
        db: createDatabase(sqlite),
        sqlite,
        whatslink: client,
        config: {
          appOrigin: "https://magnet.demonrain.top",
          sessionSecret: "test-secret",
          screenshotsEnabledDefault: true,
          staticRoot: root,
        },
      });
      const icon = await staticApp.request("/favicon.svg");
      expect(icon.status).toBe(200);
      expect(icon.headers.get("content-type")).toContain("image/svg+xml");
      expect(await icon.text()).toContain("<svg");
      const manifest = await staticApp.request("/site.webmanifest");
      expect(await manifest.json()).toEqual({ name: "窝要验牌" });
      expect(await (await staticApp.request("/client-route")).text()).toContain(
        "App shell",
      );
      const missing = await staticApp.request("/api/missing");
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: "NOT_FOUND" });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  async function account(admin = false) {
    const response = await app.request("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "member@example.com",
        password: "password123"
      })
    });
    const { user } = await response.json();
    if (admin)
      sqlite
        .prepare("UPDATE users SET role = 'admin' WHERE id = ?")
        .run(user.id);
    return { cookie: response.headers.get("set-cookie") ?? "", user };
  }

  it("protects the history-free admin resolver from guests and regular users", async () => {
    const options = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ magnet })
    };
    expect(
      (await app.request("/api/admin/magnets/resolve", options)).status
    ).toBe(401);
    const { cookie } = await account();
    expect(
      (
        await app.request("/api/admin/magnets/resolve", {
          ...options,
          headers: { ...options.headers, cookie }
        })
      ).status
    ).toBe(403);
    expect(client.resolve).not.toHaveBeenCalled();
  });

  it.each(["upstream", "cache", "failure"])(
    "does not record admin rechecks on %s",
    async (scenario) => {
      const { cookie } = await account(true);
      if (scenario === "cache") {
        await app.request("/api/magnets/resolve", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ magnet })
        });
      }
      if (scenario === "failure")
        vi.mocked(client.resolve).mockRejectedValueOnce(
          new Error("upstream down")
        );
      const before = sqlite
        .prepare("SELECT COUNT(*) AS count FROM query_events")
        .get();
      const response = await app.request("/api/admin/magnets/resolve", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ magnet })
      });
      expect(response.status).toBe(scenario === "failure" ? 502 : 200);
      expect(
        sqlite.prepare("SELECT COUNT(*) AS count FROM query_events").get()
      ).toEqual(before);
      const history = await app.request("/api/me/history", {
        headers: { cookie }
      });
      expect((await history.json()).items).toHaveLength(0);
    }
  );

  it("paginates all queries with usernames, exact timestamps and a stable order", async () => {
    const { cookie, user } = await account(true);
    const insert = sqlite.prepare(
      "INSERT INTO query_events (id,user_id,actor_key,info_hash,status,source,created_at) VALUES (?,?,?,?,'ok','cache',?)"
    );
    for (let i = 0; i < 25; i++)
      insert.run(
        `q${i}`,
        i % 2 ? null : user.id,
        i % 2 ? "guest:1.2.3.4" : `user:${user.id}`,
        "a".repeat(40),
        1700000000000
      );
    const first = await (
      await app.request("/api/admin/queries?page=1&pageSize=10", {
        headers: { cookie }
      })
    ).json();
    const second = await (
      await app.request("/api/admin/queries?page=2&pageSize=10", {
        headers: { cookie }
      })
    ).json();
    expect(first).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 25,
      totalPages: 3
    });
    expect(first.items).toHaveLength(10);
    expect(first.items[0]).toMatchObject({
      id: "q24",
      username: user.email,
      queriedAt: 1700000000000,
      infoHash: "a".repeat(40)
    });
    expect(first.items[1].username).toBeNull();
    expect(second.items[0].id).toBe("q14");
    expect(
      new Set(
        [...first.items, ...second.items].map((item: { id: string }) => item.id)
      ).size
    ).toBe(20);
    const last = await (
      await app.request("/api/admin/queries?page=999&pageSize=10", {
        headers: { cookie }
      })
    ).json();
    expect(last).toMatchObject({ page: 3, totalPages: 3 });
    expect(last.items).toHaveLength(5);
    const invalid = await (
      await app.request("/api/admin/queries?page=-1&pageSize=NaN", {
        headers: { cookie }
      })
    ).json();
    expect(invalid).toMatchObject({ page: 1, pageSize: 20 });
    const bounded = await (
      await app.request("/api/admin/queries?pageSize=999999", {
        headers: { cookie }
      })
    ).json();
    expect(bounded.pageSize).toBe(100);
  });

  it("returns usable pagination metadata for an empty query history", async () => {
    const { cookie } = await account(true);
    const response = await app.request("/api/admin/queries", {
      headers: { cookie }
    });
    expect(await response.json()).toMatchObject({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1
    });
  });

  it("shows the submitting account as the suggestion username and keeps guests anonymous", async () => {
    const { cookie, user } = await account(true);
    const requestHeaders: Record<string, string>[] = [
      { "content-type": "application/json", cookie },
      { "content-type": "application/json" }
    ];
    for (const headers of requestHeaders) {
      const response = await app.request("/api/suggestions", {
        method: "POST",
        headers,
        body: JSON.stringify({ content: "更多预览帧" })
      });
      expect(response.status).toBe(201);
    }
    const response = await app.request("/api/admin/suggestions", {
      headers: { cookie }
    });
    const { items } = await response.json();
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ username: user.email }),
        expect.objectContaining({ username: null })
      ])
    );
  });

  it("lets guests resolve a magnet and caches the result", async () => {
    const first = await app.request("/api/magnets/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ magnet })
    });
    const second = await app.request("/api/magnets/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ magnet })
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({
      source: "cache",
      data: { infoHash: "7c1da06ef6898eaf9cabf879e44450417f5ae63f" }
    });
    expect(client.resolve).toHaveBeenCalledTimes(1);
  });

  it("blocks user and admin endpoints for guests", async () => {
    expect((await app.request("/api/me/history")).status).toBe(401);
    expect((await app.request("/api/admin/stats")).status).toBe(401);
  });

  it("proxies preview images through the fixed upstream host", async () => {
    const db = createDatabase(sqlite);
    app = createApp({
      db,
      sqlite,
      whatslink: client,
      previewFetch: vi.fn(
        async () =>
          new Response("image-bytes", {
            headers: { "content-type": "image/jpeg" }
          })
      ),
      config: {
        appOrigin: "http://localhost:3000",
        sessionSecret: "test-secret",
        screenshotsEnabledDefault: true,
        whatslinkBaseUrl: "https://whatslink.test"
      }
    });

    const response = await app.request("/api/previews/abc123def456");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(await response.text()).toBe("image-bytes");
  });

  it("allows registered users to keep history and favorites", async () => {
    const register = await app.request("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "user@example.com",
        password: "password123"
      })
    });
    const cookie = register.headers.get("set-cookie") ?? "";

    await app.request("/api/magnets/resolve", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ magnet })
    });
    await app.request(
      "/api/me/favorites/7c1da06ef6898eaf9cabf879e44450417f5ae63f",
      { method: "POST", headers: { cookie } }
    );

    const history = await app.request("/api/me/history", {
      headers: { cookie }
    });
    const favorites = await app.request("/api/me/favorites", {
      headers: { cookie }
    });

    expect(history.status).toBe(200);
    expect((await history.json()).items).toHaveLength(1);
    expect((await favorites.json()).items).toHaveLength(1);
  });

  it("accepts feedback votes and ranks magnets on the leaderboard", async () => {
    const hash = "7c1da06ef6898eaf9cabf879e44450417f5ae63f";

    await app.request("/api/magnets/resolve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "1.1.1.1"
      },
      body: JSON.stringify({ magnet })
    });

    const up = await app.request(`/api/magnets/${hash}/feedback`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "1.1.1.1"
      },
      body: JSON.stringify({ vote: "up" })
    });
    expect(up.status).toBe(200);
    expect(await up.json()).toMatchObject({
      data: { infoHash: hash, score: 1, myVote: 1 }
    });

    const downFromOther = await app.request(`/api/magnets/${hash}/feedback`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "2.2.2.2"
      },
      body: JSON.stringify({ vote: "down" })
    });
    expect(downFromOther.status).toBe(200);
    expect(await downFromOther.json()).toMatchObject({
      data: { infoHash: hash, score: 0, myVote: -1 }
    });

    const guestBoard = await app.request("/api/leaderboard");
    expect(guestBoard.status).toBe(200);
    const guestJson = await guestBoard.json();
    expect(guestJson).toMatchObject({
      linksVisible: false,
      items: [{ score: 0, voteCount: 2 }]
    });
    expect(guestJson.items[0].infoHash).not.toBe(hash);
    expect(guestJson.items[0].magnetLink).toBeUndefined();

    const register = await app.request("/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "board@example.com",
        password: "password123"
      })
    });
    const cookie = register.headers.get("set-cookie") ?? "";
    const authedBoard = await app.request("/api/leaderboard", {
      headers: { cookie }
    });
    expect(authedBoard.status).toBe(200);
    const authedJson = await authedBoard.json();
    expect(authedJson).toMatchObject({
      linksVisible: true,
      items: [
        {
          infoHash: hash,
          score: 0,
          voteCount: 2,
          magnetLink: `magnet:?xt=urn:btih:${hash}&dn=ROYD-327-C`
        }
      ]
    });

    // Param route must not swallow the leaderboard endpoint.
    const legacyCollision = await app.request("/api/magnets/leaderboard");
    expect(legacyCollision.status).toBe(400);
    expect(await legacyCollision.json()).toMatchObject({
      error: "HASH_INVALID"
    });

    // Same actor clicking the same vote again cancels it.
    const cancel = await app.request(`/api/magnets/${hash}/feedback`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "1.1.1.1"
      },
      body: JSON.stringify({ vote: "up" })
    });
    expect(cancel.status).toBe(200);
    expect(await cancel.json()).toMatchObject({
      data: { score: -1, myVote: null }
    });
  });
});
