import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, EyeOff, Images } from "lucide-react";
import type { ScreenshotPreview } from "../../../packages/shared/src";
import { Dialog } from "./Dialog";

export function PreviewGallery({
  screenshots,
  infoHash
}: {
  screenshots: ScreenshotPreview[];
  infoHash: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    setRevealed(false);
    setSelected(null);
  }, [infoHash]);
  useEffect(() => {
    if (selected === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const delta = event.key === "ArrowLeft" ? -1 : 1;
        setSelected((index) =>
          index === null
            ? null
            : (index + delta + screenshots.length) % screenshots.length
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, screenshots.length]);
  return (
    <div className="screenshots">
      <div className="screenshots-head">
        <span>
          <Images size={17} /> 截图预览 <small>{screenshots.length} 帧</small>
        </span>
        <button
          className="link-button"
          onClick={() => setRevealed((value) => !value)}
        >
          {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
          {revealed ? "隐藏预览" : "显示全部预览"}
        </button>
      </div>
      <div className="screenshot-grid">
        {screenshots.map((item, index) => (
          <button
            className={`screenshot-frame ${revealed ? "revealed" : ""}`}
            key={`${item.screenshot}-${index}`}
            aria-label={
              revealed ? `放大第 ${index + 1} 帧` : `显示第 ${index + 1} 帧`
            }
            onClick={() => {
              if (revealed) setSelected(index);
              else setRevealed(true);
            }}
          >
            <img
              src={item.screenshot}
              alt={`预览帧 ${index + 1}`}
              loading="lazy"
            />
            <span className="frame-caption">
              {String(index + 1).padStart(2, "0")}{" "}
              <span>{formatTime(item.time)}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="preview-note">
        已展示接口返回的全部预览帧。显示预览后，点击图片可放大查看。
      </p>
      {selected !== null && screenshots[selected] ? (
        <Dialog
          title={`预览 ${selected + 1} / ${screenshots.length}`}
          onClose={() => setSelected(null)}
          className="image-dialog"
        >
          <img
            className="full-preview"
            src={screenshots[selected].screenshot}
            alt={`预览帧 ${selected + 1}`}
          />
          <div className="gallery-controls">
            <button
              className="secondary-button"
              disabled={screenshots.length < 2}
              onClick={() =>
                setSelected(
                  (selected - 1 + screenshots.length) % screenshots.length
                )
              }
            >
              <ChevronLeft size={18} />
              上一帧
            </button>
            <span>{formatTime(screenshots[selected].time)}</span>
            <button
              className="secondary-button"
              disabled={screenshots.length < 2}
              onClick={() => setSelected((selected + 1) % screenshots.length)}
            >
              下一帧
              <ChevronRight size={18} />
            </button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function formatTime(value: number) {
  const seconds = Math.max(0, Math.floor(value));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours ? `${hours}:` : ""}${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
