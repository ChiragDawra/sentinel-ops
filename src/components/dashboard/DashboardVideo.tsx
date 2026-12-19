import VideoPanel from "./VideoPanel";
import SourceControls from "./SourceControls";
import { useSentinel } from "@/store/sentinelStore";
import type { AlertSeverity } from "@/engine/types";

const DashboardVideo = () => {
  const tracks = useSentinel((s) => s.live.tracks);
  const sessionId = useSentinel((s) => s.currentSessionId ?? s.sessions[0]?.id ?? null);
  const log = useSentinel((s) => s.alerts).filter((a) => a.sessionId === sessionId).slice(0, 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-light text-foreground">Video Intelligence</h2>
          <p className="text-sm text-foreground-muted">
            Motion detection, multi-object tracking and behaviour-based threat scoring, run in your browser.
          </p>
        </div>
        <SourceControls />
      </div>

      <VideoPanel />

      <div className="bg-background-elevated border border-border-subtle">
        <p className="text-system-label px-5 pt-5 pb-3">TRACKED OBJECTS</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-border-subtle">
                {["Object", "Verdict", "Score", "Behaviour", "Speed", "Heading", "Time to zone", "Why"].map((h) => (
                  <th key={h} className="px-5 py-2 text-left text-system-label font-normal whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {tracks.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-6 text-center text-foreground-subtle">
                    Nothing in view.
                  </td>
                </tr>
              )}
              {tracks.map((t) => (
                <tr key={t.id}>
                  <td className="px-5 py-2 font-mono text-foreground">{t.id}</td>
                  <td
                    className={`px-5 py-2 text-xs ${
                      t.threat.level === "HIGH"
                        ? "text-destructive"
                        : t.threat.level === "MEDIUM"
                          ? "text-warning"
                          : "text-primary"
                    }`}
                  >
                    {t.threat.verdict}
                  </td>
                  <td className="px-5 py-2 text-foreground">{t.threat.score}</td>
                  <td className="px-5 py-2 text-foreground-muted">{t.threat.behavior.toLowerCase()}</td>
                  <td className="px-5 py-2 text-foreground-muted whitespace-nowrap">
                    {(t.speed * 100).toFixed(1)}% frame/s
                  </td>
                  <td className="px-5 py-2 text-foreground-muted">{Math.round(t.heading)}°</td>
                  <td className="px-5 py-2 text-foreground-muted">
                    {t.threat.insideZone ? "inside" : t.threat.timeToZone !== null ? `${t.threat.timeToZone.toFixed(1)} s` : "—"}
                  </td>
                  <td className="px-5 py-2 text-xs text-foreground-muted">{t.threat.reasons[0]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-background-elevated border border-border-subtle p-5">
        <p className="text-system-label mb-4">DETECTION LOG</p>
        <div className="space-y-2 max-h-48 overflow-auto font-mono text-xs">
          {log.length === 0 && <p className="text-foreground-subtle">No events in this session yet.</p>}
          {log.map((a) => (
            <LogEntry
              key={a.id}
              time={`T+${a.mediaTime.toFixed(1)}s`}
              message={`[${a.kind.toUpperCase()}] ${a.objectId}: ${a.message}`}
              type={a.severity}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

const LogEntry = ({ time, message, type }: { time: string; message: string; type: AlertSeverity }) => {
  const typeStyles = { info: "text-foreground-muted", warning: "text-warning", critical: "text-destructive" };
  return (
    <div className={`flex gap-4 ${typeStyles[type]}`}>
      <span className="text-foreground-subtle w-20 shrink-0">{time}</span>
      <span>{message}</span>
    </div>
  );
};

export default DashboardVideo;
