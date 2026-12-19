import { describe, expect, it, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import DashboardVideo from "./DashboardVideo";
import DashboardAlerts from "./DashboardAlerts";
import DashboardHistory from "./DashboardHistory";
import DashboardOverview from "./DashboardOverview";
import { getState, setState, DEFAULT_APP_SETTINGS } from "@/store/sentinelStore";
import type { SentinelAlert, TrackSnapshot } from "@/engine/types";

const track: TrackSnapshot = {
  id: "UAV-007",
  key: 7,
  confirmed: true,
  bbox: { x: 0.49, y: 0.54, w: 0.02, h: 0.02 },
  position: { x: 0.5, y: 0.55 },
  velocity: { x: 0, y: 0 },
  heading: 90,
  speed: 0,
  history: [],
  predicted: [],
  confidence: 90,
  firstSeen: 10,
  lastSeen: 20,
  threat: {
    score: 93,
    level: "HIGH",
    verdict: "MALICIOUS",
    behavior: "INTRUSION",
    breakdown: { proximity: 100, behavior: 40, speed: 0, density: 25 },
    insideZone: true,
    timeToZone: null,
    reasons: ["Inside the restricted zone"],
  },
};

const alert = (id: string, severity: SentinelAlert["severity"], message: string): SentinelAlert => ({
  id,
  at: Date.now(),
  mediaTime: 16,
  severity,
  kind: severity === "critical" ? "zone-entry" : "acquired",
  objectId: "UAV-007",
  message,
  score: 91,
  sessionId: "JOB-1",
});

beforeEach(() => {
  setState({
    settings: DEFAULT_APP_SETTINGS,
    live: { tracks: [], detections: 0, mediaTime: 0, duration: null, processingFps: 0, processingMs: 0 },
    alerts: [],
    sessions: [],
    selectedAlertId: null,
    currentSessionId: null,
  });
});

describe("dashboard pages read the live pipeline", () => {
  it("lists tracked objects with their verdict and reason", () => {
    setState({ live: { ...getState().live, tracks: [track] } });
    render(<DashboardVideo />);
    expect(screen.getAllByText("UAV-007").length).toBeGreaterThan(0);
    expect(screen.getByText("MALICIOUS")).toBeInTheDocument();
    expect(screen.getByText("Inside the restricted zone")).toBeInTheDocument();
  });

  it("shows live counts on the overview", () => {
    setState({ live: { ...getState().live, tracks: [track] } });
    render(<DashboardOverview />);
    expect(screen.getByText("1 in restricted zone")).toBeInTheDocument();
    expect(screen.getAllByText("93").length).toBeGreaterThan(0);
  });

  it("shows an alert's details when it is selected, and filters by priority", () => {
    setState({
      alerts: [alert("A2", "critical", "Entered the restricted zone"), alert("A1", "info", "New object acquired, tracking started")],
      sessions: [
        {
          id: "JOB-1",
          startedAt: Date.now(),
          endedAt: null,
          source: "demo",
          sourceName: "Built-in demo scene",
          status: "running",
          durationSec: 20,
          peakScore: 93,
          alerts: 2,
          tracks: [
            { id: "UAV-007", peakScore: 93, peakLevel: "HIGH", behavior: "INTRUSION", firstSeen: 10, lastSeen: 20, enteredZone: true },
          ],
        },
      ],
    });
    render(<DashboardAlerts />);
    fireEvent.click(screen.getByText("Entered the restricted zone"));
    expect(screen.getByText("Built-in demo scene")).toBeInTheDocument();
    expect(screen.getByText("intrusion")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by priority"), { target: { value: "critical" } });
    expect(screen.queryByText("New object acquired, tracking started")).not.toBeInTheDocument();
  });

  it("searches saved analyses", () => {
    const base = {
      endedAt: Date.now(),
      source: "file" as const,
      status: "completed" as const,
      durationSec: 12,
      peakScore: 10,
      alerts: 0,
      tracks: [],
    };
    setState({
      sessions: [
        { ...base, id: "JOB-A", startedAt: Date.now(), sourceName: "north_gate.mp4" },
        { ...base, id: "JOB-B", startedAt: Date.now(), sourceName: "harbour.mp4" },
      ],
    });
    render(<DashboardHistory />);
    expect(screen.getByText("2 records")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Search job ID or file…"), { target: { value: "harbour" } });
    expect(screen.getByText("1 records")).toBeInTheDocument();
    expect(screen.queryByText("north_gate.mp4")).not.toBeInTheDocument();
  });
});
