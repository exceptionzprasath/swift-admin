import React, { useMemo, useState } from "react";
import {
  useStore,
  isActiveEmployee,
  type AttendanceRecord,
  type Employee,
  type ShiftType,
} from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import { resolveEffectiveRecordPunches, computeSafePunchDurationAndOt, isSyntheticAutoCloseOut, parsePunchTimeMinutes } from "@/lib/punch-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RestDayWorkApprovalHub } from "./RestDayWorkApprovalHub";
import { cn } from "@/lib/utils";
import {
  Clock,
  CalendarCheck,
  Search,
  Check,
  X,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  AlertCircle,
  Eye,
  CheckCheck,
  IndianRupee,
  Sparkles,
  RotateCcw,
  SlidersHorizontal,
  MapPin,
  ScanFace,
  CheckCircle2,
  XCircle,
  ArrowRight,
  FileCheck2,
} from "lucide-react";
import { toast } from "sonner";

interface OtApprovalsHubProps {
  getScheduledShiftForDate: (
    emp: Employee,
    dateStr: string
  ) => { shift: Partial<ShiftType>; isWeeklyOff: boolean; isHoliday: boolean; holidayName?: string };
  onInspectRecord?: (data: { emp: Employee; rec?: AttendanceRecord; date: string }) => void;
}

export interface DateWiseOtRecord {
  id: string; // AttendanceRecord.id
  rec: AttendanceRecord;
  emp: Employee;
  dateStr: string; // "YYYY-MM-DD"
  dayOfWeek: string;
  checkIn: string;
  checkOut: string;
  shiftName: string;
  shiftTimings: string;
  workedHours: number;
  rawOtHours: number;
  otApprovedHours: number;
  hourlyRate: number;
  estimatedOtPay: number;
  status: "pending" | "approved" | "rejected";
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  isRestDayWork?: boolean;
}

