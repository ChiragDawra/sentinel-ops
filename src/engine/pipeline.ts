import { MotionDetector } from "./detector";
import { assess, ThreatSmoother } from "./threat";
import { predictPath, Tracker, type Track } from "./tracker";
import type {
  Detection,
  GrayFrame,
  PipelineSettings,
  SentinelAlert,
  ThreatLevel,
  TrackSnapshot,
} from "./types";

export interface FrameResult {
  mediaTime: number;
  detections: Detection[];
  tracks: TrackSnapshot[];
  alerts: SentinelAlert[];
  /** Milliseconds the frame took to process. */
  processingMs: number;
}

const RANK: Record<ThreatLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 };

interface TrackFlags {
  level: ThreatLevel;
  inZone: boolean;
  loitering: boolean;
  approaching: boolean;
  critical: boolean;
  maxScore: number;
  /** Media time each kind of alert last fired, so a borderline track does not spam. */
  lastFired: Partial<Record<SentinelAlert["kind"], number>>;
}

/** Seconds before the same kind of alert can fire again for the same track. */
const COOLDOWN = 10;

/**
 * The whole vision pipeline for one source: motion detection, tracking,
 * threat scoring and alerting. It is plain TypeScript with no DOM access,
 * so it runs the same in the browser and in tests.
 */
export class SentinelPipeline {
  readonly detector: MotionDetector;
  readonly tracker = new Tracker();
  private readonly smoother = new ThreatSmoother();
  private readonly flags = new Map<number, TrackFlags>();
  private alertSeq = 0;
  private now: () => number;

  constructor(
    readonly width: number,
    readonly height: number,
    private settings: PipelineSettings,
    readonly sessionId: string,
    opts: { now?: () => number } = {},
  ) {
    this.detector = new MotionDetector(width, height);
    this.tracker.setOptions({ confirmHits: settings.confirmHits });
    this.now = opts.now ?? Date.now;
  }

  updateSettings(settings: PipelineSettings): void {
    this.settings = settings;
    this.tracker.setOptions({ confirmHits: settings.confirmHits });
  }

  /** Start from a clean background built from sample frames (recorded video). */
  seedBackground(frames: GrayFrame[]): void {
    this.detector.background.seed(frames);
  }

  reset(): void {
    this.detector.background.reset();
    this.tracker.reset();
    this.smoother.clear();
    this.flags.clear();
  }

  /** Highest score each track reached, by display id. */
  peakScores(): Map<string, number> {
    const out = new Map<string, number>();
    for (const tr of this.tracker.all) {
      if (tr.id) out.set(tr.id, this.flags.get(tr.key)?.maxScore ?? 0);
    }
    return out;
  }

