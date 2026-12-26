import React, { useCallback, useEffect, useState, useMemo } from "react";
import { toast } from "sonner";
import {
  SlidersHorizontal,
  Clock,
  Video,
  Database,
  ShieldCheck,
  RotateCcw,
  Save,
  AlertTriangle,
  Trash2,
  RefreshCw,
  Eye,
  EyeOff,
  KeyRound,
  Sparkles,
  Camera,
  UserCheck,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CustomSelect } from "@/components/ui/custom-select";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { api, apiUrl, getKioskToken, setKioskToken } from "@/lib/api";

type Cam = { id: string; name: string; url: string; mode: string };
type State = { v: Record<string, number | string>; cams: Cam[] };

type F = {
  k: string;
  label: string;
  help: string;
  kind: "range" | "number" | "text" | "select";
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  rec?: [number, number];
  warn?: [string, string];
  opts?: string[];
};

const DEFAULTS: State["v"] = {
  match_threshold: 0.45,
  duplicate_threshold: 0.65,
  confirm_frames: 3,
  attendance_cooldown_s: 300,
  min_checkout_gap_min: 60,
  late_cutoff: "09:15",
  default_mode: "auto",
};

const SECTIONS: {
  id: string;
  title: string;
  shortTitle: string;
  blurb: string;
  icon: React.ElementType;
  fields?: F[];
}[] = [
  {
    id: "recognition",
    title: "Recognition Strictness",
    shortTitle: "Recognition",
    blurb: "Tune cosine similarity thresholds for ArcFace 512-D identity matching.",
    icon: SlidersHorizontal,
    fields: [
      {
        k: "match_threshold",
        label: "Match strictness threshold",
        kind: "range",
        min: 0.3,
        max: 0.7,
        step: 0.01,
        rec: [0.42, 0.52],
        help: "Cosine similarity required to verify a face. Higher reduces false matches but needs cleaner lighting.",
        warn: [
          "Low threshold: Different individuals may match as the same identity.",
          "High threshold: Enrolled faces may fail verification in dim lighting.",
        ],
      },
      {
        k: "duplicate_threshold",
        label: "Duplicate enrollment boundary",
        kind: "range",
        min: 0.5,
        max: 0.8,
        step: 0.01,
        rec: [0.6, 0.7],
        help: "Prevents the same person from being enrolled twice under different ID codes.",
        warn: [
          "Low limit: New enrollees may be falsely flagged as duplicates.",
          "High limit: Accidental duplicate registrations may slip through.",
        ],
      },
      {
        k: "confirm_frames",
        label: "Sequential confirm frames",
        kind: "number",
        min: 1,
        max: 10,
        unit: "frames",
        help: "Consecutive video frames required to match before logging attendance.",
      },
    ],
  },
  {
    id: "attendance",
    title: "Attendance Rules & Timers",
    shortTitle: "Rules & Timers",
    blurb: "Configure arrival cutoffs, repeat-scan cooldowns, and auto check-in/out gaps.",
    icon: Clock,
    fields: [
      {
        k: "late_cutoff",
        label: "Late Arrival Cutoff Time",
        kind: "text",
        help: "Check-ins logged after this 24-hr institutional time (HH:MM) are flagged Late.",
      },
      {
        k: "default_mode",
        label: "Default Camera Operating Mode",
        kind: "select",
        opts: ["auto", "check_in", "check_out"],
        help: "Auto treats morning arrival as Check-In and afternoon exit as Check-Out.",
      },
      {
        k: "attendance_cooldown_s",
        label: "Repeat-Scan Cooldown",
        kind: "number",
        min: 30,
        max: 1800,
        unit: "seconds",
        help: "Cooldown window before the same person can trigger another attendance log.",
      },
      {
        k: "min_checkout_gap_min",
        label: "Minimum Gap for Check-Out",
        kind: "number",
        min: 10,
        max: 480,
        unit: "minutes",
        help: "In Auto mode, early departures within this gap after check-in are ignored.",
      },
    ],
  },
  {
    id: "cameras",
    title: "Connected Video Sources",
    shortTitle: "Video Sources",
    blurb: "Manage USB webcams and RTSP IP camera endpoints for the backend worker.",
    icon: Video,
  },
  {
    id: "gallery",
    title: "Face Vector Gallery",
    shortTitle: "Vector Gallery",
    blurb: "Synchronize in-memory ArcFace 512-D embeddings with the encrypted database.",
    icon: Database,
  },
  {
    id: "access",
    title: "Access & Credentials",
    shortTitle: "Access",
    blurb: "Kiosk terminal token, active operator session, and authentication status.",
    icon: ShieldCheck,
  },
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function validateSettings(state: State): string[] {
  const errors: string[] = [];
  const mt = Number(state.v.match_threshold);
  const dt = Number(state.v.duplicate_threshold);
  const cf = Number(state.v.confirm_frames);
  const cd = Number(state.v.attendance_cooldown_s);
  const gap = Number(state.v.min_checkout_gap_min);
  const cutoff = String(state.v.late_cutoff ?? "").trim();

  if (Number.isNaN(mt) || mt < 0.2 || mt > 0.9) {
    errors.push("Match threshold must be between 0.20 and 0.90.");
  }
  if (Number.isNaN(dt) || dt < 0.3 || dt > 0.95) {
    errors.push("Duplicate threshold must be between 0.30 and 0.95.");
  }
  if (!Number.isInteger(cf) || cf < 1 || cf > 30) {
    errors.push("Confirm frames must be a whole number from 1 to 30.");
  }
  if (Number.isNaN(cd) || cd < 10 || cd > 3600) {
    errors.push("Cooldown must be between 10 and 3600 seconds.");
  }
  if (Number.isNaN(gap) || gap < 5 || gap > 720) {
    errors.push("Minimum check-out gap must be between 5 and 720 minutes.");
  }
  if (!TIME_RE.test(cutoff)) {
    errors.push("Late arrival cutoff must be in 24-hour HH:MM format (e.g. 09:15).");
  }
  state.cams.forEach((c, idx) => {
    if (!c.url.trim()) errors.push(`Camera #${idx + 1} source URL cannot be empty.`);
  });
  return errors;
}

const inputClass =
  "h-9 rounded-xl border border-v-border bg-bg-page px-3 text-[13px] text-text outline-none " +
  "hover:border-primary/40 focus:border-primary focus:ring-2 focus:ring-primary-soft transition-all disabled:opacity-50";

function SettingRow({
  f,
  value,
  set,
  disabled,
}: {
  f: F;
  value: number | string;
  set: (x: number | string) => void;
  disabled: boolean;
}) {
  const n = Number(value);
  const warn =
    f.rec && f.warn ? (n < f.rec[0] ? f.warn[0] : n > f.rec[1] ? f.warn[1] : "") : "";
  const isRecommended = f.rec ? n >= f.rec[0] && n <= f.rec[1] : true;

  // Percentage range for the shaded recommended band on slider track
  const recLeftPct =
    f.kind === "range" && f.rec && f.min !== undefined && f.max !== undefined
      ? ((f.rec[0] - f.min) / (f.max - f.min)) * 100
      : 0;
  const recWidthPct =
    f.kind === "range" && f.rec && f.min !== undefined && f.max !== undefined
      ? ((f.rec[1] - f.rec[0]) / (f.max - f.min)) * 100
      : 0;

  return (
    <div className="flex flex-col gap-3 py-4.5 border-b border-v-border/70 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
      <div className="max-w-lg space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-semibold text-text">{f.label}</span>
          {f.rec && (
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-semibold ${
                isRecommended
                  ? "bg-primary-soft text-primary border border-primary/20"
                  : "bg-warning-soft text-warning-text border border-warning/30"
              }`}
            >
              {isRecommended ? "Recommended" : "Custom"}
            </span>
          )}
        </div>
        <p className="text-xs text-text-muted leading-relaxed">{f.help}</p>
        {warn && (
          <div className="mt-2 flex items-start gap-2 rounded-xl bg-warning-soft border border-warning/25 p-2.5 text-warning-text text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{warn}</span>
          </div>
        )}
      </div>

      <div className="shrink-0 flex items-center">
        {f.kind === "range" && (
          <div className="w-full sm:w-72 space-y-2">
            <div className="flex items-center gap-3">
              <div className="relative flex-1 flex items-center">
                {f.rec && (
                  <div
                    className="absolute h-2 rounded-full bg-primary/20 pointer-events-none"
                    style={{ left: `${recLeftPct}%`, width: `${recWidthPct}%` }}
                  />
                )}
                <input
                  type="range"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={n}
                  disabled={disabled}
                  onChange={(e) => set(Number(e.target.value))}
                  className="relative z-10 w-full accent-primary h-1.5 bg-transparent rounded-lg cursor-pointer"
                />
              </div>
              <span className="font-mono text-xs font-bold text-primary bg-primary-soft border border-primary/25 px-2.5 py-1 rounded-lg tabular-nums min-w-[54px] text-center">
                {n.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between font-mono text-[10px] text-text-muted">
              <span>{f.min}</span>
              <span className="text-primary font-semibold">
                ideal {f.rec![0]}–{f.rec![1]}
              </span>
              <span>{f.max}</span>
            </div>
          </div>
        )}

        {f.kind === "number" && (
          <div className="inline-flex items-center gap-2">
            <input
              type="number"
              min={f.min}
              max={f.max}
              value={n}
              disabled={disabled}
              onChange={(e) => set(Number(e.target.value))}
              className={`${inputClass} w-24 text-right font-mono font-semibold`}
            />
            <span className="text-[11px] font-mono text-text-muted bg-bg-page border border-v-border px-2.5 py-1.5 rounded-lg">
              {f.unit}
            </span>
          </div>
        )}

        {f.kind === "text" && (
          <input
            type="text"
            value={value}
            placeholder="09:15"
            disabled={disabled}
            onChange={(e) => set(e.target.value)}
            className={`${inputClass} w-28 font-mono text-center font-bold tracking-wider`}
          />
        )}

        {f.kind === "select" && (
          <CustomSelect
            value={String(value)}
            disabled={disabled}
            onChange={set}
            className="min-w-[180px]"
          >
            {f.opts!.map((o) => (
              <option key={o} value={o}>
                {o === "auto" ? "Automatic (In/Out)" : o === "check_in" ? "Check-In Only" : "Check-Out Only"}
              </option>
            ))}
          </CustomSelect>
        )}
      </div>
    </div>
  );
}

function CamerasSection({
  cams,
  set,
  disabled,
}: {
  cams: Cam[];
  set: (c: Cam[]) => void;
  disabled: boolean;
}) {
  const edit = (id: string, p: Partial<Cam>) =>
    set(cams.map((c) => (c.id === id ? { ...c, ...p } : c)));

  const addPreset = (type: "usb" | "rtsp") => {
    const id = `cam-${Date.now()}`;
    set([
      ...cams,
      type === "usb"
        ? { id, name: `Kiosk USB Camera ${cams.length + 1}`, url: "0", mode: "auto" }
        : {
            id,
            name: `Campus Gate ${cams.length + 1}`,
            url: "rtsp://admin:password@192.168.1.100:554/live/ch0",
            mode: "check_in",
          },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-v-border/70">
        <p className="text-xs text-text-muted">
          Configured backend worker feeds (<strong className="text-text">{cams.length}</strong> total)
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => addPreset("usb")}
            className="h-8 text-xs border-v-border bg-surface hover:bg-bg-page rounded-xl gap-1.5 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-primary" />
            Add USB
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => addPreset("rtsp")}
            className="h-8 text-xs border-v-border bg-surface hover:bg-bg-page rounded-xl gap-1.5 cursor-pointer"
          >
            <Video className="w-3.5 h-3.5 text-primary" />
            Add RTSP
          </Button>
        </div>
      </div>

      {cams.length === 0 ? (
        <div className="p-8 text-center rounded-2xl border border-dashed border-v-border bg-bg-page/50">
          <Video className="w-7 h-7 text-text-faint mx-auto mb-2" />
          <p className="text-sm font-semibold text-text">No worker cameras configured</p>
          <p className="text-xs text-text-muted mt-1 max-w-sm mx-auto">
            Add a USB webcam (`0`) or an RTSP stream URI to enable continuous gate ingestion.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {cams.map((c, idx) => (
            <div
              key={c.id}
              className="p-4 rounded-xl border border-v-border bg-bg-page/40 hover:border-primary/40 transition-colors space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                  <span className="font-mono text-xs font-bold text-text uppercase">
                    Feed #{idx + 1}
                  </span>
                  <Badge variant="outline" className="text-[10px] font-mono border-v-border bg-surface">
                    {c.id}
                  </Badge>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => set(cams.filter((x) => x.id !== c.id))}
                  className="p-1.5 text-text-muted hover:text-danger hover:bg-danger-soft rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  title="Remove camera"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_2.4fr_1.2fr] gap-3">
                <div>
                  <label className="text-[10px] font-mono font-semibold uppercase text-text-muted block mb-1">
                    Label
                  </label>
                  <input
                    className={`${inputClass} w-full bg-surface font-medium`}
                    value={c.name}
                    placeholder="e.g. Main Entrance"
                    disabled={disabled}
                    onChange={(e) => edit(c.id, { name: e.target.value })}
                  />
                </div>

                <div>
                  <label className="text-[10px] font-mono font-semibold uppercase text-text-muted block mb-1">
                    Source (RTSP URI or 0)
                  </label>
                  <input
                    className={`${inputClass} w-full bg-surface font-mono text-xs`}
                    value={c.url}
                    placeholder="0 or rtsp://user:pass@ip:554/stream"
                    disabled={disabled}
                    onChange={(e) => edit(c.id, { url: e.target.value })}
                  />
                </div>

                <div>
                  <label className="text-[10px] font-mono font-semibold uppercase text-text-muted block mb-1">
                    Mode
                  </label>
                  <CustomSelect
                    className="w-full"
                    size="md"
                    value={String(c.mode)}
                    disabled={disabled}
                    onChange={(v) => edit(c.id, { mode: v })}
                  >
                    <option value="auto">Auto (In / Out)</option>
                    <option value="check_in">Check-In Only</option>
                    <option value="check_out">Check-Out Only</option>
                  </CustomSelect>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function GallerySection({ disabled }: { disabled: boolean }) {
  const [healthData, setHealthData] = useState<{ persons?: number; gallery_size?: number }>({});
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [lastRebuilt, setLastRebuilt] = useState<Date | null>(null);

  const loadStats = () => {
    fetch(apiUrl("/health"))
      .then((r) => r.json())
      .then((data) => setHealthData(data))
      .catch(() => {});
  };

  useEffect(() => {
    loadStats();
  }, []);

  const handleRebuild = async () => {
    setStatus("busy");
    try {
      const res = await fetch(apiUrl("/gallery/rebuild"), { method: "POST" });
      if (res.ok) {
        const body = await res.json();
        setStatus("done");
        setLastRebuilt(new Date());
        loadStats();
        toast.success(`Gallery rebuilt: ${body.gallery_size ?? 0} vectors synced`);
      } else {
        setStatus("error");
        toast.error("Gallery rebuild failed on backend.");
      }
    } catch {
      setStatus("error");
      toast.error("Failed to reach backend service.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="rounded-xl border border-v-border bg-bg-page/60 p-4 flex items-center justify-between">
          <div>
            <span className="t-eyebrow text-text-muted">Enrolled Identities</span>
            <div className="text-3xl font-extrabold text-text tabular-nums mt-1">
              {healthData.persons ?? "—"}
            </div>
            <p className="text-[11px] text-text-muted mt-0.5">Active database profiles</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-primary-soft border border-primary/20 text-primary flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-v-border bg-bg-page/60 p-4 flex items-center justify-between">
          <div>
            <span className="t-eyebrow text-text-muted">Embedding Vectors</span>
            <div className="text-3xl font-extrabold text-primary tabular-nums mt-1">
              {healthData.gallery_size ?? "—"}
            </div>
            <p className="text-[11px] text-text-muted mt-0.5">512-D ArcFace RAM index</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-primary-soft border border-primary/20 text-primary flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-v-border bg-bg-page/40 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-text">Hot-Reload Biometric Index</h4>
            <p className="text-xs text-text-muted mt-0.5 max-w-md">
              Rebuilds in-memory vectors from the database without restarting the server or interrupting streams.
            </p>
          </div>
          <Button
            type="button"
            disabled={disabled || status === "busy"}
            onClick={handleRebuild}
            className="h-9 bg-primary hover:bg-primary-600 text-white text-xs px-4 rounded-xl flex items-center gap-2 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${status === "busy" ? "animate-spin" : ""}`} />
            {status === "busy" ? "Rebuilding..." : "Rebuild Gallery"}
          </Button>
        </div>

        <div className="pt-2.5 border-t border-v-border/70 flex items-center justify-between text-xs text-text-muted">
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                status === "done"
                  ? "bg-primary"
                  : status === "error"
                    ? "bg-danger"
                    : "bg-primary/50"
              }`}
            />
            <span>
              {status === "done"
                ? "Index synchronized with database."
                : status === "error"
                  ? "Rebuild failed — check backend logs."
                  : status === "busy"
                    ? "Rebuilding ArcFace vectors..."
                    : "Vector gallery ready."}
            </span>
          </div>
          {lastRebuilt && (
            <span className="font-mono text-[11px]">{lastRebuilt.toLocaleTimeString()}</span>
          )}
        </div>
      </div>
    </div>
  );
}

function AccessSection({ disabled }: { disabled: boolean }) {
  const [tokenInput, setTokenInput] = useState(getKioskToken());
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const currentUser = api.getCurrentUser();

  const handleSaveToken = (e: React.FormEvent) => {
    e.preventDefault();
    setKioskToken(tokenInput.trim());
    toast.success("Kiosk access token saved");
  };

  const copyToken = () => {
    void navigator.clipboard.writeText(tokenInput);
    setCopied(true);
    toast.success("Token copied");
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-v-border bg-bg-page/60 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-sm">
            {currentUser?.full_name ? currentUser.full_name[0].toUpperCase() : "G"}
          </div>
          <div>
            <h4 className="text-sm font-bold text-text">
              {currentUser?.full_name || "Guest Operator"}
            </h4>
            <p className="text-xs text-text-muted">{currentUser?.email || "Local Workstation"}</p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="capitalize font-mono text-[11px] border-primary/25 text-primary bg-primary-soft"
        >
          {currentUser?.role || "Operator"}
        </Badge>
      </div>

      <div className="rounded-xl border border-v-border bg-bg-page/40 p-4 space-y-3">
        <div>
          <h4 className="text-sm font-semibold text-text flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-primary" />
            Kiosk Terminal Secret Token
          </h4>
          <p className="text-xs text-text-muted mt-0.5">
            Shared token used by unmanned kiosk browsers to authenticate live face recognition.
          </p>
        </div>

        <form onSubmit={handleSaveToken} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <input
              type={showToken ? "text" : "password"}
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              disabled={disabled}
              className={`${inputClass} w-full bg-surface pr-16 font-mono text-xs`}
              placeholder="Enter kiosk token"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <button
                type="button"
                onClick={copyToken}
                className="p-1 text-text-muted hover:text-primary cursor-pointer"
                title="Copy token"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-primary" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="p-1 text-text-muted hover:text-text cursor-pointer"
                title={showToken ? "Hide token" : "Show token"}
              >
                {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <Button
            type="submit"
            disabled={disabled}
            className="h-9 bg-primary hover:bg-primary-600 text-white text-xs px-4 rounded-xl cursor-pointer shrink-0"
          >
            Update Token
          </Button>
        </form>
      </div>
    </div>
  );
}

export function SettingsView({ readOnly = false }: { readOnly?: boolean }) {
  const [tab, setTab] = useState(SECTIONS[0].id);
  const [saved, setSaved] = useState<State>({ v: DEFAULTS, cams: [] });
  const [draft, setDraft] = useState<State>(saved);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadSettings = useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    fetch(apiUrl("/settings"))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((s) => {
        const { cameras = [], ...v } = s;
        const next = { v: { ...DEFAULTS, ...v }, cams: cameras };
        setSaved(next);
        setDraft(next);
      })
      .catch((err) => {
        setLoadError(err?.message || "Could not load settings from backend.");
      })
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const sec = useMemo(() => SECTIONS.find((s) => s.id === tab) || SECTIONS[0], [tab]);
  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  const validationErrors = useMemo(() => validateSettings(draft), [draft]);

  // Warn before closing/refreshing tab with unsaved changes
  useEffect(() => {
    if (!dirty || readOnly) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, readOnly]);

  // Track which sections have unsaved edits for tab indicator dots
  const dirtyBySection = useMemo(() => {
    const map: Record<string, boolean> = {};
    SECTIONS.forEach((s) => {
      if (s.fields) {
        map[s.id] = s.fields.some((f) => saved.v[f.k] !== draft.v[f.k]);
      } else if (s.id === "cameras") {
        map[s.id] = JSON.stringify(saved.cams) !== JSON.stringify(draft.cams);
      }
    });
    return map;
  }, [saved, draft]);

  const setV = (k: string) => (x: number | string) => {
    setDraft((d) => ({ ...d, v: { ...d.v, [k]: x } }));
    setStatus("idle");
  };

  const save = useCallback(async () => {
    if (validationErrors.length > 0) {
      toast.error(validationErrors[0]);
      setStatus("error");
      return;
    }
    setStatus("saving");
    try {
      const res = await fetch(apiUrl("/settings"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft.v, cameras: draft.cams }),
      });

      if (res.ok) {
        setSaved(draft);
        setStatus("saved");
        toast.success("Settings saved and applied!");
        setTimeout(() => setStatus("idle"), 2500);
      } else {
        let msg = "Failed to save settings.";
        try {
          const body = await res.json();
          if (body?.detail) msg = String(body.detail);
        } catch {
          // ignore parse error
        }
        setStatus("error");
        toast.error(msg);
      }
    } catch {
      setStatus("error");
      toast.error("Network error while saving settings.");
    }
  }, [draft, validationErrors]);

  // Ctrl+S / Cmd+S shortcut to save unsaved settings
  useEffect(() => {
    if (!dirty || readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, readOnly, save]);

  const resetSection = () => {
    if (!sec.fields) return;
    setDraft((d) => ({
      ...d,
      v: {
        ...d.v,
        ...Object.fromEntries(sec.fields!.map((f) => [f.k, DEFAULTS[f.k]])),
      },
    }));
    toast.info(`Reset ${sec.shortTitle} to default values.`);
  };

  return (
    <div className="space-y-4 pb-16">
      {/* Compact Status Strip */}
      <Card className="border-v-border bg-surface shadow-xs rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-text-muted">
          <span>
            Match: <strong className="text-primary">{Number(draft.v.match_threshold).toFixed(2)}</strong>
          </span>
          <span className="w-px h-3.5 bg-v-border" />
          <span>
            Cooldown: <strong className="text-text">{draft.v.attendance_cooldown_s}s</strong>
          </span>
          <span className="w-px h-3.5 bg-v-border" />
          <span>
            Cutoff: <strong className="text-text">{draft.v.late_cutoff}</strong>
          </span>
          <span className="w-px h-3.5 bg-v-border hidden sm:block" />
          <span className="hidden sm:inline">
            Cameras: <strong className="text-text">{draft.cams.length}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="vantage-pill bg-primary-soft text-primary">
            ArcFace + YOLO11s
          </span>
          {readOnly && (
            <span className="vantage-pill bg-warning-soft text-warning-text">
              View Only
            </span>
          )}
        </div>
      </Card>

      {/* Load Error Banner */}
      {loadError && (
        <div className="p-3.5 rounded-2xl border border-danger/30 bg-danger-soft text-danger-text text-xs flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Could not load settings from server ({loadError}). Showing defaults.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadSettings}
            className="h-7 text-xs border-danger/30 bg-surface text-danger-text cursor-pointer"
          >
            Retry
          </Button>
        </div>
      )}

      {/* Validation Summary Banner */}
      {validationErrors.length > 0 && !readOnly && (
        <div className="p-3.5 rounded-2xl border border-warning/35 bg-warning-soft text-warning-text text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            {validationErrors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        </div>
      )}

      {/* Main Grid: Section Nav + Content Card */}
      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5 items-start">
        <nav
          aria-label="Settings sections"
          className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0 md:sticky md:top-20"
        >
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = tab === s.id;
            const hasDirty = Boolean(dirtyBySection[s.id]);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setTab(s.id)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                  active
                    ? "bg-primary text-white shadow-xs"
                    : "text-text-muted hover:text-text hover:bg-surface border border-transparent hover:border-v-border"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-white" : "text-text-muted"}`} />
                  <span className="truncate">{s.shortTitle}</span>
                </span>
                {hasDirty && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${active ? "bg-white" : "bg-warning"}`}
                    title="Unsaved changes"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <Card className="border-v-border bg-surface shadow-xs rounded-2xl">
          <CardHeader className="p-5 border-b border-v-border/70 flex flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-primary-soft border border-primary/20 text-primary flex items-center justify-center shrink-0">
                  <sec.icon className="w-4 h-4" />
                </div>
                <CardTitle className="text-base font-bold text-text">{sec.title}</CardTitle>
              </div>
              <p className="text-xs text-text-muted mt-1 leading-relaxed">{sec.blurb}</p>
            </div>

            {sec.fields && !readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetSection}
                className="h-8 text-xs border-v-border text-text-muted hover:text-text hover:bg-bg-page rounded-xl gap-1.5 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </Button>
            )}
          </CardHeader>

          <CardContent className="p-5">
            {isLoading ? (
              <div className="space-y-4 py-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-6 py-3 border-b border-v-border/50 last:border-0">
                    <div className="space-y-2 flex-1">
                      <Skeleton className="h-4 w-44 rounded" />
                      <Skeleton className="h-3 w-full max-w-72 rounded" />
                    </div>
                    <Skeleton className="h-8 w-40 rounded-xl" />
                  </div>
                ))}
              </div>
            ) : (
              <>
                {sec.fields?.map((f) => (
                  <SettingRow
                    key={f.k}
                    f={f}
                    value={draft.v[f.k]}
                    set={setV(f.k)}
                    disabled={readOnly}
                  />
                ))}

                {tab === "cameras" && (
                  <CamerasSection
                    cams={draft.cams}
                    set={(cams) => setDraft((d) => ({ ...d, cams }))}
                    disabled={readOnly}
                  />
                )}

                {tab === "gallery" && <GallerySection disabled={readOnly} />}

                {tab === "access" && <AccessSection disabled={readOnly} />}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Floating Save Bar */}
      {dirty && !readOnly && (
        <div className="fixed bottom-20 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 w-full max-w-xl px-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-2xl bg-surface/95 backdrop-blur-md border border-primary/30 shadow-[0_12px_32px_rgba(10,31,28,0.14)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-warning animate-pulse shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-text">Unsaved changes</p>
                <p className="text-[11px] text-text-muted truncate">
                  {status === "error" ? "Failed to save — retry" : "Save to apply configuration"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDraft(saved)}
                className="h-8 text-xs rounded-xl border-v-border cursor-pointer"
              >
                Discard
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={save}
                disabled={status === "saving"}
                className="h-8 bg-primary hover:bg-primary-600 text-white text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {status === "saving" ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SettingsView;
