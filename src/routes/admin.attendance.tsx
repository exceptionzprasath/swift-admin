import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { LeaveCalendarPage } from "./admin.leave-calendar";
import { ShiftRosterPage } from "./admin.shift-roster";
import { CommonAttendancePage } from "./admin.common-attendance";
import { EmployeeLeaveEncashmentView } from "@/components/payroll/EmployeeLeaveEncashmentView";
import { cn } from "@/lib/utils";
import { useStore, isMockEmployee, isFrozenEmployee, isActiveEmployee, getEmployeeBranchIds, isLeavePolicyEnabled, isShiftWorkingDay, type AttendanceRecord, type Employee, type ShiftType, type Device } from "@/lib/store";
import { evaluateBridgedHolidayLeaves } from "@/lib/holiday-leave";
import { useAuth } from "@/lib/auth";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmploymentTypeBadge, formatEmploymentType } from "@/components/employment-type-badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuCheckboxItem,
  ContextMenuLabel,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  CheckCircle2,
  XCircle,
  Clock,
  Calendar as CalendarIcon,
  Search,
  Filter,
  Download,
  Eye,
  Edit3,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  User,
  Users,
  MapPin,
  Camera,
  CameraOff,
  Activity,
  Layers,
  AlertTriangle,
  ArrowUpRight,
  Sparkle,
  Flame,
  FileCheck,
  CalendarDays,
  CalendarCheck,
  Percent,
  Timer,
  Building2,
  Check,
  Coins,
  Banknote,
  Zap,
  Plus,
  Minus,
  RotateCcw,
  Cpu,
  Server,
  Wifi,
  WifiOff,
  Terminal,
  Laptop,
  HelpCircle,
  HardDrive,
  Radio,
  Play,
  Copy,
  Trash2,
  FileText,
  RadioTower,
  Code2,
  ChevronDown,
  ChevronUp,
  Info,
  CheckCheck,
  UploadCloud,
  ScanFace,
  X,
  History,
} from "lucide-react";
import { toast } from "sonner";
import { HardwareBridgeModal } from "@/components/biometric/HardwareBridgeModal";
import { LiveBiometricFeed } from "@/components/biometric/LiveBiometricFeed";
import { DeviceManagerHub } from "@/components/biometric/DeviceManagerHub";
import { StaffBiometricDirectory } from "@/components/biometric/StaffBiometricDirectory";
import { MonthlyStaffMatrixHub, getExportAttendanceStatus } from "@/components/attendance/MonthlyStaffMatrixHub";
import { AwolAlertBanner } from "@/components/attendance/AwolAlertBanner";
import { OtApprovalsHub } from "@/components/attendance/OtApprovalsHub";
import { evaluateMonthlyLatePunches } from "@/lib/late-punch";
import { resolveEffectiveRecordPunches, extractSortedPunchTimes, parsePunchTimeMinutes, computeSafePunchDurationAndOt, isSyntheticAutoCloseOut } from "@/lib/punch-utils";
import { UniversalUsbUploadModal } from "@/components/biometric/UniversalUsbUploadModal";

// Utility: Parse time string in 12h, 24h, or with seconds into total minutes of the day
function parseTimeMinutes(s?: string): number {
  if (!s) return -1;
  let cleaned = String(s).trim().toLowerCase();
  if (cleaned.includes("t")) {
    const timePart = cleaned.split("t")[1];
    if (timePart) cleaned = timePart.split(".")[0].replace("z", "").trim();
  } else if (cleaned.includes(" ") && cleaned.includes("-")) {
    const parts = cleaned.split(" ");
    cleaned = parts.slice(1).join(" ").trim();
  }
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return -1;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const meridiem = match[4]?.toLowerCase();
  if (meridiem === "pm" && h < 12) h += 12;
  if (meridiem === "am" && h === 12) h = 0;
  return h * 60 + m;
}

// Utility: Resolves punch minutes with shift context (handles 12:xx AM midnight vs 12:xx PM noon)
export function resolvePunchMinutes(punchTimeStr?: string, shiftStartMins?: number): number {
  if (!punchTimeStr) return -1;
  let mins = parseTimeMinutes(punchTimeStr);
  if (mins < 0) return -1;

  // If punch was entered as 12:xx with NO explicit am/pm (i.e. parsed to 720..779),
  // but the shift starts near midnight / early morning (e.g. shiftStart < 360, between 00:00 and 06:00, or shiftStart >= 1260),
  // then "12:xx" was intended as 12:xx AM (midnight, 00:xx)!
  const hasExplicitMeridiem = /am|pm/i.test(punchTimeStr);
  if (!hasExplicitMeridiem && mins >= 720 && mins < 780 && shiftStartMins !== undefined) {
    if (shiftStartMins < 360 || shiftStartMins >= 1260) {
      mins -= 720;
    }
  }
  return mins;
}

// Utility: Format raw punch time string (e.g. "09:30", "18:45:00", "9:30 am") to clean "hh:mm AM/PM"
function formatTimeWithAmPm(timeStr?: string): string {
  if (!timeStr) return "—";
  let t = String(timeStr).trim();
  if (t.includes("T")) {
    const timePart = t.split("T")[1];
    if (timePart) t = timePart.split(".")[0].replace("Z", "").trim();
  } else if (t.includes(" ") && t.includes("-")) {
    const parts = t.split(" ");
    t = parts.slice(1).join(" ").trim();
  }

  // Already has AM/PM
  const matchWithAmPm = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (matchWithAmPm) {
    const h = parseInt(matchWithAmPm[1], 10);
    const m = matchWithAmPm[2];
    const ampm = matchWithAmPm[4].toUpperCase();
    const formattedH = String(h).padStart(2, "0");
    return `${formattedH}:${m} ${ampm}`;
  }

  // 24-hour format like "09:30", "18:45", "09:30:15"
  const match24 = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (match24) {
    let h = parseInt(match24[1], 10);
    const m = match24[2];
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12;
    if (h === 0) h = 12;
    const formattedH = String(h).padStart(2, "0");
    return `${formattedH}:${m} ${ampm}`;
  }

  return t;
}

// Utility: Compute hours worked & OT from check-in/check-out time strings
function computeWorkedHours(
  checkIn?: string,
  checkOut?: string,
  standardHours: number = 8,
  isOvernightShift: boolean = false
): { hoursWorked: number; otHours: number } {
  return computeSafePunchDurationAndOt(checkIn, checkOut, standardHours, isOvernightShift);
}

export interface EffectiveRecordHours {
  hoursWorked: number;
  otHours: number;
  isActive?: boolean;
}

function normalizeDayRecordForFirstLast(
  dayRecords: AttendanceRecord[],
  company?: { firstInLastOutEnabled?: boolean } | null
): (AttendanceRecord & { _ignoredIntermediatePunches?: number }) | undefined {
  if (!dayRecords || dayRecords.length === 0) return undefined;
  const baseRec = dayRecords[0];
  if (!company?.firstInLastOutEnabled) return baseRec;
  const resolved = resolveEffectiveRecordPunches(baseRec, company, dayRecords);
  if (!resolved.inTime && !resolved.outTime) return baseRec;
  return {
    ...baseRec,
    checkIn: resolved.inTime ?? baseRec.checkIn,
    clockIn: resolved.inTime ?? baseRec.clockIn,
    checkOut: resolved.outTime ?? baseRec.checkOut,
    clockOut: resolved.outTime ?? baseRec.clockOut,
    punches: resolved.punches,
    _ignoredIntermediatePunches: resolved.ignoredIntermediateCount,
  };
}

// Helper: get effective hours and OT for a record (calculates dynamically from real punch timestamps)
function getRecordHours(
  rec?: {
    date?: string;
    hoursWorked?: number;
    otHours?: number;
    otStatus?: "pending" | "approved" | "rejected";
    otApprovedHours?: number;
    checkIn?: string;
    checkOut?: string;
    clockIn?: string;
    clockOut?: string;
    isMissedCheckout?: boolean;
    isAutoClosed?: boolean;
    autoCloseReason?: string;
    status?: string;
    regularized?: boolean;
  },
  standardHours: number = 8,
  isOvernightShift: boolean = false
): EffectiveRecordHours {
  if (!rec) return { hoursWorked: 0, otHours: 0 };

  const statusLower = (rec.status || "").toLowerCase().trim();
  if (statusLower === "absent" || statusLower === "leave" || statusLower === "informed_leave" || statusLower === "il") {
    return { hoursWorked: 0, otHours: 0 };
  }

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const isSynthetic22 = isSyntheticAutoCloseOut(rec);
  const inTime = rec.checkIn || rec.clockIn || (rec as any).inTime;
  const rawOut = rec.checkOut || rec.clockOut || (rec as any).outTime;
  const outTime = isSynthetic22 ? undefined : rawOut;
  const isPastMissedOut = Boolean(inTime && !outTime && rec.date && rec.date < todayStr && !rec.regularized);

  if (isSynthetic22 || rec.isMissedCheckout || isPastMissedOut) {
    return { hoursWorked: 0, otHours: 0 };
  }

  // 1. If both inTime and outTime are present, calculate real hours from actual punches
  if (inTime && outTime) {
    const computed = computeWorkedHours(inTime, outTime, standardHours, isOvernightShift);
    let effectiveOt = computed.otHours;
    if (rec.otStatus === "rejected") {
      effectiveOt = 0;
    } else if (rec.otStatus === "approved" && rec.otApprovedHours !== undefined) {
      effectiveOt = Number(rec.otApprovedHours) || 0;
    } else if (rec.regularized && rec.otHours !== undefined) {
      effectiveOt = Number(rec.otHours) || 0;
    }
    return { hoursWorked: computed.hoursWorked, otHours: effectiveOt };
  }

  // 2. Active on-duty session today (clocked in without checkout yet — works for present, late, AND halfday!)
  if (inTime && !outTime && rec.date === todayStr) {
    const nowTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const liveComputed = computeWorkedHours(inTime, nowTime, standardHours, isOvernightShift);
    return { hoursWorked: liveComputed.hoursWorked, otHours: liveComputed.otHours, isActive: true };
  }

  // 3. Explicit manual Half-Day status WITHOUT punch timestamps
  if (!inTime && !outTime && (statusLower === "halfday" || statusLower === "half-day")) {
    return { hoursWorked: Math.round((standardHours / 2) * 10) / 10, otHours: 0 };
  }

  // 4. Explicit stored/regularized hoursWorked when punches are absent
  if (rec.hoursWorked != null && rec.hoursWorked > 0 && !inTime && !outTime) {
    const fallbackOt =
      rec.otStatus === "rejected"
        ? 0
        : rec.otStatus === "approved" && rec.otApprovedHours !== undefined
        ? Number(rec.otApprovedHours) || 0
        : rec.otHours || 0;
    return { hoursWorked: rec.hoursWorked, otHours: fallbackOt };
  }

  return { hoursWorked: 0, otHours: 0 };
}

// Helper to parse/normalize date strings to YYYY-MM-DD
function normalizeDateToYMD(dateInput?: string): string {
  if (!dateInput) return "";
  const trimmed = String(dateInput).trim().replace(/\s*\(.*?\)/g, "");
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return trimmed;
}

function isLeaveActiveOnDate(leave: any, targetDateStr: string): boolean {
  if (!leave || !targetDateStr) return false;
  const startStr = normalizeDateToYMD(leave.from || leave.startDate || leave.date);
  const endStr = normalizeDateToYMD(leave.to || leave.endDate || leave.from || leave.startDate || leave.date);
  if (!startStr) return false;
  if (endStr) {
    return targetDateStr >= startStr && targetDateStr <= endStr;
  }
  return targetDateStr === startStr;
}

// Helper: Map granular punctuality into clean basic details (Present, Absent, Halfday)
function getBasicPunctuality(punctuality: { status: string; label: string; color: string }) {
  if (punctuality.status === "informed_leave") {
    return {
      label: "Informed Leave",
      color: "bg-[#FB8B24]/10 text-[#d46d11] border-[#FB8B24]/30",
    };
  }
  if (punctuality.status === "present" || punctuality.status === "late") {
    return {
      label: "Present",
      color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    };
  }
  if (punctuality.status === "half-day") {
    return {
      label: punctuality.label.includes("Missed Out") ? "Half-Day · Missed Out" : punctuality.label.includes("Short Hours") ? "Half-Day · Short Hours" : "Halfday",
      color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
    };
  }
  if (punctuality.status === "absent") {
    return {
      label: punctuality.label.includes("Late + Missed Out") ? "Absent · Late + Missed Out" : punctuality.label.includes("Short Hours") ? "Absent · Short Hours" : "Absent",
      color: "bg-rose-500/10 text-rose-600 border-rose-500/20",
    };
  }
  if (punctuality.status === "leave") {
    return {
      label: "Paid Leave",
      color: "bg-[#55286F]/10 text-[#55286F] border-[#55286F]/25",
    };
  }
  if (punctuality.status === "holiday") {
    return {
      label: "Holiday",
      color: "bg-purple-500/10 text-purple-600 border-purple-500/20",
    };
  }
  if (punctuality.status === "weekly-off") {
    return {
      label: "Weekly Off",
      color: "bg-slate-500/10 text-slate-600 border-slate-500/20",
    };
  }
  if (punctuality.status === "pending" && punctuality.label.includes("Work (Pending Approval)")) {
    return {
      label: "Punched · Pending Approval",
      color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
    };
  }
  return {
    label: "Not Punched",
    color: "bg-muted text-muted-foreground border-border",
  };
}

// Helper to match attendance record with employee across id, empCode, and name
function matchEmpAttendance(a: any, emp: Employee, dateStr: string): boolean {
  if (a.date !== dateStr) return false;
  if (a.employeeId === emp.id) return true;
  if (emp.empCode && (a.empCode === emp.empCode || a.employeeId === emp.empCode)) return true;
  if ((emp as any).employeeId && (a.employeeId === (emp as any).employeeId || a.empCode === (emp as any).employeeId)) return true;
  if (a.employeeName && emp.name && a.employeeName.trim().toLowerCase() === emp.name.trim().toLowerCase()) return true;
  return false;
}

export const Route = createFileRoute("/admin/attendance")({
  head: () => ({ meta: [{ title: "Attendance & Dossier · CreatonsHR" }] }),
  component: AttendancePage,
});

