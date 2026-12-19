/** Shared types for the Sentinel Ops vision pipeline.
 *
 * All positions are normalised to the frame: x and y run from 0 to 1, with
 * (0, 0) at the top-left. That keeps the detector, tracker and threat model
 * independent of the processing resolution and of the display size.
 */

export interface GrayFrame {
  width: number;
  height: number;
  /** One byte of luminance per pixel, row-major. */
  data: Uint8Array;
}

export interface Point {
  x: number;
  y: number;
}

export interface Detection {
  /** Bounding box, normalised. */
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** Number of foreground pixels in the blob. */
  area: number;
  /** 0-100: how strongly the blob stands out from the background. */
  confidence: number;
}

export type ThreatLevel = "LOW" | "MEDIUM" | "HIGH";
export type Verdict = "BENIGN" | "SUSPICIOUS" | "MALICIOUS";
export type Behavior = "TRANSIT" | "APPROACH" | "LOITERING" | "ERRATIC" | "INTRUSION" | "HOVER";

export interface TrackPoint {
  t: number;
  x: number;
  y: number;
}

export interface ThreatBreakdown {
  /** 0-100. Inside the restricted zone, or closing on it. */
  proximity: number;
  /** 0-100. Loitering or erratic flight. */
  behavior: number;
  /** 0-100. Ground speed relative to the frame. */
  speed: number;
  /** 0-100. How many confirmed objects share the sky (swarm). */
  density: number;
}

export interface ThreatAssessment {
  score: number;
  level: ThreatLevel;
  verdict: Verdict;
  behavior: Behavior;
  breakdown: ThreatBreakdown;
  insideZone: boolean;
  /** Seconds until the object reaches the zone at its current closing speed, if it is closing. */
  timeToZone: number | null;
  /** Plain-language reasons behind the score, strongest first. */
  reasons: string[];
}

export interface TrackSnapshot {
  id: string;
  /** Internal numeric id, stable for the life of the track. */
  key: number;
  confirmed: boolean;
  bbox: { x: number; y: number; w: number; h: number };
  position: Point;
  /** Normalised units per second. */
  velocity: Point;
  /** Degrees clockwise from north (up the frame). */
  heading: number;
  speed: number;
  history: TrackPoint[];
  /** Positions the filter expects over the next second. */
  predicted: Point[];
  confidence: number;
  firstSeen: number;
  lastSeen: number;
  threat: ThreatAssessment;
}

export type AlertSeverity = "info" | "warning" | "critical";

export interface SentinelAlert {
  id: string;
  /** Wall-clock time (ms since epoch) the alert was raised. */
  at: number;
  /** Media time (seconds) in the source. */
  mediaTime: number;
  severity: AlertSeverity;
  kind: "acquired" | "lost" | "escalated" | "zone-entry" | "loitering" | "approach";
  objectId: string;
  message: string;
  score: number;
  sessionId: string;
}

export interface PipelineSettings {
  /** 0-100. Higher finds fainter objects and lets in more noise. */
  sensitivity: number;
  /** 0-100. Minimum threat score that raises a critical alert. */
  alertThreshold: number;
  /** Detections needed before a track is confirmed and shown. */
  confirmHits: number;
  /** Smallest blob kept, as a fraction of the processing frame's area. */
  minBlobArea: number;
  /** Largest blob kept, as a fraction of the processing frame's area. */
  maxBlobArea: number;
  /** Restricted airspace, as a polygon in normalised coordinates. */
  zone: Point[];
}

export const DEFAULT_ZONE: Point[] = [
  { x: 0.38, y: 0.42 },
  { x: 0.62, y: 0.42 },
  { x: 0.68, y: 0.9 },
  { x: 0.32, y: 0.9 },
];

export const DEFAULT_SETTINGS: PipelineSettings = {
  sensitivity: 70,
  alertThreshold: 70,
  confirmHits: 3,
  minBlobArea: 0.00004,
  maxBlobArea: 0.02,
  zone: DEFAULT_ZONE,
};
