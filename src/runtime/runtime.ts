import { SentinelPipeline } from "@/engine/pipeline";
import { processingSize, rgbaToGray } from "@/engine/frame";
import { renderScenario, SCENARIO_LENGTH } from "@/engine/synthetic";
import { levelFor } from "@/engine/threat";
import type { GrayFrame, TrackSnapshot } from "@/engine/types";
import {
  endSession,
  getState,
  pushAlerts,
  resetLive,
  setLive,
  setSource,
  startSession,
  subscribe,
  updateSession,
  type SourceKind,
  type TrackSummary,
} from "@/store/sentinelStore";

/** Width of the canvas that holds the current frame for display. */
const DISPLAY_WIDTH = 960;
/** Frames per second fed to the pipeline; display still runs at screen rate. */
const PROCESS_FPS = 15;

type FrameListener = () => void;

/**
 * Owns the video source and the processing loop. It lives outside React so
 * analysis keeps running while the operator moves between dashboard pages.
 */
class SentinelRuntime {
  /** Latest source frame at display resolution. Views draw it plus overlays. */
  readonly frame: HTMLCanvasElement | null;
  private frameCtx: CanvasRenderingContext2D | null = null;
  private procCanvas: HTMLCanvasElement | null = null;
  private procCtx: CanvasRenderingContext2D | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private objectUrl: string | null = null;
  private demoBuffer: ImageData | null = null;

  private pipeline: SentinelPipeline | null = null;
  private sessionId: string | null = null;
  private kind: SourceKind | null = null;
  private raf = 0;
  private demoTime = 0;
  private lastTick = 0;
  private lastProcessed = -Infinity;
  private grayBuf: Uint8Array | undefined;
  private summaries = new Map<string, TrackSummary>();
  private fpsWindow: number[] = [];
  private listeners = new Set<FrameListener>();
  private lastSettings = getState().settings;

  constructor() {
    if (typeof document === "undefined") {
      this.frame = null;
      return;
    }
    this.frame = document.createElement("canvas");
    this.frame.width = DISPLAY_WIDTH;
    this.frame.height = Math.round((DISPLAY_WIDTH * 9) / 16);
    this.frameCtx = this.frame.getContext("2d", { willReadFrequently: true });
    this.procCanvas = document.createElement("canvas");
    this.procCtx = this.procCanvas.getContext("2d", { willReadFrequently: true });
    this.paintIdle();

    // Settings changes apply to the running pipeline straight away.
    subscribe(() => {
      const s = getState().settings;
      if (s !== this.lastSettings) {
        const widthChanged = s.processingWidth !== this.lastSettings.processingWidth;
        this.lastSettings = s;
        this.pipeline?.updateSettings(s);
        if (widthChanged && this.kind) this.rebuildPipeline();
      }
    });
  }