export const OtApprovalsHub: React.FC<OtApprovalsHubProps> = ({
  getScheduledShiftForDate,
  onInspectRecord,
}) => {
  const {
    employees: rawEmployees,
    attendance: rawAttendance,
    company,
    payrolls,
    addPayroll,
    currentUser,
    setCompany,
    saveAllCompanySettings,
    approveOtRecord,
    rejectOtRecord,
    resetOtRecord,
  } = useStore();
  const { user } = useAuth();
  const { canViewEmployeeRecord } = useActiveRolePermissions();

  const [isOtSettingsOpen, setIsOtSettingsOpen] = useState(false);
  const [savingOtSettings, setSavingOtSettings] = useState(false);

  const employees = useMemo(
    () => (rawEmployees || []).filter((e) => isActiveEmployee(e) && canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );
  const attendance = useMemo(
    () => (rawAttendance || []).filter((a) => canViewEmployeeRecord(a)),
    [rawAttendance, canViewEmployeeRecord]
  );

  // Main Sub-Tab: "overtime" vs "rest-day"
  const [subTab, setSubTab] = useState<"overtime" | "rest-day">("overtime");

  // Period Mode: "month" vs "custom" range
  const [periodMode, setPeriodMode] = useState<"month" | "custom">("month");
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [rangeFromDate, setRangeFromDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [rangeToDate, setRangeToDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });

  // Filters for Overtime Sub-Tab
  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [dateFilterFrom, setDateFilterFrom] = useState("");
  const [dateFilterTo, setDateFilterTo] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Per-record custom edited hours state: map of attendanceId -> hours
  const [customHoursMap, setCustomHoursMap] = useState<Record<string, number>>({});

  // Inspect Modal Target
  const [inspectTarget, setInspectTarget] = useState<DateWiseOtRecord | null>(null);

  // Departments list
  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department?.trim()) set.add(e.department.trim());
    });
    return Array.from(set).sort();
  }, [employees]);

  // Compute DATE-WISE Overtime Records for selectedMonth
  const dateWiseOtRecords = useMemo(() => {
    const list: DateWiseOtRecord[] = [];
    const otMult = company.otMultiplier || 2;

    employees.forEach((emp) => {
      if (emp.otEnabled === false) return;

      const empShift = company.shifts?.find((s) => s.id === emp.shiftId);
      const wd = empShift?.workingDaysPerMonth ?? company.workingDaysPerMonth ?? 26;
      const stdH = empShift?.workingHours ?? company.workingHoursPerDay ?? 8;

      const fixedGross = emp.fixedSalary ?? emp.basic ?? emp.salary ?? 0;
      const hourlyRate = fixedGross > 0 ? fixedGross / (wd * stdH) : 0;

      // Filter attendance records in active period (monthly or custom From/To date range)
      const monthAtt = (attendance || []).filter((a) => {
        if (!a || !a.date) return false;
        const matchesEmp =
          a.employeeId === emp.id ||
          (emp.empCode && (a.empCode === emp.empCode || a.employeeId === emp.empCode)) ||
          (a.employeeName && emp.name && a.employeeName.trim().toLowerCase() === emp.name.trim().toLowerCase());
        if (!matchesEmp) return false;
        if (periodMode === "custom") {
          if (rangeFromDate && a.date < rangeFromDate) return false;
          if (rangeToDate && a.date > rangeToDate) return false;
          return true;
        }
        return a.date.startsWith(selectedMonth);
      });

      const dayMap = new Map<string, AttendanceRecord[]>();
      monthAtt.forEach((a) => {
        const arr = dayMap.get(a.date) || [];
        arr.push(a);
        dayMap.set(a.date, arr);
      });

      const normalizedMonthAtt = Array.from(dayMap.values()).map((dayRecs) => {
        const base = dayRecs[0];
        if (!company.firstInLastOutEnabled) return base;
        const resolved = resolveEffectiveRecordPunches(base, company, dayRecs);
        return {
          ...base,
          checkIn: resolved.inTime ?? base.checkIn,
          clockIn: resolved.inTime ?? base.clockIn,
          checkOut: resolved.outTime ?? base.checkOut,
          clockOut: resolved.outTime ?? base.clockOut,
        };
      });

      const nowLocal = new Date();
      const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, "0")}-${String(nowLocal.getDate()).padStart(2, "0")}`;

      normalizedMonthAtt.forEach((a) => {
        const stLower = String(a.status || "").toLowerCase().trim();
        if (stLower === "absent" || stLower === "leave" || stLower === "informed_leave" || stLower === "il") {
          return;
        }
        const inTime = a.checkIn || a.clockIn;
        const rawOut = a.checkOut || a.clockOut;
        const isSynthetic22 = isSyntheticAutoCloseOut(a, rawOut);
        const outTime = isSynthetic22 ? undefined : rawOut;
        const isPastMissedOut = Boolean(inTime && !outTime && a.date && a.date < todayLocalStr && !a.regularized);
        if (isSynthetic22 || a.isMissedCheckout || isPastMissedOut) {
          return;
        }

        const scheduled = getScheduledShiftForDate(emp, a.date);
        const sStartM = parsePunchTimeMinutes(scheduled.shift?.start || empShift?.start);
        const sEndM = parsePunchTimeMinutes(scheduled.shift?.end || empShift?.end);
        const isOvernightShift = sStartM >= 0 && sEndM >= 0 && sEndM < sStartM;
        const effectiveStdH = Number(scheduled.shift?.workingHours ?? stdH) || 8;

        let dayOt = 0;
        let workedH = 0;

        if (inTime && outTime) {
          const calc = computeSafePunchDurationAndOt(inTime, outTime, effectiveStdH, isOvernightShift);
          workedH = calc.hoursWorked;
          dayOt = calc.otHours;
          if (!company.firstInLastOutEnabled && a.otHours !== undefined && a.otHours !== null) {
            dayOt = Number(a.otHours) || 0;
          }
        } else if (!inTime && !outTime && a.hoursWorked) {
          workedH = Number(a.hoursWorked) || 0;
          dayOt = a.otHours !== undefined && a.otHours !== null
            ? Number(a.otHours) || 0
            : workedH > effectiveStdH ? Math.round((workedH - effectiveStdH) * 10) / 10 : 0;
        }

        const isSun = a.date && new Date(a.date + "T12:00:00Z").getUTCDay() === 0;
        const isRest = Boolean(isSun || a.isRestDayWork);

        // Include if this date has OT hours or explicit otStatus
        if (dayOt > 0 || a.otStatus || (isRest && workedH > 0)) {
          const effectiveRawOt = dayOt > 0 ? dayOt : Math.max(0, workedH - effectiveStdH);
          if (effectiveRawOt <= 0 && !a.otStatus) return;
          const shiftName = scheduled.shift?.name || emp.shift || "General Shift";
          const shiftTimings =
            scheduled.shift?.start && scheduled.shift?.end
              ? `${scheduled.shift.start} - ${scheduled.shift.end}`
              : "09:00 - 18:00";

          const status: "pending" | "approved" | "rejected" =
            a.otStatus === "approved"
              ? "approved"
              : a.otStatus === "rejected"
              ? "rejected"
              : "pending";

          const customHours = customHoursMap[a.id];
          const approvedHours =
            customHours !== undefined
              ? customHours
              : a.otApprovedHours !== undefined
              ? a.otApprovedHours
              : status === "rejected"
              ? 0
              : effectiveRawOt;

          const estimatedOtPay = Math.round(hourlyRate * approvedHours * otMult);

          const dObj = new Date(a.date + "T12:00:00Z");
          const dayOfWeek = dObj.toLocaleDateString("en-US", { weekday: "short" });

          list.push({
            id: a.id,
            rec: a,
            emp,
            dateStr: a.date,
            dayOfWeek,
            checkIn: inTime || "—",
            checkOut: outTime || "—",
            shiftName,
            shiftTimings,
            workedHours: workedH || a.hoursWorked || 0,
            rawOtHours: effectiveRawOt,
            otApprovedHours: approvedHours,
            hourlyRate: Math.round(hourlyRate),
            estimatedOtPay,
            status,
            approvedBy: a.otApprovedBy,
            approvedAt: a.otApprovedAt,
            rejectionReason: a.otRejectionReason,
            isRestDayWork: isRest,
          });
        }
      });
    });

    // Sort: newest date first, then by employee name
    return list.sort((a, b) => {
      const cmpDate = b.dateStr.localeCompare(a.dateStr);
      if (cmpDate !== 0) return cmpDate;
      return a.emp.name.localeCompare(b.emp.name);
    });
  }, [employees, attendance, company, selectedMonth, periodMode, rangeFromDate, rangeToDate, customHoursMap, getScheduledShiftForDate]);

  // Filtered Date-wise OT Records
  const filteredRecords = useMemo(() => {
    return dateWiseOtRecords.filter((item) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const mName = item.emp.name?.toLowerCase().includes(q);
        const mCode = item.emp.empCode?.toLowerCase().includes(q);
        const mDept = item.emp.department?.toLowerCase().includes(q);
        const mDate = item.dateStr.includes(q);
        if (!mName && !mCode && !mDept && !mDate) return false;
      }
      if (departmentFilter !== "all" && item.emp.department !== departmentFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (dateFilterFrom && item.dateStr < dateFilterFrom) return false;
      if (dateFilterTo && item.dateStr > dateFilterTo) return false;
      return true;
    });
  }, [dateWiseOtRecords, searchQuery, departmentFilter, statusFilter, dateFilterFrom, dateFilterTo]);

  // KPI Summary Counts
  const otCounts = useMemo(() => {
    let pendingCount = 0;
    let pendingHours = 0;
    let approvedCount = 0;
    let approvedHours = 0;
    let totalLiability = 0;

    dateWiseOtRecords.forEach((r) => {
      if (r.status === "pending") {
        pendingCount++;
        pendingHours += r.rawOtHours;
      } else if (r.status === "approved") {
        approvedCount++;
        approvedHours += r.otApprovedHours;
      }
      if (r.status !== "rejected") {
        totalLiability += r.estimatedOtPay;
      }
    });

    return {
      totalLogs: dateWiseOtRecords.length,
      pendingCount,
      pendingHours: Math.round(pendingHours * 10) / 10,
      approvedCount,
      approvedHours: Math.round(approvedHours * 10) / 10,
      totalLiability,
    };
  }, [dateWiseOtRecords]);

  // Rest Day Records Pending Count
  const pendingRestDayCount = useMemo(() => {
    return (attendance || []).filter((a) => {
      if (!a || !a.date || (!a.checkIn && !a.clockIn && !a.isRestDayWork)) return false;
      const isSun = new Date(a.date + "T12:00:00Z").getUTCDay() === 0;
      return (isSun || a.isRestDayWork) && a.restDayWorkStatus !== "approved" && a.restDayWorkStatus !== "rejected";
    }).length;
  }, [attendance]);

  // Month Navigator Handlers
  const handlePrevMonth = () => {
    const [y, m] = selectedMonth.split("-").map(Number);
    const d = new Date(y, m - 2, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const handleNextMonth = () => {
    const [y, m] = selectedMonth.split("-").map(Number);
    const d = new Date(y, m, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const handleThisMonth = () => {
    const now = new Date();
    setPeriodMode("month");
    setSelectedMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  };

  const monthDisplayName = useMemo(() => {
    const [y, m] = selectedMonth.split("-").map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }, [selectedMonth]);

  // Sync total approved OT hours for an employee to payroll run
  const syncPayrollForEmp = (empId: string, empCode?: string, empName?: string) => {
    const monthApprovedSum = (attendance || [])
      .filter((a) => (a.employeeId === empId || (empCode && a.empCode === empCode)) && a.date.startsWith(selectedMonth))
      .reduce((sum, a) => {
        if (a.otStatus === "approved") {
          return sum + (a.otApprovedHours ?? a.otHours ?? 0);
        }
        return sum;
      }, 0);

    addPayroll({
      id: `pay-${empId}-${selectedMonth}`,
      employeeId: empId,
      empCode: empCode,
      employeeName: empName,
      month: monthDisplayName,
      daysWorked: 26,
      otHours: Math.round(monthApprovedSum * 10) / 10,
      incentive: 0,
      shiftDays: 26,
      loan: 0,
      advance: 0,
      bonus: 0,
      computed: {} as any,
      overrideData: { otApprovedHours: Math.round(monthApprovedSum * 10) / 10, otStatus: "approved" },
      createdAt: new Date().toISOString(),
    });
  };

  // Handle Approve Date-Wise OT Record
  const handleApproveDate = async (item: DateWiseOtRecord, defaultHrs?: number) => {
    const customH = customHoursMap[item.id];
    const hrs = customH !== undefined ? customH : defaultHrs !== undefined ? defaultHrs : item.rawOtHours;
    await approveOtRecord(item.id, hrs, currentUser?.name || user?.name || "Admin");
    syncPayrollForEmp(item.emp.id, item.emp.empCode, item.emp.name);
    toast.success(`Approved ${hrs}h overtime for ${item.emp.name} on ${item.dateStr}`);
  };

  // Handle Decline Date-Wise OT Record
  const handleRejectDate = async (item: DateWiseOtRecord, reason?: string) => {
    await rejectOtRecord(item.id, reason || "Declined by Admin", currentUser?.name || user?.name || "Admin");
    syncPayrollForEmp(item.emp.id, item.emp.empCode, item.emp.name);
    toast.info(`Declined overtime for ${item.emp.name} on ${item.dateStr}`);
  };

  // Handle Reset Date-Wise OT Record to Pending
  const handleResetDate = async (item: DateWiseOtRecord) => {
    await resetOtRecord(item.id);
    syncPayrollForEmp(item.emp.id, item.emp.empCode, item.emp.name);
    toast.info(`Reset overtime status to Pending for ${item.emp.name} on ${item.dateStr}`);
  };

  // Bulk Actions
  const handleApproveSelected = async () => {
    if (selectedIds.length === 0) return;
    const selectedRecords = dateWiseOtRecords.filter((r) => selectedIds.includes(r.id));
    for (const r of selectedRecords) {
      const customH = customHoursMap[r.id];
      const hrs = customH !== undefined ? customH : r.rawOtHours;
      await approveOtRecord(r.id, hrs, currentUser?.name || user?.name || "Admin");
      syncPayrollForEmp(r.emp.id, r.emp.empCode, r.emp.name);
    }
    toast.success(`Approved overtime for ${selectedRecords.length} record(s)!`);
    setSelectedIds([]);
  };

  const handleDeclineSelected = async () => {
    if (selectedIds.length === 0) return;
    const selectedRecords = dateWiseOtRecords.filter((r) => selectedIds.includes(r.id));
    for (const r of selectedRecords) {
      await rejectOtRecord(r.id, "Declined in Bulk by Admin", currentUser?.name || user?.name || "Admin");
      syncPayrollForEmp(r.emp.id, r.emp.empCode, r.emp.name);
    }
    toast.info(`Declined overtime for ${selectedRecords.length} record(s).`);
    setSelectedIds([]);
  };

  const handleApproveAllPending = async () => {
    const pendingList = dateWiseOtRecords.filter((r) => r.status === "pending");
    if (pendingList.length === 0) return;
    for (const r of pendingList) {
      const customH = customHoursMap[r.id];
      const hrs = customH !== undefined ? customH : r.rawOtHours;
      await approveOtRecord(r.id, hrs, currentUser?.name || user?.name || "Admin");
      syncPayrollForEmp(r.emp.id, r.emp.empCode, r.emp.name);
    }
    toast.success(`Approved all ${pendingList.length} pending overtime record(s)!`);
  };

  return (
    <div className="space-y-4">
      {/* 1. TOP CONTROLS & SUB-NAVIGATOR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-3 rounded-2xl border border-border shadow-xs">
        {/* Segmented Sub-View Toggle (OT vs Rest Day Work) */}
        <div className="flex items-center gap-1.5 bg-muted/60 p-1 rounded-xl border border-primary/30 shadow-xs shadow-primary/5">
          <button
            type="button"
            onClick={() => setSubTab("overtime")}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
              subTab === "overtime"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Clock className="w-3.5 h-3.5 text-primary" />
            <span>Overtime (OT) Approvals</span>
            {otCounts.pendingCount > 0 && (
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold">
                {otCounts.pendingCount}
              </Badge>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab("rest-day")}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
              subTab === "rest-day"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CalendarCheck className="w-3.5 h-3.5 text-indigo-500" />
            <span>Rest Day &amp; Holiday Work</span>
            {pendingRestDayCount > 0 && (
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold">
                {pendingRestDayCount}
              </Badge>
            )}
          </button>
        </div>

        {/* Month / Custom Date Range Selector for OT Requests */}
        {subTab === "overtime" && (
          <div className="flex flex-wrap items-center gap-1.5">
            {periodMode === "month" ? (
              <div className="flex items-center bg-background border border-border rounded-xl p-0.5 shadow-2xs">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handlePrevMonth}
                  className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <span className="text-xs font-bold px-2.5 min-w-[125px] text-center text-foreground">
                  {monthDisplayName}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleNextMonth}
                  className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 bg-background border border-primary/40 rounded-xl px-2.5 h-8 shadow-2xs ring-1 ring-primary/15">
                <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="text-[11px] font-semibold text-muted-foreground">From:</span>
                <input
                  type="date"
                  value={rangeFromDate}
                  max={rangeToDate || undefined}
                  onChange={(e) => setRangeFromDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-foreground focus:outline-none cursor-pointer"
                  title="Custom start date"
                />
                <span className="text-xs text-muted-foreground font-bold px-0.5">→</span>
                <span className="text-[11px] font-semibold text-muted-foreground">To:</span>
                <input
                  type="date"
                  value={rangeToDate}
                  min={rangeFromDate || undefined}
                  onChange={(e) => setRangeToDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-foreground focus:outline-none cursor-pointer"
                  title="Custom end date"
                />
              </div>
            )}

            <Button
              variant={periodMode === "month" ? "default" : "outline"}
              size="sm"
              onClick={handleThisMonth}
              className={cn(
                "h-8 px-2.5 text-xs font-semibold rounded-xl cursor-pointer",
                periodMode === "month"
                  ? "bg-primary/10 text-primary hover:bg-primary/20 border border-primary/30 shadow-none"
                  : "text-primary border-primary/30 hover:bg-primary/5"
              )}
            >
              This Month
            </Button>

            <Button
              variant={periodMode === "custom" ? "default" : "outline"}
              size="sm"
              onClick={() => setPeriodMode((prev) => (prev === "custom" ? "month" : "custom"))}
              className={cn(
                "h-8 px-2.5 text-xs font-semibold rounded-xl gap-1 cursor-pointer",
                periodMode === "custom"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-foreground border-border hover:bg-muted/60"
              )}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              <span>Custom Range</span>
            </Button>
          </div>
        )}
      </div>

      {/* SUB-VIEW 1: DATE-WISE OVERTIME (OT) APPROVALS */}
      {subTab === "overtime" && (
        <div className="space-y-4">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Pending Requests */}
            <div
              onClick={() => setStatusFilter("pending")}
              className={cn(
                "flex items-center justify-between p-3.5 rounded-xl bg-card border shadow-xs cursor-pointer transition-all",
                statusFilter === "pending"
                  ? "border-amber-500 ring-1 ring-amber-500/20 bg-amber-500/10"
                  : "border-amber-500/30 hover:border-amber-500/60"
              )}
            >
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400 block">Pending OT Dates</span>
                <span className="text-lg font-bold text-amber-600 dark:text-amber-400">
                  {otCounts.pendingCount} <span className="text-xs font-normal text-muted-foreground">({otCounts.pendingHours}h)</span>
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-amber-500/15 flex items-center justify-center text-amber-600">
                <Clock className="h-4 w-4" />
              </div>
            </div>

            {/* Approved OT */}
            <div
              onClick={() => setStatusFilter("approved")}
              className={cn(
                "flex items-center justify-between p-3.5 rounded-xl bg-card border shadow-xs cursor-pointer transition-all",
                statusFilter === "approved"
                  ? "border-emerald-500 ring-1 ring-emerald-500/20 bg-emerald-500/10"
                  : "border-emerald-500/30 hover:border-emerald-500/60"
              )}
            >
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 block">Approved OT Dates</span>
                <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  {otCounts.approvedCount} <span className="text-xs font-normal text-muted-foreground">({otCounts.approvedHours}h)</span>
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-emerald-500/15 flex items-center justify-center text-emerald-600">
                <Check className="h-4 w-4" />
              </div>
            </div>

            {/* Estimated Pay Liability */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-card border border-primary/40 shadow-xs">
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-muted-foreground block">Estimated OT Pay</span>
                <span className="text-lg font-bold text-primary">
                  ₹{otCounts.totalLiability.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                <IndianRupee className="h-4 w-4" />
              </div>
            </div>

            {/* Multiplier Policy */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-card border border-border shadow-xs">
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-muted-foreground block">OT Multiplier Rate</span>
                <span className="text-lg font-bold text-foreground">
                  {company.otMultiplier ?? 2.0}× <span className="text-xs font-normal text-muted-foreground">Base Hourly</span>
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsOtSettingsOpen(true)}
                className="h-8 text-xs rounded-xl gap-1.5 border-primary/30 text-primary hover:bg-primary/5 shadow-2xs cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                <span>Configure</span>
              </Button>
            </div>
          </div>

          {/* Filters & Action Bar */}
          <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto flex-1">
              {/* Search */}
              <div className="relative w-full sm:w-64">
                <Search className={cn("absolute left-2.5 top-2.5 h-3.5 w-3.5 transition-colors", searchQuery.trim() ? "text-primary" : "text-muted-foreground")} />
                <Input
                  placeholder="Search staff, emp code, date..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={cn(
                    "pl-8 pr-7 h-8 text-xs rounded-xl transition-all",
                    searchQuery.trim()
                      ? "bg-primary/10 border-primary/50 text-foreground font-medium ring-1 ring-primary/25 shadow-2xs"
                      : "bg-background"
                  )}
                />
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Department */}
              <Select value={departmentFilter} onValueChange={setDepartmentFilter}>
                <SelectTrigger
                  className={cn(
                    "h-8 text-xs rounded-xl w-36 transition-all",
                    departmentFilter !== "all"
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

              {/* Custom Date Range Filter (From & To Date) */}
              <div className={cn(
                "flex flex-wrap items-center gap-1.5 border rounded-xl px-2.5 min-h-[2rem] py-1 shadow-2xs transition-all",
                (dateFilterFrom || dateFilterTo) ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25" : "bg-background border-border"
              )}>
                <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">From:</span>
                <input
                  type="date"
                  value={dateFilterFrom}
                  max={dateFilterTo || undefined}
                  onChange={(e) => setDateFilterFrom(e.target.value)}
                  className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer"
                  title="Filter OT records from this date"
                />
                <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap pl-1">To:</span>
                <input
                  type="date"
                  value={dateFilterTo}
                  min={dateFilterFrom || undefined}
                  onChange={(e) => setDateFilterTo(e.target.value)}
                  className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer"
                  title="Filter OT records up to this date"
                />
                {(dateFilterFrom || dateFilterTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateFilterFrom("");
                      setDateFilterTo("");
                    }}
                    className="text-muted-foreground hover:text-foreground cursor-pointer ml-1"
                    title="Clear date filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-1 bg-muted/50 p-0.5 rounded-xl">
                {(["all", "pending", "approved", "rejected"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      "px-2.5 py-1 text-xs rounded-lg font-medium capitalize transition-all cursor-pointer",
                      statusFilter === st
                        ? "bg-background text-foreground font-bold shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {st === "all" ? `All (${dateWiseOtRecords.length})` : st === "rejected" ? "Declined" : `${st.charAt(0).toUpperCase() + st.slice(1)}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Reset Filters */}
              {(searchQuery.trim() || departmentFilter !== "all" || statusFilter !== "all" || dateFilterFrom || dateFilterTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setDepartmentFilter("all");
                    setStatusFilter("all");
                    setDateFilterFrom("");
                    setDateFilterTo("");
                  }}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive font-semibold px-2 py-1 rounded-lg hover:bg-destructive/10 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset Filters</span>
                </button>
              )}

              {/* Approve All Pending button */}
              {otCounts.pendingCount > 0 && selectedIds.length === 0 && (
                <Button
                  size="sm"
                  onClick={handleApproveAllPending}
                  className="h-8 px-3 text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 shadow-xs cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Approve All Pending ({otCounts.pendingCount})</span>
                </Button>
              )}
            </div>
          </div>

          {/* Bulk Action Bar (When selected) */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-card border-2 border-primary/40 rounded-2xl shadow-xs animate-in fade-in">
              <div className="flex items-center gap-2.5">
                <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">
                  {selectedIds.length}
                </div>
                <span className="text-xs font-bold text-foreground">
                  {selectedIds.length} OT date record{selectedIds.length > 1 ? "s" : ""} selected for bulk action
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={handleApproveSelected}
                  className="h-8 px-3 text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 shadow-xs cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Approve Selected ({selectedIds.length})</span>
                </Button>
                <Button
                  size="sm"
                  onClick={handleDeclineSelected}
                  variant="outline"
                  className="h-8 px-3 text-xs rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold gap-1.5 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Decline Selected</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedIds([])}
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground rounded-xl cursor-pointer"
                >
                  Clear Selection
                </Button>
              </div>
            </div>
          )}

          {/* Redesigned Date-Wise Overtime Approval Table */}
          <div className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-muted/40 text-muted-foreground font-semibold text-[11px] uppercase tracking-wider border-b border-border/80">
                  <tr>
                    <th className="w-10 px-3.5 py-3.5 text-center">
                      <Checkbox
                        checked={
                          filteredRecords.length > 0 &&
                          filteredRecords.every((r) => selectedIds.includes(r.id))
                            ? true
                            : filteredRecords.some((r) => selectedIds.includes(r.id))
                            ? "indeterminate"
                            : false
                        }
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setSelectedIds(filteredRecords.map((r) => r.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                        className="rounded-md cursor-pointer"
                      />
                    </th>
                    <th className="px-3.5 py-3.5">Date</th>
                    <th className="px-3.5 py-3.5">Employee</th>
                    <th className="px-3.5 py-3.5">Shift &amp; Actual Punch</th>
                    <th className="px-3.5 py-3.5">Worked</th>
                    <th className="px-3.5 py-3.5 text-center">Approved OT Hours</th>
                    <th className="px-3.5 py-3.5">Est. OT Pay</th>
                    <th className="px-3.5 py-3.5 text-center">Status / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-16 text-muted-foreground">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Clock className="h-8 w-8 text-muted-foreground/40 stroke-1" />
                          <p className="font-semibold text-sm text-foreground">No overtime records found</p>
                          <p className="text-xs text-muted-foreground max-w-sm">
                            {dateFilterFrom || dateFilterTo
                              ? `No overtime logged between ${dateFilterFrom || "start"} and ${dateFilterTo || "end"}. Try clearing the date filter.`
                              : periodMode === "custom"
                              ? `No employees have logged overtime between ${rangeFromDate || "start"} and ${rangeToDate || "end"}.`
                              : `No employees have logged overtime for ${monthDisplayName}.`}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((item) => {
                      const isSelected = selectedIds.includes(item.id);
                      const currentInputHours =
                        customHoursMap[item.id] !== undefined
                          ? customHoursMap[item.id]
                          : item.otApprovedHours;

                      const formattedDate = new Date(item.dateStr + "T12:00:00Z").toLocaleDateString("en-US", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      });

                      const dayName = new Date(item.dateStr + "T12:00:00Z").toLocaleDateString("en-US", {
                        weekday: "long",
                      });

                      const initials = (item.emp.name || "E")
                        .split(" ")
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase();

                      return (
                        <tr
                          key={item.id}
                          className={cn(
                            "hover:bg-muted/30 transition-colors",
                            isSelected && "bg-primary/5"
                          )}
                        >
                          {/* Checkbox */}
                          <td className="px-3.5 py-3.5 text-center">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={(checked) => {
                                setSelectedIds((prev) =>
                                  checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)
                                );
                              }}
                              className="rounded-md cursor-pointer"
                            />
                          </td>

                          {/* Date & Day */}
                          <td className="px-3.5 py-3.5">
                            <div>
                              <div className="font-semibold text-foreground text-xs">
                                {formattedDate}
                              </div>
                              <div className="text-[11px] text-muted-foreground capitalize mt-0.5">
                                {dayName}
                                {item.isRestDayWork && (
                                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold ml-1.5">
                                    • Rest Day
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Employee */}
                          <td className="px-3.5 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <div className="h-8 w-8 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0 ring-1 ring-primary/20">
                                {initials}
                              </div>
                              <div>
                                <div className="font-bold text-foreground text-xs">
                                  {item.emp.name}
                                </div>
                                <div className="text-[11px] text-muted-foreground mt-0.5">
                                  {item.emp.department || "General"}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Shift & Actual Punch */}
                          <td className="px-3.5 py-3.5">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                <Badge variant="outline" className="text-[10px] font-medium py-0 px-1.5">
                                  {item.shiftName}
                                </Badge>
                              </div>
                              <div className="flex items-center gap-1.5 text-xs font-mono font-medium text-foreground">
                                <span className={item.checkIn !== "—" ? "text-emerald-700 dark:text-emerald-400 font-semibold" : "text-muted-foreground"}>
                                  {item.checkIn}
                                </span>
                                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                                <span className={item.checkOut !== "—" ? "text-indigo-700 dark:text-indigo-400 font-semibold" : "text-muted-foreground"}>
                                  {item.checkOut}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Worked */}
                          <td className="px-3.5 py-3.5">
                            <div className="font-semibold text-foreground text-xs">
                              {item.workedHours} hrs
                            </div>
                          </td>

                          {/* Approved OT Hours Input */}
                          <td className="px-3.5 py-3.5 text-center">
                            <div className="inline-flex items-center gap-1 bg-background border border-border p-1 rounded-xl shadow-2xs">
                              <Input
                                type="number"
                                min={0}
                                max={24}
                                step={0.5}
                                value={currentInputHours}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  setCustomHoursMap((prev) => ({ ...prev, [item.id]: val }));
                                }}
                                className="h-7 w-16 text-center font-bold text-xs p-1 rounded-lg border-0 bg-transparent focus-visible:ring-1"
                              />
                              <span className="text-[10px] font-semibold text-muted-foreground pr-1">
                                hrs
                              </span>
                            </div>
                          </td>

                          {/* Estimated OT Pay */}
                          <td className="px-3.5 py-3.5">
                            <div>
                              <div className="font-bold text-emerald-600 dark:text-emerald-400 text-xs flex items-center">
                                <span>₹{item.estimatedOtPay.toLocaleString("en-IN")}</span>
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                ₹{item.hourlyRate}/h × {company.otMultiplier ?? 2}×
                              </div>
                            </div>
                          </td>

                          {/* Integrated Status & Approval Action */}
                          <td className="px-3.5 py-3.5 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {item.status === "pending" ? (
                                <>
                                  {/* Approve - Tick only */}
                                  <Button
                                    size="icon"
                                    onClick={() => handleApproveDate(item)}
                                    className="h-7 w-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer"
                                    title="Approve Overtime"
                                  >
                                    <Check className="h-4 w-4" />
                                  </Button>

                                  {/* Decline - Cross only */}
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    onClick={() => handleRejectDate(item)}
                                    className="h-7 w-7 rounded-lg border-rose-400/50 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shadow-2xs cursor-pointer"
                                    title="Decline Overtime"
                                  >
                                    <X className="h-4 w-4" />
                                  </Button>
                                </>
                              ) : item.status === "approved" ? (
                                <>
                                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-1 text-[11px] font-semibold py-1 px-2.5">
                                    <Check className="h-3 w-3" />
                                    <span>Approved</span>
                                  </Badge>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => handleResetDate(item)}
                                    className="h-6 w-6 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
                                    title="Reset to Pending"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                  </Button>
                                </>
                              ) : (
                                <>
                                  <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 gap-1 text-[11px] font-semibold py-1 px-2.5">
                                    <X className="h-3 w-3" />
                                    <span>Declined</span>
                                  </Badge>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => handleResetDate(item)}
                                    className="h-6 w-6 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
                                    title="Reset to Pending"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                  </Button>
                                </>
                              )}

                              {/* Inspect Details */}
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setInspectTarget(item)}
                                className="h-7 w-7 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer ml-0.5"
                                title="Inspect Punch & Biometrics"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Punch Details Modal */}
          <Dialog open={Boolean(inspectTarget)} onOpenChange={(open) => !open && setInspectTarget(null)}>
            <DialogContent className="max-w-lg rounded-2xl">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <Clock className="h-5 w-5 text-primary" />
                  <span>Overtime Punch Details</span>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {inspectTarget?.emp.name} ({inspectTarget?.emp.empCode}) • {inspectTarget?.dateStr}
                </DialogDescription>
              </DialogHeader>

              {inspectTarget && (
                <div className="space-y-3.5 text-xs">
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-muted/40 border border-border">
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Scheduled Shift</span>
                      <strong className="text-foreground text-xs">{inspectTarget.shiftName} ({inspectTarget.shiftTimings})</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Worked / Logged OT</span>
                      <strong className="text-foreground text-xs">{inspectTarget.workedHours} hrs (OT: +{inspectTarget.rawOtHours} hrs)</strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border border-border bg-card space-y-1">
                      <span className="text-[11px] font-semibold text-emerald-600 block">Check-In Punch</span>
                      <div className="text-sm font-mono font-bold text-foreground">{inspectTarget.checkIn}</div>
                      {inspectTarget.rec.checkInPhoto && (
                        <div className="mt-2">
                          <img
                            src={inspectTarget.rec.checkInPhoto}
                            alt="Check-in Face"
                            className="h-24 w-full object-cover rounded-lg border border-border"
                          />
                        </div>
                      )}
                    </div>

                    <div className="p-3 rounded-xl border border-border bg-card space-y-1">
                      <span className="text-[11px] font-semibold text-indigo-600 block">Check-Out Punch</span>
                      <div className="text-sm font-mono font-bold text-foreground">{inspectTarget.checkOut}</div>
                      {inspectTarget.rec.checkOutPhoto && (
                        <div className="mt-2">
                          <img
                            src={inspectTarget.rec.checkOutPhoto}
                            alt="Check-out Face"
                            className="h-24 w-full object-cover rounded-lg border border-border"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {inspectTarget.rec.similarity !== undefined && (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-primary/5 border border-primary/20 text-xs">
                      <div className="flex items-center gap-1.5 text-primary font-medium">
                        <ScanFace className="h-4 w-4" />
                        <span>Biometric Face Match Similarity</span>
                      </div>
                      <span className="font-bold text-primary">{inspectTarget.rec.similarity}%</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border">
                    <div>
                      <span className="text-muted-foreground text-[11px] block">Overtime Pay Calculation</span>
                      <span className="font-bold text-sm text-foreground">
                        {inspectTarget.otApprovedHours} hrs × ₹{inspectTarget.hourlyRate}/h × {company.otMultiplier ?? 2}× ={" "}
                        <span className="text-emerald-600">₹{inspectTarget.estimatedOtPay.toLocaleString("en-IN")}</span>
                      </span>
                    </div>
                    <Badge
                      className={cn(
                        inspectTarget.status === "approved"
                          ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30"
                          : inspectTarget.status === "rejected"
                          ? "bg-rose-500/15 text-rose-700 border-rose-500/30"
                          : "bg-amber-500/15 text-amber-700 border-amber-500/30"
                      )}
                    >
                      {inspectTarget.status.toUpperCase()}
                    </Badge>
                  </div>
                </div>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setInspectTarget(null)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* OT Multiplier Settings Dialog */}
          <Dialog open={isOtSettingsOpen} onOpenChange={setIsOtSettingsOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Clock className="h-5 w-5 text-amber-500" />
                  <span>Overtime (OT) Multiplier Settings</span>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Configure company-wide overtime rate multiplier applied when calculating approved overtime pay.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2 text-xs">
                <div className="space-y-2">
                  <Label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span>OT Hourly Pay Multiplier</span>
                    <span className="text-[11px] text-muted-foreground font-normal">Default: 2.0×</span>
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0.5}
                      max={10}
                      step={0.1}
                      value={company.otMultiplier ?? 2}
                      onChange={(e) => {
                        const val = Math.max(0.1, Number(e.target.value) || 2);
                        setCompany({ otMultiplier: val });
                      }}
                      className="font-semibold text-sm w-32"
                    />
                    <span className="text-xs font-bold text-foreground">× Hourly Rate</span>
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground font-medium">Quick Multiplier Presets</Label>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { label: "1.0× (1×)", val: 1 },
                      { label: "1.5× (1.5×)", val: 1.5 },
                      { label: "2.0× (2×)", val: 2 },
                      { label: "2.5× (2.5×)", val: 2.5 },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setCompany({ otMultiplier: preset.val })}
                        className={`py-1.5 px-2 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                          (company.otMultiplier ?? 2) === preset.val
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/40"
                            : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                  <div className="font-semibold text-foreground flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    <span>How OT Pay is Calculated</span>
                  </div>
                  <div className="space-y-1 text-muted-foreground text-[11px] leading-relaxed">
                    <div>
                      1. <strong className="text-foreground">Base Hourly Rate</strong> = Monthly Gross ÷ ({(company.workingDaysPerMonth ?? 26)} Days × {(company.workingHoursPerDay ?? 9)} Hours)
                    </div>
                    <div>
                      2. <strong className="text-foreground">OT Rate / Hour</strong> = Base Hourly Rate × <strong className="text-foreground">{company.otMultiplier ?? 2}×</strong>
                    </div>
                    <div>
                      3. <strong className="text-foreground">Overtime Payout</strong> = Approved OT Hours × OT Rate / Hour
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => setIsOtSettingsOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={async () => {
                    setSavingOtSettings(true);
                    try {
                      await saveAllCompanySettings();
                      toast.success(`OT Multiplier updated to ${company.otMultiplier ?? 2}× & saved to cloud database!`);
                      setIsOtSettingsOpen(false);
                    } catch (e: any) {
                      toast.error("Failed to save OT multiplier: " + (e?.message || e));
                    } finally {
                      setSavingOtSettings(false);
                    }
                  }}
                  disabled={savingOtSettings}
                  className="gap-1.5 bg-primary text-primary-foreground font-semibold"
                >
                  Save Settings
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* SUB-VIEW 2: REST DAY & HOLIDAY WORK APPROVALS */}
      {subTab === "rest-day" && (
        <RestDayWorkApprovalHub
          getScheduledShiftForDate={getScheduledShiftForDate}
          onInspectRecord={onInspectRecord}
        />
      )}
    </div>
  );
};
