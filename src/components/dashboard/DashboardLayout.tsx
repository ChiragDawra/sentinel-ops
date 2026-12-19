import { ReactNode, useEffect, useRef } from "react";
import { toast } from "sonner";
import { getState, markAlertsSeen, subscribe, useSentinel } from "@/store/sentinelStore";
import RadarLogo from "../landing/RadarLogo";
import { 
  LayoutDashboard, 
  Video, 
  AlertTriangle, 
  BarChart3, 
  History, 
  Settings,
  Bell
} from "lucide-react";

interface DashboardLayoutProps {
  children: ReactNode;
  activeSection: string;
  onSectionChange: (section: string) => void;
}

const navItems = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "video", label: "Video Intelligence", icon: Video },
  { id: "alerts", label: "Alerts", icon: AlertTriangle },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Configuration", icon: Settings },
];

const DashboardLayout = ({ children, activeSection, onSectionChange }: DashboardLayoutProps) => {
  useAlertToasts();
  const unseen = useSentinel((s) => s.unseenCritical);
  useEffect(() => {
    if (activeSection === "alerts") markAlertsSeen();
  }, [activeSection, unseen]);
  return (
    <div className="min-h-screen bg-background flex">
      {/* Sidebar */}
      <aside className="w-16 lg:w-64 shrink-0 bg-background-elevated border-r border-border-subtle flex flex-col">
        {/* Logo */}
        <div className="p-4 lg:p-6 border-b border-border-subtle">
          <div className="flex items-center gap-3">
            <RadarLogo />
            <div className="hidden lg:block">
              <p className="text-xs font-medium tracking-widest uppercase text-foreground">SENTINEL</p>
              <p className="text-[10px] text-foreground-subtle">Ops console</p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-2 lg:p-4">
          <ul className="space-y-1">
            {navItems.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => onSectionChange(item.id)}
                  title={item.label}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm transition-colors ${
                    activeSection === item.id
                      ? "bg-background-surface text-primary"
                      : "text-foreground-muted hover:text-foreground hover:bg-background-surface/50"
                  }`}
                >
                  <item.icon className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Engine status */}
        <EngineStatus />
      </aside>

      {/* Main content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="h-14 bg-background-elevated border-b border-border-subtle flex items-center justify-between px-6">
          <div>
            <p className="text-sm text-foreground-muted">
              {navItems.find(i => i.id === activeSection)?.label || "Dashboard"}
            </p>
          </div>
          <div className="flex items-center gap-4">
            {/* Notifications */}
            <button
              className="relative p-2 hover:bg-background-surface transition-colors"
              onClick={() => onSectionChange("alerts")}
              aria-label={unseen ? `${unseen} new critical alerts` : "Alerts"}
            >
              <Bell className="w-4 h-4 text-foreground-muted" />
              {unseen > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-destructive rounded-full text-[10px] leading-4 text-white text-center">
                  {unseen > 99 ? "99+" : unseen}
                </span>
              )}
            </button>
            
            {/* User */}
            <div className="flex items-center gap-3">
              <div className="text-right hidden sm:block">
                <p className="text-xs text-foreground">Local operator</p>
                <p className="text-[10px] text-foreground-subtle">Processing on this device</p>
              </div>
              <div className="w-8 h-8 bg-background-surface border border-border-subtle flex items-center justify-center">
                <span className="text-xs text-foreground-muted">OP</span>
              </div>
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-auto p-4 lg:p-6 bg-background">
          {children}
        </main>
      </div>
    </div>
  );
};

const EngineStatus = () => {
  const source = useSentinel((s) => s.source);
  const fps = useSentinel((s) => s.live.processingFps);
  const ms = useSentinel((s) => s.live.processingMs);
  const running = source.status === "running";
  const dot = source.status === "error" ? "bg-destructive" : running ? "bg-success" : "bg-foreground-subtle";
  const text =
    source.status === "error" ? "Source error" : running ? "Engine running" : source.kind ? `Engine ${source.status}` : "Engine idle";
  return (
    <div className="p-4 border-t border-border-subtle hidden lg:block">
      <div className="flex items-center gap-2 mb-3">
        <div className={`w-1.5 h-1.5 rounded-full ${dot}`} />
        <span className="text-xs text-foreground-muted">{text}</span>
      </div>
      <div className="text-[10px] text-foreground-subtle">
        <p>{running ? `${fps} frames/s analysed` : "No source"}</p>
        <p>{running ? `${ms.toFixed(1)} ms per frame` : "Choose one in Video Intelligence"}</p>
      </div>
    </div>
  );
};

/** Pop-ups (and optional system notifications) for new alerts, per the notification settings. */
function useAlertToasts() {
  const seen = useRef<string | null>(getState().alerts[0]?.id ?? null);
  useEffect(
    () =>
      subscribe(() => {
        const { alerts, settings } = getState();
        if (!alerts.length || alerts[0].id === seen.current) return;
        const fresh: typeof alerts = [];
        for (const a of alerts) {
          if (a.id === seen.current) break;
          fresh.push(a);
          if (fresh.length >= 5) break;
        }
        seen.current = alerts[0].id;
        for (const a of fresh.reverse()) {
          const text = `${a.objectId}: ${a.message}`;
          if (a.severity === "critical" && settings.notifications.critical) toast.error(text);
          else if (a.severity === "warning" && settings.notifications.warning) toast.warning(text);
          else if (a.severity === "info" && settings.notifications.info) toast(text);
          if (
            a.severity === "critical" &&
            settings.notifications.browser &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted" &&
            document.hidden
          ) {
            new Notification("Sentinel Ops alert", { body: text, tag: a.id });
          }
        }
      }),
    [],
  );
}

export default DashboardLayout;