  onFrame(fn: FrameListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get active(): boolean {
    return this.kind !== null;
  }

  // ---- sources ---------------------------------------------------------

  async startDemo(): Promise<void> {
    this.stop();
    this.kind = "demo";
    this.demoTime = 0;
    this.sizeFrame(DISPLAY_WIDTH, Math.round((DISPLAY_WIDTH * 9) / 16));
    this.beginSession("demo", "Built-in demo scene");
    // Same clean-background start as a recorded clip: median of sampled frames.
    const seeds: GrayFrame[] = [];
    for (let k = 0; k < 9; k++) {
      this.renderDemo((k * SCENARIO_LENGTH) / 9);
      const g = this.grabProcessingFrame();
      seeds.push({ ...g, data: g.data.slice() });
    }
    this.pipeline!.seedBackground(seeds);
    this.renderDemo(0);
    setLive({ duration: SCENARIO_LENGTH });
    setSource({ status: "running" });
    this.loop();
  }

  async loadFile(file: File): Promise<void> {
    if (!file.type.startsWith("video/")) {
      setSource({ status: "error", error: `${file.name} is not a video file.` });
      return;
    }
    this.stop();
    this.kind = "file";
    setSource({ kind: "file", name: file.name, status: "loading", error: null });
    const video = this.makeVideo();
    this.objectUrl = URL.createObjectURL(file);
    video.src = this.objectUrl;
    try {
      await once(video, "loadedmetadata");
    } catch {
      this.fail(`The browser could not read ${file.name}. Try an MP4 (H.264) or WebM file.`);
      return;
    }
    this.sizeFrame(video.videoWidth, video.videoHeight);
    this.beginSession("file", file.name);
    setLive({ duration: Number.isFinite(video.duration) ? video.duration : null });
    await this.seedFromVideo(video);
    video.currentTime = 0;
    await once(video, "seeked").catch(() => undefined);
    video.onended = () => this.finish("ended");
    await video.play().catch(() => undefined);
    setSource({ status: video.paused ? "paused" : "running" });
    this.loop();
  }

  async startCamera(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      setSource({ kind: "camera", status: "error", error: "This browser does not allow camera access here." });
      return;
    }
    this.stop();
    this.kind = "camera";
    setSource({ kind: "camera", name: "Camera", status: "loading", error: null });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 } },
        audio: false,
      });
    } catch (e) {
      this.fail(e instanceof Error && e.name === "NotAllowedError" ? "Camera permission was declined." : "No camera could be opened.");
      return;
    }
    const video = this.makeVideo();
    video.srcObject = this.stream;
    await once(video, "loadedmetadata").catch(() => undefined);
    await video.play().catch(() => undefined);
    this.sizeFrame(video.videoWidth || 1280, video.videoHeight || 720);
    const label = this.stream.getVideoTracks()[0]?.label || "Camera";
    this.beginSession("camera", label);
    setLive({ duration: null });
    setSource({ status: "running" });
    this.loop();
  }

  // ---- controls --------------------------------------------------------

  togglePause(): void {
    const { status } = getState().source;
    if (this.kind === "file" && this.video) {
      if (status === "ended") {
        void this.restart();
        return;
      }
      if (this.video.paused) void this.video.play();
      else this.video.pause();
      setSource({ status: this.video.paused ? "paused" : "running" });
    } else if (this.kind === "demo") {
      if (status === "ended") {
        void this.restart();
        return;
      }
      setSource({ status: status === "paused" ? "running" : "paused" });
      this.lastTick = performance.now();
    } else if (this.kind === "camera" && this.video) {
      if (this.video.paused) void this.video.play();
      else this.video.pause();
      setSource({ status: this.video.paused ? "paused" : "running" });
    }
  }

  async restart(): Promise<void> {
    if (this.kind === "demo") return this.startDemo();
    if (this.kind === "file" && this.video) {
      this.closeSession();
      this.beginSession("file", getState().source.name);
      this.lastProcessed = -Infinity;
      this.video.currentTime = 0;
      await this.video.play().catch(() => undefined);
      setSource({ status: "running" });
      this.loop();
    }
  }

  /** Jump to a point in a recorded source, as a fraction 0-1. The tracker restarts there. */
  seek(fraction: number): void {
    const f = Math.min(1, Math.max(0, fraction));
    if (this.kind === "demo") {
      this.demoTime = f * SCENARIO_LENGTH;
      this.pipeline?.tracker.reset();
      this.renderDemo(this.demoTime);
      this.emit();
    } else if (this.kind === "file" && this.video && Number.isFinite(this.video.duration)) {
      this.video.currentTime = f * this.video.duration;
    }
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.closeSession();
    if (this.video) {
      this.video.pause();
      this.video.onended = null;
      this.video.removeAttribute("src");
      this.video.srcObject = null;
      this.video.load();
      this.video = null;
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.kind = null;
    this.pipeline = null;
    resetLive();
    setSource({ kind: null, name: "", status: "idle", error: null });
    this.paintIdle();
    this.emit();
  }

  // ---- internals -------------------------------------------------------

  private beginSession(kind: SourceKind, name: string): void {
    const session = startSession(kind, name);
    this.sessionId = session.id;
    this.summaries.clear();
    this.lastProcessed = -Infinity;
    this.fpsWindow = [];
    this.rebuildPipeline();
    setSource({ kind, name, error: null });
  }

  private rebuildPipeline(): void {
    if (!this.frame || !this.sessionId) return;
    const size = processingSize(this.frame.width, this.frame.height, getState().settings.processingWidth);
    this.procCanvas!.width = size.width;
    this.procCanvas!.height = size.height;
    this.grayBuf = undefined;
    this.pipeline = new SentinelPipeline(size.width, size.height, getState().settings, this.sessionId);
  }

  private closeSession(): void {
    if (this.sessionId) endSession(this.sessionId);
    this.sessionId = null;
  }

  private finish(status: "ended"): void {
    this.closeSession();
    setSource({ status });
  }

  private fail(message: string): void {
    this.stop();
    setSource({ status: "error", error: message });
  }

  private makeVideo(): HTMLVideoElement {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    this.video = v;
    return v;
  }

  private sizeFrame(w: number, h: number): void {
    if (!this.frame) return;
    const width = Math.min(DISPLAY_WIDTH, w || DISPLAY_WIDTH);
    this.frame.width = width;
    this.frame.height = Math.max(1, Math.round((width * (h || 9)) / (w || 16)));
  }

  /** Grey frame for the pipeline from whatever is on the display canvas. */
  private grabProcessingFrame(): GrayFrame {
    const p = this.pipeline!;
    this.procCtx!.drawImage(this.frame!, 0, 0, p.width, p.height);
    const img = this.procCtx!.getImageData(0, 0, p.width, p.height);
    const g = rgbaToGray(img.data, p.width, p.height, p.width, p.height, this.grayBuf);
    this.grayBuf = g.data;
    return g;
  }

  private async seedFromVideo(video: HTMLVideoElement): Promise<void> {
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !this.pipeline) return;
    const seeds: GrayFrame[] = [];
    const samples = 9;
    for (let k = 0; k < samples; k++) {
      video.currentTime = ((k + 0.5) / samples) * video.duration;
      try {
        await once(video, "seeked", 4000);
      } catch {
        break;
      }
      this.frameCtx!.drawImage(video, 0, 0, this.frame!.width, this.frame!.height);
      const g = this.grabProcessingFrame();
      seeds.push({ ...g, data: g.data.slice() });
    }
    if (seeds.length >= 3) this.pipeline.seedBackground(seeds);
  }

  private renderDemo(t: number): void {
    if (!this.frame || !this.frameCtx) return;
    const { width, height } = this.frame;
    if (!this.demoBuffer || this.demoBuffer.width !== width || this.demoBuffer.height !== height) {
      this.demoBuffer = this.frameCtx.createImageData(width, height);
    }
    renderScenario(t, width, height, this.demoBuffer.data);
    this.frameCtx.putImageData(this.demoBuffer, 0, 0);
  }

  private loop = (): void => {
    cancelAnimationFrame(this.raf);
    this.lastTick = performance.now();
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = (now - this.lastTick) / 1000;
      this.lastTick = now;
      const status = getState().source.status;
      let mediaTime: number | null = null;

      if (this.kind === "demo") {
        if (status === "running") {
          this.demoTime += Math.min(dt, 0.1);
          if (this.demoTime >= SCENARIO_LENGTH) {
            this.demoTime = SCENARIO_LENGTH;
            this.renderDemo(this.demoTime);
            this.finish("ended");
            this.emit();
            return;
          }
          this.renderDemo(this.demoTime);
        }
        mediaTime = this.demoTime;
      } else if (this.video && this.video.readyState >= 2) {
        this.frameCtx!.drawImage(this.video, 0, 0, this.frame!.width, this.frame!.height);
        mediaTime = this.kind === "camera" ? now / 1000 : this.video.currentTime;
      }

      if (mediaTime !== null && this.pipeline && status === "running") {
        if (mediaTime < this.lastProcessed) this.lastProcessed = -Infinity; // seeked back
        if (mediaTime - this.lastProcessed >= 1 / PROCESS_FPS - 1e-3) {
          this.lastProcessed = mediaTime;
          this.process(mediaTime, now);
        }
      }
      if (mediaTime !== null && this.kind !== "camera") setLive({ mediaTime });
      this.emit();
    };
    this.raf = requestAnimationFrame(tick);
  };

  private process(mediaTime: number, now: number): void {
    const result = this.pipeline!.process(this.grabProcessingFrame(), mediaTime);
    this.fpsWindow.push(now);
    while (this.fpsWindow.length > 1 && now - this.fpsWindow[0] > 1000) this.fpsWindow.shift();

    for (const tr of result.tracks) this.summarise(tr);
    pushAlerts(result.alerts);
    setLive({
      tracks: result.tracks,
      detections: result.detections.length,
      processingFps: this.fpsWindow.length,
      processingMs: result.processingMs,
    });
    if (this.sessionId) {
      const tracks = [...this.summaries.values()];
      updateSession(this.sessionId, {
        tracks,
        peakScore: tracks.reduce((m, t) => Math.max(m, t.peakScore), 0),
        durationSec: this.kind === "camera" ? (Date.now() - startedAt(this.sessionId)) / 1000 : mediaTime,
      });
    }
  }

  private summarise(tr: TrackSnapshot): void {
    const prev = this.summaries.get(tr.id);
    const peakScore = Math.max(prev?.peakScore ?? 0, tr.threat.score);
    // Keep the most serious behaviour seen, not just the latest.
    const severity = { TRANSIT: 0, HOVER: 1, LOITERING: 2, ERRATIC: 2, APPROACH: 3, INTRUSION: 4 };
    const behavior =
      prev && severity[prev.behavior] >= severity[tr.threat.behavior] ? prev.behavior : tr.threat.behavior;
    this.summaries.set(tr.id, {
      id: tr.id,
      peakScore,
      peakLevel: levelFor(peakScore),
      behavior,
      firstSeen: prev?.firstSeen ?? tr.firstSeen,
      lastSeen: tr.lastSeen,
      enteredZone: (prev?.enteredZone ?? false) || tr.threat.insideZone,
    });
  }

  private paintIdle(): void {
    if (!this.frame || !this.frameCtx) return;
    const ctx = this.frameCtx;
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, this.frame.width, this.frame.height);
  }

  private emit(): void {
    this.listeners.forEach((l) => l());
  }
}

function startedAt(sessionId: string): number {
  return getState().sessions.find((s) => s.id === sessionId)?.startedAt ?? Date.now();
}

function once(target: HTMLMediaElement, event: string, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Media error"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      target.removeEventListener("error", onError);
    };
    target.addEventListener(event, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

export const runtime = new SentinelRuntime();
