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

  it.each(["admin", "me"].flatMap((scope) => ["upstream", "cache", "failure"].map((scenario) => [scope, scenario])))(
    "does not record %s rechecks on %s",
    async (scope, scenario) => {
      const { cookie } = await account(scope === "admin");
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
      const response = await app.request(`/api/${scope}/magnets/resolve`, {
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

  it("requires login for leaderboard rechecks and shares the normal query quota", async () => {
    const options = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ magnet }) };
    expect((await app.request("/api/me/magnets/resolve", options)).status).toBe(401);
    const { cookie } = await account();
    const { SETTING_KEYS, setSetting } = await import("./settings");
    setSetting(createDatabase(sqlite), SETTING_KEYS.userRateLimitPerHour, "1");
    expect((await app.request("/api/me/magnets/resolve", { ...options, headers: { ...options.headers, cookie } })).status).toBe(200);
    expect((await app.request("/api/magnets/resolve", { ...options, headers: { ...options.headers, cookie } })).status).toBe(429);
    expect(sqlite.prepare("SELECT COUNT(*) AS total FROM query_events").get()).toEqual({ total: 0 });
  });

  it("increments normalized duplicate queries, updates recency and exposes occurrence counts without changing pagination totals", async () => {
    const { cookie } = await account(true);
    let now = 1800000000000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const resolve = (input: string, headers: Record<string, string> = { cookie }) => app.request("/api/magnets/resolve", {
      method: "POST", headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ magnet: input })
    });
    try {
      expect((await resolve(magnet)).status).toBe(200);
      now++;
      const hash = "7c1da06ef6898eaf9cabf879e44450417f5ae63f";
      expect((await resolve(`magnet:?xt=urn:btih:${hash.toUpperCase()}&dn=Another-name`)).status).toBe(200);
      now++;
      await resolve(`magnet:?xt=urn:btih:${"b".repeat(40)}`);
      now++;
      await resolve(magnet);
      const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
      const history = await get("/api/me/history?pageSize=1");
      expect(history).toMatchObject({ total: 2, totalPages: 2, items: [{ queryCount: 3, queriedAt: now, source: "cache", data: { infoHash: hash } }] });
      const queries = await get(`/api/admin/queries?search=${hash}`);
      expect(queries).toMatchObject({ total: 1, items: [{ queryCount: 3, queriedAt: now, status: "ok", source: "cache" }] });
      const before = sqlite.prepare("SELECT * FROM query_events ORDER BY id").all();
      for (const scope of ["admin", "me"]) {
        expect((await app.request(`/api/${scope}/magnets/resolve`, {
          method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ magnet })
        })).status).toBe(200);
      }
      expect(sqlite.prepare("SELECT * FROM query_events ORDER BY id").all()).toEqual(before);
      for (const ip of ["1.1.1.1", "1.1.1.1", "2.2.2.2"]) {
        await resolve(magnet, { "x-forwarded-for": ip });
      }
      expect(await get(`/api/admin/queries?search=${hash}`)).toMatchObject({ total: 3 });
      expect(await get("/api/me/history")).toMatchObject({ total: 2, items: [expect.objectContaining({ queryCount: 3 }), expect.objectContaining({ queryCount: 1 })] });
      expect(await get("/api/admin/stats")).toMatchObject({ stats: { queries: 7 } });
    } finally {
      clock.mockRestore();
    }
  });

  it("atomically counts simultaneous cache hits and includes failed queries without bypassing quotas", async () => {
    const { cookie } = await account(true);
    const options = { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ magnet }) };
    vi.mocked(client.resolve).mockRejectedValueOnce(new Error("upstream down"));
    expect((await app.request("/api/magnets/resolve", options)).status).toBe(502);
    const replies = await Promise.all(Array.from({ length: 8 }, () => app.request("/api/magnets/resolve", options)));
    expect(replies.every((reply) => reply.status === 200)).toBe(true);
    expect(sqlite.prepare("SELECT query_count,status,source FROM query_events").all()).toEqual([{ query_count: 9, status: "error", source: "cache" }]);
    const { SETTING_KEYS, setSetting } = await import("./settings");
    setSetting(createDatabase(sqlite), SETTING_KEYS.userRateLimitPerHour, "9");
    expect((await app.request("/api/magnets/resolve", options)).status).toBe(429);
    expect(sqlite.prepare("SELECT SUM(query_count) AS total FROM query_events").get()).toEqual({ total: 9 });
  });

  function seedLibrary(userId: string, count = 65) {
    const metadata = sqlite.prepare("INSERT INTO magnet_metadata (info_hash,status,name,fetched_at,expires_at,updated_at) VALUES (?,'ok',?,1,9999999999999,1)");
    const query = sqlite.prepare("INSERT INTO query_events (id,user_id,actor_key,info_hash,status,source,created_at) VALUES (?,?,?,?,'ok','cache',1700000000000)");
    const favorite = sqlite.prepare("INSERT INTO favorites (user_id,info_hash,created_at) VALUES (?,?,1700000000000)");
    for (let i = 0; i < count; i++) {
      const hash = i.toString(16).padStart(40, "0");
      metadata.run(hash, i === 0 ? "literal%_resource" : `${i % 2 ? "Beta" : "Alpha"} resource ${i}`);
      query.run(`fixture-${i}`, userId, `user:${userId}`, hash);
      favorite.run(userId, hash);
    }
  }

  it.each(["history", "favorites"])("paginates and searches all personal %s with stable order and user isolation", async (kind) => {
    const { cookie, user } = await account();
    seedLibrary(user.id);
    sqlite.prepare("INSERT INTO users (id,email,password_hash,role,created_at) VALUES ('other','other@test.local','unused','user',1)").run();
    sqlite.prepare("INSERT INTO favorites VALUES ('other',?,1)").run("0".repeat(40));
    sqlite.prepare("INSERT INTO query_events (id,user_id,actor_key,info_hash,status,source,created_at) VALUES ('other','other','user:other',?,'ok','cache',1)").run("0".repeat(40));
    const get = async (query: string) => (await app.request(`/api/me/${kind}?${query}`, { headers: { cookie } })).json();
    const first = await get("pageSize=50");
    const last = await get("pageSize=50&page=2");
    expect(first).toMatchObject({ page: 1, total: 65, totalPages: 2, pageSize: 50 });
    expect(first.items).toHaveLength(50);
    expect(last.items).toHaveLength(15);
    expect(first.items[0].data.infoHash).toBe((64).toString(16).padStart(40, "0"));
    expect(new Set([...first.items, ...last.items].map((item: { id: string }) => item.id)).size).toBe(65);
    expect(await get("search=alpha&pageSize=10&page=2")).toMatchObject({ total: 32, totalPages: 4, page: 2 });
    const literal = await get(`search=${encodeURIComponent("%_")}`);
    expect(literal.total).toBe(1);
    expect(literal.items[0].data.name).toBe("literal%_resource");
    expect((await get(`search=${(64).toString(16).padStart(40, "0")}`)).total).toBe(1);
    expect(await get("search=absent&page=999")).toMatchObject({ items: [], total: 0, page: 1, totalPages: 1 });
    expect(await get("page=-1&pageSize=invalid")).toMatchObject({ page: 1, pageSize: 20 });
    expect(await get("page=999&pageSize=999999")).toMatchObject({ page: 1, pageSize: 100 });
  });

  it("paginates safe admin user records and restricts each user's searchable favorites to admins", async () => {
    const { cookie, user } = await account();
    seedLibrary(user.id);
    const path = `/api/admin/users/${user.id}/favorites`;
    for (const endpoint of ["/api/admin/users", path]) {
      expect((await app.request(endpoint)).status).toBe(401);
      expect((await app.request(endpoint, { headers: { cookie } })).status).toBe(403);
    }
    sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
    const insert = sqlite.prepare("INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?,?,'never-return-this','user',1700000000000)");
    for (let i = 0; i < 25; i++) insert.run(`u${i}`, `fixture${i}@test.local`);
    const request = async (url: string) => (await app.request(url, { headers: { cookie } })).json();
    const usersPage = await request("/api/admin/users?pageSize=10&page=2");
    expect(usersPage).toMatchObject({ total: 26, page: 2, totalPages: 3 });
    expect(usersPage.items).toHaveLength(10);
    expect(usersPage.items[0].id).toBe("u15");
    expect(JSON.stringify(usersPage)).not.toContain("password");
    const member = await request(`/api/admin/users?search=${encodeURIComponent(user.email)}`);
    expect(member.total).toBe(1);
    expect(member.items[0].favoriteCount).toBe(65);
    const favoritesPage = await request(`${path}?search=alpha&pageSize=10&page=2`);
    expect(favoritesPage).toMatchObject({ total: 32, page: 2, totalPages: 4, user: { id: user.id } });
    expect(favoritesPage.items).toHaveLength(10);
    expect(JSON.stringify(favoritesPage)).not.toContain("password");
    expect(await request("/api/admin/users/u0/favorites")).toMatchObject({ total: 0, items: [] });
    expect((await app.request("/api/admin/users/missing/favorites", { headers: { cookie } })).status).toBe(404);
  });

  it("searches recent queries by resource name, hash, username and guest with filtered totals", async () => {
    const { cookie, user } = await account(true);
    seedLibrary(user.id);
    sqlite.prepare("INSERT INTO query_events (id,user_id,actor_key,info_hash,status,source,created_at) VALUES ('guest',NULL,'guest:test',?,'error','error',2)").run("f".repeat(40));
    const get = async (search: string) => (await app.request(`/api/admin/queries?pageSize=10&search=${encodeURIComponent(search)}`, { headers: { cookie } })).json();
    expect(await get("alpha")).toMatchObject({ total: 32, totalPages: 4 });
    expect(await get(user.email)).toMatchObject({ total: 65, totalPages: 7 });
    expect(await get("游客")).toMatchObject({ total: 1, items: [expect.objectContaining({ id: "guest" })] });
    expect(await get("f".repeat(40))).toMatchObject({ total: 1 });
    expect(await get("%_")).toMatchObject({ total: 1 });
    expect(await get("' OR 1=1 --")).toMatchObject({ total: 0, items: [] });
  });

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
        i.toString(16).padStart(40, "0"),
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
      infoHash: (24).toString(16).padStart(40, "0"),
      queryCount: 1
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

  it("lets only admins delete the selected suggestion and returns 404 when it is missing", async () => {
    const { cookie, user } = await account();
    for (const id of ["delete-me", "keep-me"]) {
      sqlite.prepare("INSERT INTO suggestions(id,user_id,actor_key,content,created_at) VALUES (?,?,?, ?,1)")
        .run(id, user.id, `user:${user.id}`, `Feedback ${id}`);
    }
    const path = "/api/admin/suggestions/delete-me";
    expect((await app.request(path, { method: "DELETE" })).status).toBe(401);
    expect((await app.request(path, { method: "DELETE", headers: { cookie } })).status).toBe(403);
    expect(sqlite.prepare("SELECT COUNT(*) AS total FROM suggestions").get()).toEqual({ total: 2 });
    sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
    const deleted = await app.request(path, { method: "DELETE", headers: { cookie } });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ ok: true });
    const listed = await (await app.request("/api/admin/suggestions", { headers: { cookie } })).json();
    expect(listed.items.map((item: { id: string }) => item.id)).toEqual(["keep-me"]);
    const missing = await app.request(path, { method: "DELETE", headers: { cookie } });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "SUGGESTION_NOT_FOUND" });
    expect(sqlite.prepare("SELECT COUNT(*) AS total FROM users").get()).toEqual({ total: 1 });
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
