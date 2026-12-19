import { describe, expect, it } from "vitest";
import { SentinelPipeline } from "./pipeline";
import { renderScenario, SCENARIO_LENGTH, scenarioDrones } from "./synthetic";
import { rgbaToGray } from "./frame";
import { DEFAULT_SETTINGS, type SentinelAlert } from "./types";

/**
 * End to end: render the scripted scene, push every frame through the real
 * pipeline, and check that each drone is tracked once and judged correctly.
 */
describe("synthetic scenario, end to end", () => {
  const W = 640;
  const H = 360;
  const w = 320;
  const h = 180;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const pipe = new SentinelPipeline(w, h, DEFAULT_SETTINGS, "TEST", { now: () => 0 });
  const seeds = [];
  for (let k = 0; k < 9; k++) {
    renderScenario(k * 3.7, W, H, rgba);
    seeds.push(rgbaToGray(rgba, W, H, w, h));
  }
  pipe.seedBackground(seeds);

  const alerts: SentinelAlert[] = [];
  const peak = new Map<string, number>();
  const nearest = new Map<string, string>();
  let maxConcurrent = 0;
  for (let f = 0; f <= SCENARIO_LENGTH * 15; f++) {
    const t = f / 15;
    renderScenario(t, W, H, rgba);
    const r = pipe.process(rgbaToGray(rgba, W, H, w, h), t);
    alerts.push(...r.alerts);
    maxConcurrent = Math.max(maxConcurrent, r.tracks.length);
    const truth = scenarioDrones(t);
    for (const tr of r.tracks) {
      peak.set(tr.id, Math.max(peak.get(tr.id) ?? 0, tr.threat.score));
      // Which scripted drone is this track sitting on?
      let best = "";
      let bestD = Infinity;
      for (const d of truth) {
        const dist = Math.hypot(d.position.x - tr.position.x, d.position.y - tr.position.y);
        if (dist < bestD) {
          bestD = dist;
          best = d.name;
        }
      }
      if (bestD < 0.03) {
        const prev = nearest.get(tr.id);
        if (prev && prev !== best) nearest.set(tr.id, "SWITCHED");
        else nearest.set(tr.id, best);
      }
    }
  }

  const idFor = (name: string) => [...nearest.entries()].find(([, n]) => n === name)?.[0];

  it("acquires each drone exactly once and never swaps identities", () => {
    const acquired = alerts.filter((a) => a.kind === "acquired");
    expect(acquired).toHaveLength(3);
    expect([...nearest.values()].sort()).toEqual(["A", "B", "C"]);
    expect(maxConcurrent).toBe(3);
  });

  it("judges the straight transit benign", () => {
    expect(peak.get(idFor("A")!)!).toBeLessThan(40);
  });

  it("judges the loiterer suspicious but not malicious", () => {
    const p = peak.get(idFor("B")!)!;
    expect(p).toBeGreaterThanOrEqual(40);
    expect(p).toBeLessThan(70);
    expect(alerts.some((a) => a.objectId === idFor("B") && a.kind === "loitering")).toBe(true);
  });

  it("judges the intruder malicious and raises a zone-entry alert", () => {
    const id = idFor("C")!;
    expect(peak.get(id)!).toBeGreaterThanOrEqual(70);
    const entry = alerts.find((a) => a.objectId === id && a.kind === "zone-entry");
    expect(entry?.severity).toBe("critical");
    // It was warned about on the way in, before it crossed the line.
    const warned = alerts.find((a) => a.objectId === id && a.kind === "approach");
    expect(warned).toBeDefined();
    expect(warned!.mediaTime).toBeLessThan(entry!.mediaTime);
  });

  it("does not flood the operator with alerts", () => {
    expect(alerts.length).toBeLessThan(15);
  });
});
