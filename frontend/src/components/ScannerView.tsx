import React, { useCallback, useEffect, useRef, useState } from "react";
import { FaceResult } from "@/lib/api";
import { SYSTEM_PROCESSES } from "@/lib/college";
import { CameraTile, CctvCameraConfig } from "@/components/CameraTile";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  UserX,
  Volume2,
  VolumeX,
  Scan,
  ShieldCheck,
  Layers,
  Clock,
  Trash2,
} from "lucide-react";

const MAIN_CAMERA: CctvCameraConfig = {
  id: "CAM-01",
  label: "Main Entrance",
  type: "webcam",
};

const PIPELINE_STEPS = [
  {
    icon: Scan,
    badge: "Active",
    title: "Face Detection",
    description: "Locates facial landmarks in real-time frame",
    iconClass: "bg-primary-soft border-primary/25 text-primary",
    badgeClass: "bg-primary-soft text-primary border-primary/25",
  },
  {
    icon: ShieldCheck,
    badge: "Quality",
    title: "Quality Check",
    description: "Rejects blurry, dark or tilted face captures",
    iconClass: "bg-info-soft border-info-text/25 text-info-text",
    badgeClass: "bg-info-soft text-info-text border-info-text/25",
  },
  {
    icon: Layers,
    badge: "Gallery",
    title: "Face Recognition",
    description: "Cosine match against enrolled identities",
    iconClass: "bg-primary-soft border-primary/25 text-primary",
    badgeClass: "bg-primary-soft text-primary border-primary/25",
  },
  {
    icon: Clock,
    badge: "Cooldown",
    title: "Duplicate Guard",
    description: "Prevents repeat logging within cooldown",
    iconClass: "bg-warning-soft border-warning/25 text-warning-text",
    badgeClass: "bg-warning-soft text-warning-text border-warning/30",
  },
] as const;

interface RecentScan {
  id: string;
  timestamp: string;
  name: string;
  score: number;
  status: string;
  marked: string | null;
}

