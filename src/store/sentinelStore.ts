import { useSyncExternalStore } from "react";
import {
  DEFAULT_SETTINGS,
  type Behavior,
  type PipelineSettings,
  type SentinelAlert,
  type ThreatLevel,
  type TrackSnapshot,
} from "@/engine/types";
import { levelFor } from "@/engine/threat";

export type SourceKind = "demo" | "file" | "camera";
export type SourceStatus = "idle" | "loading" | "running" | "paused" | "ended" | "error";

export interface NotificationSettings {
  critical: boolean;
  warning: boolean;
  info: boolean;
  /** Also show a system notification when the tab is in the background. */
  browser: boolean;
}

export interface AppSettings extends PipelineSettings {
  notifications: NotificationSettings;
  retentionDays: number;
  /** Width of the frame the detector works on. Smaller is faster, larger sees smaller drones. */
  processingWidth: number;
}

export interface TrackSummary {
  id: string;
  peakScore: number;
  peakLevel: ThreatLevel;
  behavior: Behavior;
  firstSeen: number;
  lastSeen: number;
  enteredZone: boolean;
}

export interface Session {
  id: string;
  startedAt: number;
  endedAt: number | null;
  source: SourceKind;
  sourceName: string;
  status: "running" | "completed" | "flagged";
  durationSec: number;
  peakScore: number;
  alerts: number;
  tracks: TrackSummary[];
}

export interface LiveState {
  tracks: TrackSnapshot[];
  detections: number;
  mediaTime: number;
  duration: number | null;
  processingFps: number;
  processingMs: number;
}

export interface SentinelState {
  settings: AppSettings;
  source: { kind: SourceKind | null; name: string; status: SourceStatus; error: string | null };
  live: LiveState;
  sessions: Session[];
  alerts: SentinelAlert[];
  currentSessionId: string | null;
  selectedAlertId: string | null;
  /** Alerts the operator has not looked at yet. */
  unseenCritical: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  ...DEFAULT_SETTINGS,
  notifications: { critical: true, warning: true, info: false, browser: false },
  retentionDays: 30,
  processingWidth: 320,
};

const STORAGE_KEY = "sentinel-ops:v1";
const MAX_ALERTS = 500;
const MAX_SESSIONS = 200;

const EMPTY_LIVE: LiveState = {
  tracks: [],
  detections: 0,
  mediaTime: 0,
  duration: null,
  processingFps: 0,
  processingMs: 0,
};

interface Persisted {
  settings: AppSettings;
  sessions: Session[];
  alerts: SentinelAlert[];
}

function load(): Persisted {
  const fallback: Persisted = { settings: DEFAULT_APP_SETTINGS, sessions: [], alerts: [] };
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    const settings = {
      ...DEFAULT_APP_SETTINGS,
      ...parsed.settings,
      notifications: { ...DEFAULT_APP_SETTINGS.notifications, ...parsed.settings?.notifications },
    };
    // A session left "running" belongs to a tab that closed mid-analysis.
    const sessions = (parsed.sessions ?? []).map((s) =>
      s.status === "running" ? { ...s, status: s.peakScore >= settings.alertThreshold ? "flagged" : "completed", endedAt: s.endedAt ?? s.startedAt } as Session : s,
    );
    return prune({ settings, sessions, alerts: parsed.alerts ?? [] });
  } catch {
    return fallback;
  }
}

/** Drop anything older than the retention period. */
function prune(p: Persisted, now = Date.now()): Persisted {
  const cutoff = now - p.settings.retentionDays * 86_400_000;
  return {
    settings: p.settings,
    sessions: p.sessions.filter((s) => s.startedAt >= cutoff).slice(0, MAX_SESSIONS),
    alerts: p.alerts.filter((a) => a.at >= cutoff).slice(0, MAX_ALERTS),
  };
}

const initial = load();
let state: SentinelState = {
  settings: initial.settings,
  source: { kind: null, name: "", status: "idle", error: null },
  live: EMPTY_LIVE,
  sessions: initial.sessions,
  alerts: initial.alerts,
  currentSessionId: null,
  selectedAlertId: null,
  unseenCritical: 0,
};

const listeners = new Set<() => void>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persist(): void {
  if (typeof localStorage === "undefined") return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const data: Persisted = { settings: state.settings, sessions: state.sessions, alerts: state.alerts };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage full or blocked (private mode): keep working in memory.
    }
  }, 500);
}

export function getState(): SentinelState {
  return state;
}

export function setState(update: Partial<SentinelState> | ((s: SentinelState) => Partial<SentinelState>)): void {
  const patch = typeof update === "function" ? update(state) : update;
  state = { ...state, ...patch };
  if ("settings" in patch || "sessions" in patch || "alerts" in patch) persist();
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSentinel<T>(selector: (s: SentinelState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state));
}

// ---- actions ---------------------------------------------------------------

export function saveSettings(settings: AppSettings): void {
  setState((s) => {
    const pruned = prune({ settings, sessions: s.sessions, alerts: s.alerts });
    return { settings, sessions: pruned.sessions, alerts: pruned.alerts };
  });
}

export function setLive(live: Partial<LiveState>): void {
  setState((s) => ({ live: { ...s.live, ...live } }));
}

export function setSource(source: Partial<SentinelState["source"]>): void {
  setState((s) => ({ source: { ...s.source, ...source } }));
}

export function startSession(kind: SourceKind, name: string): Session {
  const id = `JOB-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const session: Session = {
    id,
    startedAt: Date.now(),
    endedAt: null,
    source: kind,
    sourceName: name,
    status: "running",
    durationSec: 0,
    peakScore: 0,
    alerts: 0,
    tracks: [],
  };
  setState((s) => ({ sessions: [session, ...s.sessions].slice(0, MAX_SESSIONS), currentSessionId: id }));
  return session;
}

export function updateSession(id: string, patch: Partial<Session>): void {
  setState((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
}

export function endSession(id: string): void {
  setState((s) => ({
    sessions: s.sessions.map((x) =>
      x.id === id && x.status === "running"
        ? { ...x, endedAt: Date.now(), status: x.peakScore >= s.settings.alertThreshold ? "flagged" : "completed" }
        : x,
    ),
    currentSessionId: s.currentSessionId === id ? null : s.currentSessionId,
  }));
}

export function pushAlerts(alerts: SentinelAlert[]): void {
  if (alerts.length === 0) return;
  setState((s) => ({
    alerts: [...alerts.slice().reverse(), ...s.alerts].slice(0, MAX_ALERTS),
    unseenCritical: s.unseenCritical + alerts.filter((a) => a.severity === "critical").length,
    sessions: s.sessions.map((x) => {
      const n = alerts.filter((a) => a.sessionId === x.id).length;
      return n ? { ...x, alerts: x.alerts + n } : x;
    }),
  }));
}

export function selectAlert(id: string | null): void {
  setState({ selectedAlertId: id });
}

export function markAlertsSeen(): void {
  setState({ unseenCritical: 0 });
}

export function clearHistory(): void {
  setState({ sessions: state.sessions.filter((s) => s.status === "running"), alerts: [], unseenCritical: 0 });
}

export function resetLive(): void {
  setState({ live: EMPTY_LIVE });
}

// ---- helpers for views -----------------------------------------------------

export function sessionLevel(s: Session): ThreatLevel {
  return levelFor(s.peakScore);
}

export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const str = String(v);
          return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(","),
    )
    .join("\n");
}

export function download(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
