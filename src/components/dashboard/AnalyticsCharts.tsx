import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import type { Analytics } from "@/lib/analytics";

const LEVEL_COLOR = { LOW: "hsl(199, 89%, 48%)", MEDIUM: "hsl(38, 92%, 50%)", HIGH: "hsl(0, 72%, 51%)" };
const tooltipStyle = {
  background: "hsl(220, 8%, 7%)",
  border: "1px solid hsl(220, 8%, 15%)",
  borderRadius: "4px",
};
const axis = {
  stroke: "hsl(220, 8%, 40%)",
  tick: { fill: "hsl(220, 8%, 50%)", fontSize: 11 },
  axisLine: { stroke: "hsl(220, 8%, 15%)" },
};

const AnalyticsCharts = ({ data }: { data: Analytics }) => {
  const empty = data.totals.objects === 0 && data.totals.threats === 0;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Total label="ANALYSES" value={data.totals.sessions} />
        <Total label="OBJECTS" value={data.totals.objects} />
        <Total label="THREAT EVENTS" value={data.totals.threats} />
        <Total label="FLAGGED ANALYSES" value={data.totals.flagged} />
      </div>

      <div className="bg-background-elevated border border-border-subtle p-5">
        <p className="text-system-label mb-4">DETECTION TIMELINE</p>
        {empty && (
          <p className="text-xs text-foreground-subtle mb-2">
            Nothing in this period yet. Run the demo or upload a video and the charts fill in.
          </p>
        )}
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.timeline}>
              <CartesianGrid stroke="hsl(220, 8%, 15%)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" {...axis} interval="preserveStartEnd" />
              <YAxis {...axis} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: "hsl(220, 10%, 92%)" }} />
              <Line type="monotone" dataKey="objects" name="Objects" stroke="hsl(199, 89%, 48%)" strokeWidth={1.5} dot={false} />
              <Line type="monotone" dataKey="threats" name="Threat events" stroke="hsl(0, 72%, 51%)" strokeWidth={1.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="flex items-center gap-6 mt-4">
          <div className="flex items-center gap-2">
            <div className="w-3 h-[2px] bg-primary" />
            <span className="text-xs text-foreground-muted">Objects detected</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-[2px] bg-destructive" />
            <span className="text-xs text-foreground-muted">Threat events (critical alerts)</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-background-elevated border border-border-subtle p-5">
          <p className="text-system-label mb-4">THREAT DISTRIBUTION (PEAK LEVEL PER OBJECT)</p>
          <div className="h-48 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data.distribution} cx="50%" cy="50%" innerRadius={50} outerRadius={70} dataKey="value" stroke="none">
                  {data.distribution.map((entry) => (
                    <Cell key={entry.name} fill={LEVEL_COLOR[entry.name]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-4">
            {data.distribution.map((item) => (
              <div key={item.name} className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full" style={{ background: LEVEL_COLOR[item.name] }} />
                <span className="text-xs text-foreground-muted">
                  {item.name.charAt(0) + item.name.slice(1).toLowerCase()}: {item.value} ({item.percent}%)
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-background-elevated border border-border-subtle p-5">
          <p className="text-system-label mb-4">BEHAVIOUR PATTERNS (MOST SERIOUS PER OBJECT)</p>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.behaviors} layout="vertical">
                <CartesianGrid stroke="hsl(220, 8%, 15%)" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" {...axis} allowDecimals={false} />
                <YAxis type="category" dataKey="pattern" {...axis} width={80} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Objects" fill="hsl(199, 89%, 48%)" radius={[0, 2, 2, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};

const Total = ({ label, value }: { label: string; value: number }) => (
  <div className="bg-background-elevated border border-border-subtle p-4">
    <p className="text-system-label">{label}</p>
    <p className="text-2xl font-light mt-2 text-foreground">{value}</p>
  </div>
);

export default AnalyticsCharts;
