import { cn } from "@/lib/utils";
import React, { useMemo, useState } from "react";
import { useStore, isActiveEmployee, type AttendanceRecord, type Employee, type ShiftType } from "@/lib/store";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmploymentTypeBadge } from "@/components/employment-type-badge";
import { Switch } from "@/components/ui/switch";
import {
  Check,
  CheckCircle2,
  XCircle,
  X,
  Clock,
  Search,
  CalendarDays,
  CheckCheck,
  RotateCcw,
  Eye,
  Sparkles,
  UserCheck,
  Users,
  Settings2,
  ShieldCheck,
  ShieldAlert,
  Info,
} from "lucide-react";
import { toast } from "sonner";

interface RestDayWorkApprovalHubProps {
  getScheduledShiftForDate: (
    emp: Employee,
    dateStr: string
  ) => { shift: Partial<ShiftType>; isWeeklyOff: boolean; isHoliday: boolean; holidayName?: string };
  onInspectRecord?: (data: { emp: Employee; rec?: AttendanceRecord; date: string }) => void;
}

export const RestDayWorkApprovalHub: React.FC<RestDayWorkApprovalHubProps> = ({
  getScheduledShiftForDate,
  onInspectRecord,
}) => {
  const {
    employees: rawEmployees,
    attendance: rawAttendance,
    approveRestDayWork,
    rejectRestDayWork,
    upsertAttendance,
    updateEmployee,
    currentUser,
  } = useStore();
  const { canViewEmployeeRecord } = useActiveRolePermissions();

  const employees = useMemo(
    () => (rawEmployees || []).filter((e) => isActiveEmployee(e) && canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );
  const attendance = useMemo(
    () => (rawAttendance || []).filter((a) => canViewEmployeeRecord(a)),
    [rawAttendance, canViewEmployeeRecord]
  );

  const [activeSubTab, setActiveSubTab] = useState<"approvals" | "permissions">("approvals");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilterFrom, setDateFilterFrom] = useState("");
  const [dateFilterTo, setDateFilterTo] = useState("");
  const [customHoursMap, setCustomHoursMap] = useState<Record<string, number>>({});

  // Permissions view states
  const [permissionSearch, setPermissionSearch] = useState("");
  const [permissionFilter, setPermissionFilter] = useState<"all" | "allowed" | "restricted">("all");
  const [departmentFilter, setDepartmentFilter] = useState<string>("all");
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set).sort();
  }, [employees]);

  const permissionStats = useMemo(() => {
    let allowed = 0;
    let restricted = 0;
    employees.forEach((e) => {
      const isAllowed = Boolean(e.allowRestDayWorkAttendance || e.attendanceProfile?.allowRestDayWorkAttendance);
      if (isAllowed) allowed++;
      else restricted++;
    });
    return { total: employees.length, allowed, restricted };
  }, [employees]);

  const filteredEmployeesForPermission = useMemo(() => {
    return employees.filter((emp) => {
      const isAllowed = Boolean(emp.allowRestDayWorkAttendance || emp.attendanceProfile?.allowRestDayWorkAttendance);
      if (permissionFilter === "allowed" && !isAllowed) return false;
      if (permissionFilter === "restricted" && isAllowed) return false;
      if (departmentFilter !== "all" && emp.department !== departmentFilter) return false;
      if (permissionSearch.trim()) {
        const q = permissionSearch.toLowerCase();
        const matchName = (emp.name || "").toLowerCase().includes(q);
        const matchCode = (emp.empCode || "").toLowerCase().includes(q);
        const matchDept = (emp.department || "").toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchDept) return false;
      }
      return true;
    });
  }, [employees, permissionFilter, departmentFilter, permissionSearch]);

  const handleToggleRestDayAttendance = (emp: Employee, newStatus: boolean) => {
    updateEmployee(emp.id, {
      allowRestDayWorkAttendance: newStatus,
      attendanceProfile: emp.attendanceProfile
        ? { ...emp.attendanceProfile, allowRestDayWorkAttendance: newStatus }
        : undefined,
    });
    if (newStatus) {
      toast.success(`Weekly off & holiday attendance ENABLED for ${emp.name}`);
    } else {
      toast.info(`Weekly off & holiday attendance RESTRICTED for ${emp.name}`);
    }
  };

  const handleBulkToggle = (enable: boolean) => {
    const targets = selectedEmpIds.length > 0
      ? filteredEmployeesForPermission.filter((e) => selectedEmpIds.includes(e.id))
      : filteredEmployeesForPermission;

    if (targets.length === 0) {
      toast.error("No employees matching criteria to update");
      return;
    }

    targets.forEach((emp) => {
      updateEmployee(emp.id, {
        allowRestDayWorkAttendance: enable,
        attendanceProfile: emp.attendanceProfile
          ? { ...emp.attendanceProfile, allowRestDayWorkAttendance: enable }
          : undefined,
      });
    });

    toast.success(
      `${enable ? "Enabled" : "Disabled"} Rest Day Attendance for ${targets.length} employee(s)!`
    );
    setSelectedEmpIds([]);
  };

  const restDayRecords = useMemo(() => {
    const list: {
      rec: AttendanceRecord;
      emp: Employee;
      dateStr: string;
      dayTypeLabel: string;
      status: "pending" | "approved" | "rejected";
      workedHours: number;
    }[] = [];

    for (const rec of attendance || []) {
      if (!rec || !rec.date) continue;
      const hasPunch = Boolean(rec.checkIn || rec.clockIn || (rec as any).inTime || rec.isRestDayWork);
      if (!hasPunch) continue;

      const emp = employees.find(
        (e) =>
          e.id === rec.employeeId ||
          (e.empCode && (rec.empCode === e.empCode || rec.employeeId === e.empCode)) ||
          (e.name && rec.employeeName && e.name.trim().toLowerCase() === rec.employeeName.trim().toLowerCase())
      );
      if (!emp) continue;

      const scheduled = getScheduledShiftForDate(emp, rec.date);
      const isSunday = new Date(rec.date + "T12:00:00Z").getUTCDay() === 0;
      const isRest = Boolean(scheduled.isWeeklyOff || isSunday || scheduled.isHoliday || rec.isRestDayWork);
      if (!isRest) continue;

      const dayTypeLabel = scheduled.isHoliday
        ? `Holiday (${scheduled.holidayName || "Public Holiday"})`
        : isSunday
        ? "Sunday (Weekly Off)"
        : "Weekly Off (Roster)";

      const status: "pending" | "approved" | "rejected" =
        rec.restDayWorkStatus === "approved"
          ? "approved"
          : rec.restDayWorkStatus === "rejected"
          ? "rejected"
          : "pending";

      const workedHours = Number(rec.restDayApprovedHours ?? rec.hoursWorked ?? 8) || 8;

      list.push({
        rec,
        emp,
        dateStr: rec.date,
        dayTypeLabel,
        status,
        workedHours,
      });
    }

    return list.sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  }, [attendance, employees, getScheduledShiftForDate]);

  const filteredRecords = useMemo(() => {
    return restDayRecords.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (dateFilterFrom && item.dateStr < dateFilterFrom) return false;
      if (dateFilterTo && item.dateStr > dateFilterTo) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = (item.emp.name || "").toLowerCase().includes(q);
        const matchCode = (item.emp.empCode || "").toLowerCase().includes(q);
        const matchDept = (item.emp.department || "").toLowerCase().includes(q);
        const matchDate = item.dateStr.includes(q);
        if (!matchName && !matchCode && !matchDept && !matchDate) return false;
      }
      return true;
    });
  }, [restDayRecords, statusFilter, searchQuery, dateFilterFrom, dateFilterTo]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of restDayRecords) {
      if (r.status === "pending") pending++;
      else if (r.status === "approved") approved++;
      else if (r.status === "rejected") rejected++;
    }
    return { total: restDayRecords.length, pending, approved, rejected };
  }, [restDayRecords]);

  const handleApproveSingle = async (rec: AttendanceRecord, emp: Employee, defaultHrs: number) => {
    const hrs = customHoursMap[rec.id] !== undefined ? customHoursMap[rec.id] : defaultHrs;
    await approveRestDayWork(rec.id, hrs, currentUser?.name || "Admin");
    toast.success(`Approved ${hrs}h Rest Day work for ${emp.name} on ${rec.date}`);
  };

  const handleRejectSingle = async (rec: AttendanceRecord, emp: Employee) => {
    await rejectRestDayWork(rec.id, "Declined by Admin", currentUser?.name || "Admin");
    toast.info(`Declined Rest Day work for ${emp.name} on ${rec.date}`);
  };

  const handleResetToPending = (rec: AttendanceRecord, emp: Employee) => {
    upsertAttendance({
      ...rec,
      isRestDayWork: true,
      restDayWorkStatus: "pending",
      updatedAt: new Date().toISOString(),
    });
    toast.info(`Reset Rest Day work status to Pending for ${emp.name}`);
  };

  const handleApproveAllPending = async () => {
    const pendingList = restDayRecords.filter((r) => r.status === "pending");
    if (pendingList.length === 0) return;
    for (const item of pendingList) {
      const hrs = customHoursMap[item.rec.id] !== undefined ? customHoursMap[item.rec.id] : item.workedHours;
      await approveRestDayWork(item.rec.id, hrs, currentUser?.name || "Admin");
    }
    toast.success(`Approved all ${pendingList.length} pending Rest Day work record(s)!`);
  };

  return (
    <div className="space-y-4">
      {/* Top Header & Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-3 rounded-2xl border border-border">
        <div className="flex items-center gap-1.5 p-1 bg-muted/60 rounded-xl border border-border/60">
          <button
            type="button"
            onClick={() => setActiveSubTab("approvals")}
            className={cn(
              "inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer",
              activeSubTab === "approvals"
                ? "bg-card text-foreground shadow-xs border border-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <CalendarDays className="h-3.5 w-3.5 text-primary" />
            <span>Rest Day Work Approvals</span>
            {counts.pending > 0 && (
              <Badge className="bg-amber-500 text-white hover:bg-amber-500 text-[10px] px-1.5 py-0 h-4 ml-1">
                {counts.pending} Pending
              </Badge>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("permissions")}
            className={cn(
              "inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer",
              activeSubTab === "permissions"
                ? "bg-card text-foreground shadow-xs border border-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span>Rest Day Attendance Permissions</span>
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 ml-1 bg-emerald-500/10 text-emerald-700 border-emerald-500/30">
              {permissionStats.allowed}/{permissionStats.total} Enabled
            </Badge>
          </button>
        </div>

        {activeSubTab === "approvals" ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveSubTab("permissions")}
            className="h-8 rounded-xl text-xs gap-1.5 border-dashed hover:border-primary text-muted-foreground hover:text-foreground cursor-pointer self-start sm:self-auto"
          >
            <Settings2 className="h-3.5 w-3.5 text-primary" />
            <span>Assign Rest Day Attendance</span>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveSubTab("approvals")}
            className="h-8 rounded-xl text-xs gap-1.5 border-dashed hover:border-primary text-muted-foreground hover:text-foreground cursor-pointer self-start sm:self-auto"
          >
            <CalendarDays className="h-3.5 w-3.5 text-primary" />
            <span>View Rest Day Work Approvals</span>
          </Button>
        )}
      </div>

      {activeSubTab === "approvals" && (
        <>
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
        <Card
          onClick={() => setStatusFilter("all")}
          className={`rounded-xl cursor-pointer transition-all ${
            statusFilter === "all" ? "border-primary ring-1 ring-primary/20 bg-primary/5" : "border-border bg-card"
          }`}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Total Rest Day Logs</div>
              <div className="font-display text-2xl font-bold text-foreground mt-0.5">{counts.total}</div>
            </div>
            <CalendarDays className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>

        <Card
          onClick={() => setStatusFilter("pending")}
          className={`rounded-xl cursor-pointer transition-all ${
            statusFilter === "pending"
              ? "border-amber-500 ring-1 ring-amber-500/20 bg-amber-500/10"
              : "border-amber-500/20 bg-amber-500/5"
          }`}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-amber-700 dark:text-amber-400">Pending Approval</div>
              <div className="font-display text-2xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                {counts.pending}
              </div>
            </div>
            <Clock className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>

        <Card
          onClick={() => setStatusFilter("approved")}
          className={`rounded-xl cursor-pointer transition-all ${
            statusFilter === "approved"
              ? "border-emerald-500 ring-1 ring-emerald-500/20 bg-emerald-500/10"
              : "border-emerald-500/20 bg-emerald-500/5"
          }`}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Approved (Payable)</div>
              <div className="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                {counts.approved}
              </div>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardContent>
        </Card>

        <Card
          onClick={() => setStatusFilter("rejected")}
          className={`rounded-xl cursor-pointer transition-all ${
            statusFilter === "rejected"
              ? "border-rose-500 ring-1 ring-rose-500/20 bg-rose-500/10"
              : "border-rose-500/20 bg-rose-500/5"
          }`}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-rose-700 dark:text-rose-400">Declined</div>
              <div className="font-display text-2xl font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                {counts.rejected}
              </div>
            </div>
            <XCircle className="h-5 w-5 text-rose-500" />
          </CardContent>
        </Card>
      </div>

      {/* Filter & Bulk Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-3.5 rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-72">
            <Search className={cn("absolute left-2.5 top-2.5 h-4 w-4 transition-colors", searchQuery.trim() ? "text-primary" : "text-muted-foreground")} />
            <Input
              placeholder="Search employee, code, dept, or date..."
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

          <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
            <SelectTrigger
              className={cn(
                "h-9 w-44 text-xs rounded-lg transition-all",
                statusFilter !== "all"
                  ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                  : "bg-background"
              )}
            >
              <SelectValue placeholder="Filter by Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Rest Day Records ({counts.total})</SelectItem>
              <SelectItem value="pending">Pending Approval ({counts.pending})</SelectItem>
              <SelectItem value="approved">Approved ({counts.approved})</SelectItem>
              <SelectItem value="rejected">Declined ({counts.rejected})</SelectItem>
            </SelectContent>
          </Select>

          <div
            className={cn(
              "flex flex-wrap items-center gap-1.5 border rounded-lg px-2.5 min-h-[2.25rem] py-1 transition-all",
              dateFilterFrom || dateFilterTo
                ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs"
                : "bg-background border-border"
            )}
          >
            <CalendarDays className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">From:</span>
            <input
              type="date"
              value={dateFilterFrom}
              max={dateFilterTo || undefined}
              onChange={(e) => setDateFilterFrom(e.target.value)}
              className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer"
              title="Filter rest day work from date"
            />
            <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap pl-1">To:</span>
            <input
              type="date"
              value={dateFilterTo}
              min={dateFilterFrom || undefined}
              onChange={(e) => setDateFilterTo(e.target.value)}
              className="bg-transparent text-xs text-foreground focus:outline-none cursor-pointer"
              title="Filter rest day work to date"
            />
            {(dateFilterFrom || dateFilterTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFilterFrom("");
                  setDateFilterTo("");
                }}
                className="text-muted-foreground hover:text-foreground cursor-pointer ml-1"
                title="Clear date range"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {(statusFilter !== "all" || searchQuery.trim() || dateFilterFrom || dateFilterTo) && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setSearchQuery("");
                setDateFilterFrom("");
                setDateFilterTo("");
              }}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive font-medium px-2 py-1 rounded-md hover:bg-destructive/10 transition-colors cursor-pointer animate-in fade-in"
              title="Reset all filters"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {counts.pending > 0 && (
          <Button
            size="sm"
            onClick={handleApproveAllPending}
            className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 text-xs shadow-xs"
          >
            <CheckCheck className="h-4 w-4" />
            <span>Approve All Pending ({counts.pending})</span>
          </Button>
        )}
      </div>

      {/* Rest Day Work Approval Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="p-3.5">Date &amp; Rest Day Type</th>
                <th className="p-3.5">Employee</th>
                <th className="p-3.5">Check-In / Out</th>
                <th className="p-3.5">Approved Hours</th>
                <th className="p-3.5 text-center">Status / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <Sparkles className="h-7 w-7 text-muted-foreground/50" />
                      <div className="font-semibold text-sm text-foreground">No Rest Day Work Records Found</div>
                      <p className="text-xs max-w-md">
                        Whenever an employee punches in on a Sunday, Weekly Off, or Public Holiday, their record appears here for one-click approval or rejection.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRecords.map(({ rec, emp, dateStr, dayTypeLabel, status, workedHours }) => {
                  const currentHrs =
                    customHoursMap[rec.id] !== undefined ? customHoursMap[rec.id] : workedHours;

                  return (
                    <tr key={rec.id} className="hover:bg-muted/25 transition-colors">
                      <td className="p-3.5 whitespace-nowrap">
                        <div className="font-semibold text-foreground">{dateStr}</div>
                        <div className="text-[11px] text-primary font-medium">{dayTypeLabel}</div>
                      </td>

                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">{emp.name}</span>
                          <EmploymentTypeBadge type={emp.employmentType} />
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {emp.empCode} · {emp.department || "General"}
                        </div>
                      </td>

                      <td className="p-3.5 font-mono">
                        <div>
                          In: <strong className="text-foreground">{rec.checkIn || rec.clockIn || "—"}</strong>
                        </div>
                        <div>
                          Out: <strong className="text-foreground">{rec.checkOut || rec.clockOut || "—"}</strong>
                        </div>
                      </td>

                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={currentHrs}
                            onChange={(e) =>
                              setCustomHoursMap((prev) => ({
                                ...prev,
                                [rec.id]: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="h-8 w-20 text-xs font-bold text-center"
                          />
                          <span className="text-muted-foreground text-[11px]">hrs</span>
                        </div>
                      </td>

                      {/* Integrated Status & Approval Action */}
                      <td className="p-3.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          {status === "pending" ? (
                            <>
                              {/* Approve - Tick only */}
                              <Button
                                size="icon"
                                onClick={() => handleApproveSingle(rec, emp, workedHours)}
                                className="h-7 w-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer"
                                title="Approve Rest Day Work"
                              >
                                <Check className="h-4 w-4" />
                              </Button>

                              {/* Decline - Cross only */}
                              <Button
                                size="icon"
                                variant="outline"
                                onClick={() => handleRejectSingle(rec, emp)}
                                className="h-7 w-7 rounded-lg border-rose-400/50 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shadow-2xs cursor-pointer"
                                title="Decline Rest Day Work"
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </>
                          ) : status === "approved" ? (
                            <>
                              <Badge
                                variant="outline"
                                className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30 font-semibold text-[11px] py-1 px-2.5 gap-1"
                              >
                                <Check className="h-3 w-3" />
                                <span>Approved ({rec.restDayApprovedHours ?? workedHours}h)</span>
                              </Badge>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleResetToPending(rec, emp)}
                                className="h-6 w-6 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
                                title="Reset to Pending"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </Button>
                            </>
                          ) : (
                            <>
                              <Badge
                                variant="outline"
                                className="bg-rose-500/10 text-rose-600 border-rose-500/30 font-semibold text-[11px] py-1 px-2.5 gap-1"
                              >
                                <X className="h-3 w-3" />
                                <span>Declined</span>
                              </Badge>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => handleResetToPending(rec, emp)}
                                className="h-6 w-6 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
                                title="Reset to Pending"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </Button>
                            </>
                          )}

                          {onInspectRecord && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => onInspectRecord({ emp, rec, date: dateStr })}
                              className="h-7 w-7 text-primary hover:text-primary/80 rounded-lg cursor-pointer ml-0.5"
                              title="Inspect Biometric / GPS Log"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                          )}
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
    </>
  )}

  {activeSubTab === "permissions" && (
    <div className="space-y-4">
      {/* Info Banner */}
      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex items-start gap-3">
        <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-foreground text-sm">
            Rest Day Attendance Authorization &amp; Weekly Off Work Policy
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Assign and authorize employees who are allowed to punch attendance on scheduled <strong>Weekly Offs</strong> (Sundays / Shift Off days) and <strong>Company Holidays</strong>.
            When disabled, employees are strictly <strong>restricted from clocking in</strong> via their mobile app, biometric kiosk, and manual portal entries on non-working days.
          </p>
        </div>
      </div>

      {/* Permissions KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <Card
          onClick={() => setPermissionFilter("all")}
          className={cn(
            "rounded-xl cursor-pointer transition-all",
            permissionFilter === "all" ? "border-primary ring-1 ring-primary/20 bg-primary/5" : "border-border bg-card"
          )}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Total Active Employees</div>
              <div className="font-display text-2xl font-bold text-foreground mt-0.5">{permissionStats.total}</div>
            </div>
            <Users className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>

        <Card
          onClick={() => setPermissionFilter("allowed")}
          className={cn(
            "rounded-xl cursor-pointer transition-all",
            permissionFilter === "allowed" ? "border-emerald-500 ring-1 ring-emerald-500/20 bg-emerald-500/10" : "border-emerald-500/20 bg-emerald-500/5"
          )}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Weekly Off Punch Allowed</div>
              <div className="font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{permissionStats.allowed}</div>
            </div>
            <ShieldCheck className="h-5 w-5 text-emerald-500" />
          </CardContent>
        </Card>

        <Card
          onClick={() => setPermissionFilter("restricted")}
          className={cn(
            "rounded-xl cursor-pointer transition-all",
            permissionFilter === "restricted" ? "border-amber-500 ring-1 ring-amber-500/20 bg-amber-500/10" : "border-amber-500/20 bg-amber-500/5"
          )}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-amber-700 dark:text-amber-400">Rest Day Punch Restricted</div>
              <div className="font-display text-2xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">{permissionStats.restricted}</div>
            </div>
            <ShieldAlert className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>
      </div>

      {/* Permissions Search & Bulk Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card p-3.5 rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-72">
            <Search className={cn("absolute left-2.5 top-2.5 h-4 w-4 transition-colors", permissionSearch.trim() ? "text-primary" : "text-muted-foreground")} />
            <Input
              placeholder="Search employee, emp code, department..."
              value={permissionSearch}
              onChange={(e) => setPermissionSearch(e.target.value)}
              className={cn(
                "pl-8 pr-8 h-9 text-xs rounded-lg transition-all",
                permissionSearch.trim()
                  ? "bg-primary/10 border-primary/50 text-foreground font-medium ring-1 ring-primary/25 shadow-2xs"
                  : "bg-background"
              )}
            />
            {permissionSearch.trim() && (
              <button
                type="button"
                onClick={() => setPermissionSearch("")}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                title="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <Select value={permissionFilter} onValueChange={(v: any) => setPermissionFilter(v)}>
            <SelectTrigger
              className={cn(
                "h-9 w-44 text-xs rounded-lg transition-all",
                permissionFilter !== "all"
                  ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary"
                  : "bg-background"
              )}
            >
              <SelectValue placeholder="Filter by Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Employees ({permissionStats.total})</SelectItem>
              <SelectItem value="allowed">Allowed ({permissionStats.allowed})</SelectItem>
              <SelectItem value="restricted">Restricted ({permissionStats.restricted})</SelectItem>
            </SelectContent>
          </Select>

          {departments.length > 0 && (
            <Select value={departmentFilter} onValueChange={(v: any) => setDepartmentFilter(v)}>
              <SelectTrigger className="h-9 w-44 text-xs rounded-lg bg-background">
                <SelectValue placeholder="Department" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Departments</SelectItem>
                {departments.map((dept) => (
                  <SelectItem key={dept} value={dept}>
                    {dept}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {(permissionFilter !== "all" || departmentFilter !== "all" || permissionSearch.trim()) && (
            <button
              type="button"
              onClick={() => {
                setPermissionFilter("all");
                setDepartmentFilter("all");
                setPermissionSearch("");
              }}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive font-medium px-2 py-1 rounded-md hover:bg-destructive/10 transition-colors cursor-pointer"
              title="Reset filters"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {selectedEmpIds.length > 0 ? (
            <>
              <Button
                size="sm"
                onClick={() => handleBulkToggle(true)}
                className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Enable Selected ({selectedEmpIds.length})</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleBulkToggle(false)}
                className="h-9 rounded-xl border-amber-500/30 text-amber-700 hover:bg-amber-500/10 font-semibold text-xs gap-1.5 cursor-pointer"
              >
                <ShieldAlert className="h-4 w-4" />
                <span>Restrict Selected ({selectedEmpIds.length})</span>
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleBulkToggle(true)}
                className="h-9 rounded-xl border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 font-semibold text-xs gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span>Enable All Filtered ({filteredEmployeesForPermission.length})</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleBulkToggle(false)}
                className="h-9 rounded-xl border-rose-500/30 text-rose-700 hover:bg-rose-500/10 font-semibold text-xs gap-1.5 cursor-pointer"
              >
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                <span>Disable All Filtered</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Permissions Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="p-3.5 w-10">
                  <input
                    type="checkbox"
                    checked={
                      filteredEmployeesForPermission.length > 0 &&
                      selectedEmpIds.length === filteredEmployeesForPermission.length
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedEmpIds(filteredEmployeesForPermission.map((emp) => emp.id));
                      } else {
                        setSelectedEmpIds([]);
                      }
                    }}
                    className="rounded border-input text-primary focus:ring-primary cursor-pointer"
                  />
                </th>
                <th className="p-3.5">Employee</th>
                <th className="p-3.5">Department &amp; Designation</th>
                <th className="p-3.5">Scheduled Shift &amp; Off</th>
                <th className="p-3.5">Rest Day Work Status</th>
                <th className="p-3.5 text-right">Weekly Off Attendance Setting</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredEmployeesForPermission.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <Users className="h-7 w-7 text-muted-foreground/50" />
                      <div className="font-semibold text-sm text-foreground">No Employees Found</div>
                      <p className="text-xs max-w-md">
                        No employees matched your search or department filter criteria.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredEmployeesForPermission.map((emp) => {
                  const isAllowed = Boolean(
                    emp.allowRestDayWorkAttendance || emp.attendanceProfile?.allowRestDayWorkAttendance
                  );
                  const isSelected = selectedEmpIds.includes(emp.id);

                  const initials = (emp.name || "E")
                    .split(" ")
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase();

                  return (
                    <tr
                      key={emp.id}
                      className={cn(
                        "hover:bg-muted/25 transition-colors",
                        isSelected && "bg-primary/5"
                      )}
                    >
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedEmpIds((prev) => [...prev, emp.id]);
                            } else {
                              setSelectedEmpIds((prev) => prev.filter((id) => id !== emp.id));
                            }
                          }}
                          className="rounded border-input text-primary focus:ring-primary cursor-pointer"
                        />
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                            {initials}
                          </div>
                          <div>
                            <div className="font-semibold text-foreground flex items-center gap-1.5">
                              <span>{emp.name}</span>
                              {emp.employmentType && (
                                <EmploymentTypeBadge type={emp.employmentType} />
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {emp.empCode || "No Code"} • {emp.email || "No Email"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-medium text-foreground">{emp.department || "General"}</div>
                        <div className="text-[11px] text-muted-foreground">{emp.designation || "Staff"}</div>
                      </td>
                      <td className="p-3.5">
                        <div className="text-foreground font-medium">
                          {emp.shift || "General Shift (09:00 - 18:00)"}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Weekly Off: {(emp.attendanceProfile?.weeklyOff || ["Sunday"]).join(", ")}
                        </div>
                      </td>
                      <td className="p-3.5">
                        {isAllowed ? (
                          <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1 font-semibold">
                            <ShieldCheck className="h-3 w-3 text-emerald-600" />
                            <span>Rest Day Punch Allowed</span>
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-muted/40 text-muted-foreground border-border gap-1 font-medium">
                            <ShieldAlert className="h-3 w-3 text-muted-foreground" />
                            <span>Restricted (Weekly Offs/Holidays Blocked)</span>
                          </Badge>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          <span
                            className={cn(
                              "text-xs font-semibold select-none cursor-pointer",
                              isAllowed ? "text-emerald-600" : "text-muted-foreground"
                            )}
                            onClick={() => handleToggleRestDayAttendance(emp, !isAllowed)}
                          >
                            {isAllowed ? "Enabled" : "Disabled"}
                          </span>
                          <Switch
                            checked={isAllowed}
                            onCheckedChange={(val) => handleToggleRestDayAttendance(emp, val)}
                          />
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
    </div>
  )}
    </div>
  );
};
