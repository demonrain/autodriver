import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureSchema } from "./index";

describe("query aggregation migration", () => {
  let sqlite: Database.Database;
  beforeEach(() => {
    sqlite = new Database(":memory:");
    sqlite.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      INSERT INTO users VALUES ('one','one@test.local','unused','user',1);
      INSERT INTO users VALUES ('two','two@test.local','unused','user',1);
      CREATE TABLE query_events (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        actor_key TEXT NOT NULL, info_hash TEXT NOT NULL,
        status TEXT NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL
      );
    `);
  });
  afterEach(() => sqlite.close());

  it("consolidates legacy duplicates by actor and hash, keeps the latest result and preserves totals on restart", () => {
    sqlite.exec(`
      INSERT INTO query_events VALUES
        ('old','one','user:one','a','ok','upstream',10),
        ('middle','one','user:one','a','ok','cache',20),
        ('latest','one','user:one','a','error','error',20),
        ('other-user','two','user:two','a','ok','cache',10),
        ('guest-old',NULL,'guest:1','a','unknown','upstream',10),
        ('guest-new',NULL,'guest:1','a','ok','cache',30),
        ('other-guest',NULL,'guest:2','a','ok','cache',10),
        ('other-hash','one','user:one','b','unknown','upstream',15);
    `);
    ensureSchema(sqlite);
    const rows = () => sqlite.prepare("SELECT * FROM query_events ORDER BY id").all();
    const snapshot = rows();
    expect(snapshot).toHaveLength(5);
    expect(sqlite.prepare("SELECT SUM(query_count) AS total FROM query_events").get()).toEqual({ total: 8 });
    expect(sqlite.prepare("SELECT * FROM query_events WHERE id='latest'").get()).toMatchObject({
      user_id: "one", actor_key: "user:one", query_count: 3,
      status: "error", source: "error", created_at: 20
    });
    expect(sqlite.prepare("SELECT query_count FROM query_events WHERE id='guest-new'").get()).toEqual({ query_count: 2 });
    ensureSchema(sqlite);
    expect(rows()).toEqual(snapshot);
    expect(() => sqlite.prepare("INSERT INTO query_events (id,actor_key,info_hash,status,source,created_at) VALUES ('duplicate','guest:1','a','ok','cache',99)").run()).toThrow(/UNIQUE/);
    // Deleting an account must not merge its history with another account or guest.
    sqlite.prepare("DELETE FROM users WHERE id='one'").run();
    ensureSchema(sqlite);
    expect(rows()).toHaveLength(5);
    expect(sqlite.prepare("SELECT user_id, query_count FROM query_events WHERE id='latest'").get()).toEqual({ user_id: null, query_count: 3 });
    expect(sqlite.pragma("quick_check", { simple: true })).toBe("ok");
  });

  it("sums existing counters when consolidating a database with the count column already present", () => {
    sqlite.exec(`
      ALTER TABLE query_events ADD COLUMN query_count INTEGER NOT NULL DEFAULT 1;
      INSERT INTO query_events VALUES
        ('old','one','user:one','a','ok','upstream',10,4),
        ('new','one','user:one','a','ok','cache',20,3);
    `);
    ensureSchema(sqlite);
    expect(sqlite.prepare("SELECT id,query_count FROM query_events").all()).toEqual([{ id: "new", query_count: 7 }]);
    ensureSchema(sqlite);
    expect(sqlite.prepare("SELECT query_count FROM query_events").get()).toEqual({ query_count: 7 });
  });
});
