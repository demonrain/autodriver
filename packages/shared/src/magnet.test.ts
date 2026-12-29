import { describe, expect, it } from "vitest";
import { normalizeInfoHash, parseMagnetLink, parseBatchInput } from "./magnet";

describe("batch input", () => {
  it("deduplicates normalized hashes across URI, hex and base32 forms", () => {
    const hash = "a".repeat(40);
    const parsed = parseBatchInput(
      ` ${hash.toUpperCase()} \r\nmagnet:?xt=urn:btih:${hash}&dn=duplicate\n\n${"V".repeat(32)}`
    );
    expect(parsed.magnets).toEqual([
      `magnet:?xt=urn:btih:${hash}`,
      `magnet:?xt=urn:btih:${normalizeInfoHash("V".repeat(32))}`
    ]);
    expect(parsed.duplicateCount).toBe(1);
    expect(parsed.invalidLines).toEqual([]);
  });
  it("reports original line numbers for invalid entries", () => {
    const parsed = parseBatchInput(
      `\ninvalid\n${"b".repeat(40)}\nhttps://example.com`
    );
    expect(parsed.invalidLines).toEqual([2, 4]);
    expect(parsed.magnets).toHaveLength(1);
  });
});

describe("magnet helpers", () => {
  it("extracts lowercase btih hash and display name from a magnet link", () => {
    const parsed = parseMagnetLink(
      "magnet:?xt=urn:btih:7C1DA06EF6898EAF9CABF879E44450417F5AE63F&dn=ROYD-327-C"
    );

    expect(parsed.infoHash).toBe("7c1da06ef6898eaf9cabf879e44450417f5ae63f");
    expect(parsed.displayName).toBe("ROYD-327-C");
  });

  it("rejects values without a btih identifier", () => {
    expect(() => parseMagnetLink("https://example.com/file.torrent")).toThrow(
      "MAGNET_INVALID"
    );
  });

  it("accepts bare hex info-hash as magnet input", () => {
    const parsed = parseMagnetLink("709314680ed7fdec766e5d11441295d2e01a9251");
    expect(parsed.infoHash).toBe("709314680ed7fdec766e5d11441295d2e01a9251");
  });

  it("normalizes info hashes and rejects invalid hash text", () => {
    expect(normalizeInfoHash("ABCDEF0123456789ABCDEF0123456789ABCDEF01")).toBe(
      "abcdef0123456789abcdef0123456789abcdef01"
    );
    expect(() => normalizeInfoHash("not-a-hash")).toThrow("HASH_INVALID");
  });
});
