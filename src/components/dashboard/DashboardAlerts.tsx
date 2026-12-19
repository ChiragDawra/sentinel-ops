import { useState } from "react";
import { motion } from "framer-motion";
import AlertsPanel from "./AlertsPanel";
import type { AlertSeverity } from "@/engine/types";
import { download, toCsv, useSentinel } from "@/store/sentinelStore";

const FILTERS: Record<string, AlertSeverity[] | undefined> = {
  all: undefined,
  critical: ["critical"],
  warning: ["critical", "warning"],
};

const DashboardAlerts = () => {
  const [filter, setFilter] = useState<keyof typeof FILTERS>("all");
  const alerts = useSentinel((s) => s.alerts);
  const sessions = useSentinel((s) => s.sessions);
  const selectedId = useSentinel((s) => s.selectedAlertId);
  const selected = alerts.find((a) => a.id === selectedId) ?? null;
  const session = selected ? sessions.find((s) => s.id === selected.sessionId) : undefined;
  const track = session?.tracks.find((t) => t.id === selected?.objectId);
  const related = selected
    ? alerts.filter((a) => a.sessionId === selected.sessionId && a.objectId === selected.objectId)
    : [];

  const count = (sev: AlertSeverity) => alerts.filter((a) => a.severity === sev).length;

  const exportCsv = () => {
    const rows: (string | number)[][] = [
      ["id", "time", "media_time_s", "severity", "kind", "object", "score", "message", "session"],
      ...alerts.map((a) => [
        a.id,
        new Date(a.at).toISOString(),
        a.mediaTime.toFixed(2),
        a.severity,
        a.kind,
        a.objectId,
        a.score,
        a.message,
        a.sessionId,
      ]),
    ];
    download(`sentinel-alerts-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows), "text/csv");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-light text-foreground">Alert Management</h2>
          <p className="text-sm text-foreground-muted">Every alert the pipeline raised, newest first</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as keyof typeof FILTERS)}
            className="px-4 py-2 bg-background-surface border border-border-subtle text-sm text-foreground"
            aria-label="Filter by priority"
          >
            <option value="all">All priorities</option>
            <option value="critical">Critical only</option>
            <option value="warning">Warning and above</option>
          </select>
          <button
            onClick={exportCsv}
            disabled={alerts.length === 0}
            className="px-4 py-2 bg-primary text-primary-foreground text-sm hover:bg-primary/90 transition-colors disabled:opacity-40"
          >
            Export alerts (CSV)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <AlertStatCard label="Critical" count={count("critical")} tone="destructive" />
        <AlertStatCard label="Warning" count={count("warning")} tone="warning" />
        <AlertStatCard label="Info" count={count("info")} tone="primary" />
        <AlertStatCard label="Total" count={alerts.length} tone="foreground" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <AlertsPanel severities={FILTERS[filter]} limit={500} />

        <div className="bg-background-elevated border border-border-subtle p-6">
          <p className="text-system-label mb-4">ALERT DETAILS</p>
          {!selected ? (
            <div className="text-center py-12">
              <p className="text-foreground-muted text-sm">Select an alert to view details</p>
            </div>
          ) : (
            <div className="space-y-5 text-sm">
              <div>
                <p className="text-foreground text-base">{selected.message}</p>
                <p className="text-xs text-foreground-subtle mt-1">
                  {new Date(selected.at).toLocaleString()} · {selected.severity} · {selected.kind}
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-3">
                <Fact label="Object" value={selected.objectId} />
                <Fact label="Score at alert" value={String(selected.score)} />
                <Fact label="Source" value={session?.sourceName ?? "—"} />
                <Fact label="Point in source" value={`${selected.mediaTime.toFixed(1)} s`} />
                <Fact label="Peak score" value={track ? String(track.peakScore) : "—"} />
                <Fact label="Most serious behaviour" value={track ? track.behavior.toLowerCase() : "—"} />
                <Fact label="Entered zone" value={track ? (track.enteredZone ? "yes" : "no") : "—"} />
                <Fact
                  label="Time in view"
                  value={track ? `${Math.max(0, track.lastSeen - track.firstSeen).toFixed(1)} s` : "—"}
                />
              </dl>
              <div>
                <p className="text-system-label mb-2">EVENTS FOR THIS OBJECT</p>
                <ul className="space-y-1 font-mono text-xs">
                  {related
                    .slice()
                    .reverse()
                    .map((a) => (
                      <li key={a.id} className="text-foreground-muted">
                        T+{a.mediaTime.toFixed(1)}s {a.message}
                      </li>
                    ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt className="text-xs text-foreground-subtle">{label}</dt>
    <dd className="text-foreground">{value}</dd>
  </div>
);

const TONES = {
  destructive: { dot: "bg-destructive", text: "text-destructive" },
  warning: { dot: "bg-warning", text: "text-warning" },
  primary: { dot: "bg-primary", text: "text-primary" },
  foreground: { dot: "bg-foreground-subtle", text: "text-foreground" },
};

const AlertStatCard = ({ label, count, tone }: { label: string; count: number; tone: keyof typeof TONES }) => (
  <motion.div
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    className="bg-background-elevated border border-border-subtle p-4"
  >
    <div className="flex items-center justify-between">
      <p className="text-system-label">{label.toUpperCase()}</p>
      <div className={`w-2 h-2 rounded-full ${TONES[tone].dot}`} />
    </div>
    <p className={`text-2xl font-light mt-2 ${TONES[tone].text}`}>{count}</p>
  </motion.div>
);

export default DashboardAlerts;
