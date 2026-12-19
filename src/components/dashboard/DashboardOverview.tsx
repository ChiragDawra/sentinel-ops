import { Target, AlertTriangle, Activity, Radar } from "lucide-react";
import StatCard from "./StatCard";
import ThreatScoreCard from "./ThreatScoreCard";
import AlertsPanel from "./AlertsPanel";
import VideoPanel from "./VideoPanel";
import { useSentinel } from "@/store/sentinelStore";

interface DashboardOverviewProps {
  onNavigate?: (section: string) => void;
}

const DashboardOverview = ({ onNavigate }: DashboardOverviewProps) => {
  const tracks = useSentinel((s) => s.live.tracks);
  const sessions = useSentinel((s) => s.sessions);
  const alerts = useSentinel((s) => s.alerts);

  const totalObjects = sessions.reduce((n, s) => n + s.tracks.length, 0);
  const dayAgo = Date.now() - 86_400_000;
  const objectsToday = sessions.filter((s) => s.startedAt >= dayAgo).reduce((n, s) => n + s.tracks.length, 0);
  const active = tracks.filter((t) => t.threat.level !== "LOW");
  const hourAgo = Date.now() - 3_600_000;
  const recentCritical = alerts.filter((a) => a.severity === "critical" && a.at >= hourAgo).length;
  const risk = tracks.reduce((m, t) => Math.max(m, t.threat.score), 0);
  const inZone = tracks.filter((t) => t.threat.insideZone).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="OBJECTS DETECTED"
          value={totalObjects.toLocaleString()}
          change={`${objectsToday} in the last 24 hours`}
          icon={<Target className="w-4 h-4" />}
        />
        <StatCard
          label="ACTIVE THREATS"
          value={active.length}
          change={`${recentCritical} critical alert${recentCritical === 1 ? "" : "s"} in the last hour`}
          trend={active.length ? "up" : "neutral"}
          icon={<AlertTriangle className="w-4 h-4" />}
          variant={active.some((t) => t.threat.level === "HIGH") ? "critical" : active.length ? "warning" : "default"}
        />
        <StatCard
          label="RISK INDEX"
          value={risk}
          change={risk >= 70 ? "Elevated" : risk >= 40 ? "Moderate" : "Low"}
          icon={<Activity className="w-4 h-4" />}
        />
        <StatCard
          label="OBJECTS TRACKED"
          value={tracks.length}
          change={`${inZone} in restricted zone`}
          icon={<Radar className="w-4 h-4" />}
          variant="primary"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2">
          <VideoPanel compact />
        </div>
        <div className="space-y-6">
          <ThreatScoreCard />
          <AlertsPanel limit={6} onViewAll={onNavigate ? () => onNavigate("alerts") : undefined} />
        </div>
      </div>
    </div>
  );
};

export default DashboardOverview;
