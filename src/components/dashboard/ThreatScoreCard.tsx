import { motion } from "framer-motion";
import { useSentinel } from "@/store/sentinelStore";

/**
 * Threat index for the most dangerous object in view right now, with the
 * four factors behind its score and the reasons in plain words.
 */
const ThreatScoreCard = () => {
  const tracks = useSentinel((s) => s.live.tracks);
  const top = tracks.reduce<(typeof tracks)[number] | null>(
    (best, t) => (!best || t.threat.score > best.threat.score ? t : best),
    null,
  );
  const score = top?.threat.score ?? 0;
  const color = score >= 70 ? "destructive" : score >= 40 ? "warning" : "primary";
  // Spelled out in full so Tailwind keeps the classes in the build.
  const badge = {
    destructive: "bg-destructive/10 text-destructive",
    warning: "bg-warning/10 text-warning",
    primary: "bg-primary/10 text-primary",
  }[color];
  const text = { destructive: "text-destructive", warning: "text-warning", primary: "text-primary" }[color];
  const label = top ? top.threat.verdict : "NO TARGETS";

  return (
    <div className="bg-background-elevated border border-border-subtle p-6">
      <div className="flex items-center justify-between mb-6">
        <p className="text-system-label">THREAT INDEX</p>
        <span className={`text-xs px-2 py-1 ${badge}`}>{label}</span>
      </div>

      <div className="flex items-center justify-center mb-4">
        <div className="relative w-32 h-32">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="hsl(var(--border-subtle))" strokeWidth="2" />
            <motion.circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke={`hsl(var(--${color}))`}
              strokeWidth="2"
              strokeLinecap="round"
              animate={{ strokeDasharray: `${score * 2.83} 283` }}
              transition={{ duration: 0.4, ease: "easeOut" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-3xl font-light ${text}`}>{score}</span>
            <span className="text-xs text-foreground-subtle">/100</span>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-foreground-muted mb-5 min-h-[1rem]">
        {top ? `${top.id} · ${top.threat.behavior.toLowerCase()}` : "Start a source to assess objects"}
      </p>

      <div className="space-y-3">
        <ScoreRow label="Zone proximity" value={top?.threat.breakdown.proximity ?? 0} />
        <ScoreRow label="Behavioral anomaly" value={top?.threat.breakdown.behavior ?? 0} />
        <ScoreRow label="Speed" value={top?.threat.breakdown.speed ?? 0} />
        <ScoreRow label="Object density" value={top?.threat.breakdown.density ?? 0} />
      </div>

      {top && (
        <ul className="mt-5 space-y-1 border-t border-border-subtle pt-4">
          {top.threat.reasons.slice(0, 3).map((r) => (
            <li key={r} className="text-xs text-foreground-muted">
              · {r}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const ScoreRow = ({ label, value }: { label: string; value: number }) => (
  <div className="flex items-center justify-between">
    <span className="text-xs text-foreground-muted">{label}</span>
    <div className="flex items-center gap-2">
      <div className="w-16 h-1 bg-background-surface overflow-hidden">
        <motion.div className="h-full bg-primary" animate={{ width: `${value}%` }} transition={{ duration: 0.4 }} />
      </div>
      <span className="text-xs text-foreground-subtle w-8 text-right">{value}</span>
    </div>
  </div>
);

export default ThreatScoreCard;
