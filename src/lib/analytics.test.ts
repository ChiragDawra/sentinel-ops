import { describe, expect, it } from "vitest";
import { buildAnalytics } from "./analytics";
import type { Session } from "@/store/sentinelStore";
import type { SentinelAlert } from "@/engine/types";

const NOW = new Date("2026-12-19T12:30:00").getTime();
const HOUR = 3_600_000;

function session(startedAt: number, levels: ("LOW" | "MEDIUM" | "HIGH")[]): Session {
  return {
    id: `S${startedAt}`,
    startedAt,
    endedAt: startedAt + 1000,
    source: "file",
    sourceName: "clip.mp4",
    status: levels.includes("HIGH") ? "flagged" : "completed",
    durationSec: 30,
    peakScore: levels.includes("HIGH") ? 90 : 20,
    alerts: 0,
    tracks: levels.map((l, i) => ({
      id: `UAV-00${i + 1}`,
      peakScore: l === "HIGH" ? 90 : l === "MEDIUM" ? 50 : 10,
      peakLevel: l,
      behavior: l === "HIGH" ? "INTRUSION" : l === "MEDIUM" ? "LOITERING" : "TRANSIT",
      firstSeen: 0,
      lastSeen: 10,
      enteredZone: l === "HIGH",
    })),
  };
}

function alert(at: number, severity: SentinelAlert["severity"]): SentinelAlert {
  return { id: String(at), at, mediaTime: 0, severity, kind: "escalated", objectId: "UAV-001", message: "", score: 80, sessionId: "S" };
}

describe("analytics roll-up", () => {
  const sessions = [session(NOW - HOUR, ["LOW", "HIGH"]), session(NOW - 3 * HOUR, ["MEDIUM"]), session(NOW - 40 * HOUR, ["LOW"])];
  const alerts = [alert(NOW - HOUR, "critical"), alert(NOW - HOUR, "warning"), alert(NOW - 40 * HOUR, "critical")];

  it("buckets the last 24 hours by hour and leaves older data out", () => {
    const a = buildAnalytics(sessions, alerts, "24h", NOW);
    expect(a.timeline).toHaveLength(24);
    expect(a.timeline.at(-1)!.label).toBe("12:00");
    expect(a.timeline.reduce((n, b) => n + b.objects, 0)).toBe(3);
    expect(a.totals).toEqual({ sessions: 2, objects: 3, threats: 1, flagged: 1 });
  });

  it("counts objects by peak level and behaviour", () => {
    const a = buildAnalytics(sessions, alerts, "7d", NOW);
    expect(a.timeline).toHaveLength(7);
    expect(a.distribution.map((d) => d.value)).toEqual([2, 1, 1]);
    expect(a.distribution[0].percent).toBe(50);
    expect(a.behaviors.find((b) => b.pattern === "Intrusion")!.count).toBe(1);
    expect(a.totals.threats).toBe(2);
  });

  it("copes with no data", () => {
    const a = buildAnalytics([], [], "30d", NOW);
    expect(a.timeline).toHaveLength(30);
    expect(a.distribution.every((d) => d.percent === 0)).toBe(true);
  });
});
