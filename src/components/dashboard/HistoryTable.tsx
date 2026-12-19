import { useMemo, useState } from "react";
import { download, sessionLevel, useSentinel, type Session } from "@/store/sentinelStore";

interface HistoryTableProps {
  query: string;
  status: "all" | Session["status"];
}

const PAGE = 10;

const LEVEL_STYLE = {
  HIGH: "text-destructive bg-destructive/10",
  MEDIUM: "text-warning bg-warning/10",
  LOW: "text-primary bg-primary/10",
};

const STATUS_STYLE: Record<Session["status"], { text: string; dot: string }> = {
  flagged: { text: "text-destructive", dot: "bg-destructive" },
  running: { text: "text-warning", dot: "bg-warning animate-pulse" },
  completed: { text: "text-success", dot: "bg-success" },
};

function duration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m}m ${s}s` : `${s}s`;
}

/** Every analysis run, kept in this browser for the retention period set in Configuration. */
const HistoryTable = ({ query, status }: HistoryTableProps) => {
  const sessions = useSentinel((s) => s.sessions);
  const alerts = useSentinel((s) => s.alerts);
  const [page, setPage] = useState(0);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter(
      (s) =>
        (status === "all" || s.status === status) &&
        (!q || s.id.toLowerCase().includes(q) || s.sourceName.toLowerCase().includes(q)),
    );
  }, [sessions, query, status]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE, current * PAGE + PAGE);

  const exportReport = (s: Session) => {
    const report = {
      job: s.id,
      source: s.sourceName,
      sourceType: s.source,
      started: new Date(s.startedAt).toISOString(),
      ended: s.endedAt ? new Date(s.endedAt).toISOString() : null,
      durationSeconds: Number(s.durationSec.toFixed(1)),
      status: s.status,
      peakThreatScore: s.peakScore,
      peakThreatLevel: sessionLevel(s),
      objects: s.tracks,
      alerts: alerts
        .filter((a) => a.sessionId === s.id)
        .reverse()
        .map(({ sessionId: _sessionId, ...a }) => ({ ...a, at: new Date(a.at).toISOString() })),
    };
    download(`${s.id}-report.json`, JSON.stringify(report, null, 2), "application/json");
  };

  return (
    <div className="bg-background-elevated border border-border-subtle">
      <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
        <p className="text-system-label">ANALYSIS HISTORY</p>
        <span className="text-xs text-foreground-muted">{rows.length} records</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border-subtle">
              {["Job ID", "Started", "Source", "Length", "Objects", "Alerts", "Peak threat", "Status", ""].map((h) => (
                <th key={h} className="px-5 py-3 text-left text-system-label font-normal whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {shown.length === 0 && (
              <tr>
                <td colSpan={9} className="px-5 py-10 text-center text-sm text-foreground-subtle">
                  {sessions.length === 0 ? "No analyses yet. Run the demo or upload a video to start." : "No records match."}
                </td>
              </tr>
            )}
            {shown.map((item) => {
              const level = sessionLevel(item);
              return (
                <tr key={item.id} className="hover:bg-background-surface/50 transition-colors">
                  <td className="px-5 py-3 text-sm font-mono text-foreground-muted whitespace-nowrap">{item.id}</td>
                  <td className="px-5 py-3 text-sm text-foreground-muted whitespace-nowrap">
                    {new Date(item.startedAt).toLocaleString()}
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground max-w-[220px] truncate" title={item.sourceName}>
                    {item.sourceName}
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground-muted">{duration(item.durationSec)}</td>
                  <td className="px-5 py-3 text-sm text-foreground">{item.tracks.length}</td>
                  <td className="px-5 py-3 text-sm text-foreground">{item.alerts}</td>
                  <td className="px-5 py-3">
                    <span className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-wide ${LEVEL_STYLE[level]}`}>
                      {level} · {item.peakScore}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <span className={`flex items-center gap-2 text-xs ${STATUS_STYLE[item.status].text}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_STYLE[item.status].dot}`} />
                      {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <button onClick={() => exportReport(item)} className="text-xs text-primary hover:text-primary/80">
                      Report
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between px-5 py-3 border-t border-border-subtle">
        <button
          onClick={() => setPage(Math.max(0, current - 1))}
          disabled={current === 0}
          className="text-xs text-foreground-muted hover:text-foreground transition-colors disabled:opacity-30"
        >
          ← Previous
        </button>
        <span className="text-xs text-foreground-subtle">
          Page {current + 1} of {pages}
        </span>
        <button
          onClick={() => setPage(Math.min(pages - 1, current + 1))}
          disabled={current >= pages - 1}
          className="text-xs text-foreground-muted hover:text-foreground transition-colors disabled:opacity-30"
        >
          Next →
        </button>
      </div>
    </div>
  );
};

export default HistoryTable;