  process(frame: GrayFrame, mediaTime: number): FrameResult {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    const detections = this.detector.detect(frame, this.settings);
    const { born, lost } = this.tracker.step(detections, mediaTime);
    const alerts: SentinelAlert[] = [];
    const aspect = this.height / this.width;

    for (const tr of born) {
      alerts.push(this.alert(mediaTime, "info", "acquired", tr.id!, "New object acquired, tracking started", 0));
    }
    for (const tr of lost) {
      const f = this.flags.get(tr.key);
      if (f && RANK[f.level] >= 1) {
        alerts.push(this.alert(mediaTime, "info", "lost", tr.id!, `Track lost (peak threat ${f.maxScore})`, f.maxScore));
      }
      this.flags.delete(tr.key);
      this.smoother.forget(tr.key);
    }

    const confirmed = this.tracker.confirmed;
    const tracks: TrackSnapshot[] = confirmed.map((tr) => this.snapshot(tr, confirmed.length, aspect));

    for (const snap of tracks) {
      const f = this.flags.get(snap.key) ?? {
        level: "LOW" as ThreatLevel,
        inZone: false,
        loitering: false,
        approaching: false,
        critical: false,
        maxScore: 0,
        lastFired: {},
      };
      const ready = (kind: SentinelAlert["kind"]) => {
        const last = f.lastFired[kind];
        if (last !== undefined && mediaTime - last < COOLDOWN) return false;
        f.lastFired[kind] = mediaTime;
        return true;
      };
      const th = snap.threat;
      f.maxScore = Math.max(f.maxScore, th.score);

      if (th.insideZone && !f.inZone) {
        alerts.push(this.alert(mediaTime, "critical", "zone-entry", snap.id, "Entered the restricted zone", th.score));
      }
      const loitering = th.behavior === "LOITERING" || th.behavior === "HOVER";
      if (loitering && !f.loitering && ready("loitering")) {
        alerts.push(
          this.alert(
            mediaTime,
            "warning",
            "loitering",
            snap.id,
            th.behavior === "HOVER" ? "Hovering in place" : "Loitering pattern detected",
            th.score,
          ),
        );
      }
      const approaching = th.behavior === "APPROACH";
      if (approaching && !f.approaching && th.timeToZone !== null && ready("approach")) {
        alerts.push(
          this.alert(
            mediaTime,
            "warning",
            "approach",
            snap.id,
            `Approaching the restricted zone, about ${th.timeToZone.toFixed(1)} s out`,
            th.score,
          ),
        );
      }
      const critical = th.score >= this.settings.alertThreshold;
      if (critical && !f.critical && !(th.insideZone && !f.inZone) && ready("escalated")) {
        alerts.push(
          this.alert(mediaTime, "critical", "escalated", snap.id, `Threat score ${th.score}: ${th.reasons[0]}`, th.score),
        );
      } else if (!critical && RANK[th.level] > RANK[f.level] && th.level === "MEDIUM" && ready("escalated")) {
        alerts.push(
          this.alert(mediaTime, "warning", "escalated", snap.id, `Classified suspicious: ${th.reasons[0]}`, th.score),
        );
      }

      f.inZone = th.insideZone;
      f.loitering = loitering;
      f.approaching = approaching;
      f.critical = critical;
      if (RANK[th.level] > RANK[f.level]) f.level = th.level;
      this.flags.set(snap.key, f);
    }

    const ended = typeof performance !== "undefined" ? performance.now() : Date.now();
    return { mediaTime, detections, tracks, alerts, processingMs: ended - started };
  }

  private snapshot(tr: Track, concurrent: number, aspect: number): TrackSnapshot {
    const position = { x: tr.filter.x, y: tr.filter.y };
    const velocity = { x: tr.filter.vx, y: tr.filter.vy };
    const raw = assess({
      history: tr.history,
      position,
      velocity,
      zone: this.settings.zone,
      concurrent,
      aspect,
    });
    const threat = this.smoother.smooth(tr.key, raw);
    const speed = Math.hypot(velocity.x, velocity.y * aspect);
    const heading = (Math.atan2(velocity.x, -velocity.y * aspect) * 180) / Math.PI;
    return {
      id: tr.id!,
      key: tr.key,
      confirmed: true,
      bbox: { x: position.x - tr.bbox.w / 2, y: position.y - tr.bbox.h / 2, w: tr.bbox.w, h: tr.bbox.h },
      position,
      velocity,
      heading: (heading + 360) % 360,
      speed,
      history: tr.history.slice(),
      predicted: predictPath(tr),
      confidence: tr.confidence,
      firstSeen: tr.firstSeen,
      lastSeen: tr.lastSeen,
      threat,
    };
  }

  private alert(
    mediaTime: number,
    severity: SentinelAlert["severity"],
    kind: SentinelAlert["kind"],
    objectId: string,
    message: string,
    score: number,
  ): SentinelAlert {
    this.alertSeq++;
    return {
      id: `${this.sessionId}-ALT-${String(this.alertSeq).padStart(4, "0")}`,
      at: this.now(),
      mediaTime,
      severity,
      kind,
      objectId,
      message,
      score,
      sessionId: this.sessionId,
    };
  }
}
