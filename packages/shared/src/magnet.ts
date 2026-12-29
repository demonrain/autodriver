export type ParsedMagnetLink = {
  infoHash: string;
  displayName?: string;
};

const HEX_HASH_RE = /^[a-f0-9]{40}$/i;
const BASE32_HASH_RE = /^[a-z2-7]{32}$/i;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BARE_HASH_RE = /^[a-f0-9]{40}$|^[a-z2-7]{32}$/i;

export function normalizeInfoHash(value: string): string {
  const candidate = value.trim();
  if (HEX_HASH_RE.test(candidate)) {
    return candidate.toLowerCase();
  }

  if (BASE32_HASH_RE.test(candidate)) {
    return base32ToHex(candidate);
  }

  throw new Error("HASH_INVALID");
}

export function buildMagnetLink(infoHash: string, name?: string): string {
  let link = `magnet:?xt=urn:btih:${infoHash}`;
  const displayName = name?.trim();
  if (displayName) {
    link += `&dn=${encodeURIComponent(displayName)}`;
  }
  return link;
}

/** Accept full magnet URI or bare info-hash (hex 40 / base32 32). */
export function parseMagnetLink(value: string): ParsedMagnetLink {
  const trimmed = value.trim();

  if (BARE_HASH_RE.test(trimmed)) {
    return { infoHash: normalizeInfoHash(trimmed) };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("MAGNET_INVALID");
  }

  if (url.protocol !== "magnet:") {
    throw new Error("MAGNET_INVALID");
  }

  const xt = url.searchParams
    .getAll("xt")
    .find((item) => item.toLowerCase().startsWith("urn:btih:"));

  if (!xt) {
    throw new Error("MAGNET_INVALID");
  }

  const hashPart = xt.slice("urn:btih:".length);
  const displayName = url.searchParams.get("dn")?.trim() || undefined;

  return {
    infoHash: normalizeInfoHash(hashPart),
    displayName
  };
}

/** Normalize user input into a canonical magnet URI when possible. */
export function canonicalizeMagnetInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  if (BARE_HASH_RE.test(trimmed)) {
    return buildMagnetLink(normalizeInfoHash(trimmed));
  }
  const parsed = parseMagnetLink(trimmed);
  return buildMagnetLink(parsed.infoHash, parsed.displayName);
}

function base32ToHex(value: string): string {
  let bits = "";
  let hex = "";

  for (const char of value.toUpperCase()) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error("HASH_INVALID");
    }
    bits += index.toString(2).padStart(5, "0");
  }

  for (let i = 0; i + 4 <= bits.length; i += 4) {
    hex += Number.parseInt(bits.slice(i, i + 4), 2).toString(16);
  }

  if (!HEX_HASH_RE.test(hex)) {
    throw new Error("HASH_INVALID");
  }

  return hex.toLowerCase();
}

export const BATCH_LIMIT = 20;

/** One link/hash per nonempty line; deduplicate by normalized info hash. */
export function parseBatchInput(value: string) {
  const magnets: string[] = [];
  const invalidLines: number[] = [];
  const seen = new Set<string>();
  let duplicateCount = 0;
  value.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const parsed = parseMagnetLink(line);
      if (seen.has(parsed.infoHash)) {
        duplicateCount += 1;
        return;
      }
      seen.add(parsed.infoHash);
      magnets.push(buildMagnetLink(parsed.infoHash, parsed.displayName));
    } catch {
      invalidLines.push(index + 1);
    }
  });
  return { magnets, invalidLines, duplicateCount };
}
