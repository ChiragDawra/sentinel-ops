import { useEffect, useRef, useState } from "react";
import { Play, Pause, RotateCcw, Square, Maximize2, PenLine, Check, Undo2 } from "lucide-react";
import { runtime } from "@/runtime/runtime";
import { DEFAULT_ZONE, type Point, type ThreatLevel, type TrackSnapshot } from "@/engine/types";
import { getState, saveSettings, useSentinel } from "@/store/sentinelStore";
import SourceControls from "./SourceControls";

const LEVEL_COLOR: Record<ThreatLevel, string> = {
  LOW: "hsl(199, 89%, 58%)",
  MEDIUM: "hsl(38, 92%, 55%)",
  HIGH: "hsl(0, 78%, 58%)",
};

function formatTime(sec: number): string {
  if (!Number.isFinite(sec)) return "--:--";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

interface VideoPanelProps {
  /** Hide the zone editor, for the overview page. */
  compact?: boolean;
}

/**
 * Live view of the current source with the pipeline's output drawn on top:
 * the restricted zone, a box and label per tracked object, its trail, and
 * where the filter expects it to be over the next second.
 */
const VideoPanel = ({ compact = false }: VideoPanelProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const source = useSentinel((s) => s.source);
  const live = useSentinel((s) => s.live);
  const zone = useSentinel((s) => s.settings.zone);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Point[]>([]);
  const drawState = useRef({ editing, draft, zone });
  drawState.current = { editing, draft, zone };

  const draw = useRef(() => {
    const canvas = canvasRef.current;
    const frame = runtime.frame;
    if (!canvas || !frame) return;
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(frame, 0, 0);
    const { editing: ed, draft: dr, zone: z } = drawState.current;
    drawZone(ctx, canvas.width, canvas.height, ed ? dr : z, ed);
    if (runtime.active) drawTracks(ctx, canvas.width, canvas.height, getState().live.tracks);
  }).current;

  useEffect(() => {
    draw();
    return runtime.onFrame(draw);
  }, [draw]);

  // Redraw when the zone or the draft changes, even while nothing is playing.
  useEffect(() => {
    draw();
  }, [editing, draft, zone, draw]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!editing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setDraft((d) => [...d, { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height }]);
  };

  const saveZone = () => {
    if (draft.length >= 3) saveSettings({ ...getState().settings, zone: draft });
    setEditing(false);
  };

  const duration = live.duration;
  const progress = duration ? Math.min(1, live.mediaTime / duration) : 0;
  const isPlaying = source.status === "running";
  const idle = source.kind === null;
  const frame = runtime.frame;

  return (
    <div className="bg-background-elevated border border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-border-subtle">
        <div className="flex items-center gap-4">
          <p className="text-system-label">VIDEO FEED</p>
          {!idle && (
            <div className="flex items-center gap-2">
              <div
                className={`w-1.5 h-1.5 rounded-full ${isPlaying ? "bg-destructive animate-pulse" : "bg-foreground-subtle"}`}
              />
              <span className="text-xs text-foreground-muted">
                {source.kind === "camera" && isPlaying ? "LIVE" : source.status.toUpperCase()}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 text-foreground-subtle">
          <span className="text-xs font-mono truncate max-w-[220px]" title={source.name}>
            {idle ? "NO SOURCE" : source.name}
          </span>
          {!idle && frame && (
            <>
              <span className="text-xs">|</span>
              <span className="text-xs font-mono">
                {frame.width}×{frame.height}
              </span>
              <span className="text-xs">|</span>
              <span className="text-xs font-mono">{live.processingFps} FPS</span>
            </>
          )}
        </div>
      </div>

      <div ref={wrapRef} className="relative bg-background-surface">
        <canvas
          ref={canvasRef}
          onClick={onCanvasClick}
          className={`block w-full h-auto ${editing ? "cursor-crosshair" : ""}`}
          aria-label="Video feed with detection overlays"
        />

        {idle && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="grid-overlay absolute inset-0 opacity-20 pointer-events-none" />
            <p className="relative text-sm text-foreground-muted">Choose a source to start detection and tracking.</p>
            <div className="relative">
              <SourceControls />
            </div>
          </div>
        )}

        {source.status === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/60">
            <p className="text-sm text-foreground-muted">Preparing the source and learning the background…</p>
          </div>
        )}

        {source.status === "error" && source.error && (
          <div className="absolute bottom-3 left-3 right-14 px-3 py-2 bg-destructive/15 border border-destructive/40 text-xs text-destructive">
            {source.error}
          </div>
        )}

        {editing && (
          <div className="absolute top-3 left-3 px-2 py-1 bg-background/85 text-xs text-foreground">
            Click to place the corners of the restricted zone ({draft.length} placed, 3 or more needed)
          </div>
        )}

        {!idle && (
          <div className="absolute bottom-3 left-3 px-2 py-1 bg-background/80 text-xs font-mono text-foreground-muted">
            {source.kind === "camera" ? new Date().toLocaleTimeString() : formatTime(live.mediaTime)}
            {" · "}
            {live.tracks.length} tracked
          </div>
        )}

        <button
          className="absolute bottom-3 right-3 p-2 bg-background/80 hover:bg-background transition-colors"
          onClick={() => wrapRef.current?.requestFullscreen?.()}
          aria-label="Full screen"
        >
          <Maximize2 className="w-4 h-4 text-foreground-muted" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-border-subtle">
        <div className="flex items-center gap-1">
          <button
            onClick={() => void runtime.restart()}
            disabled={idle || source.kind === "camera"}
            className="p-2 hover:bg-background-surface transition-colors disabled:opacity-30"
            aria-label="Restart"
          >
            <RotateCcw className="w-4 h-4 text-foreground-muted" />
          </button>
          <button
            onClick={() => runtime.togglePause()}
            disabled={idle}
            className="p-2 hover:bg-background-surface transition-colors disabled:opacity-30"
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? <Pause className="w-4 h-4 text-foreground-muted" /> : <Play className="w-4 h-4 text-foreground-muted" />}
          </button>
          <button
            onClick={() => runtime.stop()}
            disabled={idle}
            className="p-2 hover:bg-background-surface transition-colors disabled:opacity-30"
            aria-label="Stop"
          >
            <Square className="w-4 h-4 text-foreground-muted" />
          </button>
        </div>

        <div
          className={`flex-1 mx-4 min-w-[120px] py-2 ${duration ? "cursor-pointer" : ""}`}
          onClick={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            runtime.seek((e.clientX - rect.left) / rect.width);
          }}
          role="slider"
          aria-label="Timeline"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <div className="h-1 bg-background-surface relative">
            <div className="absolute left-0 top-0 h-full bg-primary" style={{ width: `${progress * 100}%` }} />
            {duration ? (
              <div className="absolute top-0 w-2 h-2 -mt-0.5 -ml-1 bg-primary rounded-full" style={{ left: `${progress * 100}%` }} />
            ) : null}
          </div>
        </div>

        <span className="text-xs text-foreground-muted font-mono">
          {source.kind === "camera" ? "LIVE" : `${formatTime(live.mediaTime)} / ${formatTime(duration ?? NaN)}`}
        </span>

        {!compact && (
          <div className="flex items-center gap-1 ml-2">
            {editing ? (
              <>
                <button
                  onClick={() => setDraft((d) => d.slice(0, -1))}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-foreground-muted hover:text-foreground"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </button>
                <button
                  onClick={saveZone}
                  disabled={draft.length < 3}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-primary disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5" /> Save zone
                </button>
                <button onClick={() => setEditing(false)} className="px-2 py-1 text-xs text-foreground-muted">
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    setDraft([]);
                    setEditing(true);
                  }}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-foreground-muted hover:text-foreground"
                >
                  <PenLine className="w-3.5 h-3.5" /> Draw zone
                </button>
                <button
                  onClick={() => saveSettings({ ...getState().settings, zone: DEFAULT_ZONE })}
                  className="px-2 py-1 text-xs text-foreground-subtle hover:text-foreground"
                >
                  Reset zone
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

function drawZone(ctx: CanvasRenderingContext2D, w: number, h: number, zone: Point[], editing: boolean) {
  if (zone.length === 0) return;
  ctx.save();
  ctx.beginPath();
  zone.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * w, p.y * h) : ctx.lineTo(p.x * w, p.y * h)));
  if (zone.length >= 3) ctx.closePath();
  ctx.fillStyle = editing ? "rgba(56, 189, 248, 0.12)" : "rgba(239, 68, 68, 0.10)";
  if (zone.length >= 3) ctx.fill();
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = Math.max(1, w / 640);
  ctx.strokeStyle = editing ? "rgba(56, 189, 248, 0.9)" : "rgba(239, 68, 68, 0.75)";
  ctx.stroke();
  ctx.setLineDash([]);
  if (editing) {
    ctx.fillStyle = "rgba(56, 189, 248, 1)";
    for (const p of zone) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, Math.max(3, w / 240), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (zone.length >= 3) {
    const top = zone.reduce((a, b) => (b.y < a.y ? b : a));
    ctx.font = `${Math.max(10, Math.round(w / 80))}px ui-monospace, monospace`;
    ctx.fillStyle = "rgba(239, 68, 68, 0.9)";
    ctx.fillText("RESTRICTED ZONE", top.x * w + 4, top.y * h - 6);
  }
  ctx.restore();
}

function drawTracks(ctx: CanvasRenderingContext2D, w: number, h: number, tracks: TrackSnapshot[]) {
  const scale = Math.max(1, w / 640);
  ctx.save();
  for (const tr of tracks) {
    const color = LEVEL_COLOR[tr.threat.level];
    if (tr.history.length > 1) {
      ctx.beginPath();
      tr.history.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * w, p.y * h) : ctx.lineTo(p.x * w, p.y * h)));
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.5 * scale;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (tr.predicted.length) {
      ctx.beginPath();
      ctx.moveTo(tr.position.x * w, tr.position.y * h);
      for (const p of tr.predicted) ctx.lineTo(p.x * w, p.y * h);
      ctx.setLineDash([3 * scale, 3 * scale]);
      ctx.strokeStyle = color;
      ctx.lineWidth = scale;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Padded so a drone a few pixels across still gets a visible box.
    const pad = 4 * scale;
    const bw = Math.max(tr.bbox.w * w + pad * 2, 14 * scale);
    const bh = Math.max(tr.bbox.h * h + pad * 2, 14 * scale);
    const bx = tr.position.x * w - bw / 2;
    const by = tr.position.y * h - bh / 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = (tr.threat.level === "HIGH" ? 2 : 1.25) * scale;
    ctx.strokeRect(bx, by, bw, bh);

    const label = `${tr.id} • ${tr.threat.score} ${tr.threat.verdict}`;
    ctx.font = `${Math.round(9 * scale)}px ui-monospace, monospace`;
    const tw = ctx.measureText(label).width + 6 * scale;
    const ly = by - 13 * scale < 0 ? by + bh + 2 * scale : by - 13 * scale;
    ctx.fillStyle = "rgba(10, 12, 16, 0.75)";
    ctx.fillRect(bx, ly, tw, 12 * scale);
    ctx.fillStyle = color;
    ctx.fillText(label, bx + 3 * scale, ly + 9 * scale);
  }
  ctx.restore();
}

export default VideoPanel;
