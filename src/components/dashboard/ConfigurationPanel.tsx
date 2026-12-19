import { useState } from "react";
import { toast } from "sonner";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { DEFAULT_ZONE } from "@/engine/types";
import { DEFAULT_APP_SETTINGS, saveSettings, useSentinel, type AppSettings } from "@/store/sentinelStore";

/** Settings that drive the live pipeline. Saved in this browser and applied straight away. */
const ConfigurationPanel = () => {
  const saved = useSentinel((s) => s.settings);
  const [draft, setDraft] = useState<AppSettings>(saved);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setNote = (key: keyof AppSettings["notifications"], value: boolean) =>
    setDraft((d) => ({ ...d, notifications: { ...d.notifications, [key]: value } }));

  const save = async () => {
    let next = draft;
    if (draft.notifications.browser && typeof Notification !== "undefined" && Notification.permission !== "granted") {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        next = { ...draft, notifications: { ...draft.notifications, browser: false } };
        setDraft(next);
        toast.warning("The browser declined notifications, so that option stays off.");
      }
    }
    saveSettings(next);
    toast.success("Configuration saved and applied.");
  };

  return (
    <div className="space-y-6">
      <div className="bg-background-elevated border border-border-subtle p-6">
        <p className="text-system-label mb-6">DETECTION SETTINGS</p>
        <div className="space-y-6">
          <SliderRow
            label="Detection sensitivity"
            value={draft.sensitivity}
            suffix="%"
            onChange={(v) => set("sensitivity", v)}
            help="Higher finds fainter, more distant drones but lets in more noise such as birds and leaves."
          />
          <div className="border-t border-border-subtle pt-6">
            <SliderRow
              label="Alert threshold"
              value={draft.alertThreshold}
              onChange={(v) => set("alertThreshold", v)}
              help="Threat score at which an object raises a critical alert and its analysis is flagged."
            />
          </div>
          <div className="border-t border-border-subtle pt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
            <NumberField
              label="Frames to confirm a track"
              value={draft.confirmHits}
              min={2}
              max={15}
              onChange={(v) => set("confirmHits", v)}
            />
            <NumberField
              label="Smallest object (px at processing size)"
              value={Math.round(draft.minBlobArea * draft.processingWidth * draft.processingWidth * 0.5625)}
              min={2}
              max={400}
              onChange={(v) => set("minBlobArea", v / (draft.processingWidth * draft.processingWidth * 0.5625))}
            />
            <div>
              <label className="text-xs text-foreground-muted mb-1 block">Processing width</label>
              <select
                value={draft.processingWidth}
                onChange={(e) => set("processingWidth", Number(e.target.value))}
                className="w-full bg-background-surface border border-border-subtle text-foreground text-sm px-3 py-2"
              >
                <option value={240}>240 px (fastest)</option>
                <option value={320}>320 px (balanced)</option>
                <option value={480}>480 px (small, distant drones)</option>
              </select>
            </div>
          </div>
          <div className="border-t border-border-subtle pt-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-foreground">Restricted zone</p>
              <p className="text-xs text-foreground-subtle">
                {draft.zone.length}-point polygon. Draw it on the video in Video Intelligence.
              </p>
            </div>
            <button
              onClick={() => set("zone", DEFAULT_ZONE)}
              className="px-3 py-1.5 border border-border-subtle text-xs text-foreground-muted hover:text-foreground"
            >
              Reset to default zone
            </button>
          </div>
        </div>
      </div>

      <div className="bg-background-elevated border border-border-subtle p-6">
        <p className="text-system-label mb-6">NOTIFICATION SETTINGS</p>
        <div className="space-y-4">
          <ToggleRow
            title="Critical alerts"
            help="Pop-up for zone entries and scores over the alert threshold"
            checked={draft.notifications.critical}
            onChange={(v) => setNote("critical", v)}
          />
          <ToggleRow
            title="Warnings"
            help="Pop-up for loitering, approaches and suspicious objects"
            checked={draft.notifications.warning}
            onChange={(v) => setNote("warning", v)}
          />
          <ToggleRow
            title="Information"
            help="Pop-up for every new object and lost track"
            checked={draft.notifications.info}
            onChange={(v) => setNote("info", v)}
          />
          <ToggleRow
            title="System notifications"
            help="Also notify through the operating system for critical alerts while this tab is in the background"
            checked={draft.notifications.browser}
            onChange={(v) => setNote("browser", v)}
          />
        </div>
      </div>

      <div className="bg-background-elevated border border-border-subtle p-6">
        <p className="text-system-label mb-6">DATA</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <NumberField
            label="Keep history for (days)"
            value={draft.retentionDays}
            min={1}
            max={365}
            onChange={(v) => set("retentionDays", v)}
          />
          <p className="text-xs text-foreground-subtle self-end">
            Video never leaves this device. Only alerts and analysis summaries are saved, in this browser's storage.
          </p>
        </div>
      </div>

      <div className="flex justify-end gap-3">
        <button
          onClick={() => setDraft(DEFAULT_APP_SETTINGS)}
          className="px-4 py-2.5 border border-border-subtle text-sm text-foreground-muted hover:text-foreground"
        >
          Restore defaults
        </button>
        <button
          onClick={() => void save()}
          disabled={!dirty}
          className="px-6 py-2.5 bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
        >
          Save configuration
        </button>
      </div>
    </div>
  );
};

const SliderRow = ({
  label,
  value,
  suffix = "",
  help,
  onChange,
}: {
  label: string;
  value: number;
  suffix?: string;
  help: string;
  onChange: (v: number) => void;
}) => (
  <div>
    <div className="flex items-center justify-between mb-3">
      <label className="text-sm text-foreground">{label}</label>
      <span className="text-sm text-primary font-mono">
        {value}
        {suffix}
      </span>
    </div>
    <Slider value={[value]} onValueChange={(v) => onChange(v[0])} max={100} step={1} className="w-full" aria-label={label} />
    <p className="text-xs text-foreground-subtle mt-2">{help}</p>
  </div>
);

const NumberField = ({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) => (
  <div>
    <label className="text-xs text-foreground-muted mb-1 block">{label}</label>
    <Input
      type="number"
      value={value}
      min={min}
      max={max}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n))));
      }}
      className="bg-background-surface border-border-subtle text-foreground"
    />
  </div>
);

const ToggleRow = ({
  title,
  help,
  checked,
  onChange,
}: {
  title: string;
  help: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) => (
  <div className="flex items-center justify-between gap-4 border-t border-border-subtle pt-4 first:border-t-0 first:pt-0">
    <div>
      <p className="text-sm text-foreground">{title}</p>
      <p className="text-xs text-foreground-subtle">{help}</p>
    </div>
    <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
  </div>
);

export default ConfigurationPanel;
