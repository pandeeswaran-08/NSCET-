import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, FaceResult } from "@/lib/api";
import { COLLEGE_SHORT_NAME } from "@/lib/college";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Camera,
  CameraOff,
  Maximize2,
  Minimize2,
  RefreshCw,
  AlertTriangle,
  Trash2,
  Wifi,
} from "lucide-react";
import { toast } from "sonner";

export interface CctvCameraConfig {
  id: string;
  label: string;
  type: "webcam" | "stream";
  deviceId?: string;
  streamUrl?: string;
}

interface CameraTileProps {
  camera: CctvCameraConfig;
  isSelected: boolean;
  isSingleView: boolean;
  autoScan: boolean;
  markAttendance: boolean;
  canRemove: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onFacesDetected: (camera: CctvCameraConfig, faces: FaceResult[]) => void;
  onStreamStateChange?: (id: string, active: boolean) => void;
  startSignal?: number;
  stopSignal?: number;
}

export function CameraTile({
  camera,
  isSelected,
  isSingleView,
  autoScan,
  markAttendance,
  canRemove,
  onSelect,
  onRemove,
  onFacesDetected,
  onStreamStateChange,
  startSignal = 0,
  stopSignal = 0,
}: CameraTileProps) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pulseState, setPulseState] = useState<"idle" | "success" | "error">("idle");
  const [streamSrc, setStreamSrc] = useState<string | null>(null);

  const tileRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const isEvaluatingRef = useRef(false);

  const triggerPulse = useCallback((state: "success" | "error") => {
    setPulseState(state);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseState("idle");
      pulseTimerRef.current = null;
    }, 1200);
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamSrc(null);
    setIsStreaming(false);
    setErrorMessage(null);
    onStreamStateChange?.(camera.id, false);

    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    if (hudCanvasRef.current) {
      const ctx = hudCanvasRef.current.getContext("2d");
      ctx?.clearRect(0, 0, hudCanvasRef.current.width, hudCanvasRef.current.height);
    }
  }, [camera.id, onStreamStateChange]);

  const startCamera = useCallback(async () => {
    setErrorMessage(null);
    setIsLoading(true);
    try {
      stopCamera();

      if (camera.type === "stream") {
        const rawUrl = (camera.streamUrl || "").trim();
        if (!rawUrl) {
          throw new Error("Stream URL is empty. Enter an HTTP/MJPEG stream URL or backend camera ID.");
        }
        // If user entered a bare backend camera id (e.g. cam0), use the backend frame URL
        const resolved = /^https?:\/\//i.test(rawUrl) || rawUrl.startsWith("/")
          ? rawUrl
          : api.getStreamFrameUrl(rawUrl);
        setStreamSrc(resolved);
        setIsStreaming(true);
        onStreamStateChange?.(camera.id, true);
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: camera.deviceId ? { exact: camera.deviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: camera.deviceId ? undefined : "user",
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setIsStreaming(true);
        onStreamStateChange?.(camera.id, true);
      }
    } catch (err: any) {
      const msg =
        err?.name === "NotAllowedError"
          ? "Camera permission denied."
          : err?.message || "Failed to connect camera.";
      setErrorMessage(msg);
      onStreamStateChange?.(camera.id, false);
    } finally {
      setIsLoading(false);
    }
  }, [camera, stopCamera, onStreamStateChange]);

  // Respond to parent "Start All" / "Stop All" signals
  const prevStartRef = useRef(startSignal);
  useEffect(() => {
    if (startSignal !== prevStartRef.current) {
      prevStartRef.current = startSignal;
      if (!isStreaming) void startCamera();
    }
  }, [startSignal, isStreaming, startCamera]);

  const prevStopRef = useRef(stopSignal);
  useEffect(() => {
    if (stopSignal !== prevStopRef.current) {
      prevStopRef.current = stopSignal;
      if (isStreaming) stopCamera();
    }
  }, [stopSignal, isStreaming, stopCamera]);

  // Fullscreen toggle for individual tile
  const toggleFullscreen = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = tileRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      toast.error("Fullscreen mode is not available in this browser.");
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(document.fullscreenElement === tileRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // HUD laser scan animation (runs only when streaming webcam & autoScan enabled)
  useEffect(() => {
    const canvas = hudCanvasRef.current;
    if (!isStreaming || !autoScan || camera.type !== "webcam") {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    let y = 10;
    let dir = 1;
    const render = () => {
      const c = hudCanvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const w = c.width;
      const h = c.height;
      if (w === 0 || h === 0) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }
      ctx.clearRect(0, 0, w, h);
      y += dir * 2.2;
      if (y > h - 10) dir = -1;
      if (y < 10) dir = 1;

      const grad = ctx.createLinearGradient(0, y, w, y);
      grad.addColorStop(0, "rgba(14, 122, 95, 0)");
      grad.addColorStop(0.5, "rgba(14, 122, 95, 0.75)");
      grad.addColorStop(1, "rgba(14, 122, 95, 0)");
      ctx.lineWidth = 2;
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      animFrameRef.current = requestAnimationFrame(render);
    };
    animFrameRef.current = requestAnimationFrame(render);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isStreaming, autoScan, camera.type]);

  // Draw face bounding boxes
  const drawFaces = useCallback((faces: FaceResult[], w: number, h: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    if (faces.length === 0) return;

    const styles = getComputedStyle(document.documentElement);
    const primaryColor = styles.getPropertyValue("--primary").trim() || "#0E7A5F";
    const warningColor = styles.getPropertyValue("--warning-tab").trim() || "#9A6410";
    const dangerColor = styles.getPropertyValue("--danger").trim() || "#D93636";

    faces.forEach((face) => {
      const [x1, y1, x2, y2] = face.bbox;
      const bw = x2 - x1;
      const bh = y2 - y1;
      const isSpoof = face.status === "spoof";
      const isMatch = !isSpoof && (face.status === "match" || (face.person_id !== null && face.score > 0.45));
      const color = isSpoof ? dangerColor : isMatch ? primaryColor : warningColor;

      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.strokeRect(x1, y1, bw, bh);

      const label = isSpoof
        ? "Presentation Attack"
        : isMatch
          ? `${face.name} (${Math.round(face.score * 100)}%)`
          : "Unregistered";
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      const tw = ctx.measureText(label).width;
      const pw = Math.max(tw + 16, 86);
      const ph = 22;
      const py = y1 >= ph ? y1 - ph : y1;

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x1, py, pw, ph, y1 >= ph ? [4, 4, 0, 0] : [0, 0, 4, 4]);
      ctx.fill();

      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x1 + 8, py + ph / 2);
    });
  }, []);

  // Capture frame & send for face recognition
  const captureAndRecognize = useCallback(async () => {
    if (!isStreaming || camera.type !== "webcam" || isEvaluatingRef.current) return;
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;

    const renderW = v.videoWidth;
    const renderH = v.videoHeight;
    if (hudCanvasRef.current && (hudCanvasRef.current.width !== renderW || hudCanvasRef.current.height !== renderH)) {
      hudCanvasRef.current.width = renderW;
      hudCanvasRef.current.height = renderH;
    }

    let captureW = renderW;
    let captureH = renderH;
    const maxDim = 960;
    if (captureW > maxDim) {
      const s = maxDim / captureW;
      captureW = Math.round(captureW * s);
      captureH = Math.round(captureH * s);
    }

    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement("canvas");
    }
    const off = offscreenCanvasRef.current;
    off.width = captureW;
    off.height = captureH;
    const ctx = off.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, captureW, captureH);

    const blob = await new Promise<Blob | null>((resolve) =>
      off.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) return;

    isEvaluatingRef.current = true;
    setIsEvaluating(true);
    try {
      const res = await api.recognize(blob, markAttendance, camera.id);
      const sx = renderW / captureW;
      const sy = renderH / captureH;
      const scaled = res.faces.map((f) => ({
        ...f,
        bbox: [
          Math.round(f.bbox[0] * sx),
          Math.round(f.bbox[1] * sy),
          Math.round(f.bbox[2] * sx),
          Math.round(f.bbox[3] * sy),
        ] as [number, number, number, number],
      }));
      drawFaces(scaled, renderW, renderH);

      if (res.faces.length > 0) {
        const top = res.faces[0];
        const isSpoof = top.status === "spoof";
        const isMatch = !isSpoof && (top.status === "match" || (top.person_id !== null && top.score > 0.45));
        triggerPulse(isMatch ? "success" : "error");
        onFacesDetected(camera, res.faces);
      }
    } catch (err: any) {
      console.warn(`[${camera.id}] scan error:`, err.message);
    } finally {
      isEvaluatingRef.current = false;
      setIsEvaluating(false);
    }
  }, [isStreaming, camera, markAttendance, drawFaces, triggerPulse, onFacesDetected]);

  // Periodic auto-scan loop
  useEffect(() => {
    if (!isStreaming || !autoScan || camera.type !== "webcam") return;
    const id = setInterval(captureAndRecognize, 1600);
    return () => clearInterval(id);
  }, [isStreaming, autoScan, camera.type, captureAndRecognize]);

  // Poll backend frame endpoint if streamSrc points to /api/stream/.../frame
  useEffect(() => {
    if (!isStreaming || camera.type !== "stream" || !camera.streamUrl) return;
    const raw = camera.streamUrl.trim();
    const isBackendId = !/^https?:\/\//i.test(raw) && !raw.startsWith("/");
    if (!isBackendId) return;
    const id = setInterval(() => {
      setStreamSrc(api.getStreamFrameUrl(raw));
    }, 500);
    return () => clearInterval(id);
  }, [isStreaming, camera.type, camera.streamUrl]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, [stopCamera]);

  return (
    <div
      ref={tileRef}
      onClick={() => onSelect(camera.id)}
      className={`relative overflow-hidden border transition-all duration-200 flex items-center justify-center group cursor-pointer ${
        isFullscreen
          ? "h-screen w-screen rounded-none border-none bg-[#061210]"
          : isSingleView
            ? `h-[58vh] sm:h-[66vh] min-h-[360px] max-h-[760px] rounded-2xl ${isStreaming ? "bg-[#061210]" : "bg-surface"}`
            : `aspect-video min-h-[220px] rounded-2xl ${isStreaming ? "bg-[#061210]" : "bg-surface"}`
      } ${
        pulseState === "success"
          ? "border-primary shadow-[0_0_20px_rgba(14,122,95,0.35)]"
          : pulseState === "error"
            ? "border-danger shadow-[0_0_20px_rgba(217,54,54,0.35)]"
            : isSelected && !isSingleView
              ? "border-primary ring-2 ring-primary/25"
              : "border-v-border"
      }`}
    >
      {/* CCTV corner brackets */}
      <div className="absolute top-3 left-3 w-5 h-5 hud-corner-tl pointer-events-none z-20 opacity-80" />
      <div className="absolute top-3 right-3 w-5 h-5 hud-corner-tr pointer-events-none z-20 opacity-80" />
      <div className="absolute bottom-3 left-3 w-5 h-5 hud-corner-bl pointer-events-none z-20 opacity-80" />
      <div className="absolute bottom-3 right-3 w-5 h-5 hud-corner-br pointer-events-none z-20 opacity-80" />

      {/* Video scrims */}
      {isStreaming && (
        <>
          <div className="absolute top-0 left-0 right-0 h-16 video-scrim-top pointer-events-none z-15" />
          <div className="absolute bottom-0 left-0 right-0 h-14 video-scrim-bottom pointer-events-none z-15" />
        </>
      )}

      {/* Webcam stream */}
      {camera.type === "webcam" && (
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-contain ${isStreaming ? "opacity-100" : "hidden"}`}
        />
      )}

      {/* IP / HTTP / Backend stream */}
      {camera.type === "stream" && isStreaming && streamSrc && (
        <img
          src={streamSrc}
          alt={camera.label}
          className="w-full h-full object-contain"
          onError={() =>
            setErrorMessage("Stream unavailable. Check URL or start backend camera worker.")
          }
        />
      )}

      {/* Overlay canvases */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10"
      />
      <canvas
        ref={hudCanvasRef}
        className="absolute inset-0 w-full h-full object-contain pointer-events-none z-15"
      />

      {/* Loading */}
      {isLoading && (
        <div className="absolute inset-0 z-30 bg-surface/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2">
          <RefreshCw className="w-6 h-6 text-primary animate-spin" />
          <p className="text-xs font-medium text-text">Connecting {camera.id}...</p>
        </div>
      )}

      {/* Error */}
      {errorMessage && !isLoading && (
        <div className="absolute inset-0 z-25 bg-surface/92 backdrop-blur-sm flex flex-col items-center justify-center text-center p-4 space-y-2.5">
          <AlertTriangle className="w-6 h-6 text-danger" />
          <p className="text-xs text-danger-text max-w-xs">{errorMessage}</p>
          <Button
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              void startCamera();
            }}
            className="h-8 bg-primary text-white hover:bg-primary-600 text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Retry
          </Button>
        </div>
      )}

      {/* Standby */}
      {!isStreaming && !isLoading && !errorMessage && (
        <div className="flex flex-col items-center justify-center p-5 text-center space-y-3 z-10">
          <div
            className={`rounded-2xl bg-primary-soft border border-primary/25 flex items-center justify-center text-primary ${
              isSingleView ? "w-16 h-16" : "w-11 h-11"
            }`}
          >
            {camera.type === "stream" ? (
              <Wifi className={isSingleView ? "w-7 h-7" : "w-5 h-5"} strokeWidth={1.75} />
            ) : (
              <Camera className={isSingleView ? "w-7 h-7" : "w-5 h-5"} strokeWidth={1.75} />
            )}
          </div>
          <div>
            <h3 className={`font-bold tracking-tight ${isSingleView ? "t-title" : "text-sm"} ${isFullscreen ? "text-white" : "text-text"}`}>
              {camera.label}
            </h3>
            <p className={`text-xs mt-0.5 ${isFullscreen ? "text-white/70" : "text-text-muted"}`}>
              {camera.type === "stream" ? camera.streamUrl || "IP / Worker Stream" : `${COLLEGE_SHORT_NAME} Webcam Feed`}
            </p>
          </div>
          <Button
            size={isSingleView ? "default" : "sm"}
            onClick={(e) => {
              e.stopPropagation();
              void startCamera();
            }}
            className="bg-primary text-white hover:bg-primary-600 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" strokeWidth={1.75} /> Connect {camera.id}
          </Button>
        </div>
      )}

      {/* Top HUD Bar */}
      <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1.5 pointer-events-auto min-w-0">
          <Badge
            variant="outline"
            className={`text-[10px] font-mono py-0.5 px-2.5 rounded-full border backdrop-blur-md whitespace-nowrap ${
              isStreaming
                ? "bg-surface/90 text-primary border-primary/40"
                : "bg-surface/90 text-text-muted border-v-border"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full mr-1.5 inline-block shrink-0 ${
                isStreaming ? "bg-primary animate-ping" : "bg-text-muted"
              }`}
            />
            {isStreaming ? `LIVE · ${camera.id}` : `STANDBY · ${camera.id}`}
          </Badge>
          {isEvaluating && (
            <Badge
              variant="outline"
              className="bg-surface/90 text-primary border-primary/40 text-[9px] font-mono py-0.5 px-2 whitespace-nowrap"
            >
              <RefreshCw className="w-2.5 h-2.5 mr-1 animate-spin inline" />
              SCAN
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1 pointer-events-auto">
          {isStreaming && (
            <Button
              variant="outline"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                stopCamera();
              }}
              className="h-7 w-7 rounded-lg bg-surface/90 border-v-border text-danger hover:text-danger hover:bg-danger-soft cursor-pointer"
              title={`Stop ${camera.id}`}
            >
              <CameraOff className="w-3.5 h-3.5" strokeWidth={1.75} />
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            onClick={toggleFullscreen}
            className="h-7 w-7 rounded-lg bg-surface/90 border-v-border text-text-muted hover:text-text cursor-pointer"
            title={isFullscreen ? "Exit fullscreen" : `Fullscreen ${camera.id}`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5 text-primary" strokeWidth={1.75} />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </Button>
          {canRemove && !isFullscreen && (
            <Button
              variant="outline"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                stopCamera();
                onRemove(camera.id);
              }}
              className="h-7 w-7 rounded-lg bg-surface/90 border-v-border text-text-muted hover:text-danger hover:bg-danger-soft cursor-pointer"
              title={`Remove ${camera.id}`}
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </Button>
          )}
        </div>
      </div>

      {/* Bottom info strip when streaming */}
      {isStreaming && (
        <div className="absolute bottom-3 left-3 right-3 z-20 flex items-center justify-between pointer-events-none">
          <span className="font-mono text-[10px] tracking-wider uppercase text-white/85 video-hud-text truncate">
            {camera.label}
          </span>
          <span className="font-mono text-[9px] tracking-wider uppercase text-white/75 video-hud-text">
            {camera.type === "stream" ? "IP STREAM" : autoScan ? "AUTO-SCAN" : "MANUAL"}
          </span>
        </div>
      )}
    </div>
  );
}
