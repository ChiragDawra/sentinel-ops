import { useRef } from "react";
import { Camera, Clapperboard, Upload } from "lucide-react";
import { runtime } from "@/runtime/runtime";
import { useSentinel } from "@/store/sentinelStore";

/** The three ways to feed the pipeline: a recorded clip, a live camera, or the built-in demo. */
const SourceControls = () => {
  const input = useRef<HTMLInputElement>(null);
  const kind = useSentinel((s) => s.source.kind);
  const btn =
    "flex items-center gap-2 px-4 py-2 bg-background-surface border border-border-subtle text-sm transition-colors";
  const active = "text-primary border-primary/40";
  const idle = "text-foreground-muted hover:text-foreground";

  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        ref={input}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void runtime.loadFile(file);
          e.target.value = "";
        }}
      />
      <button className={`${btn} ${kind === "file" ? active : idle}`} onClick={() => input.current?.click()}>
        <Upload className="w-4 h-4" />
        Upload video
      </button>
      <button className={`${btn} ${kind === "camera" ? active : idle}`} onClick={() => void runtime.startCamera()}>
        <Camera className="w-4 h-4" />
        Use camera
      </button>
      <button className={`${btn} ${kind === "demo" ? active : idle}`} onClick={() => void runtime.startDemo()}>
        <Clapperboard className="w-4 h-4" />
        Run demo
      </button>
    </div>
  );
};

export default SourceControls;
