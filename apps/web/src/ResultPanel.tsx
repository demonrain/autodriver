import { useState } from "react";
import { Heart, ThumbsDown, ThumbsUp, Trophy } from "lucide-react";
import type {
  MagnetMetadataDto,
  SafeUserDto
} from "../../../packages/shared/src";
import { api } from "./api";
import { errorMessage } from "./resolve";
import { formatBytes, formatScore } from "./format";
import { PreviewGallery } from "./PreviewGallery";

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function ResultPanel(props: {
  result: MagnetMetadataDto;
  source: "cache" | "upstream" | "client" | null;
  screenshotsEnabled: boolean;
  user: SafeUserDto | null;
  onResultChange: (value: MagnetMetadataDto | null) => void;
  onScoreChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [voting, setVoting] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState("");
  const result = props.result;

  async function toggleFavorite() {
    if (!props.user) return;
    setSaving(true);
    try {
      if (result.isFavorite) {
        await api.removeFavorite(result.infoHash);
      } else {
        await api.addFavorite(result.infoHash);
      }
      props.onResultChange({ ...result, isFavorite: !result.isFavorite });
    } catch (error) {
      setFeedbackStatus(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function submitFeedback(vote: "up" | "down") {
    setVoting(true);
    setFeedbackStatus("");
    try {
      const response = await api.submitFeedback(result.infoHash, vote);
      props.onResultChange(response.data);
      props.onScoreChanged();
      if (response.data.myVote === 1) {
        setFeedbackStatus("已记正反馈：牌没有问题");
      } else if (response.data.myVote === -1) {
        setFeedbackStatus("已记负反馈：给我擦皮鞋");
      } else {
        setFeedbackStatus("已取消本次反馈");
      }
    } catch (error) {
      setFeedbackStatus(errorMessage(error));
    } finally {
      setVoting(false);
    }
  }

  const emptyPreviewText = props.screenshotsEnabled
    ? "没有可展示的截图预览"
    : "管理员已关闭预览";

  return (
    <article className="result-panel">
      <div className="result-head">
        <div>
          <span className={`status-dot ${result.status}`}>
            {result.status === "ok"
              ? "已识别"
              : result.status === "unknown"
                ? "未识别"
                : "查询异常"}
          </span>
          <h2>{result.name || "未命名磁力资源"}</h2>
          <p>{result.infoHash}</p>
        </div>
        <button
          className="secondary-button"
          disabled={!props.user || saving}
          onClick={toggleFavorite}
          title={props.user ? "收藏或取消收藏" : "登录后可收藏"}
        >
          <Heart size={17} fill={result.isFavorite ? "currentColor" : "none"} />
          {result.isFavorite ? "已收藏" : "收藏"}
        </button>
      </div>
      <div className="metadata-strip">
        <Metric label="大小" value={formatBytes(result.size)} />
        <Metric label="文件数" value={String(result.count)} />
        <Metric label="类型" value={result.fileType || result.type || "-"} />
        <Metric
          label="来源"
          value={
            props.source === "cache"
              ? "缓存"
              : props.source === "client"
                ? "浏览器直连"
                : "上游"
          }
        />
      </div>
      <div className="score-strip">
        <div className="score-badge">
          <Trophy size={16} />
          <span>当前得分</span>
          <strong
            className={
              (result.score ?? 0) > 0
                ? "positive"
                : (result.score ?? 0) < 0
                  ? "negative"
                  : ""
            }
          >
            {formatScore(result.score)}
          </strong>
        </div>
        <div className="feedback-actions">
          <button
            className={`feedback-button up ${result.myVote === 1 ? "active" : ""}`}
            disabled={voting}
            onClick={() => submitFeedback("up")}
          >
            <ThumbsUp size={16} />
            牌没有问题
          </button>
          <button
            className={`feedback-button down ${result.myVote === -1 ? "active" : ""}`}
            disabled={voting}
            onClick={() => submitFeedback("down")}
          >
            <ThumbsDown size={16} />
            给我擦皮鞋
          </button>
        </div>
        {feedbackStatus ? (
          <span className="inline-status">{feedbackStatus}</span>
        ) : null}
      </div>
      {props.screenshotsEnabled && result.screenshots.length > 0 ? (
        <PreviewGallery
          screenshots={result.screenshots}
          infoHash={result.infoHash}
        />
      ) : (
        <div className="no-preview">{emptyPreviewText}</div>
      )}
    </article>
  );
}
