import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers3,
  RotateCcw,
  Search,
  Square,
} from "lucide-react";
import {
  BATCH_LIMIT,
  parseBatchInput,
  parseMagnetLink,
  type SafeUserDto,
} from "../../../packages/shared/src";
import { ApiError } from "./api";
import { errorMessage, resolveLink, type Resolution } from "./resolve";
import { ResultPanel } from "./ResultPanel";

type BatchItem = {
  id: string;
  magnet: string;
  phase: "queued" | "loading" | "done" | "error";
  resolution?: Resolution;
  error?: string;
};

export function InspectionForm({
  user,
  onScoreChanged,
}: {
  user: SafeUserDto | null;
  onScoreChanged: () => void;
}) {
  const [input, setInput] = useState("");
  const [items, setItems] = useState<BatchItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const stop = useRef(false);
  const mounted = useRef(true);
  const running = useRef(false);
  const parsed = parseBatchInput(input);
  useEffect(() => {
    mounted.current = true;
    return () => {
      stop.current = true;
      mounted.current = false;
    };
  }, []);

  function update(id: string, change: Partial<BatchItem>) {
    if (mounted.current)
      setItems((current) =>
        current.map((item) => (item.id === id ? { ...item, ...change } : item)),
      );
  }

  async function run(queue: BatchItem[]) {
    if (running.current) return;
    running.current = true;
    stop.current = false;
    setBusy(true);
    setStopping(false);
    setMessage("");
    setItems(queue);
    try {
      for (const item of queue) {
        if (stop.current || !mounted.current) break;
        if (item.phase === "done") continue;
        update(item.id, { phase: "loading", error: undefined });
        try {
          const resolution = await resolveLink(item.magnet);
          update(item.id, { phase: "done", resolution });
        } catch (error) {
          update(item.id, { phase: "error", error: errorMessage(error) });
          if (error instanceof ApiError && error.status === 429) {
            stop.current = true;
            if (mounted.current)
              setMessage(
                "已达到查询频率限制，队列已暂停。稍后可继续未完成项。",
              );
          }
        }
      }
    } finally {
      running.current = false;
      if (mounted.current) {
        setBusy(false);
        setStopping(false);
      }
    }
  }

  function start() {
    if (parsed.invalidLines.length) {
      setMessage(
        `第 ${parsed.invalidLines.join("、")} 行格式不正确，请每行填写一个完整磁力链接或 Hash。`,
      );
      return;
    }
    if (!parsed.magnets.length) {
      setMessage("请先输入需要验牌的链接或 Hash。");
      return;
    }
    if (parsed.magnets.length > BATCH_LIMIT) {
      setMessage(`每批最多 ${BATCH_LIMIT} 条，请分批验牌。`);
      return;
    }
    setInput(parsed.magnets.join("\n"));
    setExpanded(null);
    void run(
      parsed.magnets.map((magnet) => ({
        id: parseMagnetLink(magnet).infoHash,
        magnet,
        phase: "queued",
      })),
    );
  }

  const completed = items.filter(
    (item) => item.phase === "done" || item.phase === "error",
  ).length;
  const retryable = items.some(
    (item) => item.phase === "error" || item.phase === "queued",
  );
  const single = items.length === 1 ? items[0] : null;

  function renderResult(item: BatchItem) {
    if (!item.resolution) return null;
    return (
      <ResultPanel
        key={item.id}
        result={item.resolution.data}
        source={item.resolution.source}
        screenshotsEnabled={item.resolution.screenshotsEnabled}
        user={user}
        onScoreChanged={onScoreChanged}
        onResultChange={(data) => {
          if (data)
            update(item.id, {
              resolution: { ...item.resolution!, data },
            });
        }}
      />
    );
  }

  return (
    <div className="inspection-form">
      <div className="batch-tip" id="batch-tip">
        <Layers3 size={18} aria-hidden="true" />
        <span>
          <strong>一条、多条，都在这里验</strong>支持批量验牌，每行一条，最多{" "}
          {BATCH_LIMIT} 条，自动去重。
        </span>
      </div>
      <label className="field-label" htmlFor="magnet-input">
        磁力链接 / Hash <span>支持 40 位或 32 位 Hash 自动补全</span>
      </label>
      <textarea
        id="magnet-input"
        className="batch-input"
        aria-describedby="batch-tip input-caption"
        spellCheck={false}
        value={input}
        disabled={busy}
        maxLength={BATCH_LIMIT * 4096}
        onChange={(event) => setInput(event.target.value)}
        placeholder={
          "粘贴磁力链接，或直接输入 40 位 / 32 位 Hash\n想批量验牌？换行继续粘贴，每行一条即可。"
        }
      />
      <div className="input-caption" id="input-caption">
        <span>
          已识别 {parsed.magnets.length} 条
          {parsed.duplicateCount ? ` · 已去重 ${parsed.duplicateCount} 条` : ""}
        </span>
        <span>逐条查询，沿用账号查询额度</span>
      </div>
      <div className="actions-row query-actions">
        <button
          className="primary-button"
          disabled={busy || !input.trim()}
          onClick={start}
        >
          <Search size={18} />
          {busy
            ? "验牌中…"
            : parsed.magnets.length > 1
              ? `开始验牌（${parsed.magnets.length} 条）`
              : "开始验牌"}
        </button>
        {!busy ? (
          <button
            className="secondary-button"
            onClick={() =>
              setInput(
                "magnet:?xt=urn:btih:7c1da06ef6898eaf9cabf879e44450417f5ae63f&dn=ROYD-327-C",
              )
            }
          >
            填入示例
          </button>
        ) : null}
        {busy ? (
          <button
            className="secondary-button"
            disabled={stopping}
            onClick={() => {
              stop.current = true;
              setStopping(true);
            }}
          >
            <Square size={15} />
            {stopping ? "正在停止" : "停止队列"}
          </button>
        ) : null}
        {!busy && retryable ? (
          <button
            className="secondary-button"
            onClick={() =>
              void run(
                items.map((item) =>
                  item.phase === "done"
                    ? item
                    : { ...item, phase: "queued", error: undefined },
                ),
              )
            }
          >
            <RotateCcw size={15} />
            继续 / 重试未完成项
          </button>
        ) : null}
      </div>
      {message ? (
        <p className="inline-status error-text" role="alert">
          {message}
        </p>
      ) : null}
      {single ? (
        single.resolution ? (
          renderResult(single)
        ) : single.phase === "loading" ? (
          <div className="loading-result" role="status">
            <span className="spinner" />
            正在获取资源信息与预览…
          </div>
        ) : single.error ? (
          <p className="inline-status error-text" role="alert">
            {single.error}
          </p>
        ) : null
      ) : items.length ? (
        <>
          <div className="batch-progress" role="status">
            <span>
              {busy
                ? stopping
                  ? "当前查询完成后停止"
                  : "正在逐条验牌"
                : completed === items.length
                  ? "本批验牌已完成"
                  : "队列已暂停"}
            </span>
            <strong>
              {completed} / {items.length}
            </strong>
          </div>
          <progress
            className="progress-bar"
            value={completed}
            max={items.length}
            aria-label="批量验牌进度"
          />
          <div className="batch-results">
            {items.map((item, index) => (
              <article className={`batch-item ${item.phase}`} key={item.id}>
                <div className="batch-item-head">
                  <span className="batch-index">
                    {item.phase === "done" ? (
                      <CheckCircle2 size={18} />
                    ) : (
                      String(index + 1).padStart(2, "0")
                    )}
                  </span>
                  <div className="batch-item-title">
                    <strong>{item.resolution?.data.name || item.id}</strong>
                    <span>
                      {item.error ||
                        (item.phase === "loading"
                          ? "正在查询…"
                          : item.phase === "queued"
                            ? "等待查询"
                            : item.phase === "error"
                              ? "查询失败"
                              : item.resolution?.data.status === "unknown"
                                ? "暂未识别到资源"
                                : `${item.resolution?.data.screenshots.length ?? 0} 帧预览`)}
                    </span>
                  </div>
                  {item.resolution ? (
                    <button
                      className="icon-button"
                      aria-label={
                        expanded === item.id
                          ? `收起结果 ${index + 1}`
                          : `查看结果 ${index + 1}`
                      }
                      onClick={() =>
                        setExpanded(expanded === item.id ? null : item.id)
                      }
                    >
                      {expanded === item.id ? (
                        <ChevronUp size={18} />
                      ) : (
                        <ChevronDown size={18} />
                      )}
                    </button>
                  ) : item.phase === "loading" ? (
                    <span className="spinner" />
                  ) : null}
                </div>
                {expanded === item.id ? renderResult(item) : null}
              </article>
            ))}
          </div>
        </>
      ) : (
        <div className="batch-empty">
          <Layers3 size={24} />
          <div>
            <strong>先看牌面，再做决定</strong>
            <p>
              文件名、大小、文件数与预览帧，一次看清。多条链接会自动排队查询。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