export function ScannerView({
  onAttendanceMarked,
}: {
  onAttendanceMarked?: () => void;
}) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [startSignal, setStartSignal] = useState(0);
  const [stopSignal, setStopSignal] = useState(0);
  const [recentScans, setRecentScans] = useState<RecentScan[]>([]);
  const [autoScan, setAutoScan] = useState(true);
  const [markAttendance, setMarkAttendance] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [activeSideTab, setActiveSideTab] = useState<"feed" | "processes">("feed");

  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastAlertRef = useRef<{ name: string; ts: number }>({ name: "", ts: 0 });

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  const playFeedbackAudio = useCallback(
    (type: "success" | "fail") => {
      if (!soundEnabled) return;
      try {
        const AudioContextClass =
          window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;
        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
          audioCtxRef.current = new AudioContextClass();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") void ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        if (type === "success") {
          osc.type = "sine";
          osc.frequency.setValueAtTime(523.25, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.1);
          gain.gain.setValueAtTime(0.18, ctx.currentTime);
        } else {
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(220, ctx.currentTime);
          osc.frequency.setValueAtTime(196, ctx.currentTime + 0.1);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
        }
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
      } catch {
        // ignore
      }
    },
    [soundEnabled],
  );

  const handleFacesDetected = useCallback(
    (_cam: CctvCameraConfig, faces: FaceResult[]) => {
      const top = faces[0];
      const isSpoof = top.status === "spoof";
      const isMatch =
        !isSpoof && (top.status === "match" || (top.person_id !== null && top.score > 0.45));
      const now = Date.now();

      if (lastAlertRef.current.name !== top.name || now - lastAlertRef.current.ts > 3500) {
        lastAlertRef.current = { name: top.name, ts: now };
        if (isSpoof) {
          playFeedbackAudio("fail");
          toast.error("Anti-Spoofing Alert: Presentation attack detected.");
        } else if (isMatch) {
          playFeedbackAudio("success");
          if (top.marked) {
            toast.success(
              `Attendance Recorded: ${top.name} (${top.marked === "check_in" ? "Check-In" : "Check-Out"})`,
            );
            onAttendanceMarked?.();
          }
        } else {
          playFeedbackAudio("fail");
          toast.warning("Unrecognized face detected. Please ensure you are enrolled.");
        }
      }

      const timestamp = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      const entries: RecentScan[] = faces.map((f, idx) => ({
        id: `${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp,
        name: f.name,
        score: f.score,
        status: f.status || "unknown",
        marked: f.marked || null,
      }));
      setRecentScans((prev) => [...entries, ...prev].slice(0, 20));
    },
    [playFeedbackAudio, onAttendanceMarked],
  );

  const handleStreamStateChange = useCallback((_id: string, active: boolean) => {
    setIsStreaming(active);
  }, []);

  return (
    <div className="space-y-5">
      {/* Full-Width Primary CCTV Viewport */}
      <div className="space-y-3">
        <CameraTile
          camera={MAIN_CAMERA}
          isSelected
          isSingleView
          autoScan={autoScan}
          markAttendance={markAttendance}
          canRemove={false}
          onSelect={() => {}}
          onRemove={() => {}}
          onFacesDetected={handleFacesDetected}
          onStreamStateChange={handleStreamStateChange}
          startSignal={startSignal}
          stopSignal={stopSignal}
        />

        {/* Minimal Control Bar */}
        <div className="p-3 rounded-2xl bg-surface border border-v-border shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {isStreaming ? (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setStopSignal((s) => s + 1)}
                className="h-9 px-4 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
              >
                <CameraOff className="w-3.5 h-3.5" /> Stop Stream
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => setStartSignal((s) => s + 1)}
                className="h-9 px-4 bg-primary text-white hover:bg-primary-600 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" /> Start Camera
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none hover:text-text">
              <input
                type="checkbox"
                checked={autoScan}
                onChange={(e) => setAutoScan(e.target.checked)}
                className="rounded border-v-border text-primary w-4 h-4 cursor-pointer accent-primary"
              />
              <span className="font-semibold text-text">Auto-Scan</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none hover:text-text">
              <input
                type="checkbox"
                checked={markAttendance}
                onChange={(e) => setMarkAttendance(e.target.checked)}
                className="rounded border-v-border text-primary w-4 h-4 cursor-pointer accent-primary"
              />
              <span className="font-semibold text-text">Record Attendance</span>
            </label>

            <button
              onClick={() => setSoundEnabled((s) => !s)}
              className="p-1.5 rounded-lg border border-v-border bg-bg-page text-text-muted hover:text-text cursor-pointer"
              title={soundEnabled ? "Mute chimes" : "Enable chimes"}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-primary" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Lower Row: Pipeline Cards + Live Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 grid grid-cols-2 gap-3">
          {PIPELINE_STEPS.map((step) => {
            const StepIcon = step.icon;
            return (
              <div
                key={step.title}
                className="p-4 rounded-2xl bg-surface border border-v-border shadow-xs hover:border-primary/40 transition-all flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${step.iconClass}`}
                  >
                    <StepIcon className="w-4 h-4" strokeWidth={1.75} />
                  </span>
                  <span
                    className={`text-[10px] font-mono font-semibold uppercase px-2 py-0.5 rounded-full border whitespace-nowrap leading-none inline-flex items-center ${step.badgeClass}`}
                  >
                    {step.badge}
                  </span>
                </div>
                <div>
                  <h4 className="text-xs font-bold text-text leading-tight">
                    {step.title}
                  </h4>
                  <p className="text-[11px] text-text-muted mt-1 leading-snug">
                    {step.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-5">
          <Card className="border-v-border bg-surface shadow-xs flex flex-col rounded-2xl overflow-hidden">
            <CardHeader className="p-4 pb-3 border-b border-v-border space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex p-1 rounded-xl bg-bg-page border border-v-border">
                  <button
                    onClick={() => setActiveSideTab("feed")}
                    className={`text-xs font-semibold px-3 py-1 rounded-lg transition-all cursor-pointer leading-none ${
                      activeSideTab === "feed"
                        ? "bg-surface text-text shadow-xs"
                        : "text-text-muted hover:text-text"
                    }`}
                  >
                    Live Feed
                  </button>
                  <button
                    onClick={() => setActiveSideTab("processes")}
                    className={`text-xs font-semibold px-3 py-1 rounded-lg transition-all cursor-pointer leading-none ${
                      activeSideTab === "processes"
                        ? "bg-surface text-text shadow-xs"
                        : "text-text-muted hover:text-text"
                    }`}
                  >
                    System Status
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {activeSideTab === "feed" && recentScans.length > 0 && (
                    <button
                      onClick={() => setRecentScans([])}
                      className="p-1 rounded-lg text-text-muted hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
                      title="Clear recent scans"
                      aria-label="Clear recent scans"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono border-v-border text-text-muted px-2 py-0.5 whitespace-nowrap leading-none"
                  >
                    {activeSideTab === "feed"
                      ? `${recentScans.length} events`
                      : `${SYSTEM_PROCESSES.length} Active`}
                  </Badge>
                </div>
              </div>
              <CardDescription className="t-small text-text-muted">
                {activeSideTab === "feed"
                  ? "Real-time recognition results & attendance events"
                  : "Active institutional biometric pipeline processes"}
              </CardDescription>
            </CardHeader>

            <CardContent className="p-3.5 flex-1 overflow-y-auto max-h-[420px] space-y-2.5">
              {activeSideTab === "feed" ? (
                recentScans.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-14 text-center text-text-muted text-xs space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-bg-page border border-v-border flex items-center justify-center text-primary/60">
                      <Scan className="w-5 h-5 animate-pulse" strokeWidth={1.75} />
                    </div>
                    <div className="space-y-1">
                      <p className="font-bold t-body text-text">No Scans Recorded Yet</p>
                      <p className="t-small text-text-muted max-w-[220px]">
                        Present face to the camera to record check-in or check-out attendance.
                      </p>
                    </div>
                  </div>
                ) : (
                  recentScans.map((scan) => {
                    const isSpoof = scan.status === "spoof";
                    const isMatch =
                      !isSpoof && (scan.status === "match" || scan.score > 0.45);
                    const scorePct = Math.round(scan.score * 100);

                    return (
                      <div
                        key={scan.id}
                        className={`p-3 rounded-xl border transition-all duration-200 animate-fade-in-up ${
                          isSpoof
                            ? "bg-danger-soft border-danger/30"
                            : scan.marked === "check_in"
                              ? "bg-primary-soft/60 border-primary/25"
                              : scan.marked === "check_out"
                                ? "bg-warning-soft/70 border-warning/30"
                                : isMatch
                                  ? "bg-bg-page border-v-border"
                                  : "bg-danger-soft/60 border-danger/25"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 truncate">
                              {isMatch ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />
                              ) : (
                                <UserX className="w-3.5 h-3.5 text-danger shrink-0" />
                              )}
                              <span className="font-semibold text-xs text-text truncate">
                                {scan.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-text-muted font-mono">
                              <span>{scan.timestamp}</span>
                              <span>•</span>
                              <span>{scorePct}% match</span>
                            </div>
                          </div>

                          {scan.marked ? (
                            <span
                              className={`text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border whitespace-nowrap ${
                                scan.marked === "check_in"
                                  ? "bg-primary-soft text-primary border-primary/40"
                                  : "bg-warning-soft text-warning-text border-warning/40"
                              }`}
                            >
                              {scan.marked === "check_in" ? "Check-In" : "Check-Out"}
                            </span>
                          ) : (
                            <span
                              className={`text-[9px] font-mono font-medium uppercase px-1.5 py-0.5 rounded border whitespace-nowrap ${
                                isSpoof
                                  ? "bg-danger-soft text-danger-text border-danger/40"
                                  : isMatch
                                    ? "bg-surface border-v-border text-text-muted"
                                    : "bg-danger-soft text-danger-text border-danger/40"
                              }`}
                            >
                              {isSpoof ? "Spoof" : isMatch ? "Recognized" : "Unknown"}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )
              ) : (
                <div className="space-y-2">
                  {SYSTEM_PROCESSES.map((proc, index) => (
                    <div
                      key={index}
                      className="p-2.5 rounded-xl bg-surface border border-v-border flex items-start justify-between gap-2.5 hover:border-primary/30 transition-colors"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                          <h4 className="t-small font-semibold text-text truncate">
                            {proc.name}
                          </h4>
                        </div>
                        <p className="text-[11px] text-text-muted pl-3 leading-tight">
                          {proc.function}
                        </p>
                      </div>
                      <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-primary-soft text-primary border border-primary/20 shrink-0 font-semibold whitespace-nowrap">
                        Active
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
