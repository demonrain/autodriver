import type { MagnetMetadataDto } from "../../../packages/shared/src";
import { ApiError, api } from "./api";
import { resolveMagnetFromBrowser } from "./whatslinkClient";

export type Resolution = {
  source: "cache" | "upstream" | "client";
  screenshotsEnabled: boolean;
  data: MagnetMetadataDto;
};

export async function resolveLink(
  magnet: string,
  mode: "query" | "admin" | "review" = "query"
): Promise<Resolution> {
  let screenshotsEnabled = true;
  try {
    const response = await (mode === "admin"
      ? api.adminResolveMagnet(magnet)
      : mode === "review"
        ? api.reviewMagnet(magnet)
        : api.resolveMagnet(magnet));
    screenshotsEnabled = response.screenshotsEnabled;
    if (response.data.status !== "error") return response;
    throw new ApiError("WHATSLINK_UNAVAILABLE", 502, response);
  } catch (error) {
    if (
      !(error instanceof ApiError) ||
      error.message !== "WHATSLINK_UNAVAILABLE"
    )
      throw error;
    const payload = error.payload as { screenshotsEnabled?: boolean } | null;
    screenshotsEnabled = payload?.screenshotsEnabled ?? screenshotsEnabled;
    try {
      const data = await resolveMagnetFromBrowser(magnet);
      if (data.status === "error") throw error;
      return {
        source: "client",
        screenshotsEnabled,
        data: {
          ...data,
          screenshots: screenshotsEnabled ? data.screenshots : []
        }
      };
    } catch {
      throw error;
    }
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      UNAUTHENTICATED: "请先登录",
      AUTH_INVALID: "邮箱或密码不正确",
      MAGNET_INVALID: "磁力链接格式不正确",
      REQUEST_INVALID: "请检查输入内容",
      RATE_LIMITED: "查询过于频繁，请稍后再试",
      WHATSLINK_UNAVAILABLE: "上游查询暂时不可用，请稍后重试",
      MAGNET_NOT_FOUND: "还没有这条资源的记录",
      API_UNAVAILABLE: "后端接口暂时不可用",
      USER_NOT_FOUND: "用户不存在",
      SUGGESTION_NOT_FOUND: "这条建议已被删除，请刷新列表",
      FORBIDDEN: "需要管理员权限"
    };
    return messages[error.message] ?? error.message;
  }
  return "请求失败，请稍后重试";
}
