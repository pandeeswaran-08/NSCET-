import React, { useEffect, useState, useMemo, useCallback } from "react";
import { api, AttendanceRecord, Person, DailyCount } from "@/lib/api";
import {
  DEGREE_OPTIONS,
  ACADEMIC_YEARS,
  formatProgram,
  getDepartmentsForDegree,
} from "@/lib/college";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CustomSelect } from "@/components/ui/custom-select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  BarChart3,
  TrendingUp,
  Calendar,
  Clock,
  ShieldCheck,
  Download,
  RefreshCw,
  Search,
  ChevronDown,
  Video,
  Layers,
  Activity,
  ArrowUpDown,
  Filter,
  PieChart,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  ArrowUpRight,
  RotateCcw,
} from "lucide-react";

type PresetRange = "today" | "yesterday" | "7days" | "14days" | "30days" | "custom";
type MetricTab = "trends" | "hourly" | "departments" | "years" | "cameras";

/* Compact SVG progress ring used in KPI and Academic Year cards */
function ProgressRing({
  value,
  size = 44,
  stroke = 4,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      {label !== undefined && (
        <span className="absolute font-mono text-[10px] font-bold text-text tabular-nums">
          {label}
        </span>
      )}
    </div>
  );
}

export function DataExplorerView() {
  // Range & Filters
  const [preset, setPreset] = useState<PresetRange>("today");
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const [selectedDegree, setSelectedDegree] = useState<string>("all");
  const [selectedDept, setSelectedDept] = useState<string>("all");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedCamera, setSelectedCamera] = useState<string>("all");
  const [selectedKind, setSelectedKind] = useState<"all" | "check_in" | "check_out">("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Visualization sub-tabs
  const [activeVizTab, setActiveVizTab] = useState<MetricTab>("trends");

  // Data state
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [dailyCounts, setDailyCounts] = useState<DailyCount[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(new Date());

  // Chart hover states
  const [hoveredDay, setHoveredDay] = useState<{ date: string; count: number; idx: number } | null>(null);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);

  // Table pagination & sorting
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;
  const [sortField, setSortField] = useState<"timestamp" | "confidence" | "name" | "dept">("timestamp");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const applyPreset = (p: PresetRange) => {
    setPreset(p);
    setCurrentPage(1);
    const now = new Date();
    const toIso = (d: Date) => d.toISOString().slice(0, 10);

    if (p === "today") {
      const todayStr = toIso(now);
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (p === "yesterday") {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = toIso(y);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (p === "7days") {
      const s = new Date();
      s.setDate(s.getDate() - 6);
      setStartDate(toIso(s));
      setEndDate(toIso(now));
    } else if (p === "14days") {
      const s = new Date();
      s.setDate(s.getDate() - 13);
      setStartDate(toIso(s));
      setEndDate(toIso(now));
    } else if (p === "30days") {
      const s = new Date();
      s.setDate(s.getDate() - 29);
      setStartDate(toIso(s));
      setEndDate(toIso(now));
    }
  };

  const resetFilters = () => {
    setSelectedDegree("all");
    setSelectedDept("all");
    setSelectedYear("all");
    setSelectedCamera("all");
    setSelectedKind("all");
    setSearchQuery("");
    setCurrentPage(1);
  };

  const hasActiveFilters =
    selectedDegree !== "all" ||
    selectedDept !== "all" ||
    selectedYear !== "all" ||
    selectedCamera !== "all" ||
    selectedKind !== "all" ||
    searchQuery.trim().length > 0;

  useEffect(() => {
    if (selectedDegree !== "all") {
      const depts = getDepartmentsForDegree(selectedDegree);
      if (selectedDept !== "all" && !depts.includes(selectedDept)) {
        setSelectedDept("all");
      }
    }
  }, [selectedDegree, selectedDept]);

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const degreeParam = selectedDegree !== "all" ? selectedDegree : undefined;
      const deptParam = selectedDept !== "all" ? selectedDept : undefined;
      const yearParam = selectedYear !== "all" ? Number(selectedYear) : undefined;
      const kindParam = selectedKind !== "all" ? selectedKind : undefined;
      const cameraParam = selectedCamera !== "all" ? selectedCamera : undefined;

      const [attRes, pRes] = await Promise.all([
        api.getAttendance({
          start: startDate,
          end: endDate,
          degree: degreeParam,
          department: deptParam,
          year: yearParam,
          kind: kindParam,
          cameraId: cameraParam,
          limit: 3000,
        }),
        api.getPersons(false),
      ]);

      setRecords(attRes);
      setPersons(pRes);

      try {
        const counts = await api.getDailyCounts(
          startDate,
          endDate,
          degreeParam,
          deptParam,
          yearParam,
        );
        setDailyCounts(counts);
      } catch {
        const map = new Map<string, Set<number>>();
        attRes.forEach((r) => {
          if (r.kind === "check_in" && r.date) {
            if (!map.has(r.date)) map.set(r.date, new Set());
            map.get(r.date)!.add(r.person_id);
          }
        });
        const derived: DailyCount[] = Array.from(map.entries())
          .map(([date, set]) => ({ date, present: set.size }))
          .sort((a, b) => a.date.localeCompare(b.date));
        setDailyCounts(derived);
      }

      setLastRefreshedAt(new Date());
    } catch (err: any) {
      console.error("Data Explorer error:", err);
      if (!quiet) toast.error("Failed to load monitoring data");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [startDate, endDate, selectedDegree, selectedDept, selectedYear, selectedKind, selectedCamera]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => void loadData(true), 20000);
    return () => clearInterval(interval);
  }, [autoRefresh, loadData]);

  const personMap = useMemo(() => {
    const map = new Map<number, Person>();
    persons.forEach((p) => map.set(p.id, p));
    return map;
  }, [persons]);

  const enrichedRecords = useMemo(() => {
    return records.map((r) => {
      const p = personMap.get(r.person_id);
      return {
        ...r,
        person_name: r.person_name || p?.name || `ID #${r.person_id}`,
        person_code: r.person_code || p?.code || "—",
        degree: r.degree || p?.degree || "",
        department: r.department || p?.department || "",
        year: r.year ?? p?.year ?? null,
      };
    });
  }, [records, personMap]);

  const searchFilteredRecords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return enrichedRecords;
    return enrichedRecords.filter(
      (r) =>
        r.person_name.toLowerCase().includes(q) ||
        r.person_code.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.degree.toLowerCase().includes(q) ||
        r.camera_id.toLowerCase().includes(q),
    );
  }, [enrichedRecords, searchQuery]);

  const sortedRecords = useMemo(() => {
    const copy = [...searchFilteredRecords];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === "timestamp") {
        cmp = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      } else if (sortField === "confidence") {
        cmp = (a.confidence || 0) - (b.confidence || 0);
      } else if (sortField === "name") {
        cmp = a.person_name.localeCompare(b.person_name);
      } else if (sortField === "dept") {
        cmp = a.department.localeCompare(b.department);
      }
      return sortOrder === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [searchFilteredRecords, sortField, sortOrder]);

  const totalPages = Math.ceil(sortedRecords.length / pageSize) || 1;

  const paginatedRecords = useMemo(() => {
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * pageSize;
    return sortedRecords.slice(start, start + pageSize);
  }, [sortedRecords, currentPage, totalPages]);

  const toggleSort = (field: "timestamp" | "confidence" | "name" | "dept") => {
    if (sortField === field) {
      setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder(field === "timestamp" || field === "confidence" ? "desc" : "asc");
    }
  };

  // KPI & Chart aggregations
  const metrics = useMemo(() => {
    const totalEnrolled = persons.length;
    const uniqueAttendees = new Set(records.map((r) => r.person_id)).size;
    const turnoutRate =
      totalEnrolled > 0
        ? Math.min(100, Math.round((uniqueAttendees / totalEnrolled) * 100))
        : 0;

    const checkIns = records.filter((r) => r.kind === "check_in").length;
    const checkOuts = records.filter((r) => r.kind === "check_out").length;
    const totalEvents = records.length;
    const checkInShare = totalEvents > 0 ? Math.round((checkIns / totalEvents) * 100) : 0;

    const confidences = records
      .map((r) => r.confidence)
      .filter((c): c is number => typeof c === "number" && c > 0);
    const avgConfidence = confidences.length
      ? ((confidences.reduce((a, b) => a + b, 0) / confidences.length) * 100).toFixed(1)
      : null;

    // Hourly distribution (06:00 to 20:00)
    const hourlyCounts: Record<number, { check_in: number; check_out: number }> = {};
    for (let h = 6; h <= 20; h++) {
      hourlyCounts[h] = { check_in: 0, check_out: 0 };
    }
    records.forEach((r) => {
      const d = new Date(r.timestamp);
      const h = d.getHours();
      if (hourlyCounts[h]) {
        if (r.kind === "check_out") hourlyCounts[h].check_out++;
        else hourlyCounts[h].check_in++;
      }
    });

    let peakHourNum = 9;
    let maxHourlyCount = 0;
    Object.entries(hourlyCounts).forEach(([hStr, counts]) => {
      const sum = counts.check_in + counts.check_out;
      if (sum > maxHourlyCount) {
        maxHourlyCount = sum;
        peakHourNum = Number(hStr);
      }
    });

    // Department breakdown
    const deptMap: Record<string, { total: number; checkIns: number; checkOuts: number }> = {};
    records.forEach((r) => {
      const p = personMap.get(r.person_id);
      const dept = r.department || p?.department || "General";
      if (!deptMap[dept]) deptMap[dept] = { total: 0, checkIns: 0, checkOuts: 0 };
      deptMap[dept].total++;
      if (r.kind === "check_in") deptMap[dept].checkIns++;
      else deptMap[dept].checkOuts++;
    });

    const deptBreakdown = Object.entries(deptMap)
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.total - a.total);

    // Year breakdown
    const yearMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    records.forEach((r) => {
      const p = personMap.get(r.person_id);
      const yr = r.year ?? p?.year;
      if (yr && yearMap[yr] !== undefined) yearMap[yr]++;
    });

    // Camera breakdown
    const camMap: Record<string, { total: number; checkIns: number }> = {};
    records.forEach((r) => {
      const cam = r.camera_id || "CAM-01";
      if (!camMap[cam]) camMap[cam] = { total: 0, checkIns: 0 };
      camMap[cam].total++;
      if (r.kind === "check_in") camMap[cam].checkIns++;
    });
    const camBreakdown = Object.entries(camMap)
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.total - a.total);

    return {
      uniqueAttendees,
      turnoutRate,
      totalEnrolled,
      totalEvents,
      checkIns,
      checkOuts,
      checkInShare,
      avgConfidence,
      peakHourNum,
      peakHour:
        maxHourlyCount > 0
          ? `${peakHourNum.toString().padStart(2, "0")}:00 – ${(peakHourNum + 1).toString().padStart(2, "0")}:00`
          : "—",
      peakHourCount: maxHourlyCount,
      hourlyCounts,
      deptBreakdown,
      yearMap,
      camBreakdown,
    };
  }, [records, persons, personMap]);

  const cameraOptions = useMemo(
    () => Array.from(new Set(records.map((r) => r.camera_id).filter(Boolean))).sort(),
    [records],
  );

  const handleExportCSV = () => {
    if (enrichedRecords.length === 0) {
      toast.error("No records available to export");
      return;
    }
    const headers = [
      "ID",
      "Timestamp",
      "Student_Code",
      "Name",
      "Degree",
      "Department",
      "Year",
      "Event_Type",
      "Camera_ID",
      "ArcFace_Confidence",
    ];
    const rows = enrichedRecords.map((r) => [
      r.id,
      r.timestamp,
      `"${r.person_code}"`,
      `"${r.person_name}"`,
      `"${r.degree || ""}"`,
      `"${r.department || ""}"`,
      r.year ?? "",
      r.kind,
      r.camera_id,
      r.confidence ? `${(r.confidence * 100).toFixed(1)}%` : "",
    ]);
    const csvContent = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `NSCET_Attendance_Data_${startDate}_to_${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Exported attendance dataset to CSV");
  };

  const dailyTimelineData = useMemo(() => {
    if (dailyCounts.length > 0) return dailyCounts;
    return [{ date: startDate, present: metrics.uniqueAttendees }];
  }, [dailyCounts, startDate, metrics.uniqueAttendees]);

  const maxDailyPresent = Math.max(...dailyTimelineData.map((d) => d.present), 1);
  const avgDailyPresent = useMemo(() => {
    if (dailyTimelineData.length === 0) return 0;
    const total = dailyTimelineData.reduce((acc, d) => acc + d.present, 0);
    return Math.round((total / dailyTimelineData.length) * 10) / 10;
  }, [dailyTimelineData]);

  const maxHourlyBar = Math.max(
    1,
    ...Object.values(metrics.hourlyCounts).map((c) => Math.max(c.check_in, c.check_out)),
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* ===================================================================== */}
      {/* 1. COMPACT CONTROL RIBBON                                             */}
      {/* ===================================================================== */}
      <Card className="border-v-border bg-surface shadow-xs rounded-2xl">
        <CardContent className="p-4 space-y-3.5">
          {/* Top row: presets + live controls */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-text-muted mr-1 inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-primary" strokeWidth={1.75} />
                Range
              </span>
              {[
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7days", label: "7D" },
                { id: "14days", label: "14D" },
                { id: "30days", label: "30D" },
              ].map((p) => (
                <button
                  key={p.id}
                  onClick={() => applyPreset(p.id as PresetRange)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    preset === p.id
                      ? "bg-primary text-white font-semibold shadow-xs"
                      : "bg-bg-page border border-v-border text-text hover:bg-surface hover:border-primary/40"
                  }`}
                >
                  {p.label}
                </button>
              ))}

              <div className="hidden sm:block w-px h-5 bg-v-border mx-1" />

              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setPreset("custom");
                    setCurrentPage(1);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-v-border bg-bg-page text-text font-mono text-xs focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
                />
                <span className="text-text-faint text-[11px]">→</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setPreset("custom");
                    setCurrentPage(1);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-v-border bg-bg-page text-text font-mono text-xs focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="hidden md:inline-flex items-center font-mono text-[10px] text-text-faint mr-1">
                Updated {lastRefreshedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>

              <button
                type="button"
                onClick={() => setAutoRefresh((v) => !v)}
                className={`h-8 px-3 rounded-xl border text-xs font-medium transition-all inline-flex items-center gap-2 cursor-pointer ${
                  autoRefresh
                    ? "bg-primary-soft border-primary/30 text-primary font-semibold"
                    : "bg-bg-page border-v-border text-text-muted hover:text-text hover:bg-surface"
                }`}
                title="Automatically refresh every 20 seconds"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    autoRefresh ? "bg-primary animate-live-pulse" : "bg-text-faint"
                  }`}
                />
                <span>{autoRefresh ? "Live (20s)" : "Auto-Refresh"}</span>
              </button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadData(false)}
                disabled={isLoading || isRefreshing}
                className="h-8 px-3 text-xs font-semibold border-v-border bg-surface hover:bg-bg-page text-text gap-1.5 cursor-pointer rounded-xl"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoading || isRefreshing ? "animate-spin text-primary" : ""}`}
                  strokeWidth={1.75}
                />
                Refresh
              </Button>

              <Button
                onClick={handleExportCSV}
                size="sm"
                className="h-8 px-3.5 bg-primary hover:bg-primary-600 text-white text-xs font-semibold gap-1.5 rounded-xl shadow-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                Export CSV
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ===================================================================== */}
      {/* 2. EXECUTIVE KPI ROW (WITH MICRO-VISUALIZATIONS)                      */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* Daily Turnout with Radial Progress Ring */}
        <Card className="border-v-border bg-surface shadow-xs rounded-2xl hover:border-primary/35 transition-colors">
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <span className="t-eyebrow text-text-muted">Turnout Rate</span>
              <div className="flex items-baseline gap-1.5">
                <h3 className="text-2xl font-extrabold text-text tabular-nums">
                  {metrics.turnoutRate}%
                </h3>
                <span className="text-[11px] text-primary font-semibold inline-flex items-center">
                  <ArrowUpRight className="w-3 h-3" />
                  {metrics.uniqueAttendees}
                </span>
              </div>
              <p className="text-[11px] text-text-muted truncate">
                of {metrics.totalEnrolled} enrolled
              </p>
            </div>
            <ProgressRing value={metrics.turnoutRate} size={48} stroke={4.5} label={`${metrics.turnoutRate}%`} />
          </CardContent>
        </Card>

        {/* Verification Events with In/Out Split Bar */}
        <Card className="border-v-border bg-surface shadow-xs rounded-2xl hover:border-primary/35 transition-colors">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="t-eyebrow text-text-muted">Total Events</span>
              <div className="w-7 h-7 rounded-lg bg-primary-soft text-primary flex items-center justify-center">
                <Activity className="w-3.5 h-3.5" strokeWidth={1.75} />
              </div>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-2xl font-extrabold text-text tabular-nums leading-none">
                {metrics.totalEvents.toLocaleString()}
              </h3>
              <div className="w-full h-1.5 rounded-full bg-bg-page overflow-hidden flex">
                <div
                  style={{ width: `${metrics.totalEvents > 0 ? metrics.checkInShare : 0}%` }}
                  className="h-full bg-primary transition-all duration-500"
                />
                <div
                  style={{ width: `${metrics.totalEvents > 0 ? 100 - metrics.checkInShare : 0}%` }}
                  className="h-full bg-warning transition-all duration-500"
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-primary font-semibold">{metrics.checkIns} IN</span>
                <span className="text-warning-text font-semibold">{metrics.checkOuts} OUT</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Peak Arrival Window */}
        <Card className="border-v-border bg-surface shadow-xs rounded-2xl hover:border-primary/35 transition-colors">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="t-eyebrow text-text-muted">Peak Window</span>
              <div className="w-7 h-7 rounded-lg bg-primary-soft text-primary flex items-center justify-center">
                <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
              </div>
            </div>
            <div>
              <h3 className="text-[17px] font-extrabold text-text font-mono tabular-nums truncate">
                {metrics.peakHour}
              </h3>
              <p className="text-[11px] text-primary font-semibold mt-1">
                {metrics.peakHourCount > 0 ? `${metrics.peakHourCount} hits in window` : "No hits in range"}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* ArcFace Precision */}
        <Card className="border-v-border bg-surface shadow-xs rounded-2xl hover:border-primary/35 transition-colors">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="t-eyebrow text-text-muted">Match Score</span>
              <div className="w-7 h-7 rounded-lg bg-primary-soft text-primary flex items-center justify-center">
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
              </div>
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-2xl font-extrabold text-primary tabular-nums">
                  {metrics.avgConfidence ? `${metrics.avgConfidence}%` : "—"}
                </h3>
                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary-soft text-primary uppercase">
                  512-D
                </span>
              </div>
              <p className="text-[11px] text-text-muted mt-1">
                Cosine average · ArcFace
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Active Cameras */}
        <Card className="border-v-border bg-surface shadow-xs rounded-2xl hover:border-primary/35 transition-colors">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="t-eyebrow text-text-muted">Gate Feeds</span>
              <div className="w-7 h-7 rounded-lg bg-bg-page border border-v-border text-primary flex items-center justify-center">
                <Video className="w-3.5 h-3.5" strokeWidth={1.75} />
              </div>
            </div>
            <div>
              <h3 className="text-2xl font-extrabold text-text tabular-nums">
                {metrics.camBreakdown.length}
              </h3>
              <p className="text-[11px] text-text-muted mt-1">
                {metrics.camBreakdown.length > 0 ? "Reporting in selected range" : "No gate activity yet"}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ===================================================================== */}
      {/* 3. VISUALIZATION WORKBENCH                                            */}
      {/* ===================================================================== */}
      <Card className="border-v-border bg-surface shadow-xs rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-v-border flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text leading-tight">
                Attendance Visual Telemetry
              </h3>
              <p className="text-[11px] text-text-muted">
                {startDate === endDate ? startDate : `${startDate} → ${endDate}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-bg-page rounded-xl border border-v-border overflow-x-auto">
            {[
              { id: "trends", label: "Daily Trend", icon: TrendingUp },
              { id: "hourly", label: "Hourly Flow", icon: Clock },
              { id: "departments", label: "Departments", icon: Layers },
              { id: "years", label: "Academic Year", icon: PieChart },
              { id: "cameras", label: "Gate Feeds", icon: Video },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeVizTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveVizTab(tab.id as MetricTab)}
                  className={`h-7 px-3 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    isActive
                      ? "bg-surface text-primary font-semibold shadow-xs border border-v-border"
                      : "text-text-muted hover:text-text"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {isLoading ? (
            <div className="h-64 flex flex-col items-center justify-center gap-3">
              <RefreshCw className="w-7 h-7 text-primary animate-spin" />
              <p className="text-xs text-text-muted font-medium">Aggregating attendance telemetry...</p>
            </div>
          ) : (
            <>
              {/* TAB 1: DAILY TREND */}
              {activeVizTab === "trends" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-text">
                      Unique Attendees per Day
                    </span>
                    <div className="flex items-center gap-4 font-mono text-[11px]">
                      <span className="text-text-muted">
                        Avg: <strong className="text-text">{avgDailyPresent}</strong>
                      </span>
                      <span className="text-text-muted">
                        Peak: <strong className="text-primary">{maxDailyPresent}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="relative h-64 w-full bg-bg-page/55 rounded-2xl border border-v-border p-4 pt-6 flex flex-col justify-end">
                    {/* Horizontal gridlines */}
                    <div className="absolute inset-x-4 top-6 bottom-10 pointer-events-none flex flex-col justify-between">
                      {[1, 0.5, 0].map((frac) => (
                        <div key={frac} className="w-full border-t border-dashed border-v-border flex items-center">
                          <span className="-mt-4 text-[9px] font-mono text-text-faint bg-bg-page/80 pr-1">
                            {Math.round(maxDailyPresent * frac)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Average reference line */}
                    {avgDailyPresent > 0 && (
                      <div
                        className="absolute inset-x-10 border-t border-primary/50 border-dashed pointer-events-none z-10"
                        style={{
                          bottom: `calc(2.5rem + ${(avgDailyPresent / maxDailyPresent) * 68}%)`,
                        }}
                      >
                        <span className="absolute right-0 -top-4 text-[9px] font-mono font-semibold text-primary bg-primary-soft px-1.5 py-0.5 rounded">
                          avg {avgDailyPresent}
                        </span>
                      </div>
                    )}

                    {/* Bars */}
                    <div className="relative z-10 h-44 w-full flex items-end justify-between gap-2 pl-6 pr-2">
                      {dailyTimelineData.map((d, idx) => {
                        const heightPct = d.present > 0 ? Math.max(8, Math.round((d.present / maxDailyPresent) * 100)) : 2;
                        const isHovered = hoveredDay?.idx === idx;
                        return (
                          <div
                            key={d.date}
                            onMouseEnter={() => setHoveredDay({ date: d.date, count: d.present, idx })}
                            onMouseLeave={() => setHoveredDay(null)}
                            className="flex-1 flex flex-col items-center justify-end h-full group cursor-pointer relative"
                          >
                            {isHovered && (
                              <div className="absolute -top-11 z-30 pointer-events-none px-2.5 py-1 rounded-lg bg-sidebar-bg text-white shadow-lg text-[10px] whitespace-nowrap font-mono">
                                <span className="text-primary-soft">{d.date.slice(5)}</span> · <strong>{d.present}</strong> present
                              </div>
                            )}
                            <div
                              style={{ height: `${heightPct}%` }}
                              className={`w-full max-w-[44px] rounded-t-xl transition-all duration-300 ${
                                d.present === 0
                                  ? "bg-v-border"
                                  : isHovered
                                    ? "bg-gradient-to-t from-primary to-[#15A07D] shadow-md ring-2 ring-primary/25"
                                    : "bg-gradient-to-t from-primary/80 to-primary group-hover:from-primary group-hover:to-[#15A07D]"
                              }`}
                            />
                            <span className="text-[10px] font-mono text-text-muted mt-2 truncate w-full text-center">
                              {d.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: HOURLY DISTRIBUTION */}
              {activeVizTab === "hourly" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-text">
                      Intra-Day Flow (06:00 – 20:00)
                    </span>
                    <div className="flex items-center gap-4 text-[11px]">
                      <span className="flex items-center gap-1.5 text-primary font-semibold">
                        <span className="w-2.5 h-2.5 rounded-sm bg-primary" /> Check-In
                      </span>
                      <span className="flex items-center gap-1.5 text-warning-text font-semibold">
                        <span className="w-2.5 h-2.5 rounded-sm bg-warning" /> Check-Out
                      </span>
                    </div>
                  </div>

                  <div className="relative h-64 w-full bg-bg-page/55 rounded-2xl border border-v-border p-4 pt-6 flex flex-col justify-end">
                    <div className="absolute inset-x-4 top-6 bottom-10 pointer-events-none flex flex-col justify-between">
                      {[1, 0.5, 0].map((frac) => (
                        <div key={frac} className="w-full border-t border-dashed border-v-border flex items-center">
                          <span className="-mt-4 text-[9px] font-mono text-text-faint bg-bg-page/80 pr-1">
                            {Math.round(maxHourlyBar * frac)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="relative z-10 h-44 w-full flex items-end justify-between gap-1.5 pl-6 pr-1">
                      {Object.entries(metrics.hourlyCounts).map(([hStr, c]) => {
                        const h = Number(hStr);
                        const inPct = c.check_in > 0 ? Math.max(6, Math.round((c.check_in / maxHourlyBar) * 100)) : 2;
                        const outPct = c.check_out > 0 ? Math.max(6, Math.round((c.check_out / maxHourlyBar) * 100)) : 2;
                        const isPeak = metrics.peakHourCount > 0 && h === metrics.peakHourNum;

                        return (
                          <div
                            key={h}
                            onMouseEnter={() => setHoveredHour(h)}
                            onMouseLeave={() => setHoveredHour(null)}
                            className={`flex-1 flex flex-col items-center justify-end h-full group cursor-pointer relative rounded-t-lg transition-colors ${
                              isPeak ? "bg-primary-soft/50" : ""
                            }`}
                          >
                            {hoveredHour === h && (
                              <div className="absolute -top-11 z-30 px-2 py-1 bg-sidebar-bg text-white rounded-lg text-[10px] font-mono whitespace-nowrap shadow-lg">
                                {hStr}:00 · {c.check_in} IN / {c.check_out} OUT
                              </div>
                            )}

                            <div className="w-full flex items-end justify-center gap-0.5 h-full px-0.5">
                              <div
                                style={{ height: `${inPct}%` }}
                                className={`w-1/2 max-w-[14px] rounded-t-md transition-all ${
                                  c.check_in === 0
                                    ? "bg-v-border"
                                    : isPeak
                                      ? "bg-primary"
                                      : "bg-primary/80 group-hover:bg-primary"
                                }`}
                              />
                              <div
                                style={{ height: `${outPct}%` }}
                                className={`w-1/2 max-w-[14px] rounded-t-md transition-all ${
                                  c.check_out === 0
                                    ? "bg-v-border/70"
                                    : "bg-warning/85 group-hover:bg-warning"
                                }`}
                              />
                            </div>

                            <span
                              className={`text-[10px] font-mono mt-2 ${
                                isPeak ? "font-bold text-primary" : "text-text-muted"
                              }`}
                            >
                              {hStr}h
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: DEPARTMENTS */}
              {activeVizTab === "departments" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-text">Department Share & Turnout</span>
                    <span className="text-text-muted font-mono text-[11px]">
                      {metrics.deptBreakdown.length} active departments
                    </span>
                  </div>

                  {metrics.deptBreakdown.length === 0 ? (
                    <div className="py-14 text-center text-xs text-text-muted bg-bg-page/40 rounded-2xl border border-dashed border-v-border">
                      No department attendance records for the selected range.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {metrics.deptBreakdown.map((dept, i) => {
                        const pct = Math.round((dept.total / (metrics.totalEvents || 1)) * 100);
                        const inPct = dept.total > 0 ? Math.round((dept.checkIns / dept.total) * 100) : 0;
                        return (
                          <div
                            key={dept.name}
                            className="p-4 rounded-xl border border-v-border bg-bg-page/50 hover:border-primary/35 transition-colors space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-6 h-6 rounded-lg bg-primary-soft text-primary font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                  #{i + 1}
                                </span>
                                <span className="font-bold text-sm text-text truncate">{dept.name}</span>
                              </div>
                              <span className="font-mono text-xs font-bold text-primary whitespace-nowrap">
                                {dept.total} <span className="text-text-muted font-normal">({pct}%)</span>
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-v-border overflow-hidden flex">
                              <div
                                style={{ width: `${Math.round((pct * inPct) / 100)}%` }}
                                className="h-full bg-primary transition-all duration-500"
                              />
                              <div
                                style={{ width: `${Math.round((pct * (100 - inPct)) / 100)}%` }}
                                className="h-full bg-warning transition-all duration-500"
                              />
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-text-muted font-mono">
                              <span>{dept.checkIns} check-ins</span>
                              <span>{dept.checkOuts} check-outs</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: ACADEMIC YEAR */}
              {activeVizTab === "years" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-text">
                      Academic Year Share (1st – 4th Year)
                    </span>
                    <span className="text-text-muted font-mono text-[11px]">
                      {metrics.totalEvents} total events
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {ACADEMIC_YEARS.map((yr) => {
                      const count = metrics.yearMap[yr.value] || 0;
                      const pct = metrics.totalEvents > 0 ? Math.round((count / metrics.totalEvents) * 100) : 0;
                      return (
                        <div
                          key={yr.value}
                          className="p-5 rounded-2xl border border-v-border bg-bg-page/55 hover:border-primary/35 transition-colors flex flex-col items-center text-center gap-3"
                        >
                          <ProgressRing value={pct} size={64} stroke={5} label={`${pct}%`} />
                          <div>
                            <h4 className="font-bold text-text text-sm">{yr.label}</h4>
                            <p className="text-[11px] text-text-muted font-mono">{yr.roman} · {yr.short}</p>
                          </div>
                          <div className="w-full pt-2.5 border-t border-v-border">
                            <p className="text-xl font-extrabold text-primary tabular-nums">{count}</p>
                            <p className="text-[10px] font-mono uppercase text-text-muted">records</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 5: GATE CAMERAS */}
              {activeVizTab === "cameras" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-text">
                      CCTV Gate Throughput & Load Share
                    </span>
                    <span className="text-text-muted font-mono text-[11px]">
                      {metrics.camBreakdown.length} active feeds
                    </span>
                  </div>

                  {metrics.camBreakdown.length === 0 ? (
                    <div className="py-14 text-center text-xs text-text-muted bg-bg-page/40 rounded-2xl border border-dashed border-v-border">
                      No camera feed hits recorded for the selected range.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {metrics.camBreakdown.map((cam) => {
                        const pct = Math.round((cam.total / (metrics.totalEvents || 1)) * 100);
                        return (
                          <div
                            key={cam.id}
                            className="p-5 rounded-2xl border border-v-border bg-bg-page/55 hover:border-primary/35 transition-colors space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                                  <Video className="w-4 h-4" strokeWidth={1.75} />
                                </div>
                                <span className="font-bold text-sm text-text font-mono">{cam.id}</span>
                              </div>
                              <span className="vantage-pill bg-primary-soft text-primary">
                                Active
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between">
                              <h4 className="text-2xl font-extrabold text-text tabular-nums">{cam.total}</h4>
                              <span className="text-xs font-mono font-bold text-primary">{pct}% share</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-v-border overflow-hidden">
                              <div style={{ width: `${pct}%` }} className="h-full bg-primary rounded-full transition-all duration-500" />
                            </div>
                            <p className="text-[11px] font-mono text-text-muted">
                              {cam.checkIns} check-ins logged
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      {/* ===================================================================== */}
      {/* 4. TELEMETRY EXPLORER TABLE                                           */}
      {/* ===================================================================== */}
      <Card className="border-v-border bg-surface shadow-xs rounded-2xl">
        <div className="p-4 sm:p-5 border-b border-v-border space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <Filter className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-text leading-tight">
                  Attendance Telemetry Explorer
                </h3>
                <p className="text-[11px] text-text-muted">
                  Inspect, sort and filter raw ArcFace verification events
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-faint pointer-events-none" />
                <Input
                  placeholder="Search name, code, dept..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="pl-9 pr-12 h-8 py-0 text-xs bg-bg-page border-v-border text-text placeholder:text-text-faint rounded-xl"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-text-muted hover:text-text cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {hasActiveFilters && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={resetFilters}
                  className="h-8 px-2.5 text-xs border-v-border text-text-muted hover:text-text rounded-xl gap-1 cursor-pointer shrink-0"
                  title="Reset all filters"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <CustomSelect
              value={selectedDegree}
              onChange={(v) => {
                setSelectedDegree(v);
                setCurrentPage(1);
              }}
              className="min-w-[130px]"
              ariaLabel="Filter by degree"
            >
              <option value="all">All Degrees</option>
              {DEGREE_OPTIONS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </CustomSelect>

            <CustomSelect
              value={selectedDept}
              onChange={(v) => {
                setSelectedDept(v);
                setCurrentPage(1);
              }}
              className="min-w-[160px]"
              ariaLabel="Filter by department"
            >
              <option value="all">All Departments</option>
              {getDepartmentsForDegree(selectedDegree !== "all" ? selectedDegree : undefined).map((dept) => (
                <option key={dept} value={dept}>{dept}</option>
              ))}
            </CustomSelect>

            <CustomSelect
              value={selectedYear}
              onChange={(v) => {
                setSelectedYear(v);
                setCurrentPage(1);
              }}
              className="min-w-[120px]"
              ariaLabel="Filter by year"
            >
              <option value="all">All Years</option>
              {ACADEMIC_YEARS.map((yr) => (
                <option key={yr.value} value={String(yr.value)}>{yr.label}</option>
              ))}
            </CustomSelect>

            <CustomSelect
              value={selectedCamera}
              onChange={(v) => {
                setSelectedCamera(v);
                setCurrentPage(1);
              }}
              className="min-w-[130px]"
              ariaLabel="Filter by camera"
            >
              <option value="all">All Cameras</option>
              {cameraOptions.map((cam) => (
                <option key={cam} value={cam}>{cam}</option>
              ))}
            </CustomSelect>

            <CustomSelect
              value={selectedKind}
              onChange={(v) => {
                setSelectedKind(v as "all" | "check_in" | "check_out");
                setCurrentPage(1);
              }}
              className="min-w-[130px]"
              ariaLabel="Filter by event type"
            >
              <option value="all">All Events</option>
              <option value="check_in">Check-In Only</option>
              <option value="check_out">Check-Out Only</option>
            </CustomSelect>

            <span className="text-[11px] font-mono text-text-muted ml-auto whitespace-nowrap">
              <strong className="text-text">{sortedRecords.length}</strong> / {records.length} records
            </span>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-page/70 text-text-muted border-b border-v-border font-semibold uppercase tracking-wider text-[10px]">
              <tr>
                <th onClick={() => toggleSort("timestamp")} className="p-3.5 pl-6 cursor-pointer hover:text-text select-none">
                  <div className="flex items-center gap-1.5">
                    <span className={sortField === "timestamp" ? "text-primary" : ""}>Timestamp</span>
                    <ArrowUpDown className={`w-3 h-3 ${sortField === "timestamp" ? "text-primary" : "text-text-faint"}`} />
                  </div>
                </th>
                <th onClick={() => toggleSort("name")} className="p-3.5 cursor-pointer hover:text-text select-none">
                  <div className="flex items-center gap-1.5">
                    <span className={sortField === "name" ? "text-primary" : ""}>Personnel / Student</span>
                    <ArrowUpDown className={`w-3 h-3 ${sortField === "name" ? "text-primary" : "text-text-faint"}`} />
                  </div>
                </th>
                <th onClick={() => toggleSort("dept")} className="p-3.5 cursor-pointer hover:text-text select-none">
                  <div className="flex items-center gap-1.5">
                    <span className={sortField === "dept" ? "text-primary" : ""}>Program & Year</span>
                    <ArrowUpDown className={`w-3 h-3 ${sortField === "dept" ? "text-primary" : "text-text-faint"}`} />
                  </div>
                </th>
                <th className="p-3.5">Event</th>
                <th className="p-3.5">Camera</th>
                <th onClick={() => toggleSort("confidence")} className="p-3.5 pr-6 cursor-pointer hover:text-text select-none text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <span className={sortField === "confidence" ? "text-primary" : ""}>Confidence</span>
                    <ArrowUpDown className={`w-3 h-3 ${sortField === "confidence" ? "text-primary" : "text-text-faint"}`} />
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-v-border">
              {isLoading ? (
                [...Array(6)].map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="p-3.5 pl-6"><Skeleton className="h-4 w-28 rounded" /></td>
                    <td className="p-3.5"><Skeleton className="h-4 w-36 rounded" /></td>
                    <td className="p-3.5"><Skeleton className="h-4 w-24 rounded" /></td>
                    <td className="p-3.5"><Skeleton className="h-4 w-16 rounded" /></td>
                    <td className="p-3.5"><Skeleton className="h-4 w-20 rounded" /></td>
                    <td className="p-3.5 pr-6"><Skeleton className="h-4 w-12 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : paginatedRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-text-muted">
                    <div className="space-y-2">
                      <Search className="w-7 h-7 text-text-faint mx-auto" />
                      <p className="font-semibold text-sm text-text">No attendance records found</p>
                      <p className="text-xs">Try adjusting the date range or clearing your filters.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedRecords.map((r) => {
                  const hasConf = typeof r.confidence === "number" && r.confidence > 0;
                  const confPct = hasConf ? Math.round(r.confidence * 100) : null;
                  const isCheckIn = r.kind === "check_in";
                  const d = new Date(r.timestamp);
                  const formattedTime = d.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  });
                  const formattedDate = d.toISOString().slice(0, 10);

                  return (
                    <tr key={r.id} className="hover:bg-bg-page/60 transition-colors">
                      <td className="p-3.5 pl-6">
                        <div className="font-mono text-xs text-text font-semibold tabular-nums">
                          {formattedTime}
                        </div>
                        <div className="text-[10px] text-text-muted font-mono">{formattedDate}</div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-text text-xs sm:text-sm">{r.person_name}</div>
                        <div className="text-[10px] font-mono text-text-muted">{r.person_code}</div>
                      </td>
                      <td className="p-3.5">
                        <span className="font-medium text-text">
                          {formatProgram(r.degree, r.department, r.year)}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                            isCheckIn
                              ? "bg-primary-soft text-primary border border-primary/20"
                              : "bg-warning-soft text-warning-text border border-warning/20"
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${isCheckIn ? "bg-primary" : "bg-warning"}`} />
                          {isCheckIn ? "Check-In" : "Check-Out"}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5 text-text-muted font-mono text-xs">
                          <Video className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span>{r.camera_id}</span>
                        </div>
                      </td>
                      <td className="p-3.5 pr-6 text-right">
                        {confPct !== null ? (
                          <div className="inline-flex items-center gap-1.5">
                            <div className="w-16 h-1.5 bg-v-border rounded-full overflow-hidden hidden sm:block">
                              <div
                                style={{ width: `${confPct}%` }}
                                className={`h-full rounded-full ${
                                  confPct >= 85 ? "bg-primary" : confPct >= 70 ? "bg-warning" : "bg-danger"
                                }`}
                              />
                            </div>
                            <span className="font-mono font-bold text-text tabular-nums">
                              {confPct}%
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-text-faint">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="p-3.5 border-t border-v-border bg-surface flex items-center justify-between text-xs text-text-muted">
            <span className="font-mono text-[11px]">
              Page <strong className="text-text">{Math.min(currentPage, totalPages)}</strong> / {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="h-8 px-2.5 text-xs border-v-border cursor-pointer rounded-lg"
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-1" /> Prev
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="h-8 px-2.5 text-xs border-v-border cursor-pointer rounded-lg"
              >
                Next <ChevronRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