function AttendancePage() {
  const {
    employees: rawEmployees,
    attendance: rawAttendance,
    upsertAttendance,
    addLeave,
    deleteLeave,
    company,
    setCompany,
    saveAllCompanySettings,
    leaves: rawLeaves,
    holidays,
    roster,
    devices = [],
    addDevice,
    updateDevice,
    deleteDevice,
    loadCompanyState,
  } = useStore();
  const { user, activeTenantId } = useAuth();
  const {
    isSuperAdminOrOwner,
    previewRole,
    canAccessModule,
    canAccessSubModule,
    canWriteModule,
    canViewAttendance,
    canViewLeaves,
    canViewShiftRoster,
    canViewPayroll,
    canViewEmployeeRecord,
  } = useActiveRolePermissions();

  const canWriteAttendance = canWriteModule("attendance");
  const canShowDailyTab = canAccessSubModule("attendance.daily");
  const canShowMatrixTab = canAccessSubModule("attendance.matrix");
  const canShowLeaveTab = canAccessSubModule("attendance.leaveManagement");
  const canShowRosterTab = canAccessSubModule("attendance.shiftRoster");
  const canShowKioskTab =
    Boolean(user?.isKiosk || user?.roleId === "role-kiosk") ||
    canAccessSubModule("attendance.kiosk");
  const canShowOtApprovalsTab = canAccessSubModule("attendance.otApprovals");
  const canShowHardwareTab = canAccessSubModule("attendance.devices");

  const [attendanceSubTab, setAttendanceSubTab] = useState<"daily" | "matrix" | "devices">("daily");
  useEffect(() => {
    const allowedSubTabs: Array<"daily" | "matrix" | "devices"> = [];
    if (canShowDailyTab) allowedSubTabs.push("daily");
    if (canShowMatrixTab) allowedSubTabs.push("matrix");
    if (canShowHardwareTab) allowedSubTabs.push("devices");
    if (allowedSubTabs.length > 0 && !allowedSubTabs.includes(attendanceSubTab)) {
      setAttendanceSubTab(allowedSubTabs[0]);
    }
  }, [attendanceSubTab, canShowDailyTab, canShowMatrixTab, canShowHardwareTab]);

  const employees = useMemo(
    () => (rawEmployees || []).filter((e) => isActiveEmployee(e) && canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );
  const attendance = useMemo(
    () => (rawAttendance || []).filter((a) => canViewEmployeeRecord(a)),
    [rawAttendance, canViewEmployeeRecord]
  );
  const leaves = useMemo(
    () => (rawLeaves || []).filter((l) => canViewEmployeeRecord(l)),
    [rawLeaves, canViewEmployeeRecord]
  );

  const [activeNavTab, setActiveNavTab] = useState<
    "attendance" | "leave-calendar" | "shift-roster" | "kiosk" | "ot-approvals"
  >(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "leave-calendar" || t === "leaves") return "leave-calendar";
      if (t === "shift-roster" || t === "roster" || t === "shifts") return "shift-roster";
      if (t === "kiosk" || t === "common-attendance") return "kiosk";
      if (t === "ot-approvals" || t === "ot" || t === "overtime") return "ot-approvals";
    }
    return "attendance";
  });

  useEffect(() => {
    const handlePopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "leave-calendar" || t === "leaves") {
        setActiveNavTab("leave-calendar");
      } else if (t === "shift-roster" || t === "roster" || t === "shifts") {
        setActiveNavTab("shift-roster");
      } else if (t === "kiosk" || t === "common-attendance") {
        setActiveNavTab("kiosk");
      } else if (t === "ot-approvals" || t === "ot" || t === "overtime") {
        setActiveNavTab("ot-approvals");
      } else {
        setActiveNavTab("attendance");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleNavTabChange = (
    tab: "attendance" | "leave-calendar" | "shift-roster" | "kiosk" | "ot-approvals"
  ) => {
    setActiveNavTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "attendance") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tab);
      }
      window.history.pushState({}, "", url.toString());
    }
  };

  const pendingOtRestCount = useMemo(() => {
    return (attendance || []).filter((a) => {
      if (!a || !a.date || (!a.checkIn && !a.clockIn && !a.isRestDayWork)) return false;
      const isSun = new Date(a.date + "T12:00:00Z").getUTCDay() === 0;
      return (
        (isSun || a.isRestDayWork) &&
        a.restDayWorkStatus !== "approved" &&
        a.restDayWorkStatus !== "rejected"
      );
    }).length;
  }, [attendance]);

  useEffect(() => {
    if (activeNavTab === "leave-calendar" && !canShowLeaveTab) {
      setActiveNavTab("attendance");
    } else if (activeNavTab === "shift-roster" && !canShowRosterTab) {
      setActiveNavTab("attendance");
    } else if (activeNavTab === "kiosk" && !canShowKioskTab) {
      setActiveNavTab("attendance");
    } else if (activeNavTab === "ot-approvals" && !canShowOtApprovalsTab) {
      setActiveNavTab("attendance");
    }
  }, [activeNavTab, canShowLeaveTab, canShowRosterTab, canShowKioskTab, canShowOtApprovalsTab]);

  // Primary Selected Date for Daily View
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );

  // Punctuality details mode (Basic: Present, Absent, Halfday vs Advanced: On Time, Grace, Late, etc.)
  const [showAdvancedPunctuality, setShowAdvancedPunctuality] = useState<boolean>(() => {
    try {
      return localStorage.getItem("swift_attendance_advanced_punctuality") === "true";
    } catch {
      return false;
    }
  });

  // Multi-employee batch selection state
  const [showBatchSelection, setShowBatchSelection] = useState(false);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);

  // Clear batch selection when switching date
  useEffect(() => {
    setSelectedEmployeeIds([]);
  }, [selectedDate]);

  useEffect(() => {
    if (!canWriteAttendance) {
      setShowBatchSelection(false);
      setSelectedEmployeeIds([]);
    }
  }, [canWriteAttendance]);

  const toggleAdvancedPunctuality = (enabled?: boolean) => {
    setShowAdvancedPunctuality((prev) => {
      const next = enabled !== undefined ? enabled : !prev;
      try {
        localStorage.setItem("swift_attendance_advanced_punctuality", String(next));
      } catch { }
      return next;
    });
  };

  // Biometric Hardware Devices State & Dialogs
  const [hardwareSubTab, setHardwareSubTab] = useState<"terminals" | "employees" | "punch-feed">("terminals");
  const [isBridgeModalOpen, setIsBridgeModalOpen] = useState(false);
  const [isDeviceModalOpen, setIsDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [deviceForm, setDeviceForm] = useState<{
    serialNumber: string;
    name: string;
    branchId: string;
    model: string;
    status: "ONLINE" | "OFFLINE";
  }>({
    serialNumber: "",
    name: "",
    branchId: company.branches?.[0]?.id || "br-hq",
    model: "BioMax / eSSL ADMS SpeedFace",
    status: "ONLINE",
  });

  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isAgentGuideOpen, setIsAgentGuideOpen] = useState(false);
  const [isUsbUploadModalOpen, setIsUsbUploadModalOpen] = useState(false);

  const handleOpenAddDevice = (device?: Device) => {
    if (device) {
      setEditingDevice(device);
      setDeviceForm({
        serialNumber: device.serialNumber,
        name: device.name,
        branchId: device.branchId || company.branches?.[0]?.id || "br-hq",
        model: device.model || "BioMax / eSSL ADMS",
        status: device.status === "OFFLINE" ? "OFFLINE" : "ONLINE",
      });
    } else {
      setEditingDevice(null);
      setDeviceForm({
        serialNumber: "",
        name: "",
        branchId: company.branches?.[0]?.id || "br-hq",
        model: "BioMax / eSSL ADMS SpeedFace",
        status: "ONLINE",
      });
    }
    setIsDeviceModalOpen(true);
  };

  const handleSaveDevice = () => {
    if (!deviceForm.serialNumber.trim()) {
      toast.error("Please enter the biometric machine Serial Number (SN)");
      return;
    }
    const branchObj = company.branches?.find((b) => b.id === deviceForm.branchId);
    if (editingDevice) {
      updateDevice(editingDevice.id, {
        serialNumber: deviceForm.serialNumber.trim(),
        name: deviceForm.name.trim() || `Terminal (${deviceForm.serialNumber.trim()})`,
        branchId: deviceForm.branchId,
        branchName: branchObj?.name || "Head Office",
        model: deviceForm.model,
        status: deviceForm.status,
      });
      toast.success(`Updated terminal ${deviceForm.serialNumber}`);
    } else {
      addDevice({
        serialNumber: deviceForm.serialNumber.trim(),
        name: deviceForm.name.trim() || `Terminal (${deviceForm.serialNumber.trim()})`,
        branchId: deviceForm.branchId,
        branchName: branchObj?.name || "Head Office",
        model: deviceForm.model,
        status: deviceForm.status,
        lastHeartbeat: new Date().toISOString(),
        ipAddress: "127.0.0.1",
      });
      toast.success(`Registered new terminal ${deviceForm.serialNumber} successfully!`);
    }
    setIsDeviceModalOpen(false);
  };

  const handleDeleteDeviceClick = (dev: Device) => {
    deleteDevice(dev.id);
    toast.success(`Unregistered terminal ${dev.name || dev.serialNumber}`);
  };

  // Live Polling & Sync State (Auto-syncs every 10s by default)
  const [isSyncing, setIsSyncing] = useState(false);
  const [pollingInterval] = useState<number>(10); // seconds
  const [lastSyncedTime, setLastSyncedTime] = useState<string>(
    new Date().toLocaleTimeString()
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDept, setSelectedDept] = useState("all");
  const [selectedBranch, setSelectedBranch] = useState("all");
  const [selectedShift, setSelectedShift] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedVerification, setSelectedVerification] = useState("all");
  const [selectedEmploymentType, setSelectedEmploymentType] = useState("all");

  // Selected Employee for Dedicated Attendance Dossier (Clicking any employee opens this!)
  const [dossierEmployee, setDossierEmployee] = useState<Employee | null>(null);

  // Biometric & GPS Inspection Modal State
  const [inspectRecord, setInspectRecord] = useState<{
    emp: Employee;
    rec?: AttendanceRecord;
    date: string;
  } | null>(null);
  const [inspectPhotoTab, setInspectPhotoTab] = useState<"checkIn" | "checkOut">("checkIn");

  // Day Punch History & Working Hours Modal State
  const [historyRecord, setHistoryRecord] = useState<{
    emp: Employee;
    rec?: AttendanceRecord;
    date: string;
  } | null>(null);

  // Manual Punch Regularization Dialog State
  const [regularizeDialog, setRegularizeDialog] = useState<{
    open: boolean;
    employeeId: string;
    date: string;
    checkIn: string;
    checkOut: string;
    status: "present" | "half-day" | "absent" | "leave" | "late" | "informed_leave";
    otHours: number;
    reason: string;
    note: string;
  }>({
    open: false,
    employeeId: "",
    date: new Date().toISOString().slice(0, 10),
    checkIn: "09:00",
    checkOut: "18:00",
    status: "present",
    otHours: 0,
    reason: "On-Duty Client Visit",
    note: "",
  });

  // Monthly Matrix View Controls
  const [matrixMonth, setMatrixMonth] = useState<string>(
    new Date().toISOString().slice(0, 7) // YYYY-MM
  );

  // Real-time synchronization trigger
  const handleLiveSync = useCallback(async (quiet = false) => {
    const tid = activeTenantId || "company-demo";
    try {
      setIsSyncing(true);
      await loadCompanyState(tid);
      setLastSyncedTime(new Date().toLocaleTimeString());
      if (!quiet) toast.success("Attendance synchronized with Cloud & Biometric Terminals");
    } catch (_err) {
      if (!quiet) toast.error("Failed to sync live attendance records");
    } finally {
      setIsSyncing(false);
    }
  }, [activeTenantId, loadCompanyState]);

  // Polling effect
  useEffect(() => {
    if (!pollingInterval || pollingInterval <= 0) return;
    const interval = setInterval(() => {
      handleLiveSync(true);
    }, pollingInterval * 1000);
    return () => clearInterval(interval);
  }, [pollingInterval, handleLiveSync]);

  // Initial load
  useEffect(() => {
    handleLiveSync(true);
  }, [handleLiveSync]);

  // Only active and notice-period employees are tracked in the Attendance Area (Past employees: suspended, relieved, terminated are excluded)
  const activeEmployees = useMemo(() => {
    return employees.filter(isActiveEmployee);
  }, [employees]);

  // Departments & Branches list
  const departments = useMemo(() => {
    const set = new Set<string>();
    activeEmployees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set);
  }, [activeEmployees]);

  const branches = useMemo(() => {
    return company.branches || [];
  }, [company.branches]);

  const shifts = useMemo(() => {
    return company.shifts || [];
  }, [company.shifts]);

  const customEmploymentTypes = useMemo(() => {
    const defaultTypes = ["regular", "contract", "part-time"];
    const customSet = new Set<string>();

    (company.employmentTypes || []).forEach((t) => {
      const trimmed = t.trim();
      if (trimmed && !defaultTypes.includes(trimmed.toLowerCase())) {
        customSet.add(formatEmploymentType(trimmed));
      }
    });

    employees.forEach((e) => {
      const trimmed = e.employmentType?.trim();
      if (trimmed && !defaultTypes.includes(trimmed.toLowerCase())) {
        customSet.add(formatEmploymentType(trimmed));
      }
    });

    return Array.from(customSet).sort((a, b) => a.localeCompare(b));
  }, [company.employmentTypes, employees]);

  // Helper to resolve an employee's scheduled shift on any given date (Roster > Default Shift)
  const getScheduledShiftForDate = useCallback(
    (emp: Employee, dateStr: string): { shift: Partial<ShiftType>; isWeeklyOff: boolean; isHoliday: boolean; holidayName?: string } => {
      // 1. Check if date is a company holiday
      const holiday = (holidays || []).find((h) => h.date === dateStr);
      if (holiday) {
        return {
          shift: { name: holiday.name, start: "00:00", end: "00:00" },
          isWeeklyOff: false,
          isHoliday: true,
          holidayName: holiday.name,
        };
      }

      // 2. Check roster assignments (match latest/most recently updated assignment)
      const matchedRosterItems = (roster || []).filter(
        (r) => (r.employeeId === emp.id || (emp.empCode && r.empCode === emp.empCode)) && r.date === dateStr
      );

      const rosterItem = matchedRosterItems.length > 0
        ? matchedRosterItems.reduce((latest, current) => {
          const latestTime = latest.updatedAt ? new Date(latest.updatedAt).getTime() : 0;
          const currentTime = current.updatedAt ? new Date(current.updatedAt).getTime() : 0;
          return currentTime >= latestTime ? current : latest;
        })
        : undefined;

      if (rosterItem) {
        if (rosterItem.shiftId === "off") {
          const baseShift = shifts.find((s) => s.id === emp.shiftId) || shifts[0];
          const dayOfWeek = new Date(dateStr + "T12:00:00Z").getUTCDay();
          // If auto-marked as Weekly Off on Saturday, but the shift specifies Saturday as working day, treat as working day
          if (dayOfWeek === 6 && isShiftWorkingDay(baseShift, 6) && (!rosterItem.shiftName || rosterItem.shiftName === "Weekly Off")) {
            return { shift: baseShift, isWeeklyOff: false, isHoliday: false };
          }
          return { shift: { name: "Weekly Off", start: "-", end: "-" }, isWeeklyOff: true, isHoliday: false };
        }
        const matched = shifts.find((s) => s.id === rosterItem.shiftId);
        return {
          shift: matched || {
            name: rosterItem.shiftName || "Scheduled Shift",
            start: rosterItem.shiftStart || "09:00",
            end: rosterItem.shiftEnd || "18:00",
            graceTime: rosterItem.graceTime,
            allowHalfDayLogin: rosterItem.allowHalfDayLogin,
            halfDayLoginTime: rosterItem.halfDayLoginTime,
          },
          isWeeklyOff: false,
          isHoliday: false,
        };
      }

      // 3. Fallback to employee's assigned default shift
      const defaultShift = shifts.find((s) => s.id === emp.shiftId) || shifts[0] || {
        id: "gen",
        name: "General Shift",
        start: "09:00",
        end: "18:00",
        graceTime: "15",
      };

      // Check weekly off from shift's 7-day working schedule
      const dayOfWeek = new Date(dateStr + "T12:00:00Z").getUTCDay(); // 0=Sun..6=Sat
      if (!isShiftWorkingDay(defaultShift, dayOfWeek)) {
        return { shift: defaultShift, isWeeklyOff: true, isHoliday: false };
      }

      return { shift: defaultShift, isWeeklyOff: false, isHoliday: false };
    },
    [holidays, roster, shifts]
  );

  // Helper to evaluate punctuality status of a punch
  const evaluatePunctuality = useCallback(
    (
      rec: AttendanceRecord | undefined,
      scheduled: { shift: Partial<ShiftType>; isWeeklyOff: boolean; isHoliday: boolean; holidayName?: string },
      emp: Employee,
      dateStr: string
    ) => {
      // If manual/regularized attendance record explicitly specifies informed_leave / LOP
      if (
        rec?.status === "informed_leave" ||
        rec?.status === "il" ||
        (rec?.leaveType === "LOP" && rec?.isExcused) ||
        (rec?.status === "leave" && (rec?.leaveType === "LOP" || rec?.isExcused))
      ) {
        return {
          status: "informed_leave",
          label: "Informed Leave (LOP)",
          color: "bg-[#FB8B24]/10 text-[#d46d11] border-[#FB8B24]/30",
        };
      }

      // If approved leave exists
      const matchingLeave = (leaves || []).find(
        (l) =>
          (l.employeeId === emp.id || (emp.empCode && (l as any).empCode === emp.empCode) || l.employeeName === emp.name) &&
          (l.status || "").toLowerCase() === "approved" &&
          !l.type?.toLowerCase().includes("permission") &&
          !l.type?.toLowerCase().includes("short") &&
          isLeaveActiveOnDate(l, dateStr)
      );
      if (matchingLeave) {
        const isLop =
          matchingLeave.type?.toLowerCase().includes("lop") ||
          matchingLeave.type?.toLowerCase().includes("loss") ||
          matchingLeave.type?.toLowerCase().includes("unpaid");
        if (isLop) {
          return {
            status: "informed_leave",
            label: "Informed Leave (LOP)",
            color: "bg-[#FB8B24]/10 text-[#d46d11] border-[#FB8B24]/30",
          };
        }
        return {
          status: "leave",
          label: matchingLeave.type || "Paid Leave",
          color: "bg-[#55286F]/10 text-[#55286F] border-[#55286F]/25",
        };
      }

      const hasRestPunch = Boolean(rec?.checkIn || rec?.clockIn || (rec as any)?.inTime);

      // Consecutive Holiday Leave Rule (Sandwich Policy): if employee took leave between two holidays,
      // both flanking holidays are counted as Leave / LOP instead of Holiday (unless physically worked).
      if (!hasRestPunch && company?.sandwichHolidayLeaveEnabled) {
        const bridgedEval = evaluateBridgedHolidayLeaves({
          company,
          emp,
          leaves,
          holidays,
          roster,
          includePending: false,
        });
        const bridgedInfo = bridgedEval.bridgedDates.get(dateStr);
        if (bridgedInfo) {
          if (bridgedInfo.isLop) {
            return {
              status: "informed_leave",
              label: "LOP (Bridged Holiday)",
              color: "bg-[#FB8B24]/10 text-[#d46d11] border-[#FB8B24]/30",
            };
          }
          return {
            status: "leave",
            label: `${bridgedInfo.leaveType || "Leave"} (Bridged Holiday)`,
            color: "bg-[#55286F]/10 text-[#55286F] border-[#55286F]/25",
          };
        }
      }

      if (scheduled.isHoliday && !hasRestPunch) {
        return { status: "holiday", label: `Holiday: ${scheduled.holidayName || ""}`, color: "bg-purple-500/10 text-purple-500 border-purple-500/20" };
      }

      if (scheduled.isWeeklyOff && !hasRestPunch) {
        return { status: "weekly-off", label: "Weekly Off", color: "bg-slate-500/10 text-slate-500 border-slate-500/20" };
      }

      // If employee was scheduled on Weekly Off, Sunday, or Holiday but actually worked/punched in
      const isSun = new Date(dateStr + "T12:00:00Z").getUTCDay() === 0;
      const isRest = scheduled.isWeeklyOff || isSun || scheduled.isHoliday || rec?.isRestDayWork;

      if (isRest && hasRestPunch) {
        const typeLabel = scheduled.isHoliday ? "Holiday Work" : "Rest Day Work";
        const restStatus = rec?.restDayWorkStatus || "pending";
        if (restStatus === "approved") {
          const hrs = rec?.restDayApprovedHours ?? rec?.hoursWorked ?? 0;
          return {
            status: "present",
            label: `${typeLabel} (Approved · ${hrs}h)`,
            color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
          };
        }
        if (restStatus === "rejected") {
          return {
            status: scheduled.isHoliday ? "holiday" : "weekly-off",
            label: `${typeLabel} (Declined)`,
            color: "bg-slate-500/10 text-slate-500 border-slate-500/20",
          };
        }
        return {
          status: "pending",
          label: `${typeLabel} (Pending Approval)`,
          color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
        };
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      const isPast = dateStr < todayStr;

      if (!rec) {
        return isPast
          ? { status: "absent", label: "Absent / No Punch", color: "bg-destructive/10 text-destructive border-destructive/20" }
          : { status: "pending", label: "Not Punched Yet", color: "bg-muted text-muted-foreground border-border" };
      }

      // If record is regularized / approved by admin, always honor the admin's approved status
      if (rec.regularized) {
        const approvedStatus = (rec.status || "present").toLowerCase();
        if (approvedStatus === "informed_leave" || approvedStatus === "il" || (rec.leaveType === "LOP" && rec.isExcused)) {
          return { status: "informed_leave", label: "Informed Leave (Approved)", color: "bg-[#FB8B24]/10 text-[#d46d11] border-[#FB8B24]/30" };
        }
        if (approvedStatus === "present") {
          return { status: "present", label: "Present (Approved)", color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" };
        }
        if (approvedStatus === "half-day" || approvedStatus === "halfday") {
          return { status: "half-day", label: "Half-Day (Approved)", color: "bg-amber-500/10 text-amber-600 border-amber-500/20" };
        }
        if (approvedStatus === "late") {
          return { status: "late", label: "Late (Approved)", color: "bg-orange-500/10 text-orange-600 border-orange-500/20" };
        }
        if (approvedStatus === "leave") {
          return { status: "leave", label: "Paid Leave (Approved)", color: "bg-[#55286F]/10 text-[#55286F] border-[#55286F]/25" };
        }
        if (approvedStatus === "absent") {
          return { status: "absent", label: "Absent (Approved)", color: "bg-destructive/10 text-destructive border-destructive/20" };
        }
      }

      // If record has no punch timestamps but has an explicitly set status (e.g. Quick Mark or manual override)
      if (!rec.checkIn && !rec.clockIn) {
        if (rec.status === "informed_leave" || rec.status === "il" || (rec.leaveType === "LOP" && rec.isExcused)) {
          return { status: "informed_leave", label: "Informed Leave (LOP)", color: "bg-[#FB8B24]/10 text-[#d46d11] border-[#FB8B24]/30" };
        }
        if (rec.status === "present") {
          return { status: "present", label: "Present", color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" };
        }
        if (rec.status === "half-day" || rec.status === "halfday") {
          return { status: "half-day", label: "Half-Day", color: "bg-amber-500/10 text-amber-600 border-amber-500/20" };
        }
        if (rec.status === "late") {
          return { status: "late", label: "Late", color: "bg-orange-500/10 text-orange-600 border-orange-500/20" };
        }
        if (rec.status === "leave") {
          return { status: "leave", label: "Paid Leave", color: "bg-[#55286F]/10 text-[#55286F] border-[#55286F]/25" };
        }
        if (rec.status === "absent") {
          return { status: "absent", label: "Absent", color: "bg-destructive/10 text-destructive border-destructive/20" };
        }
        return isPast
          ? { status: "absent", label: "Absent / No Punch", color: "bg-destructive/10 text-destructive border-destructive/20" }
          : { status: "pending", label: "Not Punched Yet", color: "bg-muted text-muted-foreground border-border" };
      }

      const punchTime = rec.checkIn || rec.clockIn || "";
      const rawShiftStart = scheduled.shift.start && scheduled.shift.start !== "-" ? scheduled.shift.start : "09:00";
      const shiftStart = rawShiftStart.includes(":") ? rawShiftStart : "09:00";
      const graceMinutes = parseInt(emp.graceTime || scheduled.shift.graceTime || "15", 10) || 0;
      const halfDayCutoff = emp.halfDayLoginTime || scheduled.shift.halfDayLoginTime || "12:00";

      const parsedShiftStart = parseTimeMinutes(shiftStart);
      const startMinutesTotal = parsedShiftStart >= 0 ? parsedShiftStart : 540;

      const rawShiftEnd = scheduled.shift.end && scheduled.shift.end !== "-" ? scheduled.shift.end : "18:00";
      const shiftEnd = rawShiftEnd.includes(":") ? rawShiftEnd : "18:00";
      const parsedShiftEnd = parseTimeMinutes(shiftEnd);
      const shiftEndMinutesTotal = parsedShiftEnd >= 0 ? parsedShiftEnd : 1080;

      // Parse punch hours & minutes using robust parseTimeMinutes with 12h/24h and AM/PM support
      let parsedPunch = resolvePunchMinutes(punchTime, startMinutesTotal);
      if (parsedPunch < 0 && punchTime.includes(":")) {
        const parts = punchTime.split(":");
        parsedPunch = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
      }
      const punchMinutesTotal = parsedPunch >= 0 ? parsedPunch : 0;

      // Support overnight / cross-midnight shifts (e.g. 23:00 to 01:00, or 22:00 to 06:00)
      const isOvernight = shiftEndMinutesTotal <= startMinutesTotal;
      const effectiveShiftStart = startMinutesTotal;
      const effectiveShiftEnd = isOvernight ? shiftEndMinutesTotal + 1440 : shiftEndMinutesTotal;
      const effectiveGraceLimit = effectiveShiftStart + graceMinutes;

      // Normalize punch time for overnight shifts and early check-ins on post-midnight shifts
      let effectivePunch = punchMinutesTotal;
      if (isOvernight && punchMinutesTotal < startMinutesTotal) {
        effectivePunch = punchMinutesTotal + 1440;
      } else if (!isOvernight && startMinutesTotal < 360 && punchMinutesTotal >= 1200) {
        // Early check-in before midnight for a shift starting shortly after midnight (e.g. 11:55 PM for a 00:28 shift)
        effectivePunch = punchMinutesTotal - 1440;
      }

      // Normalize half-day cutoff
      let effectiveHalfDayLimit: number;
      const parsedHalfDay = parseTimeMinutes(halfDayCutoff);
      const rawHalfDayTotal = parsedHalfDay >= 0 ? parsedHalfDay : 720;
      if (isOvernight) {
        if (rawHalfDayTotal > startMinutesTotal && rawHalfDayTotal < effectiveShiftEnd) {
          effectiveHalfDayLimit = rawHalfDayTotal;
        } else if (rawHalfDayTotal + 1440 > startMinutesTotal && rawHalfDayTotal + 1440 < effectiveShiftEnd) {
          effectiveHalfDayLimit = rawHalfDayTotal + 1440;
        } else {
          // Default to midpoint of overnight shift
          effectiveHalfDayLimit = Math.round((effectiveShiftStart + effectiveShiftEnd) / 2);
        }
      } else {
        if (rawHalfDayTotal > effectiveShiftStart && rawHalfDayTotal < effectiveShiftEnd) {
          effectiveHalfDayLimit = rawHalfDayTotal;
        } else {
          // If default 12:00 falls outside the shift range (e.g. 00:28 - 03:00 shift), use shift midpoint
          effectiveHalfDayLimit = Math.round((effectiveShiftStart + effectiveShiftEnd) / 2);
        }
      }

      const isLateCheckIn = effectivePunch > effectiveGraceLimit;
      const isMissedOut = Boolean(
        rec.isMissedCheckout ||
        (rec.clockOut === "22:00" && (rec.isAutoClosed || (rec as any).autoCloseReason)) ||
        ((!rec.checkOut && !rec.clockOut) && isPast)
      );

      // 1. Post-Shift Punch: Checked in at or after scheduled shift end time (e.g., 9:26 PM for a 09:00 - 18:00 shift)
      if (effectivePunch >= effectiveShiftEnd) {
        return {
          status: "absent",
          label: "Invalid (Post-Shift Punch)",
          color: "bg-destructive/10 text-destructive border-destructive/20",
        };
      }

      const isFalseInvalidPunch = String(rec.punctuality || "").toLowerCase() === "invalid_punch" && effectivePunch < effectiveShiftEnd;

      // If record is marked absent (not a false stale-APK invalid_punch) or (checked in late + missed checkout)
      if ((rec.status === "absent" && !isFalseInvalidPunch) || (isLateCheckIn && isMissedOut)) {
        return {
          status: "absent",
          label: isMissedOut ? "Absent (Late + Missed Out)" : "Absent",
          color: "bg-destructive/10 text-destructive border-destructive/20",
        };
      }

      // Completed shifts shorter than the configured full-day hours are not full attendance.
      const realCheckOut = rec.checkOut || rec.clockOut;
      if (realCheckOut && !isMissedOut && !rec.regularized) {
        const requiredHours = Number(scheduled.shift.workingHours ?? company.workingHoursPerDay ?? 8) || 8;
        const workedHours = computeWorkedHours(punchTime, realCheckOut, requiredHours, isOvernight).hoursWorked;
        if (workedHours > 0 && workedHours < requiredHours) {
          return workedHours >= requiredHours / 2
            ? { status: "half-day", label: `Half-Day (Short Hours: ${workedHours}/${requiredHours}h)`, color: "bg-amber-500/10 text-amber-600 border-amber-500/20" }
            : { status: "absent", label: `Absent (Short Hours: ${workedHours}/${requiredHours}h)`, color: "bg-destructive/10 text-destructive border-destructive/20" };
        }
      }

      // If record is marked half-day or missed checkout
      if (rec.status === "halfday" || rec.status === "half-day" || isMissedOut || effectivePunch >= effectiveHalfDayLimit) {
        return {
          status: "half-day",
          label: isMissedOut ? "Half-Day (Missed Out)" : "Half-Day Session",
          color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
        };
      }

      if (effectivePunch <= effectiveShiftStart) {
        return { status: "present", label: "On Time", color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" };
      }

      if (effectivePunch <= effectiveGraceLimit) {
        const diff = effectivePunch - effectiveShiftStart;
        return { status: "present", label: `Grace (${diff}m)`, color: "bg-teal-500/10 text-teal-600 border-teal-500/20" };
      }

      const rawLateBy = effectivePunch - effectiveShiftStart;
      const lateBy = !isNaN(rawLateBy) && rawLateBy > 0 ? rawLateBy : 0;

      // Check for approved/pending permission on this date
      const activePerm = (leaves || []).find(
        (l) =>
          (l.employeeId === emp.id || (emp.empCode && (l as any).empCode === emp.empCode) || l.employeeName === emp.name) &&
          (l.type?.toLowerCase().includes("permission") || l.type?.toLowerCase().includes("short")) &&
          dateStr >= (l.from || (l as any).startDate || "") &&
          dateStr <= (l.to || (l as any).endDate || "")
      );

      if (activePerm) {
        const isApproved = (activePerm.status || "").toLowerCase() === "approved";
        const isPending = (activePerm.status || "").toLowerCase() === "pending" || (activePerm.status || "").toLowerCase() === "open";

        if (isApproved) {
          const permConfig = company?.permissionTypes?.[0] || { maxHours: 2, period: "month", maxRequestsPerMonth: 2, paid: true };
          const monthPrefix = dateStr.slice(0, 7);

          const monthPerms = (leaves || []).filter(
            (l) =>
              (l.employeeId === emp.id || (emp.empCode && (l as any).empCode === emp.empCode)) &&
              (l.status || "").toLowerCase() === "approved" &&
              (l.type?.toLowerCase().includes("permission") || l.type?.toLowerCase().includes("short")) &&
              (l.from || (l as any).startDate || "").startsWith(monthPrefix)
          );
          const usedHours = monthPerms.reduce((sum, l) => sum + (parseFloat((l as any).days) || parseFloat((l as any).hours) || 1), 0);
          const maxAllowedHours = permConfig.maxHours || 2;
          const maxAllowedRequests = permConfig.maxRequestsPerMonth || 2;
          const isPaid = permConfig.paid !== false;

          // If within quota and paid -> Permission Applied
          if (isPaid && usedHours <= maxAllowedHours && monthPerms.length <= maxAllowedRequests) {
            return {
              status: "present",
              label: `Permission Applied (${lateBy}m)`,
              color: "bg-teal-500/10 text-teal-600 border-teal-500/20",
            };
          } else {
            // Exceeded quota or unpaid -> LOP for Permission
            return {
              status: "absent",
              label: "LOP for Permission",
              color: "bg-rose-500/10 text-rose-600 border-rose-500/20",
            };
          }
        } else if (isPending) {
          return {
            status: "late",
            label: `Late (${lateBy}m · Perm Pending)`,
            color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
          };
        }
      }

      if (company?.latePunchControlEnabled) {
        const lateSummary = evaluateMonthlyLatePunches(
          emp,
          dateStr.slice(0, 7),
          attendance,
          leaves,
          company,
          roster,
          holidays
        );
        const dayEval = lateSummary.byDate[dateStr];
        if (dayEval) {
          if (dayEval.latePenaltyApplied === "half_day_converted") {
            return {
              status: "half-day",
              label: `Half-Day (Late Limit · ${lateBy}m)`,
              color: "bg-orange-50 text-orange-700 border-orange-200",
            };
          }
          if (dayEval.latePenaltyApplied === "permission_deducted") {
            return {
              status: "present",
              label: `Present (Perm -${dayEval.permissionMinutesDeducted}m)`,
              color: "bg-indigo-500/10 text-indigo-600 border-indigo-500/20",
            };
          }
        }
      }

      return { status: "late", label: `Late (${lateBy}m)`, color: "bg-orange-500/10 text-orange-600 border-orange-500/20" };
    },
    [leaves, company, attendance, roster, holidays]
  );

  // Daily Rows with Real-time Resolution
  const dailyRows = useMemo(() => {
    return activeEmployees.map((emp) => {
      const dayRecords = attendance.filter(
        (a) =>
          (a.employeeId === emp.id || (emp.empCode && a.empCode === emp.empCode) || a.employeeName === emp.name) &&
          a.date === selectedDate
      );
      const rec = normalizeDayRecordForFirstLast(dayRecords, company);
      const scheduled = getScheduledShiftForDate(emp, selectedDate);
      const punctuality = evaluatePunctuality(rec, scheduled, emp, selectedDate);
      const empBranchIds = getEmployeeBranchIds(emp);
      const branch = branches.find((b) => empBranchIds.includes(b.id)) || branches.find((b) => b.id === emp.branchId) || branches[0];

      return {
        emp,
        rec,
        scheduled,
        punctuality,
        branch,
      };
    });
  }, [activeEmployees, attendance, selectedDate, company, getScheduledShiftForDate, evaluatePunctuality, branches]);

  // Filtered Daily Rows
  const filteredDailyRows = useMemo(() => {
    return dailyRows.filter(({ emp, rec, punctuality }) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = (emp.name || "").toLowerCase().includes(q);
        const matchesCode = (emp.empCode || "").toLowerCase().includes(q);
        const matchesDept = (emp.department || "").toLowerCase().includes(q);
        const matchesDesignation = (emp.designation || "").toLowerCase().includes(q);
        if (!matchesName && !matchesCode && !matchesDept && !matchesDesignation) return false;
      }

      // Department
      if (selectedDept !== "all" && emp.department !== selectedDept) return false;

      // Branch
      if (selectedBranch !== "all" && !getEmployeeBranchIds(emp).includes(selectedBranch) && emp.branchId !== selectedBranch) return false;

      // Shift
      if (selectedShift !== "all" && emp.shiftId !== selectedShift) return false;

      // Status
      if (selectedStatus !== "all") {
        if (selectedStatus === "present" && punctuality.status !== "present") return false;
        if (selectedStatus === "late" && punctuality.status !== "late") return false;
        if (selectedStatus === "half-day" && punctuality.status !== "half-day") return false;
        if (selectedStatus === "absent" && punctuality.status !== "absent") return false;
        if (selectedStatus === "leave" && punctuality.status !== "leave") return false;
        if (selectedStatus === "informed_leave" && punctuality.status !== "informed_leave") return false;
      }

      // Verification
      if (selectedVerification !== "all") {
        if (selectedVerification === "face" && !rec?.faceVerified) return false;
        if (selectedVerification === "geofence" && !rec?.geofenceVerified && !rec?.withinGeofence) return false;
        if (selectedVerification === "regularized" && !rec?.regularized) return false;
      }

      // Employment Type
      if (selectedEmploymentType !== "all") {
        const empType = (emp.employmentType || "regular").trim().toLowerCase();
        if (selectedEmploymentType === "non-regular") {
          if (empType === "regular") return false;
        } else if (empType !== selectedEmploymentType.toLowerCase()) {
          return false;
        }
      }

      return true;
    });
  }, [dailyRows, searchQuery, selectedDept, selectedBranch, selectedShift, selectedStatus, selectedVerification, selectedEmploymentType]);

  // Summary Metrics for the Selected Date
  const dailyKPIs = useMemo(() => {
    let presentCount = 0;
    let onTimeCount = 0;
    let graceCount = 0;
    let lateCount = 0;
    let halfDayCount = 0;
    let leaveCount = 0;
    let informedLeaveCount = 0;
    let absentCount = 0;
    let totalWorkingHours = 0;
    let totalOTHours = 0;

    dailyRows.forEach(({ rec, punctuality, scheduled }) => {
      if (punctuality.status === "present") {
        presentCount++;
        if (punctuality.label.includes("Grace")) graceCount++;
        else onTimeCount++;
      } else if (punctuality.status === "late") {
        presentCount++;
        lateCount++;
      } else if (punctuality.status === "half-day") {
        halfDayCount++;
      } else if (punctuality.status === "informed_leave") {
        informedLeaveCount++;
      } else if (punctuality.status === "leave") {
        leaveCount++;
      } else if (punctuality.status === "absent") {
        absentCount++;
      }

      const recH = getRecordHours(rec, scheduled?.shift?.workingHours ?? company.workingHoursPerDay ?? 8);
      totalWorkingHours += recH.hoursWorked;
      totalOTHours += recH.otHours;
    });

    const totalEmployees = activeEmployees.length || 1;
    const attendancePercentage = Math.round(((presentCount + halfDayCount * 0.5) / totalEmployees) * 100);

    return {
      totalEmployees: activeEmployees.length,
      presentCount,
      onTimeCount,
      graceCount,
      lateCount,
      halfDayCount,
      leaveCount,
      informedLeaveCount,
      absentCount,
      totalWorkingHours: Math.round(totalWorkingHours * 10) / 10,
      totalOTHours: Math.round(totalOTHours * 10) / 10,
      attendancePercentage,
    };
  }, [dailyRows, activeEmployees.length]);

  // Open Manual Edit Punch / Regularization Dialog for specific employee & date
  const handleOpenRegularize = useCallback(
    (emp: Employee, dateStr: string = selectedDate, existingRec?: AttendanceRecord) => {
      const rec =
        existingRec ||
        attendance.find(
          (a) => (a.employeeId === emp.id || a.employeeName === emp.name) && a.date === dateStr
        );
      const scheduled = getScheduledShiftForDate(emp, dateStr);
      const defaultIn = scheduled.shift.start || "09:00";
      const defaultOut = scheduled.shift.end || "18:00";

      const inTime = rec?.checkIn || rec?.clockIn || (rec as any)?.inTime || defaultIn;
      const outTime = rec?.checkOut || rec?.clockOut || (rec as any)?.outTime || defaultOut;
      const stdHours = company.workingHoursPerDay || 9;
      const autoCalc = computeWorkedHours(inTime, outTime, stdHours);

      const otVal =
        rec?.otHours !== undefined && rec?.otHours !== null
          ? Number(rec.otHours)
          : autoCalc.otHours;

      let reason = "Manual Administrative Edit";
      let note = "";
      if (rec?.regularizedReason) {
        if (rec.regularizedReason.includes(":")) {
          const parts = rec.regularizedReason.split(":");
          reason = parts[0].trim();
          note = parts.slice(1).join(":").trim();
        } else {
          reason = rec.regularizedReason;
        }
      }

      let initialStatus: "present" | "half-day" | "absent" | "leave" | "late" | "informed_leave" =
        (rec?.status === "informed_leave" || rec?.status === "il" || (rec?.leaveType === "LOP" && rec?.isExcused)
          ? "informed_leave"
          : (rec?.status as any) || "present");

      if (!rec) {
        const matchingLeave = (leaves || []).find(
          (l) =>
            (l.employeeId === emp.id || (emp.empCode && (l as any).empCode === emp.empCode) || l.employeeName === emp.name) &&
            (l.status || "").toLowerCase() === "approved" &&
            !l.type?.toLowerCase().includes("permission") &&
            !l.type?.toLowerCase().includes("short") &&
            isLeaveActiveOnDate(l, dateStr)
        );
        if (matchingLeave) {
          const isLop =
            matchingLeave.type?.toLowerCase().includes("lop") ||
            matchingLeave.type?.toLowerCase().includes("loss") ||
            matchingLeave.type?.toLowerCase().includes("unpaid");
          initialStatus = isLop ? "informed_leave" : "leave";
        }
      }

      setRegularizeDialog({
        open: true,
        employeeId: emp.id,
        date: dateStr,
        checkIn: inTime,
        checkOut: outTime,
        status: initialStatus,
        otHours: otVal,
        reason,
        note,
      });
    },
    [attendance, selectedDate, getScheduledShiftForDate, company.workingHoursPerDay]
  );

  // Quick Action: Mark status
  const handleQuickMark = (
    empId: string,
    status: "present" | "absent" | "leave" | "half-day" | "late" | "edit_manual"
  ) => {
    const emp = employees.find((e) => e.id === empId);
    if (!emp) return;

    if (status === "edit_manual") {
      handleOpenRegularize(emp, selectedDate);
      return;
    }

    const existing = attendance.find((a) => (a.employeeId === empId || a.employeeName === emp.name) && a.date === selectedDate);
    const scheduled = getScheduledShiftForDate(emp, selectedDate);
    const defaultIn = scheduled.shift.start || "09:00";
    const defaultOut = scheduled.shift.end || "18:00";

    // Rest-day work validation: restrict punching on weekly off or holiday if employee is disabled
    const isSunDate = new Date(selectedDate + "T12:00:00Z").getUTCDay() === 0;
    const isRest = Boolean(isSunDate || scheduled.isHoliday || scheduled.isWeeklyOff);
    if (isRest && (status === "present" || status === "late" || status === "half-day")) {
      const isAllowed = Boolean(emp.allowRestDayWorkAttendance || emp.attendanceProfile?.allowRestDayWorkAttendance);
      if (!isAllowed) {
        const restType = scheduled.isHoliday ? `Company Holiday (${scheduled.holidayName || "Holiday"})` : "Weekly Off";
        toast.error(`Attendance Restricted: ${selectedDate} is a ${restType}. Rest-day attendance is disabled for ${emp.name}. Enable it in Rest Day Work settings.`);
        return;
      }
    }

    // Do NOT enter regular shift times when using Quick Mark options
    const checkInTime =
      status === "absent" || status === "leave"
        ? undefined
        : existing?.checkIn && existing.checkIn !== defaultIn
          ? existing.checkIn
          : existing?.clockIn && existing.clockIn !== defaultIn
            ? existing.clockIn
            : undefined;

    const checkOutTime =
      status === "absent" || status === "leave"
        ? undefined
        : existing?.checkOut && existing.checkOut !== defaultOut
          ? existing.checkOut
          : existing?.clockOut && existing.clockOut !== defaultOut
            ? existing.clockOut
            : undefined;

    const stdHours = company.workingHoursPerDay || 9;
    const hours =
      status === "present" || status === "late"
        ? stdHours
        : status === "half-day"
          ? stdHours / 2
          : 0;

    upsertAttendance({
      ...(isRest && (status === "present" || status === "late" || status === "half-day")
        ? { isRestDayWork: true, restDayWorkStatus: existing?.restDayWorkStatus || "pending" }
        : {}),
      id: existing?.id || `att-${empId}-${selectedDate}`,
      employeeId: empId,
      employeeName: emp.name,
      empCode: emp.empCode,
      department: emp.department,
      date: selectedDate,
      status: status === "late" ? "present" : status,
      checkIn: checkInTime,
      checkOut: checkOutTime,
      clockIn: checkInTime,
      clockOut: checkOutTime,
      hoursWorked: hours,
      otHours: status === "absent" || status === "leave" ? 0 : existing?.otHours || 0,
      regularized: true,
      regularizedBy: "Admin",
      regularizedReason: "Quick Status Update via Attendance Hub",
      updatedAt: new Date().toISOString(),
    });

    toast.success(`Updated attendance to "${status.toUpperCase()}" for ${emp.name}`);
  };

  // Bulk Quick Action: Mark status for all selected employees
  const handleBulkQuickMark = (
    status: "present" | "absent" | "leave" | "half-day" | "late"
  ) => {
    if (selectedEmployeeIds.length === 0) {
      toast.error("Please select at least one employee");
      return;
    }

    const stdHours = company.workingHoursPerDay || 9;
    const hours =
      status === "present" || status === "late"
        ? stdHours
        : status === "half-day"
          ? stdHours / 2
          : 0;

    let count = 0;
    let skippedRestDayCount = 0;
    const isSun = new Date(selectedDate + "T12:00:00Z").getUTCDay() === 0;

    selectedEmployeeIds.forEach((empId) => {
      const emp = employees.find((e) => e.id === empId);
      if (!emp) return;

      const existing = attendance.find(
        (a) => (a.employeeId === empId || a.employeeName === emp.name) && a.date === selectedDate
      );
      const scheduled = getScheduledShiftForDate(emp, selectedDate);
      const defaultIn = scheduled.shift.start || "09:00";
      const defaultOut = scheduled.shift.end || "18:00";

      // Rest-day work check for bulk marking
      const isRest = Boolean(isSun || scheduled.isHoliday || scheduled.isWeeklyOff);
      if (isRest && (status === "present" || status === "late" || status === "half-day")) {
        const isAllowed = Boolean(emp.allowRestDayWorkAttendance || emp.attendanceProfile?.allowRestDayWorkAttendance);
        if (!isAllowed) {
          skippedRestDayCount++;
          return;
        }
      }

      // Do NOT enter regular shift times when using Quick Mark options
      const checkInTime =
        status === "absent" || status === "leave"
          ? undefined
          : existing?.checkIn && existing.checkIn !== defaultIn
            ? existing.checkIn
            : existing?.clockIn && existing.clockIn !== defaultIn
              ? existing.clockIn
              : undefined;

      const checkOutTime =
        status === "absent" || status === "leave"
          ? undefined
          : existing?.checkOut && existing.checkOut !== defaultOut
            ? existing.checkOut
            : existing?.clockOut && existing.clockOut !== defaultOut
              ? existing.clockOut
              : undefined;

      upsertAttendance({
        ...(isRest && (status === "present" || status === "late" || status === "half-day")
          ? { isRestDayWork: true, restDayWorkStatus: existing?.restDayWorkStatus || "pending" }
          : {}),
        id: existing?.id || `att-${empId}-${selectedDate}`,
        employeeId: empId,
        employeeName: emp.name,
        empCode: emp.empCode,
        department: emp.department,
        date: selectedDate,
        status: status === "late" ? "present" : status,
        checkIn: checkInTime,
        checkOut: checkOutTime,
        clockIn: checkInTime,
        clockOut: checkOutTime,
        hoursWorked: hours,
        otHours: status === "absent" || status === "leave" ? 0 : existing?.otHours || 0,
        regularized: true,
        regularizedBy: "Admin",
        regularizedReason: "Bulk Quick Status Update via Attendance Hub",
        updatedAt: new Date().toISOString(),
      });
      count++;
    });

    if (count > 0) {
      toast.success(`Marked "${status.toUpperCase()}" for ${count} employees`);
    }
    if (skippedRestDayCount > 0) {
      toast.warning(`Skipped ${skippedRestDayCount} employee(s) on rest day/holiday because rest-day attendance is not enabled for them.`);
    }
    setSelectedEmployeeIds([]);
  };

  // Submit Manual Regularization / Punch & OT Override
  const handleSaveRegularization = () => {
    const { employeeId, date, checkIn, checkOut, status, otHours, reason, note } = regularizeDialog;
    if (!employeeId || !date) {
      toast.error("Please select an employee and date");
      return;
    }

    const emp = employees.find((e) => e.id === employeeId);
    const existing = attendance.find(
      (a) => (a.employeeId === employeeId || a.employeeName === emp?.name) && a.date === date
    );

    // Calculate hours worked
    const stdHours = company.workingHoursPerDay || 9;
    const isNoWorkStatus = status === "absent" || status === "leave" || status === "informed_leave";
    let hoursWorked = stdHours;
    if (checkIn && checkOut && !isNoWorkStatus) {
      const computed = computeWorkedHours(checkIn, checkOut, stdHours);
      hoursWorked = computed.hoursWorked > 0 ? computed.hoursWorked : stdHours;
    } else if (status === "half-day") {
      hoursWorked = stdHours / 2;
    } else if (isNoWorkStatus) {
      hoursWorked = 0;
    }

    const cleanCheckIn = isNoWorkStatus ? undefined : (checkIn || undefined);
    const cleanCheckOut = isNoWorkStatus ? undefined : (checkOut || undefined);

    const isSunDate = new Date(date + "T12:00:00Z").getUTCDay() === 0;
    const scheduledForDate = emp ? getScheduledShiftForDate(emp, date) : undefined;
    const isRestWork = Boolean((isSunDate || scheduledForDate?.isHoliday || scheduledForDate?.isWeeklyOff) && cleanCheckIn);

    if (isRestWork && emp) {
      const isRestAllowed = Boolean(emp.allowRestDayWorkAttendance || emp.attendanceProfile?.allowRestDayWorkAttendance);
      if (!isRestAllowed) {
        const restType = scheduledForDate?.isHoliday ? `Company Holiday (${scheduledForDate.holidayName || "Holiday"})` : "Weekly Off";
        toast.error(`Attendance Restricted: ${date} is a ${restType}. Rest-day attendance is not enabled for ${emp.name}. Enable it in Rest Day Work settings.`);
        return;
      }
    }

    upsertAttendance({
      ...(isRestWork ? { isRestDayWork: true, restDayWorkStatus: existing?.restDayWorkStatus || "pending" } : {}),
      id: existing?.id || `att-${employeeId}-${date}`,
      employeeId,
      employeeName: emp?.name,
      empCode: emp?.empCode,
      department: emp?.department,
      date,
      status: status === "late" ? "present" : status,
      leaveType: status === "informed_leave" ? "LOP" : existing?.leaveType,
      isExcused: status === "informed_leave" ? true : existing?.isExcused,
      checkIn: cleanCheckIn,
      checkOut: cleanCheckOut,
      clockIn: cleanCheckIn,
      clockOut: cleanCheckOut,
      hoursWorked,
      otHours: Math.max(0, Number(otHours) || 0),
      regularized: true,
      regularizedBy: "Admin",
      regularizedReason: `${reason}${note ? ": " + note : ""}`,
      updatedAt: new Date().toISOString(),
    });

    // Synchronize Manual Leave override with the leaves repository
    if (status === "leave") {
      const matchingLeave = (leaves || []).find(
        (l) =>
          (l.employeeId === employeeId || (emp?.empCode && (l as any).empCode === emp.empCode) || l.employeeName === emp?.name) &&
          (l.status || "").toLowerCase() === "approved" &&
          date >= (l.from || (l as any).startDate || "") &&
          date <= (l.to || (l as any).endDate || "")
      );
      if (!matchingLeave && addLeave) {
        addLeave({
          id: `leave-manual-${employeeId}-${date}`,
          employeeId,
          employeeName: emp?.name,
          empCode: emp?.empCode,
          type: "Casual Leave",
          from: date,
          to: date,
          startDate: date,
          endDate: date,
          days: 1,
          reason: `Manual attendance override: ${reason}${note ? " - " + note : ""}`,
          status: "approved",
          appliedAt: new Date().toISOString(),
          approvedBy: "Admin",
        } as any);
      }
    } else {
      const manualLeave = (leaves || []).find(
        (l) => l.id === `leave-manual-${employeeId}-${date}`
      );
      if (manualLeave && deleteLeave) {
        deleteLeave(manualLeave.id);
      }
    }

    toast.success(`Punch & OT updated for ${emp?.name || "employee"} on ${date}`);
    setRegularizeDialog((prev) => ({ ...prev, open: false }));
  };

  // Export Daily Attendance CSV
  const handleExportCSV = () => {
    const headers = [
      "Date",
      "Employee Code",
      "Employee Name",
      "Department",
      "Branch",
      "Shift",
      "Check-In Time",
      "Check-Out Time",
      "Hours Worked",
      "OT Hours",
      "Status",
      "Punctuality",
      "Face Biometric Verified",
      "GPS Verified",
      "Regularized",
    ];

    const csvRows = [headers.join(",")];

    dailyRows.forEach(({ emp, rec, scheduled, punctuality, branch }) => {
      const stdH = scheduled?.shift?.workingHours ?? company.workingHoursPerDay ?? 8;
      const recH = getRecordHours(rec, stdH);
      const row = [
        `"${selectedDate}"`,
        `"${emp.empCode || ""}"`,
        `"${emp.name || ""}"`,
        `"${emp.department || ""}"`,
        `"${branch?.name || ""}"`,
        `"${scheduled.shift.name || "General"}"`,
        `"${rec?.checkIn || rec?.clockIn || "-"}"`,
        `"${rec?.checkOut || rec?.clockOut || "-"}"`,
        recH.hoursWorked,
        recH.otHours,
        `"${getExportAttendanceStatus(punctuality)}"`,
        `"${punctuality.label}"`,
        rec?.faceVerified ? "Yes" : "No",
        rec?.geofenceVerified || rec?.withinGeofence ? "Yes" : "No",
        rec?.regularized ? "Yes" : "No",
      ];
      csvRows.push(row.join(","));
    });

    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `attendance_report_${selectedDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Attendance report downloaded");
  };

  // Matrix Days helper
  const matrixDaysInMonth = useMemo(() => {
    const [yearStr, monthStr] = matrixMonth.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const daysCount = new Date(year, month, 0).getDate();

    const days = [];
    for (let d = 1; d <= daysCount; d++) {
      const dayNum = String(d).padStart(2, "0");
      const dateStr = `${matrixMonth}-${dayNum}`;
      const dayOfWeek = new Date(dateStr).toLocaleDateString("en-US", { weekday: "short" });
      days.push({ dayNum: d, dateStr, dayOfWeek });
    }
    return days;
  }, [matrixMonth]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Section Frosted Capsule Tab Bar (Left-aligned) */}
      <div className="flex items-center justify-start gap-4 flex-wrap pb-1">
        <div className="inline-flex items-center gap-1 p-1 sm:gap-1.5 sm:p-1.5 rounded-full border border-primary/35 dark:border-primary/45 bg-card/75 dark:bg-card/50 backdrop-blur-xl shadow-xs shadow-primary/5">
          <button
            type="button"
            onClick={() => handleNavTabChange("attendance")}
            className={cn(
              "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
              activeNavTab === "attendance"
                ? "text-primary-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {activeNavTab === "attendance" && (
              <motion.div
                layoutId="attendanceSectionActivePill"
                className="absolute inset-0 bg-primary rounded-full shadow-sm"
                transition={{ type: "spring", stiffness: 450, damping: 32 }}
              />
            )}
            <span className="relative z-10 flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 shrink-0" />
              <span>Attendance</span>
            </span>
          </button>

          {canShowLeaveTab && (
            <button
              type="button"
              onClick={() => handleNavTabChange("leave-calendar")}
              className={cn(
                "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeNavTab === "leave-calendar"
                  ? "text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {activeNavTab === "leave-calendar" && (
                <motion.div
                  layoutId="attendanceSectionActivePill"
                  className="absolute inset-0 bg-primary rounded-full shadow-sm"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <CalendarDays className="h-4 w-4 shrink-0" />
                <span>Leave Management</span>
              </span>
            </button>
          )}

          {canShowRosterTab && (
            <button
              type="button"
              onClick={() => handleNavTabChange("shift-roster")}
              className={cn(
                "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeNavTab === "shift-roster"
                  ? "text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {activeNavTab === "shift-roster" && (
                <motion.div
                  layoutId="attendanceSectionActivePill"
                  className="absolute inset-0 bg-primary rounded-full shadow-sm"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0" />
                <span>Shift Roster</span>
              </span>
            </button>
          )}

          {canShowKioskTab && (
            <button
              type="button"
              onClick={() => handleNavTabChange("kiosk")}
              className={cn(
                "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeNavTab === "kiosk"
                  ? "text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {activeNavTab === "kiosk" && (
                <motion.div
                  layoutId="attendanceSectionActivePill"
                  className="absolute inset-0 bg-primary rounded-full shadow-sm"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <ScanFace className="h-4 w-4 shrink-0" />
                <span>Attendance Kiosk</span>
              </span>
            </button>
          )}

          {canShowOtApprovalsTab && (
            <button
              type="button"
              onClick={() => handleNavTabChange("ot-approvals")}
              className={cn(
                "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeNavTab === "ot-approvals"
                  ? "text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {activeNavTab === "ot-approvals" && (
                <motion.div
                  layoutId="attendanceSectionActivePill"
                  className="absolute inset-0 bg-primary rounded-full shadow-sm"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Timer className="h-4 w-4 shrink-0" />
                <span>OT Approvals</span>
                {pendingOtRestCount > 0 && (
                  <Badge
                    variant="secondary"
                    className={cn(
                      "ml-0.5 px-1.5 py-0 text-[10px] font-bold rounded-full",
                      activeNavTab === "ot-approvals"
                        ? "bg-white/20 text-white"
                        : "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                    )}
                  >
                    {pendingOtRestCount}
                  </Badge>
                )}
              </span>
            </button>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeNavTab === "leave-calendar" && canShowLeaveTab ? (
          <motion.div
            key="leave-calendar-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <LeaveCalendarPage isEmbedded />
          </motion.div>
        ) : activeNavTab === "shift-roster" && canShowRosterTab ? (
          <motion.div
            key="shift-roster-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <ShiftRosterPage isEmbedded />
          </motion.div>
        ) : activeNavTab === "kiosk" && canShowKioskTab ? (
          <motion.div
            key="kiosk-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <CommonAttendancePage isEmbedded />
          </motion.div>
        ) : activeNavTab === "ot-approvals" && canShowOtApprovalsTab ? (
          <motion.div
            key="ot-approvals-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <OtApprovalsHub
              getScheduledShiftForDate={getScheduledShiftForDate}
              onInspectRecord={(data) => {
                setSelectedDate(data.date);
                setInspectRecord(data);
              }}
            />
          </motion.div>
        ) : (
          <motion.div
            key="attendance-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-6"
          >
            <AwolAlertBanner />
            {/* Date Navigator & Actions Banner */}
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-card p-4 rounded-xl border border-border shadow-xs">
              {/* Date Selector Navigation */}
              <div className="flex items-center gap-2">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 rounded-lg"
                  onClick={() => {
                    const d = new Date(selectedDate);
                    d.setDate(d.getDate() - 1);
                    setSelectedDate(d.toISOString().slice(0, 10));
                  }}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <Input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  onClick={(e) => e.currentTarget.showPicker?.()}
                  className="h-8 border-0 bg-transparent p-0 px-1 font-semibold text-sm focus-visible:ring-0 w-auto cursor-pointer shadow-none"
                />

                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 rounded-lg"
                  onClick={() => {
                    const d = new Date(selectedDate);
                    d.setDate(d.getDate() + 1);
                    setSelectedDate(d.toISOString().slice(0, 10));
                  }}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 rounded-lg text-xs"
                  onClick={() => setSelectedDate(new Date().toISOString().slice(0, 10))}
                >
                  Today
                </Button>

                <span className="text-xs text-muted-foreground ml-2 hidden sm:inline">
                  {new Date(selectedDate).toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
              </div>

              {/* Live Controls & Actions */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* First IN & Last OUT Multi-Punch Toggle */}
                {canWriteAttendance && (
                  <div
                    className={cn(
                      "flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs transition-colors",
                      company.firstInLastOutEnabled
                        ? "bg-primary/10 border-primary/40 text-primary"
                        : "bg-muted/40 border-border text-muted-foreground"
                    )}
                    title="When enabled, if an employee records >2 punches/day (Biometric or Geofence), only First IN and Last OUT count toward attendance, work hours & payroll."
                  >
                    <Switch
                      checked={Boolean(company.firstInLastOutEnabled)}
                      onCheckedChange={async (checked) => {
                        setCompany({ firstInLastOutEnabled: checked });
                        try {
                          await saveAllCompanySettings();
                          toast.success(
                            checked
                              ? "First IN & Last OUT mode enabled (intermediate punches ignored across Attendance & Payroll)."
                              : "First IN & Last OUT mode disabled (standard punch pairing restored)."
                          );
                        } catch {
                          toast.error("Failed to save First IN & Last OUT setting.");
                        }
                      }}
                      aria-label="Toggle First IN and Last OUT attendance calculation"
                    />
                    <span className="font-semibold whitespace-nowrap">First IN / Last OUT</span>
                  </div>
                )}

                {/* Last Sync Indicator */}
                <div className="text-xs text-muted-foreground bg-muted/40 px-2.5 py-1.5 rounded-lg border border-border">
                  <span>Last sync at <span className="font-medium text-foreground">{lastSyncedTime}</span></span>
                </div>

                {/* Upload USB Biometric Logs */}
                {canWriteAttendance && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsUsbUploadModalOpen(true)}
                    className="gap-1.5 h-8 rounded-lg shadow-xs border-primary/40 hover:bg-primary/5 text-primary font-medium text-xs"
                  >
                    <UploadCloud className="h-3 w-3 text-primary" />
                    <span>Upload USB Logs</span>
                  </Button>
                )}

                {/* Export Report */}
                <Button
                  size="sm"
                  onClick={handleExportCSV}
                  className="gap-1.5 h-8 rounded-lg shadow-xs bg-primary hover:bg-primary/90 text-primary-foreground font-medium text-xs"
                >
                  <Download className="h-3 w-3" />
                  <span>Export CSV</span>
                </Button>
              </div>
            </div>

            {/* KPI Cards Row (Minimal with Colored Borders and Capitalized Titles) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {/* Total Staff */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-primary/40 hover:border-primary/80 transition-all">
                <span className="text-sm font-medium text-foreground/85 truncate">
                  Total Staff
                </span>
                <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                  {dailyKPIs.totalEmployees}
                </span>
              </div>

              {/* Present Today */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-emerald-500/40 hover:border-emerald-500/80 transition-all">
                <span className="text-sm font-medium text-foreground/85 truncate">
                  Present
                </span>
                <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                  {dailyKPIs.presentCount}
                </span>
              </div>

              {/* Late Marks */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-orange-500/40 hover:border-orange-500/80 transition-all">
                <span className="text-sm font-medium text-foreground/85 truncate">
                  Late Marks
                </span>
                <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                  {dailyKPIs.lateCount}
                </span>
              </div>

              {/* Half-Day */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-amber-500/40 hover:border-amber-500/80 transition-all">
                <span className="text-sm font-medium text-foreground/85 truncate">
                  Half-Day
                </span>
                <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                  {dailyKPIs.halfDayCount}
                </span>
              </div>

              {/* On Leave */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-blue-500/40 hover:border-blue-500/80 transition-all">
                <span className="text-sm font-medium text-foreground/85 truncate">
                  On Leave
                </span>
                <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                  {dailyKPIs.leaveCount}
                </span>
              </div>

              {/* Absent */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-rose-500/40 hover:border-rose-500/80 transition-all">
                <span className="text-sm font-medium text-foreground/85 truncate">
                  Absent
                </span>
                <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                  {dailyKPIs.absentCount}
                </span>
              </div>
            </div>

            {/* Main Tabs (Daily Roster, Monthly Matrix, Analytics) */}
            <Tabs value={attendanceSubTab} onValueChange={(v) => setAttendanceSubTab(v as any)} className="space-y-4">
              <div className="border-b border-border pb-2">
                <TabsList className="bg-muted/60 p-1 rounded-xl h-auto flex flex-wrap gap-1">
                  {canShowDailyTab && (
                    <TabsTrigger value="daily" className="rounded-lg gap-1.5 text-xs font-medium">
                      <Activity className="h-3.5 w-3.5" />
                      Daily Live Roster
                    </TabsTrigger>
                  )}
                  {canShowMatrixTab && (
                    <TabsTrigger value="matrix" className="rounded-lg gap-1.5 text-xs font-medium">
                      <CalendarIcon className="h-3.5 w-3.5" />
                      Monthly Staff Matrix
                    </TabsTrigger>
                  )}
                  {canShowHardwareTab && (
                    <TabsTrigger value="devices" className="rounded-lg gap-1.5 text-xs font-medium">
                      <Cpu className="h-3.5 w-3.5" />
                      Biometric Hardware Terminals
                      {devices.length > 0 && (
                        <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px] bg-primary/10 text-primary">
                          {devices.length}
                        </Badge>
                      )}
                    </TabsTrigger>
                  )}
                </TabsList>
              </div>

              {/* TAB 1: DAILY LIVE ROSTER */}
              <TabsContent value="daily" className="space-y-4 m-0">
                {/* Filters Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 xl:grid-cols-7 gap-2.5 bg-card p-3 rounded-xl border border-border">
                  {/* Search Input */}
                  <div className="relative sm:col-span-2 md:col-span-3 lg:col-span-2 xl:col-span-2">
                    <Search className={cn("absolute left-2.5 top-2.5 h-4 w-4 transition-colors", searchQuery.trim() ? "text-primary" : "text-muted-foreground")} />
                    <Input
                      placeholder="Search name, code, dept..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className={cn(
                        "pl-8 pr-8 h-9 text-xs rounded-lg transition-all",
                        searchQuery.trim()
                          ? "bg-primary/10 border-primary/50 text-foreground font-medium ring-1 ring-primary/25 shadow-2xs"
                          : "bg-background"
                      )}
                    />
                    {searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Clear search"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Employment Type Filter */}
                  <Select value={selectedEmploymentType} onValueChange={setSelectedEmploymentType}>
                    <SelectTrigger
                      className={cn(
                        "h-9 text-xs rounded-lg transition-all",
                        selectedEmploymentType !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="Employment Type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Employment Types</SelectItem>
                      <SelectItem value="non-regular">Non-Regular Only</SelectItem>
                      <SelectItem value="regular">Regular</SelectItem>
                      <SelectItem value="contract">Contract</SelectItem>
                      <SelectItem value="part-time">Part-time</SelectItem>
                      {customEmploymentTypes.map((t) => (
                        <SelectItem key={t} value={t.toLowerCase()}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Department Filter */}
                  <Select value={selectedDept} onValueChange={setSelectedDept}>
                    <SelectTrigger
                      className={cn(
                        "h-9 text-xs rounded-lg transition-all",
                        selectedDept !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="Department" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Departments</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d} value={d}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Branch Filter */}
                  <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                    <SelectTrigger
                      className={cn(
                        "h-9 text-xs rounded-lg transition-all",
                        selectedBranch !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="Branch" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Branches</SelectItem>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Shift Filter */}
                  <Select value={selectedShift} onValueChange={setSelectedShift}>
                    <SelectTrigger
                      className={cn(
                        "h-9 text-xs rounded-lg transition-all",
                        selectedShift !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="Shift" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Shifts</SelectItem>
                      {shifts.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name} ({s.start}-{s.end})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Attendance Status Filter */}
                  <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                    <SelectTrigger
                      className={cn(
                        "h-9 text-xs rounded-lg transition-all",
                        selectedStatus !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      <SelectItem value="present">Present (On-Time & Grace)</SelectItem>
                      <SelectItem value="late">Late Check-Ins</SelectItem>
                      <SelectItem value="half-day">Half-Day</SelectItem>
                      <SelectItem value="leave">Paid Leave (PL)</SelectItem>
                      <SelectItem value="informed_leave">Informed Leave (IL / LOP)</SelectItem>
                      <SelectItem value="absent">Absent / No Punch</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Active Filter Clear Helper Bar */}
                {Boolean(
                  searchQuery.trim() ||
                  selectedEmploymentType !== "all" ||
                  selectedDept !== "all" ||
                  selectedBranch !== "all" ||
                  selectedShift !== "all" ||
                  selectedStatus !== "all"
                ) && (
                    <div className="flex items-center justify-between px-3 py-1.5 bg-primary/5 border border-primary/20 rounded-xl text-xs animate-in fade-in">
                      <div className="flex items-center gap-2 text-primary font-medium">
                        <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                        <span>Filters Active</span>
                        <span className="text-muted-foreground text-[11px]">
                          (Showing {filteredDailyRows.length} of {activeEmployees.length} employees)
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSearchQuery("");
                          setSelectedEmploymentType("all");
                          setSelectedDept("all");
                          setSelectedBranch("all");
                          setSelectedShift("all");
                          setSelectedStatus("all");
                        }}
                        className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1 rounded-md cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Clear All Filters</span>
                      </Button>
                    </div>
                  )}

                {/* Multi-Select Bulk Actions Toolbar */}
                {showBatchSelection && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 px-4 bg-primary/5 border border-primary/20 rounded-2xl animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="select-all-bulk-toolbar"
                          checked={
                            filteredDailyRows.length > 0 &&
                            selectedEmployeeIds.length === filteredDailyRows.length
                          }
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setSelectedEmployeeIds(filteredDailyRows.map((r) => r.emp.id));
                            } else {
                              setSelectedEmployeeIds([]);
                            }
                          }}
                        />
                        <Label
                          htmlFor="select-all-bulk-toolbar"
                          className="text-xs font-semibold cursor-pointer select-none"
                        >
                          Select All ({filteredDailyRows.length})
                        </Label>
                      </div>

                      <div className="h-4 w-px bg-border/70" />

                      <Badge variant="secondary" className="text-xs font-medium bg-background border border-border">
                        {selectedEmployeeIds.length} of {filteredDailyRows.length} selected
                      </Badge>
                    </div>

                    <div className="flex items-center gap-2">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="sm"
                            disabled={selectedEmployeeIds.length === 0}
                            className="h-8 gap-1.5 font-semibold bg-primary text-primary-foreground shadow-xs cursor-pointer"
                          >
                            <Zap className="h-3.5 w-3.5" />
                            <span>Quick Mark ({selectedEmployeeIds.length})</span>
                            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-xl shadow-xl">
                          <DropdownMenuItem onClick={() => handleBulkQuickMark("present")} className="cursor-pointer">
                            Mark Present
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleBulkQuickMark("late")} className="cursor-pointer">
                            Mark Late
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleBulkQuickMark("half-day")} className="cursor-pointer">
                            Mark Half-Day
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleBulkQuickMark("leave")} className="cursor-pointer">
                            Mark Leave
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleBulkQuickMark("absent")} className="cursor-pointer text-destructive focus:text-destructive">
                            Mark Absent
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setShowBatchSelection(false);
                          setSelectedEmployeeIds([]);
                        }}
                        className="h-8 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Done
                      </Button>
                    </div>
                  </div>
                )}

                <p className="mb-2 px-1 text-xs text-muted-foreground">
                  Full-day attendance requires the configured shift hours. A completed shift below that is half-day when at least half the hours were worked, otherwise absent. Missed checkout: check-in within grace is half-day; check-in after grace is absent. Approved regularization can change the result.
                </p>
                {/* Daily Table */}
                <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                        <tr className="text-left">
                          {showBatchSelection && (
                            <th className="w-12 p-3.5 text-center">
                              <div className="flex items-center justify-center">
                                <Checkbox
                                  checked={
                                    filteredDailyRows.length > 0 &&
                                    selectedEmployeeIds.length === filteredDailyRows.length
                                  }
                                  onCheckedChange={(checked) => {
                                    if (checked) {
                                      setSelectedEmployeeIds(filteredDailyRows.map((r) => r.emp.id));
                                    } else {
                                      setSelectedEmployeeIds([]);
                                    }
                                  }}
                                  aria-label="Select all employees"
                                />
                              </div>
                            </th>
                          )}
                          <th className="p-3.5 font-semibold">Employee</th>
                          <th className="p-3.5 font-semibold">Scheduled Shift</th>
                          <th className="p-3.5 font-semibold">Check-In Punch</th>
                          <th className="p-3.5 font-semibold">Check-Out Punch</th>
                          <th className="p-3.5 font-semibold">Work / OT</th>
                          <ContextMenu>
                            <ContextMenuTrigger asChild>
                              <th
                                className="p-3.5 font-semibold cursor-context-menu select-none hover:bg-muted/70 transition-colors"
                                title="Right-click to toggle Advanced Details"
                              >
                                <span>Punctuality Status</span>
                              </th>
                            </ContextMenuTrigger>
                            <ContextMenuContent className="w-56 shadow-lg rounded-xl">
                              <ContextMenuLabel className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider px-2 py-1.5">
                                Display Options
                              </ContextMenuLabel>
                              <ContextMenuSeparator />
                              <ContextMenuCheckboxItem
                                checked={showAdvancedPunctuality}
                                onCheckedChange={(checked) => toggleAdvancedPunctuality(Boolean(checked))}
                                className="text-xs cursor-pointer py-1.5 font-medium"
                              >
                                Advanced Details
                              </ContextMenuCheckboxItem>
                            </ContextMenuContent>
                          </ContextMenu>
                          <th
                            className={cn(
                              "p-3.5 font-semibold text-right select-none transition-colors group",
                              canWriteAttendance && "cursor-pointer hover:bg-muted/70"
                            )}
                            onClick={() => {
                              if (!canWriteAttendance) return;
                              setShowBatchSelection((prev) => {
                                const next = !prev;
                                if (!next) setSelectedEmployeeIds([]);
                                return next;
                              });
                            }}
                            title={
                              !canWriteAttendance
                                ? "Actions"
                                : showBatchSelection
                                ? "Click to exit multi-select mode"
                                : "Click to select multiple employees and quick mark"
                            }
                          >
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>Actions</span>
                              {canWriteAttendance && (showBatchSelection ? (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-primary/10 text-primary border-primary/30 font-semibold">
                                  Multi-Select
                                </Badge>
                              ) : (
                                <CheckCheck className="h-3.5 w-3.5 text-muted-foreground/60 group-hover:text-primary transition-colors" />
                              ))}
                            </div>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredDailyRows.length === 0 ? (
                          <tr>
                            <td colSpan={showBatchSelection ? 8 : 7} className="p-12 text-center text-muted-foreground">
                              <div className="flex flex-col items-center justify-center space-y-2">
                                <AlertTriangle className="h-8 w-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">No matching attendance records found</p>
                                <p className="text-xs text-muted-foreground">Try clearing filters or changing the date.</p>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          filteredDailyRows.map(({ emp, rec, scheduled, punctuality, branch }) => (
                            <tr
                              key={emp.id}
                              className={`transition-colors group cursor-pointer ${selectedEmployeeIds.includes(emp.id)
                                  ? "bg-primary/5 hover:bg-primary/10"
                                  : "hover:bg-muted/30"
                                }`}
                              onClick={() => {
                                if (showBatchSelection) {
                                  setSelectedEmployeeIds((prev) =>
                                    prev.includes(emp.id)
                                      ? prev.filter((id) => id !== emp.id)
                                      : [...prev, emp.id]
                                  );
                                } else {
                                  setDossierEmployee(emp);
                                }
                              }}
                            >
                              {/* Checkbox Column in Batch Mode */}
                              {showBatchSelection && (
                                <td className="w-12 p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex items-center justify-center">
                                    <Checkbox
                                      checked={selectedEmployeeIds.includes(emp.id)}
                                      onCheckedChange={(checked) => {
                                        setSelectedEmployeeIds((prev) =>
                                          checked
                                            ? [...prev, emp.id]
                                            : prev.filter((id) => id !== emp.id)
                                        );
                                      }}
                                      aria-label={`Select ${emp.name}`}
                                    />
                                  </div>
                                </td>
                              )}
                              {/* Employee Details Column */}
                              <td className="p-3.5">
                                <div className="flex items-center gap-3">
                                  <div className="relative">
                                    {emp.photoDataUrl ? (
                                      <img
                                        src={emp.photoDataUrl}
                                        alt={emp.name}
                                        className="h-10 w-10 rounded-full object-cover border border-border"
                                      />
                                    ) : (
                                      <div className="h-10 w-10 rounded-full bg-primary/10 text-primary font-semibold flex items-center justify-center text-sm border border-primary/20">
                                        {emp.name.slice(0, 2).toUpperCase()}
                                      </div>
                                    )}
                                    <span
                                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${punctuality.status === "informed_leave"
                                          ? "bg-[#FB8B24]"
                                          : punctuality.status === "present"
                                            ? "bg-emerald-500"
                                            : punctuality.status === "late"
                                              ? "bg-orange-500"
                                              : punctuality.status === "half-day"
                                                ? "bg-amber-500"
                                                : punctuality.status === "leave"
                                                  ? "bg-[#55286F]"
                                                  : "bg-destructive"
                                        }`}
                                    />
                                  </div>
                                  <div>
                                    <div className="font-semibold text-foreground hover:text-primary transition-colors flex items-center gap-1.5">
                                      <span>{emp.name}</span>
                                      <EmploymentTypeBadge type={emp.employmentType} />
                                      <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-primary" />
                                    </div>
                                    <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                                      <span className="font-mono">{emp.empCode}</span>
                                      <span>•</span>
                                      <span>{emp.department || "General"}</span>
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* Shift Column */}
                              <td className="p-3.5" onClick={(e) => e.stopPropagation()}>
                                <div className="space-y-0.5">
                                  <div className="font-medium text-xs text-foreground flex items-center gap-1.5">
                                    <span>{scheduled.shift.name || "General"}</span>
                                    {scheduled.isWeeklyOff && (
                                      <Badge variant="outline" className="text-[10px] px-1 py-0 bg-slate-500/10 text-slate-500">
                                        Off
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {scheduled.shift.start || "09:00"} - {scheduled.shift.end || "18:00"}
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    Grace: {emp.graceTime || scheduled.shift.graceTime || "15"}m
                                  </div>
                                </div>
                              </td>

                              {/* Check-In Column */}
                              <td className="p-3.5" onClick={(e) => e.stopPropagation()}>
                                {rec?.checkIn || rec?.clockIn ? (
                                  <div className="space-y-1">
                                    <div className="font-semibold text-sm text-foreground">
                                      <span>{formatTimeWithAmPm(rec.checkIn || rec.clockIn)}</span>
                                    </div>

                                    {/* Biometric & GPS Pill */}
                                    <div className="flex flex-wrap items-center gap-1">
                                      {rec.faceVerified && (
                                        <button
                                          type="button"
                                          onClick={() => setInspectRecord({ emp, rec, date: selectedDate })}
                                          className="inline-flex items-center gap-1 text-[11px] bg-primary/10 text-primary hover:bg-primary/20 px-1.5 py-0.5 rounded border border-primary/20 transition-colors"
                                        >
                                          <Camera className="h-3 w-3" />
                                          <span>Face Verified</span>
                                        </button>
                                      )}

                                      {(rec.geofenceVerified || rec.withinGeofence) && (
                                        <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-500/10 text-emerald-600 px-1.5 py-0.5 rounded border border-emerald-500/20">
                                          <MapPin className="h-3 w-3" />
                                          <span>GPS HQ</span>
                                        </span>
                                      )}

                                      {rec.regularized && (
                                        <span className="inline-flex items-center gap-1 text-[11px] bg-amber-500/10 text-amber-600 px-1.5 py-0.5 rounded border border-amber-500/20">
                                          <Edit3 className="h-3 w-3" />
                                          <span>Regularized</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </td>

                              {/* Check-Out Column */}
                              <td className="p-3.5" onClick={(e) => e.stopPropagation()}>
                                {(() => {
                                  const isMissedOut = Boolean(
                                    rec?.isMissedCheckout ||
                                    (rec?.clockOut === "22:00" && (rec?.isAutoClosed || (rec as any)?.autoCloseReason)) ||
                                    ((!rec?.checkOut && !rec?.clockOut) && (rec?.checkIn || rec?.clockIn) && selectedDate < new Date().toISOString().slice(0, 10))
                                  );
                                  const hasValidOut = (rec?.checkOut || rec?.clockOut) && !isMissedOut;

                                  if (hasValidOut) {
                                    return (
                                      <div className="space-y-1">
                                        <div className="font-semibold text-sm text-foreground">
                                          <span>{formatTimeWithAmPm(rec?.checkOut || rec?.clockOut)}</span>
                                        </div>

                                        {/* Biometric Check-Out Pill */}
                                        <div className="flex flex-wrap items-center gap-1">
                                          {(rec as any)?._ignoredIntermediatePunches > 0 && (
                                            <span
                                              className="inline-flex items-center gap-1 text-[10px] bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded border border-indigo-500/20 font-medium"
                                              title={`Recorded ${(rec as any).punches?.join(" → ")} · Only First IN & Last OUT counted`}
                                            >
                                              {(rec as any)._ignoredIntermediatePunches} mid-punch ignored
                                            </span>
                                          )}
                                          {(rec?.faceVerified || rec?.checkOutPhoto) && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setInspectPhotoTab("checkOut");
                                                setInspectRecord({ emp, rec, date: selectedDate });
                                              }}
                                              className="inline-flex items-center gap-1 text-[11px] bg-primary/10 text-primary hover:bg-primary/20 px-1.5 py-0.5 rounded border border-primary/20 transition-colors"
                                            >
                                              <Camera className="h-3 w-3" />
                                              <span>Face Verified</span>
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  }

                                  if (isMissedOut) {
                                    return (
                                      <div className="space-y-1">
                                        <span className="text-sm font-semibold text-muted-foreground">—</span>
                                        <div>
                                          <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-600 border-amber-500/20">
                                            Missed Out
                                          </Badge>
                                        </div>
                                      </div>
                                    );
                                  }

                                  if (rec?.checkIn || rec?.clockIn) {
                                    return (
                                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 select-none">
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
                                        <span>Working</span>
                                      </div>
                                    );
                                  }

                                  return <span className="text-xs text-muted-foreground">—</span>;
                                })()}
                              </td>

                              {/* Work Hours & OT */}
                              <td className="p-3.5" onClick={(e) => e.stopPropagation()}>
                                {(() => {
                                  const sStartM = parseTimeMinutes(scheduled.shift.start);
                                  const sEndM = parseTimeMinutes(scheduled.shift.end);
                                  const isOvernight = sStartM >= 0 && sEndM >= 0 && sEndM < sStartM;
                                  const hrs = getRecordHours(
                                    rec,
                                    scheduled.shift.workingHours ?? company.workingHoursPerDay ?? 8,
                                    isOvernight
                                  );
                                  return (
                                    <div className="space-y-0.5">
                                      <div className="font-medium text-xs text-foreground flex items-center gap-1.5">
                                        <span>{hrs.hoursWorked > 0 ? `${hrs.hoursWorked} hrs` : "0.0 hrs"}</span>
                                        {hrs.isActive && (
                                          <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 font-semibold">
                                            Live
                                          </span>
                                        )}
                                      </div>
                                      {hrs.otHours > 0 ? (
                                        <div className="text-[11px] text-emerald-600 font-semibold">
                                          +{hrs.otHours}h OT{rec?.otStatus === "approved" ? " (Approved)" : ""}
                                        </div>
                                      ) : rec?.otStatus === "rejected" ? (
                                        <div className="text-[11px] text-muted-foreground line-through">OT Declined</div>
                                      ) : (
                                        <div className="text-[11px] text-muted-foreground">0 OT</div>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>

                              {/* Punctuality Status Badge */}
                              <td className="p-3.5" onClick={(e) => e.stopPropagation()}>
                                <div className="space-y-1.5">
                                  {showAdvancedPunctuality ? (
                                    <Badge variant="outline" className={`px-2.5 py-1 text-xs font-semibold rounded-lg ${punctuality.color}`}>
                                      {punctuality.label}
                                    </Badge>
                                  ) : (
                                    (() => {
                                      const basic = getBasicPunctuality(punctuality);
                                      return (
                                        <Badge variant="outline" className={`px-2.5 py-1 text-xs font-semibold rounded-lg ${basic.color}`}>
                                          {basic.label}
                                        </Badge>
                                      );
                                    })()
                                  )}
                                </div>
                              </td>

                              {/* Action Buttons */}
                              <td className="p-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-end gap-1.5">
                                  {/* View Full History Dossier */}
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => setDossierEmployee(emp)}
                                          className="h-8 w-8 p-0 rounded-lg"
                                        >
                                          <Eye className="h-4 w-4 text-primary" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>View Employee Attendance Dossier</TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>

                                  {/* View Day Punch History & Total Hours Worked */}
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => setHistoryRecord({ emp, rec, date: selectedDate })}
                                          className="h-8 w-8 p-0 rounded-lg text-teal-600 hover:text-teal-700 hover:bg-teal-500/10 border-teal-500/30"
                                        >
                                          <History className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>Day Punch History & Hours Worked</TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>

                                  {/* Inspect Biometrics & GPS */}
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => setInspectRecord({ emp, rec, date: selectedDate })}
                                          className="h-8 w-8 p-0 rounded-lg"
                                        >
                                          <Camera className="h-4 w-4 text-muted-foreground" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>Inspect Biometric Face & GPS Log</TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>

                                  {/* Edit Check-In, Check-Out & OT */}
                                  {canWriteAttendance && (
                                    <TooltipProvider>
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => handleOpenRegularize(emp, selectedDate, rec)}
                                            className="h-8 w-8 p-0 rounded-lg text-amber-600 hover:text-amber-700 hover:bg-amber-500/10 border-amber-500/30"
                                          >
                                            <Edit3 className="h-4 w-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>Edit Check-In, Out & OT Manually</TooltipContent>
                                      </Tooltip>
                                    </TooltipProvider>
                                  )}

                                  {/* Quick Mark Dropdown */}
                                  {canWriteAttendance && (
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-8 w-24 px-2 text-xs rounded-lg flex items-center justify-between font-normal text-muted-foreground hover:text-foreground cursor-pointer"
                                        >
                                          <span className="truncate">Quick Mark</span>
                                          <ChevronDown className="h-3 w-3 opacity-50 shrink-0 ml-1" />
                                        </Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end" className="w-44 rounded-xl shadow-lg">
                                        <DropdownMenuItem
                                          onClick={() => handleOpenRegularize(emp, selectedDate, rec)}
                                          className="font-semibold text-amber-600 cursor-pointer"
                                        >
                                          ✏️ Edit Punch & OT...
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                          onClick={() => handleQuickMark(emp.id, "present")}
                                          className="cursor-pointer font-medium text-emerald-600 focus:text-emerald-700"
                                        >
                                          <CheckCircle2 className="h-3.5 w-3.5 mr-2 text-emerald-600" />
                                          Approve / Mark Present
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() => handleQuickMark(emp.id, "late")}
                                          className="cursor-pointer"
                                        >
                                          Mark Late
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() => handleQuickMark(emp.id, "half-day")}
                                          className="cursor-pointer"
                                        >
                                          Mark Half-Day
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() => handleQuickMark(emp.id, "leave")}
                                          className="cursor-pointer"
                                        >
                                          Mark Leave
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() => handleQuickMark(emp.id, "absent")}
                                          className="cursor-pointer text-destructive focus:text-destructive"
                                        >
                                          Mark Absent
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </TabsContent>

              {/* TAB 2: MONTHLY STAFF MATRIX & COMPREHENSIVE REPORTS */}
              <TabsContent value="matrix" className="space-y-4 m-0">
                <MonthlyStaffMatrixHub
                  onInspectRecord={(data) => {
                    setSelectedDate(data.date);
                    setInspectRecord(data);
                  }}
                  onViewHistory={(data) => {
                    setHistoryRecord(data);
                  }}
                  onRegularizePunch={canWriteAttendance ? (emp, date, rec) => {
                    handleOpenRegularize(emp, date, rec);
                  } : undefined}
                  onOpenDossier={(emp) => {
                    setDossierEmployee(emp);
                  }}
                  getScheduledShiftForDate={getScheduledShiftForDate}
                  evaluatePunctuality={evaluatePunctuality}
                  getRecordHours={getRecordHours}
                />
              </TabsContent>

              {/* TAB 3: BIOMETRIC HARDWARE TERMINALS & ADMS HUB */}
              {canShowHardwareTab && (
                <TabsContent value="devices" className="space-y-4 m-0">
                {/* Sub-view switcher for Terminals vs Staff Directory vs Live Feed */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 bg-muted/60 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setHardwareSubTab("terminals")}
                      className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${hardwareSubTab === "terminals"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      <Cpu className="w-3.5 h-3.5 text-primary" />
                      <span>Terminals & Machines</span>
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-primary/10 text-primary">
                        {devices.length}
                      </Badge>
                    </button>

                    <button
                      type="button"
                      onClick={() => setHardwareSubTab("employees")}
                      className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${hardwareSubTab === "employees"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      <Users className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Staff Biometric Directory</span>
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-indigo-500/10 text-indigo-600">
                        {activeEmployees.length}
                      </Badge>
                    </button>

                    <button
                      type="button"
                      onClick={() => setHardwareSubTab("punch-feed")}
                      className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${hardwareSubTab === "punch-feed"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      <Clock className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Live Biometric Punch Feed</span>
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    </button>
                  </div>

                  <span className="text-xs text-muted-foreground hidden lg:inline-block">
                    {devices.length} hardware {devices.length === 1 ? "machine" : "machines"} mapped to <strong className="text-foreground">{company.name || "Head Office"}</strong>
                  </span>
                </div>

                {hardwareSubTab === "terminals" ? (
                  <DeviceManagerHub
                    devices={devices}
                    branches={branches}
                    onOpenRegisterDevice={handleOpenAddDevice}
                    onOpenHardwareBridge={() => setIsBridgeModalOpen(true)}
                    onDeleteDevice={handleDeleteDeviceClick}
                  />
                ) : hardwareSubTab === "employees" ? (
                  <StaffBiometricDirectory
                    employees={employees}
                    departments={departments}
                    branches={branches}
                    onOpenDossierForEmployee={(emp) => {
                      setDossierEmployee(emp);
                    }}
                  />
                ) : (
                  <LiveBiometricFeed
                    attendanceRecords={attendance}
                    employees={employees}
                    devices={devices}
                    selectedDate={selectedDate}
                    onRefresh={() => handleLiveSync(false)}
                  />
                )}
              </TabsContent>
              )}
            </Tabs>

            {/* ========================================================================= */}
            {/* 4. THE DEDICATED EMPLOYEE ATTENDANCE DOSSIER MODAL / DRAWER               */}
            {/* ========================================================================= */}
            {dossierEmployee && (
              <EmployeeAttendanceDossierModal
                employee={dossierEmployee}
                onClose={() => setDossierEmployee(null)}
                attendance={attendance}
                upsertAttendance={upsertAttendance}
                company={company}
                leaves={leaves}
                holidays={holidays}
                roster={roster}
                shifts={shifts}
                branches={branches}
                getScheduledShiftForDate={getScheduledShiftForDate}
                evaluatePunctuality={evaluatePunctuality}
                onInspectPunch={(emp, rec, date) => setInspectRecord({ emp, rec, date })}
                onRegularizePunch={canWriteAttendance ? (emp, date, rec) => handleOpenRegularize(emp, date, rec) : undefined}
              />
            )}

            {/* ========================================================================= */}
            {/* 5. BIOMETRIC FACE & GPS INSPECTOR DIALOG                                   */}
            {/* ========================================================================= */}
            {inspectRecord && (
              <Dialog open={!!inspectRecord} onOpenChange={() => setInspectRecord(null)}>
                <DialogContent className="max-w-xl rounded-2xl p-6">
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                      <Camera className="h-5 w-5 text-primary" />
                      Biometric Punch & GPS Inspector
                    </DialogTitle>
                    <DialogDescription>
                      Detailed verification proof for {inspectRecord.emp.name} ({inspectRecord.emp.empCode}) on {inspectRecord.date}
                    </DialogDescription>
                  </DialogHeader>

                  {(() => {
                    const checkInPhoto = inspectRecord.rec?.checkInPhoto || inspectRecord.rec?.photoDataUrl;
                    const checkOutPhoto = inspectRecord.rec?.checkOutPhoto;
                    const hasBothPhotos = !!checkInPhoto && !!checkOutPhoto;
                    const currentPhoto = inspectPhotoTab === "checkOut" && checkOutPhoto ? checkOutPhoto : (checkInPhoto || checkOutPhoto);

                    return (
                      <div className="space-y-4 py-2">
                        {/* Photo Comparison */}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="p-3 rounded-xl bg-muted/40 border border-border text-center space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-muted-foreground">Registered Master Avatar</span>
                              <span className="text-[10px] text-muted-foreground font-mono">KYC Profile</span>
                            </div>
                            <div className="h-36 w-full rounded-lg overflow-hidden bg-background flex items-center justify-center border border-border">
                              {inspectRecord.emp.photoDataUrl ? (
                                <img
                                  src={inspectRecord.emp.photoDataUrl}
                                  alt="Master Profile"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="text-2xl font-bold text-muted-foreground">
                                  {inspectRecord.emp.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                            </div>
                            <Badge variant="outline" className="text-[11px] bg-primary/10 text-primary">
                              Profile Reference
                            </Badge>
                          </div>

                          <div className="p-3 rounded-xl bg-muted/40 border border-border text-center space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-muted-foreground">Live Captured Punch Scan</span>
                              <div className="flex items-center gap-1 bg-background/80 p-0.5 rounded-lg border border-border text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setInspectPhotoTab("checkIn")}
                                  className={`px-2 py-0.5 rounded transition-colors ${inspectPhotoTab === "checkIn" ? "bg-primary text-primary-foreground font-bold shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                                >
                                  In {checkInPhoto ? "📸" : ""}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectPhotoTab("checkOut")}
                                  className={`px-2 py-0.5 rounded transition-colors ${inspectPhotoTab === "checkOut" ? "bg-primary text-primary-foreground font-bold shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                                >
                                  Out {checkOutPhoto ? "📸" : ""}
                                </button>
                              </div>
                            </div>

                            <div className="h-36 w-full rounded-lg overflow-hidden bg-background flex items-center justify-center border border-border">
                              {currentPhoto ? (
                                <img
                                  src={currentPhoto}
                                  alt={`${inspectPhotoTab === "checkOut" ? "Check-Out" : "Check-In"} Face Scan`}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex flex-col items-center justify-center text-center p-3 text-muted-foreground h-full">
                                  <CameraOff className="h-8 w-8 text-muted-foreground/40 mb-1.5" />
                                  <span className="text-xs font-semibold">
                                    {inspectPhotoTab === "checkOut" ? "No Check-Out Photo" : "No Check-In Photo"}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground/70 mt-0.5">
                                    {inspectPhotoTab === "checkOut" ? "No realtime camera frame recorded during clock-out" : "No realtime camera frame recorded during clock-in"}
                                  </span>
                                </div>
                              )}
                            </div>

                            <Badge
                              variant="outline"
                              className={`text-[11px] ${currentPhoto
                                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                  : "bg-muted text-muted-foreground border-border"
                                }`}
                            >
                              {currentPhoto
                                ? `${inspectPhotoTab === "checkOut" ? "Check-Out Punch" : "Check-In Punch"} (${inspectRecord.rec?.similarity ? `${inspectRecord.rec.similarity}% Match` : "Live Verified"})`
                                : `${inspectPhotoTab === "checkOut" ? "No Check-Out Photo" : "No Check-In Photo"}`}
                            </Badge>
                          </div>
                        </div>

                        {/* GPS & Network Telemetry */}
                        <div className="p-3 rounded-xl bg-muted/30 border border-border space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5 text-primary" />
                              GPS Coordinates:
                            </span>
                            <span className="font-mono font-medium">
                              {inspectRecord.rec?.lat ?? 11.305639}, {inspectRecord.rec?.lng ?? 77.703474}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <Building2 className="h-3.5 w-3.5 text-emerald-500" />
                              Branch Geofence:
                            </span>
                            <span className="font-semibold text-emerald-600">
                              Inside HQ Perimeter (38m from epicenter)
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                              Punch Timestamps:
                            </span>
                            <span>
                              In: {inspectRecord.rec?.checkIn || inspectRecord.rec?.clockIn || "—"} | Out: {inspectRecord.rec?.checkOut || inspectRecord.rec?.clockOut || "—"}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <DialogFooter>
                    <Button variant="outline" onClick={() => setInspectRecord(null)}>
                      Close
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}

            {/* ========================================================================= */}
            {/* 5b. DAY PUNCH HISTORY & WORKING HOURS MODAL                                */}
            {/* ========================================================================= */}
            {historyRecord && (
              <Dialog open={!!historyRecord} onOpenChange={() => setHistoryRecord(null)}>
                <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0 rounded-2xl overflow-hidden">
                  {(() => {
                    const { emp, date } = historyRecord;
                    const sameDayRecords = (attendance || []).filter(
                      (a) =>
                        a.date === date &&
                        (a.employeeId === emp.id ||
                          (emp.empCode && a.empCode === emp.empCode) ||
                          a.employeeName === emp.name)
                    );
                    const normalizedRec =
                      sameDayRecords.length > 0
                        ? normalizeDayRecordForFirstLast(sameDayRecords, company)
                        : historyRecord.rec;
                    const resolved = resolveEffectiveRecordPunches(
                      normalizedRec || historyRecord.rec,
                      company,
                      sameDayRecords.length > 0 ? sameDayRecords : historyRecord.rec ? [historyRecord.rec] : []
                    );
                    const allPunches = extractSortedPunchTimes(
                      sameDayRecords.length > 0 ? sameDayRecords : historyRecord.rec ? [historyRecord.rec] : []
                    );
                    const scheduled = getScheduledShiftForDate(emp, date);
                    const punct = evaluatePunctuality(normalizedRec, scheduled, emp, date);
                    const sStartM = parseTimeMinutes(scheduled.shift.start);
                    const sEndM = parseTimeMinutes(scheduled.shift.end);
                    const isOvernight = sStartM >= 0 && sEndM >= 0 && sEndM < sStartM;
                    const hrs = getRecordHours(
                      normalizedRec,
                      scheduled.shift.workingHours ?? company.workingHoursPerDay ?? 8,
                      isOvernight
                    );

                    const effectiveIn = resolved.inTime || normalizedRec?.checkIn || normalizedRec?.clockIn;
                    const effectiveOutRaw = resolved.outTime || normalizedRec?.checkOut || normalizedRec?.clockOut;
                    const effectiveOut = isSyntheticAutoCloseOut(normalizedRec, effectiveOutRaw) ? undefined : effectiveOutRaw;

                    const formatDurationFromMins = (mins: number) => {
                      if (!Number.isFinite(mins) || mins <= 0) return "0m";
                      const h = Math.floor(mins / 60);
                      const m = Math.round(mins % 60);
                      if (h === 0) return `${m}m`;
                      if (m === 0) return `${h}h`;
                      return `${h}h ${m}m`;
                    };

                    const stepHistoryDate = (deltaDays: number) => {
                      const d = new Date(date + "T12:00:00Z");
                      if (isNaN(d.getTime())) return;
                      d.setUTCDate(d.getUTCDate() + deltaDays);
                      setHistoryRecord({ emp, date: d.toISOString().slice(0, 10) });
                    };

                    const isFilo = Boolean(company.firstInLastOutEnabled);
                    const hasMultiplePunches = allPunches.length > 2;
                    const ignoredCount = isFilo && hasMultiplePunches ? allPunches.length - 2 : 0;

                    return (
                      <>
                        <DialogHeader className="p-5 pb-4 border-b border-border bg-muted/20 shrink-0">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-10 w-10 rounded-xl bg-teal-500/15 text-teal-600 dark:text-teal-400 border border-teal-500/25 flex items-center justify-center shrink-0">
                                <History className="h-5 w-5" />
                              </div>
                              <div className="min-w-0">
                                <DialogTitle className="text-base font-bold truncate">
                                  Punch History · {emp.name}
                                </DialogTitle>
                                <DialogDescription className="text-xs flex items-center gap-2 flex-wrap">
                                  <span className="font-mono">{emp.empCode || emp.id}</span>
                                  <span>•</span>
                                  <span>{emp.department || "General"}</span>
                                  <span>•</span>
                                  <span>{scheduled.shift.name || "General"} ({scheduled.shift.start || "09:00"} - {scheduled.shift.end || "18:00"})</span>
                                </DialogDescription>
                              </div>
                            </div>

                            {/* Prev/Next Day Switcher */}
                            <div className="flex items-center gap-1 bg-background border border-border rounded-xl p-1 shrink-0 self-start sm:self-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 rounded-lg"
                                onClick={() => stepHistoryDate(-1)}
                                title="Previous day"
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </Button>
                              <Input
                                type="date"
                                value={date}
                                onChange={(e) => e.target.value && setHistoryRecord({ emp, date: e.target.value })}
                                className="h-7 w-[132px] border-0 bg-transparent text-xs font-semibold p-1 shadow-none focus-visible:ring-0"
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 rounded-lg"
                                onClick={() => stepHistoryDate(1)}
                                title="Next day"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        </DialogHeader>

                        <div className="flex-1 overflow-y-auto p-5 space-y-4">
                          {/* Mode & Status Banner */}
                          <div className={cn(
                            "flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs",
                            isFilo
                              ? "bg-primary/5 border-primary/25 text-foreground"
                              : "bg-muted/40 border-border text-foreground"
                          )}>
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className={cn("text-[10px] font-semibold", isFilo ? "bg-primary/10 text-primary border-primary/30" : "")}>
                                {isFilo ? "First IN / Last OUT Active" : "Standard Punch Mode"}
                              </Badge>
                              <span className="text-muted-foreground">
                                {isFilo
                                  ? hasMultiplePunches
                                    ? `${allPunches.length} punches logged — ${ignoredCount} intermediate punch${ignoredCount > 1 ? "es" : ""} ignored.`
                                    : "Only First IN and Last OUT count toward working hours & payroll."
                                  : "Showing recorded daily check-in, check-out & intermediate punches."}
                              </span>
                            </div>
                            <Badge variant="outline" className={cn("text-[11px] font-semibold", punct.color)}>
                              {punct.label}
                            </Badge>
                          </div>

                          {/* KPI Summary Row */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                {isFilo ? "First IN" : "Check-In"}
                              </div>
                              <div className="text-sm font-bold text-foreground mt-0.5">
                                {effectiveIn ? formatTimeWithAmPm(effectiveIn) : "—"}
                              </div>
                            </div>

                            <div className="p-3 rounded-xl border border-sky-500/25 bg-sky-500/5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                                {isFilo ? "Last OUT" : "Check-Out"}
                              </div>
                              <div className="text-sm font-bold text-foreground mt-0.5">
                                {effectiveOut
                                  ? formatTimeWithAmPm(effectiveOut)
                                  : effectiveIn
                                  ? "Working / Active"
                                  : "—"}
                              </div>
                            </div>

                            <div className="p-3 rounded-xl border border-primary/25 bg-primary/5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                                Total Hours Worked
                              </div>
                              <div className="text-sm font-bold text-foreground mt-0.5 flex items-center gap-1.5">
                                <span>{hrs.hoursWorked > 0 ? `${hrs.hoursWorked} hrs` : "0.0 hrs"}</span>
                                {hrs.isActive && (
                                  <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-500/15 text-emerald-600 font-semibold">
                                    Live
                                  </span>
                                )}
                              </div>
                              {hrs.otHours > 0 && (
                                <div className="text-[10px] font-semibold text-emerald-600 mt-0.5">
                                  +{hrs.otHours}h Overtime
                                </div>
                              )}
                            </div>

                            <div className="p-3 rounded-xl border border-border bg-muted/30">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Punches Recorded
                              </div>
                              <div className="text-sm font-bold text-foreground mt-0.5">
                                {allPunches.length} {allPunches.length === 1 ? "Punch" : "Punches"}
                              </div>
                              {ignoredCount > 0 && (
                                <div className="text-[10px] font-medium text-amber-600 mt-0.5">
                                  {ignoredCount} intermediate ignored
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Chronological Punch List */}
                          <div className="rounded-xl border border-border bg-card overflow-hidden">
                            <div className="px-4 py-2.5 bg-muted/40 border-b border-border flex items-center justify-between">
                              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                <Clock className="h-3.5 w-3.5 text-primary" />
                                Chronological Punch Timeline ({date})
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                {allPunches.length > 0 ? `${allPunches.length} event(s)` : "No punches"}
                              </span>
                            </div>

                            {allPunches.length === 0 ? (
                              <div className="p-8 text-center text-muted-foreground space-y-1">
                                <p className="text-sm font-medium">No punch events recorded on {date}</p>
                                <p className="text-xs">Status: {punct.label}</p>
                              </div>
                            ) : (
                              <div className="divide-y divide-border">
                                {allPunches.map((pTime, idx) => {
                                  const isFirst = idx === 0;
                                  const isLast = idx === allPunches.length - 1 && allPunches.length >= 2;
                                  const isIntermediate = !isFirst && !isLast;
                                  const isIgnoredByFilo = isFilo && isIntermediate;

                                  const curM = parsePunchTimeMinutes(pTime);
                                  const prevM = idx > 0 ? parsePunchTimeMinutes(allPunches[idx - 1]) : -1;
                                  const firstM = parsePunchTimeMinutes(allPunches[0]);
                                  const deltaFromPrev =
                                    curM >= 0 && prevM >= 0
                                      ? curM >= prevM
                                        ? curM - prevM
                                        : curM + 1440 - prevM
                                      : 0;
                                  const elapsedFromFirst =
                                    curM >= 0 && firstM >= 0 && idx > 0
                                      ? curM >= firstM
                                        ? curM - firstM
                                        : curM + 1440 - firstM
                                      : 0;

                                  return (
                                    <div
                                      key={`${pTime}-${idx}`}
                                      className={cn(
                                        "px-4 py-3 flex items-center justify-between gap-3 transition-colors",
                                        isIgnoredByFilo ? "bg-muted/20 opacity-75" : "hover:bg-muted/20"
                                      )}
                                    >
                                      <div className="flex items-center gap-3 min-w-0">
                                        <div
                                          className={cn(
                                            "h-7 w-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 border",
                                            isFirst
                                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                                              : isLast
                                              ? "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30"
                                              : isIgnoredByFilo
                                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
                                              : "bg-muted text-muted-foreground border-border"
                                          )}
                                        >
                                          #{idx + 1}
                                        </div>
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className={cn("font-mono text-sm font-bold", isIgnoredByFilo && "line-through text-muted-foreground")}>
                                              {formatTimeWithAmPm(pTime)}
                                            </span>
                                            {isFirst && (
                                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-semibold">
                                                {isFilo ? "First IN · Counted" : "First Punch (IN)"}
                                              </Badge>
                                            )}
                                            {isLast && (
                                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30 font-semibold">
                                                {isFilo ? "Last OUT · Counted" : "Last Punch (OUT)"}
                                              </Badge>
                                            )}
                                            {isIntermediate && (
                                              <Badge
                                                variant="outline"
                                                className={cn(
                                                  "text-[10px] px-1.5 py-0 font-semibold",
                                                  isIgnoredByFilo
                                                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                                    : "bg-muted text-muted-foreground border-border"
                                                )}
                                              >
                                                {isIgnoredByFilo ? "Intermediate · Ignored (FILO)" : "Intermediate Punch"}
                                              </Badge>
                                            )}
                                          </div>
                                          <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-2 flex-wrap">
                                            {idx > 0 && deltaFromPrev > 0 && (
                                              <span>+{formatDurationFromMins(deltaFromPrev)} after previous punch</span>
                                            )}
                                            {isLast && elapsedFromFirst > 0 && (
                                              <>
                                                <span>•</span>
                                                <span className="font-semibold text-foreground">
                                                  Span: {formatDurationFromMins(elapsedFromFirst)}
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                                        {normalizedRec?.source === "BIOMETRIC_TERMINAL" && (
                                          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                            Biometric
                                          </Badge>
                                        )}
                                        {normalizedRec?.faceVerified && (
                                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-sky-500/10 text-sky-600 border-sky-500/20">
                                            Face Verified
                                          </Badge>
                                        )}
                                        {(normalizedRec?.geofenceVerified || normalizedRec?.withinGeofence) && (
                                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                                            GPS
                                          </Badge>
                                        )}
                                        {normalizedRec?.regularized && (
                                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-amber-500/10 text-amber-600 border-amber-500/20">
                                            Regularized
                                          </Badge>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>

                        <DialogFooter className="p-4 px-5 border-t border-border bg-muted/20 shrink-0 flex flex-row items-center justify-between sm:justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                const target = historyRecord;
                                setHistoryRecord(null);
                                if (target) setInspectRecord({ emp: target.emp, rec: normalizedRec, date: target.date });
                              }}
                              className="h-8 text-xs gap-1.5 rounded-lg"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              Inspect Photo / GPS
                            </Button>
                            {canWriteAttendance && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  const target = historyRecord;
                                  setHistoryRecord(null);
                                  if (target) handleOpenRegularize(target.emp, target.date, normalizedRec);
                                }}
                                className="h-8 text-xs gap-1.5 rounded-lg text-amber-600 border-amber-500/30 hover:bg-amber-500/10"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit / Regularize
                              </Button>
                            )}
                          </div>
                          <Button type="button" variant="default" size="sm" onClick={() => setHistoryRecord(null)} className="h-8 text-xs rounded-lg">
                            Close
                          </Button>
                        </DialogFooter>
                      </>
                    );
                  })()}
                </DialogContent>
              </Dialog>
            )}

            {/* ========================================================================= */}
            {/* 6. MANUAL PUNCH & OVERTIME (OT) REGULARIZATION DIALOG                       */}
            {/* ========================================================================= */}
            <Dialog
              open={regularizeDialog.open}
              onOpenChange={(open) => setRegularizeDialog((prev) => ({ ...prev, open }))}
            >
              <DialogContent className="max-w-xl max-h-[75vh] flex flex-col p-0 gap-0 rounded-2xl overflow-hidden">
                <DialogHeader className="p-6 pb-4 shrink-0 border-b border-border/60">
                  <div className="flex items-center justify-between">
                    <DialogTitle className="flex items-center gap-2 text-lg">
                      <Edit3 className="h-5 w-5 text-amber-500" />
                      Manual Attendance & Overtime Editor
                    </DialogTitle>
                    <Badge variant="outline" className="bg-amber-500/10 text-amber-600 border-amber-500/30 text-[11px]">
                      Admin Override
                    </Badge>
                  </div>
                  <DialogDescription className="text-xs">
                    Manually set or adjust Check-In, Check-Out, Overtime (OT) hours, and status. Changes immediately synchronize with Mobile App and Payroll calculation.
                  </DialogDescription>
                </DialogHeader>

                {(() => {
                  const selectedEmp = employees.find((e) => e.id === regularizeDialog.employeeId) || employees[0];
                  const scheduled = selectedEmp ? getScheduledShiftForDate(selectedEmp, regularizeDialog.date) : null;
                  const stdHours = company.workingHoursPerDay || 9;
                  const computed = computeWorkedHours(regularizeDialog.checkIn, regularizeDialog.checkOut, stdHours);

                  return (
                    <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
                      {/* Employee & Date Selectors */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Employee</Label>
                          <Select
                            value={regularizeDialog.employeeId}
                            onValueChange={(val) => {
                              const newEmp = activeEmployees.find((e) => e.id === val);
                              if (newEmp) {
                                handleOpenRegularize(newEmp, regularizeDialog.date);
                              }
                            }}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue placeholder="Select employee" />
                            </SelectTrigger>
                            <SelectContent>
                              {activeEmployees.map((e) => (
                                <SelectItem key={e.id} value={e.id}>
                                  {e.name} ({e.empCode})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Attendance Date</Label>
                          <Input
                            type="date"
                            value={regularizeDialog.date}
                            onChange={(e) => {
                              const newDate = e.target.value;
                              if (selectedEmp) {
                                handleOpenRegularize(selectedEmp, newDate);
                              } else {
                                setRegularizeDialog((p) => ({ ...p, date: newDate }));
                              }
                            }}
                            className="h-9 text-xs"
                          />
                        </div>
                      </div>

                      {/* Shift Context Pill */}
                      {scheduled && (
                        <div className="p-2.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 text-primary" />
                            <div>
                              <span className="font-semibold text-foreground">{scheduled.shift.name || "General Shift"}</span>
                              <span className="text-muted-foreground ml-1.5">
                                ({scheduled.shift.start || "09:00"} - {scheduled.shift.end || "18:00"})
                              </span>
                            </div>
                          </div>
                          <Badge variant="outline" className="text-[10px] bg-primary/5 text-primary border-primary/20">
                            Standard: {stdHours} hrs
                          </Badge>
                        </div>
                      )}

                      {/* Check-In & Check-Out Timings */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-semibold">Check-In Punch Time</Label>
                            <button
                              type="button"
                              onClick={() => setRegularizeDialog((p) => ({ ...p, checkIn: scheduled?.shift.start || "09:00" }))}
                              className="text-[10px] text-primary hover:underline"
                            >
                              Set Shift Start
                            </button>
                          </div>
                          <Input
                            type="time"
                            value={regularizeDialog.checkIn}
                            onChange={(e) => setRegularizeDialog((p) => ({ ...p, checkIn: e.target.value }))}
                            className="h-9 text-xs font-mono font-medium"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-semibold">Check-Out Punch Time</Label>
                            <button
                              type="button"
                              onClick={() => setRegularizeDialog((p) => ({ ...p, checkOut: scheduled?.shift.end || "18:00" }))}
                              className="text-[10px] text-primary hover:underline"
                            >
                              Set Shift End
                            </button>
                          </div>
                          <Input
                            type="time"
                            value={regularizeDialog.checkOut}
                            onChange={(e) => setRegularizeDialog((p) => ({ ...p, checkOut: e.target.value }))}
                            className="h-9 text-xs font-mono font-medium"
                          />
                        </div>
                      </div>

                      {/* Duration & Suggested Overtime Banner */}
                      <div className="p-3 rounded-xl bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent border border-emerald-500/20 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5">
                            <Timer className="h-4 w-4 text-emerald-600" />
                            <span className="font-semibold text-foreground">
                              Calculated Duration:{" "}
                              <strong className="text-emerald-600 font-bold">{computed.hoursWorked} hrs</strong>
                            </span>
                            <span className="text-muted-foreground">({stdHours}h standard shift)</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setRegularizeDialog((p) => ({ ...p, otHours: computed.otHours }))}
                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                          >
                            <Zap className="h-3 w-3 text-amber-500" />
                            <span>Auto-Set OT ({computed.otHours}h)</span>
                          </button>
                        </div>
                      </div>

                      {/* Overtime (OT) Custom Editing & Presets */}
                      <div className="space-y-2 p-3 rounded-xl bg-card border border-border">
                        <div className="flex items-center justify-between">
                          <div>
                            <Label className="text-xs font-semibold flex items-center gap-1.5">
                              <Flame className="h-3.5 w-3.5 text-orange-500" />
                              <span>Manual Overtime (OT Hours)</span>
                            </Label>
                            <p className="text-[11px] text-muted-foreground">
                              Set manual OT hours to credit towards payroll salary calculation.
                            </p>
                          </div>

                          {/* Stepper buttons & Numeric Input */}
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              className="h-8 w-8 rounded-lg"
                              onClick={() =>
                                setRegularizeDialog((p) => ({
                                  ...p,
                                  otHours: Math.max(0, Math.round((Number(p.otHours || 0) - 0.5) * 10) / 10),
                                }))
                              }
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </Button>

                            <Input
                              type="number"
                              step="0.5"
                              min="0"
                              max="24"
                              value={regularizeDialog.otHours}
                              onChange={(e) =>
                                setRegularizeDialog((p) => ({
                                  ...p,
                                  otHours: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                              className="h-8 w-20 text-center font-bold font-mono text-xs rounded-lg"
                            />

                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              className="h-8 w-8 rounded-lg"
                              onClick={() =>
                                setRegularizeDialog((p) => ({
                                  ...p,
                                  otHours: Math.round((Number(p.otHours || 0) + 0.5) * 10) / 10,
                                }))
                              }
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        {/* Quick Preset OT Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-muted-foreground uppercase font-semibold mr-1">Quick OT:</span>
                          {[0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setRegularizeDialog((p) => ({ ...p, otHours: preset }))}
                              className={`text-[11px] px-2 py-0.5 rounded-lg border transition-all ${regularizeDialog.otHours === preset
                                  ? "bg-amber-500 text-amber-950 font-bold border-amber-500 shadow-xs"
                                  : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground border-border"
                                }`}
                            >
                              {preset === 0 ? "0h" : `+${preset}h`}
                            </button>
                          ))}
                          {computed.otHours > 0 && ![0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0].includes(computed.otHours) && (
                            <button
                              type="button"
                              onClick={() => setRegularizeDialog((p) => ({ ...p, otHours: computed.otHours }))}
                              className="text-[11px] px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold border border-emerald-500/30"
                            >
                              Auto: +{computed.otHours}h
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Status Override & Reason */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Attendance Status Override</Label>
                          <Select
                            value={regularizeDialog.status}
                            onValueChange={(val: any) => setRegularizeDialog((p) => ({ ...p, status: val }))}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="present">Present (Full Day)</SelectItem>
                              <SelectItem value="half-day">Half-Day Session</SelectItem>
                              <SelectItem value="late">Late Check-In</SelectItem>
                              <SelectItem value="leave">Paid Leave (PL)</SelectItem>
                              <SelectItem value="informed_leave">Informed Leave (IL / Loss of Pay)</SelectItem>
                              <SelectItem value="absent">Absent / No Punch</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Reason for Action</Label>
                          <Select
                            value={regularizeDialog.reason}
                            onValueChange={(val) => setRegularizeDialog((p) => ({ ...p, reason: val }))}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Manual Administrative Edit">Manual Administrative Edit</SelectItem>
                              <SelectItem value="Approved Overtime Shift">Approved Overtime Shift</SelectItem>
                              <SelectItem value="On-Duty Client Visit">On-Duty Client Visit</SelectItem>
                              <SelectItem value="Outdoor Sales / Field Duty">Outdoor Sales / Field Duty</SelectItem>
                              <SelectItem value="Biometric App / Phone Glitch">Biometric App / Phone Glitch</SelectItem>
                              <SelectItem value="Forgot to Punch In / Out">Forgot to Punch In / Out</SelectItem>
                              <SelectItem value="Emergency Half-Day Permission">Emergency Half-Day Permission</SelectItem>
                              <SelectItem value="Late Coming Authorized">Late Coming Authorized</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Admin Audit Notes */}
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold">Administrative Remarks & Notes</Label>
                        <Textarea
                          placeholder="Optional administrative note or approval reference..."
                          value={regularizeDialog.note}
                          onChange={(e) => setRegularizeDialog((p) => ({ ...p, note: e.target.value }))}
                          rows={2}
                          className="text-xs"
                        />
                      </div>
                    </div>
                  );
                })()}

                <DialogFooter className="p-4 px-6 shrink-0 border-t border-border/60 bg-muted/20 flex flex-row items-center justify-between sm:justify-between w-full">
                  <Button variant="outline" size="sm" onClick={() => setRegularizeDialog((p) => ({ ...p, open: false }))}>
                    Cancel
                  </Button>
                  <div className="flex items-center gap-2">
                    <TooltipProvider delayDuration={100}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            className="h-9 w-9 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted border border-border/70 transition-colors cursor-pointer"
                            aria-label="Summary preview"
                          >
                            <Info className="h-4 w-4 text-primary" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          align="end"
                          className="z-[70] max-w-xs p-3 space-y-2 text-xs bg-popover text-popover-foreground border border-border shadow-2xl rounded-xl"
                        >
                          <div className="flex items-center justify-between font-semibold border-b border-border/60 pb-1.5 gap-2">
                            <span className="text-foreground">Summary Preview</span>
                            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px] uppercase font-bold">
                              {regularizeDialog.status}
                            </Badge>
                          </div>
                          <div className="text-xs text-foreground/90 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">Punches:</span>
                              <span className="font-semibold">
                                {formatTimeWithAmPm(regularizeDialog.checkIn) || regularizeDialog.checkIn || "—"} to {formatTimeWithAmPm(regularizeDialog.checkOut) || regularizeDialog.checkOut || "—"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">Overtime:</span>
                              <span className="font-semibold text-emerald-600">+{regularizeDialog.otHours || 0} hrs</span>
                            </div>
                          </div>
                          <div className="text-[10px] text-muted-foreground pt-1.5 border-t border-border/40 leading-relaxed">
                            ✓ Reflects immediately across Attendance live tables, Dossiers, Mobile App logs, and Payroll Overtime calculations.
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>

                    <Button
                      onClick={handleSaveRegularization}
                      className="bg-primary text-primary-foreground font-semibold gap-1.5"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Save Punch & OT</span>
                    </Button>
                  </div>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* ========================================================================= */}
            {/* 7. BIOMETRIC DEVICE REGISTRATION / EDIT MODAL                             */}
            {/* ========================================================================= */}
            <Dialog open={isDeviceModalOpen} onOpenChange={setIsDeviceModalOpen}>
              <DialogContent className="max-w-md rounded-2xl p-6">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-lg">
                    <Cpu className="h-5 w-5 text-primary" />
                    {editingDevice ? "Edit Biometric Terminal" : "Register Biometric Terminal"}
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    Configure physical BioMax, eSSL, or ZKTeco machines to stream punches directly into DynamoDB.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3.5 py-2 text-sm">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Device Serial Number (SN) *</Label>
                    <Input
                      placeholder="e.g. NFZ8235301513 or CLK99201"
                      value={deviceForm.serialNumber}
                      onChange={(e) => setDeviceForm((p) => ({ ...p, serialNumber: e.target.value }))}
                      className="h-9 text-xs font-mono font-bold"
                    />
                    <p className="text-[10px] text-muted-foreground">
                      Found on the back of the device or in Admin Menu → System Info → Device Info.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Terminal Friendly Name</Label>
                    <Input
                      placeholder="e.g. Main Reception BioMax / Factory Gate 1"
                      value={deviceForm.name}
                      onChange={(e) => setDeviceForm((p) => ({ ...p, name: e.target.value }))}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold">Assigned Branch</Label>
                      <Select
                        value={deviceForm.branchId}
                        onValueChange={(val) => setDeviceForm((p) => ({ ...p, branchId: val }))}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue placeholder="Branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {(company.branches || [{ id: "br-hq", name: "Head Office" }]).map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold">Hardware Status</Label>
                      <Select
                        value={deviceForm.status}
                        onValueChange={(val: any) => setDeviceForm((p) => ({ ...p, status: val }))}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ONLINE">ONLINE (Active)</SelectItem>
                          <SelectItem value="OFFLINE">OFFLINE (Standby)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Hardware Model</Label>
                    <Select
                      value={deviceForm.model}
                      onValueChange={(val) => setDeviceForm((p) => ({ ...p, model: val }))}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="BioMax / eSSL ADMS SpeedFace">BioMax / eSSL ADMS SpeedFace</SelectItem>
                        <SelectItem value="eSSL SilkBio-101TC Face & Finger">eSSL SilkBio-101TC Face & Finger</SelectItem>
                        <SelectItem value="BioMax N-K50 Fingerprint & RFID">BioMax N-K50 Fingerprint & RFID</SelectItem>
                        <SelectItem value="ZKTeco uFace800 Multi-Biometric">ZKTeco uFace800 Multi-Biometric</SelectItem>
                        <SelectItem value="Universal ADMS / iClock Protocol">Universal ADMS / iClock Protocol</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <DialogFooter className="gap-2 sm:gap-0">
                  <Button variant="outline" onClick={() => setIsDeviceModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button onClick={handleSaveDevice} className="bg-primary text-primary-foreground font-semibold gap-1.5">
                    <Check className="h-4 w-4" />
                    <span>{editingDevice ? "Save Changes" : "Register Device"}</span>
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* ========================================================================= */}
            {/* 8. HARDWARE CONNECTION BRIDGE & DRIVERS MODAL (JSZIP AGENT & ADMS PUSH)   */}
            {/* ========================================================================= */}
            <HardwareBridgeModal
              isOpen={isBridgeModalOpen || isGuideOpen || isAgentGuideOpen}
              onClose={() => {
                setIsBridgeModalOpen(false);
                setIsGuideOpen(false);
                setIsAgentGuideOpen(false);
              }}
              devices={devices}
              companyName={company.name || "Head Office"}
            />

            {/* ========================================================================= */}
            {/* 9. UNIVERSAL CLOUD-NATIVE BIOMETRIC USB INGESTION & MATRIX ENGINE (AWS)    */}
            {/* ========================================================================= */}
            <UniversalUsbUploadModal
              isOpen={isUsbUploadModalOpen}
              onClose={() => setIsUsbUploadModalOpen(false)}
              onSuccessSave={() => {
                handleLiveSync(false);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}

// =========================================================================
// EMPLOYEE ATTENDANCE DOSSIER COMPONENT (Full Details View with Filters)
// =========================================================================
interface EmployeeAttendanceDossierProps {
  employee: Employee;
  onClose: () => void;
  attendance: AttendanceRecord[];
  upsertAttendance: (r: AttendanceRecord) => void;
  company: any;
  leaves: any[];
  holidays: any[];
  roster: any[];
  shifts: ShiftType[];
  branches: any[];
  getScheduledShiftForDate: (emp: Employee, dateStr: string) => any;
  evaluatePunctuality: (rec: any, scheduled: any, emp: Employee, dateStr: string) => any;
  onInspectPunch: (emp: Employee, rec: any, date: string) => void;
  onRegularizePunch?: (emp: Employee, date: string, rec?: AttendanceRecord) => void;
}

function EmployeeAttendanceDossierModal({
  employee,
  onClose,
  attendance,
  upsertAttendance,
  company,
  leaves,
  holidays,
  roster,
  shifts,
  branches,
  getScheduledShiftForDate,
  evaluatePunctuality,
  onInspectPunch,
  onRegularizePunch,
}: EmployeeAttendanceDossierProps) {
  // Date Range Presets
  const [dateRangePreset, setDateRangePreset] = useState<
    "this_month" | "last_month" | "last_3_months" | "ytd" | "custom"
  >("this_month");

  const [customStartDate, setCustomStartDate] = useState<string>(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10)
  );
  const [customEndDate, setCustomEndDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );

  // Filters within Employee Dossier
  const [statusFilter, setStatusFilter] = useState("all");
  const [punctualityFilter, setPunctualityFilter] = useState("all");
  const [activeTab, setActiveTab] = useState<"table" | "calendar">("table");
  const [dossierTab, setDossierTab] = useState<"attendance" | "earned-leave">("attendance");

  // Calculate Start & End Date based on Preset
  const { startDate, endDate } = useMemo(() => {
    const today = new Date();
    if (dateRangePreset === "this_month") {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: today.toISOString().slice(0, 10),
      };
    }
    if (dateRangePreset === "last_month") {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const end = new Date(today.getFullYear(), today.getMonth(), 0);
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
      };
    }
    if (dateRangePreset === "last_3_months") {
      const start = new Date(today.getFullYear(), today.getMonth() - 3, 1);
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: today.toISOString().slice(0, 10),
      };
    }
    if (dateRangePreset === "ytd") {
      const start = new Date(today.getFullYear(), 0, 1);
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: today.toISOString().slice(0, 10),
      };
    }
    return {
      startDate: customStartDate,
      endDate: customEndDate,
    };
  }, [dateRangePreset, customStartDate, customEndDate]);

  // Generate All Days in the Selected Date Range
  const daysInRange = useMemo(() => {
    const days: string[] = [];
    let curr = new Date(startDate);
    const end = new Date(endDate);

    while (curr <= end) {
      days.push(curr.toISOString().slice(0, 10));
      curr.setDate(curr.getDate() + 1);
    }
    return days.reverse(); // Most recent first
  }, [startDate, endDate]);

  // Build Full Chronological History for this Employee
  const employeeHistory = useMemo(() => {
    return daysInRange.map((dateStr) => {
      const dayRecords = attendance.filter(
        (a) =>
          (a.employeeId === employee.id || (employee.empCode && a.empCode === employee.empCode) || a.employeeName === employee.name) &&
          a.date === dateStr
      );
      const rec = normalizeDayRecordForFirstLast(dayRecords, company);
      const scheduled = getScheduledShiftForDate(employee, dateStr);
      const punctuality = evaluatePunctuality(rec, scheduled, employee, dateStr);

      return {
        dateStr,
        dayName: new Date(dateStr).toLocaleDateString("en-US", { weekday: "short" }),
        rec,
        scheduled,
        punctuality,
      };
    });
  }, [daysInRange, attendance, employee, company, getScheduledShiftForDate, evaluatePunctuality]);

  // Filtered History
  const filteredHistory = useMemo(() => {
    return employeeHistory.filter(({ punctuality, rec }) => {
      if (statusFilter !== "all" && punctuality.status !== statusFilter) return false;

      if (punctualityFilter !== "all") {
        if (punctualityFilter === "on_time" && punctuality.label !== "On Time") return false;
        if (punctualityFilter === "grace" && !punctuality.label.includes("Grace")) return false;
        if (punctualityFilter === "late" && punctuality.status !== "late") return false;
        if (punctualityFilter === "overtime" && (!rec?.otHours || rec.otHours <= 0)) return false;
      }

      return true;
    });
  }, [employeeHistory, statusFilter, punctualityFilter]);

  // Dossier Summary KPIs
  const dossierKPIs = useMemo(() => {
    let totalDays = employeeHistory.length;
    let presentDays = 0;
    let onTimeDays = 0;
    let graceDays = 0;
    let lateDays = 0;
    let halfDays = 0;
    let leaveDays = 0;
    let absentDays = 0;
    let totalHours = 0;
    let totalOT = 0;

    employeeHistory.forEach(({ rec, punctuality, scheduled }) => {
      if (punctuality.status === "present") {
        presentDays++;
        if (punctuality.label.includes("Grace")) graceDays++;
        else onTimeDays++;
      } else if (punctuality.status === "late") {
        presentDays++;
        lateDays++;
      } else if (punctuality.status === "half-day") {
        halfDays++;
      } else if (punctuality.status === "informed_leave") {
        // Excused Loss of Pay - separate from unexcused absence
      } else if (punctuality.status === "leave") {
        leaveDays++;
      } else if (punctuality.status === "absent") {
        absentDays++;
      }

      const recH = getRecordHours(rec, scheduled?.shift?.workingHours ?? company.workingHoursPerDay ?? 8);
      totalHours += recH.hoursWorked;
      totalOT += recH.otHours;
    });

    const rate = totalDays > 0 ? Math.round(((presentDays + halfDays * 0.5) / totalDays) * 100) : 0;

    return {
      totalDays,
      presentDays,
      onTimeDays,
      graceDays,
      lateDays,
      halfDays,
      leaveDays,
      absentDays,
      totalHours: Math.round(totalHours * 10) / 10,
      totalOT: Math.round(totalOT * 10) / 10,
      rate,
    };
  }, [employeeHistory]);

  const assignedBranchIds = getEmployeeBranchIds(employee);
  const assignedBranches = (branches || []).filter((b) => assignedBranchIds.includes(b.id));
  const assignedBranch = assignedBranches[0] || branches[0];
  const assignedShift = shifts.find((s) => s.id === employee.shiftId) || shifts[0];

  // Export Single Employee Statement
  const handleExportStatement = () => {
    const headers = [
      "Date",
      "Day",
      "Shift",
      "Check-In",
      "Check-Out",
      "Hours Worked",
      "OT Hours",
      "Status",
      "Punctuality",
      "Face Verified",
      "GPS Verified",
      "Remarks / Notes",
    ];

    const csvRows = [headers.join(",")];

    filteredHistory.forEach(({ dateStr, dayName, scheduled, rec, punctuality }) => {
      const stdH = scheduled?.shift?.workingHours ?? company.workingHoursPerDay ?? 8;
      const recH = getRecordHours(rec, stdH);
      const row = [
        `"${dateStr}"`,
        `"${dayName}"`,
        `"${scheduled?.shift?.name || "General"}"`,
        `"${rec?.checkIn || rec?.clockIn || "-"}"`,
        `"${rec?.checkOut || rec?.clockOut || "-"}"`,
        recH.hoursWorked,
        recH.otHours,
        `"${getExportAttendanceStatus(punctuality)}"`,
        `"${punctuality.label}"`,
        rec?.faceVerified ? "Yes" : "No",
        rec?.geofenceVerified || rec?.withinGeofence ? "Yes" : "No",
        `"${rec?.regularizedReason || rec?.note || ""}"`,
      ];
      csvRows.push(row.join(","));
    });

    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `attendance_dossier_${employee.empCode}_${startDate}_to_${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Dossier statement exported for ${employee.name}`);
  };

  return (
    <Dialog open={true} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto rounded-3xl p-6 sm:p-8 space-y-6">
        {/* Header: Employee Profile & Quick Details */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-6">
          <div className="flex items-center gap-4">
            <div className="relative">
              {employee.photoDataUrl ? (
                <img
                  src={employee.photoDataUrl}
                  alt={employee.name}
                  className="h-16 w-16 rounded-2xl object-cover border-2 border-primary/30 shadow-md"
                />
              ) : (
                <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary font-bold text-xl flex items-center justify-center border-2 border-primary/20">
                  {employee.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 p-1 bg-background rounded-full shadow">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
              </span>
            </div>

            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-2xl font-bold">{employee.name}</h2>
                <EmploymentTypeBadge type={employee.employmentType} size="sm" />
                <Badge variant="outline" className="font-mono text-xs px-2 py-0.5">
                  {employee.empCode}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {employee.designation || "Team Member"} • {employee.department || "General"}
              </p>

              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground mt-1.5">
                <span className="flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-primary" />
                  {assignedBranches.length > 0
                    ? assignedBranches.map((b) => b.name).join(", ")
                    : (assignedBranch?.name || "Head Office")}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-amber-500" />
                  {assignedShift?.name || "General"} ({assignedShift?.start || "09:00"} - {assignedShift?.end || "18:00"})
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Timer className="h-3.5 w-3.5 text-emerald-500" />
                  Grace: {employee.graceTime || assignedShift?.graceTime || "15"}m
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleExportStatement}
              className="gap-1.5 rounded-xl text-xs h-9"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Dossier</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={onClose}
              className="rounded-xl text-xs h-9"
            >
              Close
            </Button>
          </div>
        </div>

        {/* Dossier Sub-Navigation Bar */}
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <Button
            size="sm"
            variant={dossierTab === "attendance" ? "default" : "outline"}
            onClick={() => setDossierTab("attendance")}
            className="text-xs h-9 rounded-xl font-semibold gap-1.5"
          >
            <Clock className="h-4 w-4" />
            <span>Attendance & Punch Log</span>
          </Button>

          {isLeavePolicyEnabled(company, "EL") && (
            <Button
              size="sm"
              variant={dossierTab === "earned-leave" ? "default" : "outline"}
              onClick={() => setDossierTab("earned-leave")}
              className="text-xs h-9 rounded-xl font-semibold gap-1.5"
            >
              <Coins className="h-4 w-4 text-amber-500" />
              <span>Earned Leave & Encashment</span>
              <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0 font-bold">
                {employee.leaveBalances?.EL ?? 15} EL
              </Badge>
            </Button>
          )}
        </div>

        {dossierTab === "earned-leave" && isLeavePolicyEnabled(company, "EL") ? (
          <EmployeeLeaveEncashmentView employee={employee} />
        ) : (
          <>
            {/* Date Range Presets & Filter Ribbon */}
            <div className="space-y-3 bg-muted/30 p-4 rounded-2xl border border-border">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground mr-1">Time Range:</span>
                  <Button
                    size="sm"
                    variant={dateRangePreset === "this_month" ? "default" : "outline"}
                    className="h-8 rounded-lg text-xs"
                    onClick={() => setDateRangePreset("this_month")}
                  >
                    This Month
                  </Button>
                  <Button
                    size="sm"
                    variant={dateRangePreset === "last_month" ? "default" : "outline"}
                    className="h-8 rounded-lg text-xs"
                    onClick={() => setDateRangePreset("last_month")}
                  >
                    Last Month
                  </Button>
                  <Button
                    size="sm"
                    variant={dateRangePreset === "last_3_months" ? "default" : "outline"}
                    className="h-8 rounded-lg text-xs"
                    onClick={() => setDateRangePreset("last_3_months")}
                  >
                    Last 3 Months
                  </Button>
                  <Button
                    size="sm"
                    variant={dateRangePreset === "ytd" ? "default" : "outline"}
                    className="h-8 rounded-lg text-xs"
                    onClick={() => setDateRangePreset("ytd")}
                  >
                    Year to Date
                  </Button>
                  <Button
                    size="sm"
                    variant={dateRangePreset === "custom" ? "default" : "outline"}
                    className="h-8 rounded-lg text-xs"
                    onClick={() => setDateRangePreset("custom")}
                  >
                    Custom Range
                  </Button>
                </div>

                {/* Custom Date Range Pickers */}
                {dateRangePreset === "custom" && (
                  <div className="flex items-center gap-2 text-xs">
                    <Input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="h-8 w-auto text-xs"
                    />
                    <span>to</span>
                    <Input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="h-8 w-auto text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Sub Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/60">
                <div>
                  <Label className="text-[11px] text-muted-foreground mb-1 block">Status Filter</Label>
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger
                      className={cn(
                        "h-8 text-xs rounded-lg transition-all",
                        statusFilter !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="All Statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      <SelectItem value="present">Present Only</SelectItem>
                      <SelectItem value="late">Late Check-Ins Only</SelectItem>
                      <SelectItem value="half-day">Half-Day Only</SelectItem>
                      <SelectItem value="leave">Leaves Only</SelectItem>
                      <SelectItem value="absent">Absents Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-[11px] text-muted-foreground mb-1 block">Punctuality Filter</Label>
                  <Select value={punctualityFilter} onValueChange={setPunctualityFilter}>
                    <SelectTrigger
                      className={cn(
                        "h-8 text-xs rounded-lg transition-all",
                        punctualityFilter !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <SelectValue placeholder="All Punctuality" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Arrivals</SelectItem>
                      <SelectItem value="on_time">On-Time (Before Shift Start)</SelectItem>
                      <SelectItem value="grace">Within Grace Period</SelectItem>
                      <SelectItem value="late">Grace Exceeded (Late)</SelectItem>
                      <SelectItem value="overtime">Overtime Days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-end justify-end">
                  <span className="text-xs text-muted-foreground">
                    Showing <strong>{filteredHistory.length}</strong> records ({startDate} to {endDate})
                  </span>
                </div>
              </div>
            </div>

            {/* Performance KPI Cards for the Selected Range */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              <Card className="rounded-xl border-border bg-card/60 p-3 shadow-xs">
                <div className="text-[11px] font-medium text-muted-foreground">Days in Period</div>
                <div className="text-xl font-bold font-display mt-0.5">{dossierKPIs.totalDays}</div>
              </Card>

              <Card className="rounded-xl border-emerald-500/20 bg-emerald-500/5 p-3 shadow-xs">
                <div className="text-[11px] font-medium text-emerald-600">Present Days</div>
                <div className="text-xl font-bold font-display text-emerald-600 mt-0.5">
                  {dossierKPIs.presentDays} <span className="text-xs font-normal text-muted-foreground">({dossierKPIs.rate}%)</span>
                </div>
              </Card>

              <Card className="rounded-xl border-orange-500/20 bg-orange-500/5 p-3 shadow-xs">
                <div className="text-[11px] font-medium text-orange-600">Late Arrivals</div>
                <div className="text-xl font-bold font-display text-orange-600 mt-0.5">{dossierKPIs.lateDays}</div>
              </Card>

              <Card className="rounded-xl border-amber-500/20 bg-amber-500/5 p-3 shadow-xs">
                <div className="text-[11px] font-medium text-amber-600">Half-Days</div>
                <div className="text-xl font-bold font-display text-amber-600 mt-0.5">{dossierKPIs.halfDays}</div>
              </Card>

              <Card className="rounded-xl border-blue-500/20 bg-blue-500/5 p-3 shadow-xs">
                <div className="text-[11px] font-medium text-blue-600">Approved Leaves</div>
                <div className="text-xl font-bold font-display text-blue-600 mt-0.5">{dossierKPIs.leaveDays}</div>
              </Card>

              <Card className="rounded-xl border-primary/20 bg-primary/5 p-3 shadow-xs">
                <div className="text-[11px] font-medium text-primary">Hours / OT</div>
                <div className="text-xl font-bold font-display text-primary mt-0.5">
                  {dossierKPIs.totalHours}h <span className="text-xs font-normal text-emerald-600">(+{dossierKPIs.totalOT}h)</span>
                </div>
              </Card>
            </div>

            {/* Detailed History Table */}
            <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b border-border uppercase tracking-wider text-muted-foreground">
                    <tr className="text-left">
                      <th className="p-3 font-semibold">Date & Day</th>
                      <th className="p-3 font-semibold">Shift Schedule</th>
                      <th className="p-3 font-semibold">Check-In Punch</th>
                      <th className="p-3 font-semibold">Check-Out Punch</th>
                      <th className="p-3 font-semibold">Hours / OT</th>
                      <th className="p-3 font-semibold">Punctuality Status</th>
                      <th className="p-3 font-semibold text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredHistory.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-muted-foreground">
                          No attendance records found matching the applied filter criteria.
                        </td>
                      </tr>
                    ) : (
                      filteredHistory.map(({ dateStr, dayName, scheduled, rec, punctuality }) => (
                        <tr key={dateStr} className="hover:bg-muted/20 transition-colors">
                          <td className="p-3">
                            <div className="font-semibold text-foreground">{dateStr}</div>
                            <div className="text-[11px] text-muted-foreground">{dayName}</div>
                          </td>

                          <td className="p-3">
                            <div className="font-medium text-foreground">{scheduled.shift.name || "General"}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {scheduled.shift.start || "09:00"} - {scheduled.shift.end || "18:00"}
                            </div>
                          </td>

                          <td className="p-3">
                            {rec?.checkIn || rec?.clockIn ? (
                              <div className="space-y-0.5">
                                <div className="font-semibold text-sm text-foreground">
                                  <span>{formatTimeWithAmPm(rec.checkIn || rec.clockIn)}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  {rec.faceVerified && (
                                    <span className="text-[10px] bg-primary/10 text-primary px-1 rounded">Face</span>
                                  )}
                                  {(rec.geofenceVerified || rec.withinGeofence) && (
                                    <span className="text-[10px] bg-emerald-500/10 text-emerald-600 px-1 rounded">GPS</span>
                                  )}
                                  {rec.regularized && (
                                    <span className="text-[10px] bg-amber-500/10 text-amber-600 px-1 rounded">Manual</span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>

                          <td className="p-3">
                            {(() => {
                              const isMissedOut = Boolean(
                                rec?.isMissedCheckout ||
                                (rec?.clockOut === "22:00" && (rec?.isAutoClosed || (rec as any)?.autoCloseReason)) ||
                                ((!rec?.checkOut && !rec?.clockOut) && (rec?.checkIn || rec?.clockIn) && dateStr < new Date().toISOString().slice(0, 10))
                              );
                              const hasValidOut = (rec?.checkOut || rec?.clockOut) && !isMissedOut;

                              if (hasValidOut) {
                                return (
                                  <div className="space-y-0.5">
                                    <div className="font-semibold text-sm text-foreground">
                                      {formatTimeWithAmPm(rec?.checkOut || rec?.clockOut)}
                                    </div>
                                    <div className="flex items-center gap-1">
                                      {(rec?.faceVerified || rec?.checkOutPhoto) && (
                                        <span className="text-[10px] bg-primary/10 text-primary px-1 rounded">Face</span>
                                      )}
                                    </div>
                                  </div>
                                );
                              }

                              if (isMissedOut) {
                                return (
                                  <div className="space-y-0.5">
                                    <div className="font-semibold text-sm text-muted-foreground">—</div>
                                    <span className="text-[10px] bg-amber-500/10 text-amber-600 px-1.5 py-0.5 rounded border border-amber-500/20 font-medium">
                                      Missed Out
                                    </span>
                                  </div>
                                );
                              }

                              if (rec?.checkIn || rec?.clockIn) {
                                return (
                                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 select-none">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
                                    <span>Working</span>
                                  </div>
                                );
                              }

                              return <span className="text-muted-foreground">—</span>;
                            })()}
                          </td>

                          <td className="p-3">
                            {(() => {
                              const hrs = getRecordHours(rec, scheduled?.shift?.workingHours ?? company.workingHoursPerDay ?? 8);
                              return (
                                <>
                                  <div className="font-medium">
                                    {hrs.hoursWorked > 0 ? `${hrs.hoursWorked}h` : "0h"}
                                  </div>
                                  {hrs.otHours > 0 ? (
                                    <div className="text-[11px] text-emerald-600 font-semibold">+{hrs.otHours}h OT</div>
                                  ) : null}
                                </>
                              );
                            })()}
                          </td>

                          <td className="p-3">
                            {(() => {
                              const isAdvanced = typeof window !== "undefined" && localStorage.getItem("swift_attendance_advanced_punctuality") === "true";
                              return isAdvanced ? (
                                <>
                                  <Badge variant="outline" className={`px-2 py-0.5 text-xs font-semibold ${punctuality.color}`}>
                                    {punctuality.label}
                                  </Badge>
                                  {rec?.regularizedReason && (
                                    <div className="text-[10px] text-muted-foreground mt-0.5 truncate max-w-[150px]">
                                      {rec.regularizedReason}
                                    </div>
                                  )}
                                </>
                              ) : (
                                (() => {
                                  const basic = getBasicPunctuality(punctuality);
                                  return (
                                    <Badge variant="outline" className={`px-2 py-0.5 text-xs font-semibold ${basic.color}`}>
                                      {basic.label}
                                    </Badge>
                                  );
                                })()
                              );
                            })()}
                          </td>

                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onRegularizePunch?.(employee, dateStr, rec)}
                                className="h-7 text-xs rounded-lg gap-1 text-amber-600 hover:text-amber-700 hover:bg-amber-500/10 border-amber-500/30"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Edit</span>
                              </Button>

                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onInspectPunch(employee, rec, dateStr)}
                                className="h-7 text-xs rounded-lg gap-1"
                              >
                                <Camera className="h-3.5 w-3.5 text-primary" />
                                <span>Inspect</span>
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
