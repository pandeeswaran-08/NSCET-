import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, CameraInfo, FaceResult } from "@/lib/api";
import { CameraTile, CctvCameraConfig } from "@/components/CameraTile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Camera,
  CameraOff,
  Plus,
  X,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Wifi,
  Terminal,
  Copy,
  Check,
  RefreshCw,
  Video,
  Activity,
} from "lucide-react";

const STORAGE_KEY = "nscet_cctv_channels_v1";

const DEFAULT_CAMERAS: CctvCameraConfig[] = [
  { id: "CAM-01", label: "Main Entrance", type: "webcam" },
];

type GridMode = "1x1" | "2x2" | "3x3";

function loadSavedCameras(): CctvCameraConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CAMERAS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore
  }
  return DEFAULT_CAMERAS;
}

export function CamerasView() {
  const [cameras, setCameras] = useState<CctvCameraConfig[]>(loadSavedCameras);
  const [selectedId, setSelectedId] = useState<string>(() => loadSavedCameras()[0]?.id || "CAM-01");
  const [gridMode, setGridMode] = useState<GridMode>(() => (loadSavedCameras().length > 1 ? "2x2" : "1x1"));
  const [activeStreams, setActiveStreams] = useState<Record<string, boolean>>({});
  const [startSignal, setStartSignal] = useState(0);
  const [stopSignal, setStopSignal] = useState(0);

  const [autoScan, setAutoScan] = useState(true);
  const [markAttendance, setMarkAttendance] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isWallFullscreen, setIsWallFullscreen] = useState(false);

  // Add Camera form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newType, setNewType] = useState<"webcam" | "stream">("stream");
  const [newLabel, setNewLabel] = useState("");
  const [newDeviceId, setNewDeviceId] = useState("");
  const [newStreamUrl, setNewStreamUrl] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  // Backend worker camera sync
  const [isSyncing, setIsSyncing] = useState(false);
  const [copied, setCopied] = useState(false);

  const wallRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastAlertRef = useRef<Record<string, number>>({});

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cameras));
    } catch {
      // ignore
    }
  }, [cameras]);

  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const all = await navigator.mediaDevices.enumerateDevices();
      const vids = all.filter((d) => d.kind === "videoinput");
      setDevices(vids);
      if (vids.length > 0 && !newDeviceId) {
        setNewDeviceId(vids[0].deviceId);
      }
    } catch {
      // ignore
    }
  }, [newDeviceId]);

  useEffect(() => {
    if (showAddForm) void refreshDevices();
  }, [showAddForm, refreshDevices]);

  // Optionally sync backend-configured cameras into the grid
  const syncBackendCameras = useCallback(async () => {
    setIsSyncing(true);
    try {
      const data: CameraInfo[] = await api.getCameras();
      if (data.length === 0) {
        toast.info("No cameras configured in backend config.yaml.");
        return;
      }
      setCameras((prev) => {
        const existingUrls = new Set(prev.map((c) => c.streamUrl || c.id));
        const additions: CctvCameraConfig[] = data
          .filter((c) => !existingUrls.has(c.id))
          .map((c) => ({
            id: c.id.toUpperCase(),
            label: `Gate ${c.id} (${c.mode})`,
            type: "stream" as const,
            streamUrl: c.id,
          }));
        if (additions.length === 0) {
          toast.info("All backend cameras are already in the grid.");
          return prev;
        }
        toast.success(`Synced ${additions.length} backend camera(s).`);
        return [...prev, ...additions];
      });
    } catch {
      toast.error("Could not fetch backend camera list.");
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsWallFullscreen(document.fullscreenElement === wallRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  const toggleWallFullscreen = useCallback(async () => {
    const el = wallRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) await el.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      toast.error("Fullscreen mode is not available in this browser.");
    }
  }, []);

  const playChime = useCallback(
    (type: "success" | "fail") => {
      if (!soundEnabled) return;
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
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
    (cam: CctvCameraConfig, faces: FaceResult[]) => {
      const top = faces[0];
      const isSpoof = top.status === "spoof";
      const isMatch =
        !isSpoof && (top.status === "match" || (top.person_id !== null && top.score > 0.45));
      const key = `${cam.id}:${top.name}`;
      const now = Date.now();
      if (now - (lastAlertRef.current[key] || 0) < 3500) return;
      lastAlertRef.current[key] = now;

      if (isSpoof) {
        playChime("fail");
        toast.error(`[${cam.id}] Spoof alert detected.`);
      } else if (isMatch) {
        playChime("success");
        if (top.marked) {
          toast.success(
            `[${cam.id}] ${top.name} (${top.marked === "check_in" ? "Check-In" : "Check-Out"})`,
          );
        }
      } else {
        playChime("fail");
        toast.warning(`[${cam.id}] Unrecognized face detected.`);
      }
    },
    [playChime],
  );

  const handleStreamStateChange = useCallback((id: string, active: boolean) => {
    setActiveStreams((prev) => ({ ...prev, [id]: active }));
  }, []);

  const handleAddCamera = (e: React.FormEvent) => {
    e.preventDefault();
    const nextNum =
      cameras.reduce((max, c) => {
        const m = c.id.match(/(\d+)$/);
        return Math.max(max, m ? parseInt(m[1], 10) : 0);
      }, 0) + 1;
    const id = `CAM-${String(nextNum).padStart(2, "0")}`;
    const label = newLabel.trim() || (newType === "stream" ? `IP Camera ${nextNum}` : `Webcam ${nextNum}`);

    if (newType === "stream" && !newStreamUrl.trim()) {
      toast.error("Enter an HTTP/MJPEG stream URL or backend camera ID (e.g. cam0).");
      return;
    }

    const newCam: CctvCameraConfig = {
      id,
      label,
      type: newType,
      deviceId: newType === "webcam" ? newDeviceId || undefined : undefined,
      streamUrl: newType === "stream" ? newStreamUrl.trim() : undefined,
    };

    setCameras((prev) => {
      const updated = [...prev, newCam];
      if (updated.length === 2 && gridMode === "1x1") setGridMode("2x2");
      if (updated.length >= 5 && gridMode === "2x2") setGridMode("3x3");
      return updated;
    });
    setSelectedId(id);
    setNewLabel("");
    setNewStreamUrl("");
    setShowAddForm(false);
    toast.success(`Added ${id} (${label})`);
  };

  const handleRemoveCamera = useCallback(
    (id: string) => {
      setCameras((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (next.length === 1) setGridMode("1x1");
        if (selectedId === id && next[0]) setSelectedId(next[0].id);
        return next.length > 0 ? next : DEFAULT_CAMERAS;
      });
      setActiveStreams((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    },
    [selectedId],
  );

  const copyCommand = () => {
    void navigator.clipboard.writeText("npm run worker");
    setCopied(true);
    toast.success("Copied: npm run worker");
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  const activeCount = Object.values(activeStreams).filter(Boolean).length;
  const visibleCameras =
    gridMode === "1x1"
      ? cameras.filter((c) => c.id === selectedId).slice(0, 1)
      : cameras;
  const displayList = visibleCameras.length > 0 ? visibleCameras : cameras.slice(0, 1);

  const gridClass =
    gridMode === "1x1"
      ? "grid-cols-1"
      : gridMode === "2x2"
        ? "grid-cols-1 md:grid-cols-2"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="space-y-3.5">
      {/* Compact Multi-CCTV Toolbar */}
      <Card className="border-v-border bg-surface shadow-xs rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => setShowAddForm((p) => !p)}
            className="h-8 px-3 bg-primary text-white hover:bg-primary-600 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
          >
            {showAddForm ? (
              <>
                <X className="w-3.5 h-3.5" /> Cancel
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" /> Add Camera
              </>
            )}
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => setStartSignal((s) => s + 1)}
            className="h-8 px-3 text-xs font-medium border-v-border bg-surface hover:bg-bg-page text-text gap-1.5 rounded-xl cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" /> Connect All
          </Button>

          {activeCount > 0 && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setStopSignal((s) => s + 1)}
              className="h-8 px-3 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" /> Stop ({activeCount})
            </Button>
          )}

          {/* Grid Selector */}
          <div className="inline-flex items-center p-0.5 rounded-xl bg-bg-page border border-v-border">
            <LayoutGrid className="w-3.5 h-3.5 text-text-muted ml-1.5 mr-1" />
            {(["1x1", "2x2", "3x3"] as GridMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setGridMode(mode)}
                className={`px-2 py-1 rounded-lg font-mono text-[10px] font-semibold cursor-pointer transition-colors ${
                  gridMode === mode
                    ? "bg-surface text-text shadow-xs"
                    : "text-text-muted hover:text-text"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={toggleWallFullscreen}
            className="h-8 px-3 text-xs font-medium border-v-border bg-surface hover:bg-bg-page text-text gap-1.5 rounded-xl cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" /> Fullscreen Wall
          </Button>
        </div>

        {/* Right: Auto-Scan, Attendance, Sound */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-text">
            <input
              type="checkbox"
              checked={autoScan}
              onChange={(e) => setAutoScan(e.target.checked)}
              className="rounded border-v-border text-primary w-3.5 h-3.5 cursor-pointer accent-primary"
            />
            <span className="font-semibold text-text">Auto-Scan</span>
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-text">
            <input
              type="checkbox"
              checked={markAttendance}
              onChange={(e) => setMarkAttendance(e.target.checked)}
              className="rounded border-v-border text-primary w-3.5 h-3.5 cursor-pointer accent-primary"
            />
            <span className="font-semibold text-text">Record Attendance</span>
          </label>

          <button
            onClick={() => setSoundEnabled((s) => !s)}
            className="p-1.5 rounded-lg border border-v-border bg-bg-page text-text-muted hover:text-text cursor-pointer"
            title={soundEnabled ? "Mute chimes" : "Enable chimes"}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-primary" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </Card>

      {/* Inline Add CCTV Camera Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddCamera}
          className="p-3.5 rounded-2xl bg-surface border border-primary/30 shadow-xs space-y-3 animate-fade-in-up"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-text">Connect New CCTV Camera</h4>
            <div className="inline-flex p-0.5 rounded-xl bg-bg-page border border-v-border">
              <button
                type="button"
                onClick={() => setNewType("stream")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                  newType === "stream" ? "bg-surface text-text shadow-xs" : "text-text-muted"
                }`}
              >
                <Wifi className="w-3 h-3" /> IP / RTSP / Worker ID
              </button>
              <button
                type="button"
                onClick={() => setNewType("webcam")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                  newType === "webcam" ? "bg-surface text-text shadow-xs" : "text-text-muted"
                }`}
              >
                <Camera className="w-3 h-3" /> USB / Webcam
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[10px] font-semibold text-text-muted block mb-1">
                Camera Name
              </label>
              <Input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Gate 2 / Block A"
                className="h-8 rounded-xl text-xs"
              />
            </div>

            {newType === "stream" ? (
              <div className="md:col-span-2">
                <label className="text-[10px] font-semibold text-text-muted block mb-1">
                  Stream URL or Backend Camera ID
                </label>
                <div className="flex gap-2">
                  <Input
                    value={newStreamUrl}
                    onChange={(e) => setNewStreamUrl(e.target.value)}
                    placeholder="cam0  or  http://192.168.1.10:8080/video"
                    className="h-8 rounded-xl text-xs font-mono"
                  />
                  <Button
                    type="submit"
                    className="h-8 px-3.5 bg-primary text-white hover:bg-primary-600 rounded-xl text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Add Camera
                  </Button>
                </div>
              </div>
            ) : (
              <div className="md:col-span-2">
                <label className="text-[10px] font-semibold text-text-muted block mb-1">
                  Select Video Device
                </label>
                <div className="flex gap-2">
                  <CustomSelect
                    value={newDeviceId}
                    onChange={setNewDeviceId}
                    className="flex-1"
                  >
                    {devices.length === 0 ? (
                      <option value="">Default Camera (allow permission first)</option>
                    ) : (
                      devices.map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `USB Camera ${i + 1}`}
                        </option>
                      ))
                    )}
                  </CustomSelect>
                  <Button
                    type="submit"
                    className="h-8 px-3.5 bg-primary text-white hover:bg-primary-600 rounded-xl text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Add Camera
                  </Button>
                </div>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Compact Status & Worker Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-mono text-text-muted">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <Video className="w-3.5 h-3.5 text-primary" />
            Channels: <strong className="text-text">{cameras.length}</strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <Activity className="w-3.5 h-3.5 text-primary" />
            Live: <strong className="text-primary">{activeCount}</strong>
          </span>

          {cameras.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 ml-1">
              {cameras.map((cam) => (
                <button
                  key={cam.id}
                  onClick={() => setSelectedId(cam.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] cursor-pointer transition-colors ${
                    cam.id === selectedId
                      ? "bg-primary-soft border-primary/40 text-primary font-semibold"
                      : "bg-surface border-v-border text-text-muted hover:text-text"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${activeStreams[cam.id] ? "bg-primary animate-pulse" : "bg-text-faint"}`}
                  />
                  {cam.id}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void syncBackendCameras()}
            disabled={isSyncing}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface border border-v-border hover:border-primary/40 text-[10px] text-text cursor-pointer"
            title="Import cameras from backend config.yaml"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            Sync Config
          </button>

          <button
            onClick={copyCommand}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-bg-page border border-v-border hover:border-primary/40 text-[10px] cursor-pointer"
            title="Copy worker start command"
          >
            <Terminal className="w-3 h-3 text-text-muted" />
            <span className="text-primary font-semibold">npm run worker</span>
            {copied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3 text-text-muted" />}
          </button>
        </div>
      </div>

      {/* Multi-Camera CCTV Wall */}
      <div
        ref={wallRef}
        className={
          isWallFullscreen
            ? "w-screen h-screen bg-[#061210] p-3 flex flex-col gap-3 overflow-auto"
            : ""
        }
      >
        {isWallFullscreen && (
          <div className="flex items-center justify-between px-2 text-white">
            <div className="flex items-center gap-2 font-mono text-xs tracking-widest uppercase">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              NSCET CCTV WALL · {activeCount}/{cameras.length} LIVE
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={toggleWallFullscreen}
              className="h-8 bg-white/10 border-white/20 text-white hover:bg-white/20 text-xs cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5 mr-1.5" /> Exit Wall
            </Button>
          </div>
        )}

        <div className={`grid gap-3 ${gridClass} ${isWallFullscreen ? "flex-1 content-center" : ""}`}>
          {displayList.map((cam) => (
            <CameraTile
              key={cam.id}
              camera={cam}
              isSelected={selectedId === cam.id}
              isSingleView={gridMode === "1x1" && !isWallFullscreen}
              autoScan={autoScan}
              markAttendance={markAttendance}
              canRemove={cameras.length > 1}
              onSelect={setSelectedId}
              onRemove={handleRemoveCamera}
              onFacesDetected={handleFacesDetected}
              onStreamStateChange={handleStreamStateChange}
              startSignal={startSignal}
              stopSignal={stopSignal}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
