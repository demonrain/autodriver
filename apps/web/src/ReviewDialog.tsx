import { useEffect, useState } from "react";
import type { SafeUserDto } from "../../../packages/shared/src";
import { Dialog } from "./Dialog";
import { ResultPanel } from "./ResultPanel";
import { resolveLink, errorMessage, type Resolution } from "./resolve";

export function ReviewDialog({
  magnet,
  user,
  mode = "admin",
  onScoreChanged,
  onClose
}: {
  magnet: string;
  user: SafeUserDto;
  mode?: "admin" | "review";
  onScoreChanged?: () => void;
  onClose: () => void;
}) {
  const [resolution, setResolution] = useState<Resolution | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError("");
    setResolution(null);
    resolveLink(magnet, mode)
      .then((data) => {
        if (!cancelled) setResolution(data);
      })
      .catch((error) => {
        if (!cancelled) setError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [magnet, mode, attempt]);
  return (
    <Dialog
      title={mode === "admin" ? "一键验牌" : "让我康康"}
      description="快速查看资源与预览，不计入最近查询和个人查询历史。"
      onClose={onClose}
    >
      <code className="review-link">{magnet}</code>
      {busy ? (
        <div className="loading-result" role="status">
          <span className="spinner" />
          正在获取资源信息与预览…
        </div>
      ) : null}
      {error ? (
        <div className="error-banner" role="alert">
          {error}
          <button
            className="secondary-button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            重试
          </button>
        </div>
      ) : null}
      {!busy && resolution ? (
        <ResultPanel
          key={resolution.data.infoHash}
          result={resolution.data}
          source={resolution.source}
          screenshotsEnabled={resolution.screenshotsEnabled}
          user={user}
          onResultChange={(data) => {
            if (data) setResolution({ ...resolution, data });
          }}
          onScoreChanged={onScoreChanged ?? (() => undefined)}
        />
      ) : null}
    </Dialog>
  );
}
