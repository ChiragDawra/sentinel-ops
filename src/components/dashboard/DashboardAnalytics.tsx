import { useMemo, useState } from "react";
import AnalyticsCharts from "./AnalyticsCharts";
import { buildAnalytics, type Range } from "@/lib/analytics";
import { download, useSentinel } from "@/store/sentinelStore";

const DashboardAnalytics = () => {
  const [range, setRange] = useState<Range>("24h");
  const sessions = useSentinel((s) => s.sessions);
  const alerts = useSentinel((s) => s.alerts);
  const data = useMemo(() => buildAnalytics(sessions, alerts, range), [sessions, alerts, range]);

  const exportReport = () => {
    const report = { generated: new Date().toISOString(), range, ...data };
    download(`sentinel-analytics-${range}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(report, null, 2), "application/json");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-light text-foreground">Analytics</h2>
          <p className="text-sm text-foreground-muted">Detection patterns and threat analysis across saved analyses</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as Range)}
            className="px-4 py-2 bg-background-surface border border-border-subtle text-sm text-foreground"
            aria-label="Time range"
          >
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
          <button
            onClick={exportReport}
            className="px-4 py-2 bg-background-surface border border-border-subtle text-sm text-foreground-muted hover:text-foreground transition-colors"
          >
            Export report
          </button>
        </div>
      </div>
      <AnalyticsCharts data={data} />
    </div>
  );
};

export default DashboardAnalytics;
