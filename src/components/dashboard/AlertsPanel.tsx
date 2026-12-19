import type { AlertSeverity, SentinelAlert } from "@/engine/types";
import { selectAlert, useSentinel } from "@/store/sentinelStore";

interface AlertsPanelProps {
  /** Severities to show; all when omitted. */
  severities?: AlertSeverity[];
  limit?: number;
  onViewAll?: () => void;
}

const BAR: Record<AlertSeverity, string> = {
  critical: "bg-destructive",
  warning: "bg-warning",
  info: "bg-primary",
};

/** Alerts raised by the pipeline, newest first. Clicking one selects it for the details view. */
const AlertsPanel = ({ severities, limit = 50, onViewAll }: AlertsPanelProps) => {
  const all = useSentinel((s) => s.alerts);
  const selected = useSentinel((s) => s.selectedAlertId);
  const alerts = (severities ? all.filter((a) => severities.includes(a.severity)) : all).slice(0, limit);
  const critical = all.filter((a) => a.severity === "critical").length;

  return (
    <div className="bg-background-elevated border border-border-subtle">
      <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
        <p className="text-system-label">LIVE ALERTS</p>
        <div className="flex items-center gap-2">
          {critical > 0 && <span className="w-1.5 h-1.5 rounded-full bg-destructive animate-pulse" />}
          <span className="text-xs text-foreground-muted">{critical} Critical</span>
        </div>
      </div>

      <div className="divide-y divide-border-subtle max-h-80 overflow-auto">
        {alerts.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-foreground-subtle">
            No alerts yet. They appear here as the pipeline sees objects.
          </p>
        )}
        {alerts.map((alert) => (
          <AlertRow
            key={alert.id}
            alert={alert}
            active={alert.id === selected}
            onClick={() => selectAlert(alert.id)}
          />
        ))}
      </div>

      {onViewAll && (
        <div className="px-5 py-3 border-t border-border-subtle">
          <button onClick={onViewAll} className="text-xs text-primary hover:text-primary/80 transition-colors">
            View all alerts →
          </button>
        </div>
      )}
    </div>
  );
};

const AlertRow = ({ alert, active, onClick }: { alert: SentinelAlert; active: boolean; onClick: () => void }) => (
  <button
    onClick={onClick}
    className={`w-full text-left px-5 py-3 transition-colors ${
      active ? "bg-background-surface" : "hover:bg-background-surface/50"
    }`}
  >
    <div className="flex items-start gap-3">
      <div className={`w-1 self-stretch min-h-[40px] ${BAR[alert.severity]}`} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs text-foreground-subtle font-mono">
            {new Date(alert.at).toLocaleTimeString()}
          </span>
          <span className="text-[10px] text-foreground-subtle">{alert.objectId}</span>
        </div>
        <p className="text-sm text-foreground leading-snug">{alert.message}</p>
      </div>
    </div>
  </button>
);

export default AlertsPanel;
