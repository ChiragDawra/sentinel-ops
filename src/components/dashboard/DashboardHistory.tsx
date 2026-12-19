import { useState } from "react";
import HistoryTable from "./HistoryTable";
import { clearHistory, useSentinel, type Session } from "@/store/sentinelStore";

const DashboardHistory = () => {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | Session["status"]>("all");
  const count = useSentinel((s) => s.sessions.length);
  const retention = useSentinel((s) => s.settings.retentionDays);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-light text-foreground">Analysis History</h2>
          <p className="text-sm text-foreground-muted">
            Past analyses, kept in this browser for {retention} days
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search job ID or file…"
            className="px-4 py-2 bg-background-surface border border-border-subtle text-sm text-foreground placeholder:text-foreground-subtle w-64"
          />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as "all" | Session["status"])}
            className="px-4 py-2 bg-background-surface border border-border-subtle text-sm text-foreground"
            aria-label="Filter by status"
          >
            <option value="all">All status</option>
            <option value="completed">Completed</option>
            <option value="running">Running</option>
            <option value="flagged">Flagged</option>
          </select>
          <button
            onClick={() => {
              if (window.confirm("Delete every saved analysis and alert from this browser?")) clearHistory();
            }}
            disabled={count === 0}
            className="px-4 py-2 border border-border-subtle text-sm text-foreground-muted hover:text-destructive disabled:opacity-40"
          >
            Clear history
          </button>
        </div>
      </div>

      <HistoryTable query={query} status={status} />
    </div>
  );
};

export default DashboardHistory;
