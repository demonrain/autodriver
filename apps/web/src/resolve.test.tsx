import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";
import { resolveLink } from "./resolve";
import { resolveMagnetFromBrowser } from "./whatslinkClient";

vi.mock("./whatslinkClient", () => ({ resolveMagnetFromBrowser: vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(resolveMagnetFromBrowser).mockReset();
});

describe("shared resolver", () => {
  it("respects disabled previews even when falling back to the browser", async () => {
    vi.spyOn(api, "adminResolveMagnet").mockRejectedValue(
      new ApiError("WHATSLINK_UNAVAILABLE", 502, { screenshotsEnabled: false })
    );
    vi.mocked(resolveMagnetFromBrowser).mockResolvedValue({
      infoHash: "a".repeat(40),
      status: "ok",
      name: "Test",
      type: "VIDEO",
      fileType: "video",
      count: 1,
      size: 10,
      score: 0,
      fetchedAt: 0,
      expiresAt: 1,
      screenshots: [{ time: 0, screenshot: "https://example.com/frame" }]
    });
    const result = await resolveLink("a".repeat(40), "admin");
    expect(result.source).toBe("client");
    expect(result.screenshotsEnabled).toBe(false);
    expect(result.data.screenshots).toEqual([]);
  });
  it("does not use the browser fallback to bypass authentication or quotas", async () => {
    for (const status of [401, 403, 429]) {
      vi.spyOn(api, "resolveMagnet").mockRejectedValue(
        new ApiError("RATE_LIMITED", status, {})
      );
      await expect(resolveLink("a".repeat(40))).rejects.toBeInstanceOf(
        ApiError
      );
    }
    expect(resolveMagnetFromBrowser).not.toHaveBeenCalled();
  });
});
