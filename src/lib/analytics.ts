import type { Behavior, SentinelAlert, ThreatLevel } from "@/engine/types";
import type { Session } from "@/store/sentinelStore";

export type Range = "24h" | "7d" | "30d";

export interface Analytics {
  timeline: { label: string; objects: number; threats: number }[];
  distribution: { name: ThreatLevel; value: number; percent: number }[];
  behaviors: { pattern: string; count: number }[];
  totals: { sessions: number; objects: number; threats: number; flagged: number };
}

const BEHAVIOR_ORDER: Behavior[] = ["TRANSIT", "APPROACH", "LOITERING", "HOVER", "ERRATIC", "INTRUSION"];

/**
 * Roll the saved sessions and alerts up into the analytics charts. Objects
 * are counted when their session started; threat events are critical alerts.
 */
export function buildAnalytics(sessions: Session[], alerts: SentinelAlert[], range: Range, now = Date.now()): Analytics {
  const hourly = range === "24h";
  const buckets = hourly ? 24 : range === "7d" ? 7 : 30;
  const size = hourly ? 3_600_000 : 86_400_000;
  // Align bucket edges to whole hours or local midnights so labels read naturally.
  const end = new Date(now);
  if (hourly) end.setMinutes(0, 0, 0);
  else end.setHours(0, 0, 0, 0);
  const lastStart = end.getTime();
  const start = lastStart - (buckets - 1) * size;

  const timeline = Array.from({ length: buckets }, (_, i) => {
    const d = new Date(start + i * size);
    return {
      label: hourly
        ? `${String(d.getHours()).padStart(2, "0")}:00`
        : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      objects: 0,
      threats: 0,
    };
  });
  const slot = (t: number) => {
    const i = Math.floor((t - start) / size);
    return i >= 0 && i < buckets ? i : -1;
  };

  const inRange = sessions.filter((s) => s.startedAt >= start);
  for (const s of inRange) {
    const i = slot(s.startedAt);
    if (i >= 0) timeline[i].objects += s.tracks.length;
  }
  const threatAlerts = alerts.filter((a) => a.severity === "critical" && a.at >= start);
  for (const a of threatAlerts) {
    const i = slot(a.at);
    if (i >= 0) timeline[i].threats += 1;
  }

  const tracks = inRange.flatMap((s) => s.tracks);
  const levels: ThreatLevel[] = ["LOW", "MEDIUM", "HIGH"];
  const distribution = levels.map((name) => {
    const value = tracks.filter((t) => t.peakLevel === name).length;
    return { name, value, percent: tracks.length ? Math.round((value / tracks.length) * 100) : 0 };
  });
  const behaviors = BEHAVIOR_ORDER.map((b) => ({
    pattern: b.charAt(0) + b.slice(1).toLowerCase(),
    count: tracks.filter((t) => t.behavior === b).length,
  }));

  return {
    timeline,
    distribution,
    behaviors,
    totals: {
      sessions: inRange.length,
      objects: tracks.length,
      threats: threatAlerts.length,
      flagged: inRange.filter((s) => s.status === "flagged").length,
    },
  };
}
