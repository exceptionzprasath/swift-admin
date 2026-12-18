import { cn } from "@/lib/utils";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect } from "react";
import { useStore, CompanyHoliday, HolidayType, LeaveType, PeriodicLeavePolicy } from "@/lib/store";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import {
  CalendarDays, ChevronLeft, ChevronRight, Download, Upload, Plus,
  Search, Building2, CheckCircle2,
  Calendar as CalendarIcon, ListFilter, LayoutGrid, Eye,
  FileSpreadsheet, PartyPopper, ShieldCheck, Flag, Star, Tag,
  Edit2, Trash2, Clock, ShieldAlert, AlertTriangle, IndianRupee, RefreshCw, Check,
  MoreVertical,
  X,
  RotateCcw,
  Coins,
  Users,
  SlidersHorizontal,
  Filter,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  downloadHolidayCSVTemplate,
  parseBulkHolidayCSV,
  ParsedHolidayRow,
} from "@/lib/bulk-holiday";
import {
  downloadLeaveBalancesCSVTemplate,
  parseBulkLeaveBalancesCSV,
  type ParseBulkLeaveBalancesResult,
} from "@/lib/bulk-leave-balances";
import { PeriodicLeavePolicyCard } from "@/components/payroll/PeriodicLeavePolicyCard";
import { PolicyInfoTip } from "@/components/payroll/PolicyInfoTip";
import { LeaveRenewalModal } from "@/components/payroll/LeaveRenewalModal";
import {
  DEFAULT_LEAVE_POLICIES,
  isLeavePolicyEnabled,
  syncStandardLeaveTypeEnabled,
} from "@/lib/store";

export const Route = createFileRoute("/admin/leave-calendar")({
  head: () => ({ meta: [{ title: "Leave Management · CreatonsHR" }] }),
  component: RedirectToAttendanceLeaveCalendar,
});

function RedirectToAttendanceLeaveCalendar() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate({ to: "/admin/attendance", search: (prev: any) => ({ ...prev, tab: "leave-calendar" }) as any, replace: true });
  }, [navigate]);

  return <LeaveCalendarPage />;
}

const HOLIDAY_TYPE_CONFIG: Record<
  HolidayType,
  { label: string; color: string; dot: string; icon: typeof PartyPopper }
> = {
  "National Holiday": {
    label: "National Holiday",
    color: "bg-orange-500/15 text-orange-700 border-orange-500/40 font-bold",
    dot: "bg-orange-500",
    icon: Flag,
  },
  "Festival Holiday": {
    label: "Festival Holiday",
    color: "bg-purple-500/15 text-purple-700 border-purple-500/40 font-bold",
    dot: "bg-purple-500",
    icon: PartyPopper,
  },
  "Public Holiday": {
    label: "Public / Gazetted Holiday",
    color: "bg-emerald-500/15 text-emerald-700 border-emerald-500/40 font-bold",
    dot: "bg-emerald-500",
    icon: CheckCircle2,
  },
  "Optional Holiday": {
    label: "Optional / Floating Holiday",
    color: "bg-sky-500/15 text-sky-700 border-sky-500/40 font-medium",
    dot: "bg-sky-500",
    icon: Star,
  },
  "Company Off": {
    label: "Company Special Off",
    color: "bg-indigo-500/15 text-indigo-700 border-indigo-500/40 font-medium",
    dot: "bg-indigo-500",
    icon: Building2,
  },
};

function getHolidayTheme(type: HolidayType | string) {
  switch (type) {
    case "Public Holiday":
      return {
        cellBg: "bg-emerald-500/15 dark:bg-emerald-500/25 border border-emerald-500/40 hover:border-emerald-500/70",
        dateBadge: "bg-emerald-600 text-white font-bold shadow-md shadow-emerald-600/30 ring-2 ring-emerald-500/30",
        pill: "bg-emerald-600 text-white font-semibold shadow-xs hover:bg-emerald-700",
        label: "Public / Gazetted",
      };
    case "Optional Holiday":
      return {
        cellBg: "bg-sky-500/15 dark:bg-sky-500/25 border border-sky-500/40 hover:border-sky-500/70",
        dateBadge: "bg-sky-600 text-white font-bold shadow-md shadow-sky-600/30 ring-2 ring-sky-500/30",
        pill: "bg-sky-600 text-white font-semibold shadow-xs hover:bg-sky-700",
        label: "Optional / Floating",
      };
    case "Company Off":
      return {
        cellBg: "bg-indigo-500/15 dark:bg-indigo-500/25 border border-indigo-500/40 hover:border-indigo-500/70",
        dateBadge: "bg-indigo-600 text-white font-bold shadow-md shadow-indigo-600/30 ring-2 ring-indigo-500/30",
        pill: "bg-indigo-600 text-white font-semibold shadow-xs hover:bg-indigo-700",
        label: "Company Special Off",
      };
    default:
      return {
        cellBg: "bg-purple-500/15 dark:bg-purple-500/25 border border-purple-500/40 hover:border-purple-500/70",
        dateBadge: "bg-purple-600 text-white font-bold shadow-md shadow-purple-600/30 ring-2 ring-purple-500/30",
        pill: "bg-purple-600 text-white font-semibold shadow-xs hover:bg-purple-700",
        label: type,
      };
  }
}

function getHolidayConfig(type: HolidayType | string) {
  const matched = HOLIDAY_TYPE_CONFIG[type as HolidayType];
  if (matched) return matched;
  return HOLIDAY_TYPE_CONFIG["Public Holiday"];
}

export function LeaveCalendarPage({ isEmbedded = false }: { isEmbedded?: boolean } = {}) {
  const {
    holidays,
    addHoliday,
    updateHoliday,
    deleteHoliday,
    bulkAddHolidays,
    company,
    setCompany,
    saveAllCompanySettings,
    employees: rawEmployees,
    updateEmployee,
    evaluateEarnedLeaveAccrual,
    processYearEndLeaveRollover,
  } = useStore();
  const { canViewEmployeeRecord, canAccessSubModule } = useActiveRolePermissions();
  const canShowHolidays = canAccessSubModule("leaveCalendar.holidays");
  const canShowBalances = canAccessSubModule("leaveCalendar.balances");
  const canShowLeavePolicy = canAccessSubModule("leaveCalendar.leavePolicy");
  const canShowPermissionPolicy = canAccessSubModule("leaveCalendar.permissionPolicy");
  const canShowAwolControl = canAccessSubModule("leaveCalendar.awolControl");
  const employees = useMemo(
    () => (rawEmployees || []).filter((e) => canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );

  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<"holidays" | "employee-balances" | "leave-policy" | "permission-policy" | "awol-control">("holidays");
  useEffect(() => {
    const allowed: Array<"holidays" | "employee-balances" | "leave-policy" | "permission-policy" | "awol-control"> = [];
    if (canShowHolidays) allowed.push("holidays");
    if (canShowBalances) allowed.push("employee-balances");
    if (canShowLeavePolicy) allowed.push("leave-policy");
    if (canShowPermissionPolicy) allowed.push("permission-policy");
    if (canShowAwolControl) allowed.push("awol-control");
    if (allowed.length > 0 && !allowed.includes(activeTab)) {
      setActiveTab(allowed[0]);
    }
  }, [activeTab, canShowHolidays, canShowBalances, canShowLeavePolicy, canShowPermissionPolicy, canShowAwolControl]);
  const [savingLeavePolicy, setSavingLeavePolicy] = useState(false);
  const [savingELPolicy, setSavingELPolicy] = useState(false);
  const [savingSandwichPolicy, setSavingSandwichPolicy] = useState(false);
  const [rolloverConfirmOpen, setRolloverConfirmOpen] = useState(false);
  const [confirmAutoTerminateOpen, setConfirmAutoTerminateOpen] = useState(false);
  const [renewalModalOpen, setRenewalModalOpen] = useState(false);
  const [renewalModalType, setRenewalModalType] = useState<string>("ALL");

  // ==========================================
  // CUSTOM LEAVE POLICIES STATE
  // ==========================================
  const [addCustomModalOpen, setAddCustomModalOpen] = useState(false);
  const [customForm, setCustomForm] = useState<{
    name: string;
    code: string;
    paid: boolean;
    renewalCycle: "monthly" | "quarterly" | "half_yearly" | "annual";
    cycleQuota: number;
    rolloverEnabled: boolean;
    maxRolloverDays: number | "";
    prorateNewJoiners: boolean;
  }>({
    name: "",
    code: "",
    paid: true,
    renewalCycle: "annual",
    cycleQuota: 10,
    rolloverEnabled: true,
    maxRolloverDays: "",
    prorateNewJoiners: true,
  });

  const [deleteCustomConfirm, setDeleteCustomConfirm] = useState<{
    open: boolean;
    customId: string;
    code: string;
    name: string;
  } | null>(null);

  const elEnabled = isLeavePolicyEnabled(company, "EL");
  const clEnabled = isLeavePolicyEnabled(company, "CL");
  const slEnabled = isLeavePolicyEnabled(company, "SL");
  const activeStandardCount = [elEnabled, clEnabled, slEnabled].filter(Boolean).length;

  const handleToggleStandardLeave = (code: "EL" | "CL" | "SL", checked: boolean) => {
    const nextLeaveTypes = syncStandardLeaveTypeEnabled(company.leaveTypes, code, checked);
    if (code === "EL") {
      setCompany({
        elEnabled: checked,
        elAccrualEnabled: checked,
        leaveTypes: nextLeaveTypes,
      });
      return;
    }
    const currentPolicies = company.leavePolicies || DEFAULT_LEAVE_POLICIES;
    setCompany({
      leavePolicies: {
        ...currentPolicies,
        [code]: {
          ...(currentPolicies[code] || DEFAULT_LEAVE_POLICIES[code]),
          enabled: checked,
        },
      },
      leaveTypes: nextLeaveTypes,
    });
  };

  const customLeaveList = useMemo(() => {
    const standardKeys = ["cl", "sl", "el", "CL", "SL", "EL"];
    const types = (company.leaveTypes || []).filter(
      (lt) => lt.isCustom || (!standardKeys.includes(lt.id.toLowerCase()) && !standardKeys.includes(lt.code || ""))
    );
    const policyKeys = Object.keys(company.leavePolicies || {}).filter(
      (k) => !["CL", "SL"].includes(k.toUpperCase())
    );

    const combined: Array<{
      id: string;
      name: string;
      code: string;
      paid?: boolean;
      policy: PeriodicLeavePolicy;
    }> = [];

    types.forEach((lt) => {
      const code = (lt.code || lt.id).toUpperCase();
      const policy = company.leavePolicies?.[code] || {
        renewalCycle: "annual",
        cycleQuota: lt.days || 10,
        rolloverEnabled: true,
        prorateNewJoiners: true,
      };
      combined.push({
        id: lt.id,
        name: lt.name,
        code,
        paid: lt.paid !== false,
        policy,
      });
    });

    policyKeys.forEach((pk) => {
      if (!combined.some((c) => c.code === pk.toUpperCase())) {
        combined.push({
          id: `custom_${pk.toLowerCase()}`,
          name: `${pk} Policy`,
          code: pk.toUpperCase(),
          paid: true,
          policy: company.leavePolicies![pk],
        });
      }
    });

    return combined;
  }, [company.leaveTypes, company.leavePolicies]);

  const generateCodeFromName = (name: string): string => {
    const clean = name.trim().replace(/[^a-zA-Z0-9\s]/g, "");
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length === 0) return "";
    if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
    return words.map((w) => w[0]).join("").slice(0, 5).toUpperCase();
  };

  const handleCreateCustomLeave = async () => {
    const name = customForm.name.trim();
    const code = customForm.code.trim().toUpperCase();

    if (!name) {
      toast.error("Please enter a leave policy name.");
      return;
    }
    if (!code) {
      toast.error("Please enter a leave short code.");
      return;
    }
    if (["CL", "SL", "EL"].includes(code)) {
      toast.error(`Code "${code}" is reserved for standard statutory leave.`);
      return;
    }
    if (customLeaveList.some((c) => c.code === code)) {
      toast.error(`A leave policy with code "${code}" already exists.`);
      return;
    }

    const cycleFactor =
      customForm.renewalCycle === "monthly" ? 12 :
      customForm.renewalCycle === "quarterly" ? 4 :
      customForm.renewalCycle === "half_yearly" ? 2 : 1;

    const annualEquivalent = Math.round(customForm.cycleQuota * cycleFactor);

    const newLt: LeaveType = {
      id: `custom_${code.toLowerCase()}_${Date.now()}`,
      code,
      name,
      days: annualEquivalent,
      paid: customForm.paid,
      isCustom: true,
    };

    const newPolicy: PeriodicLeavePolicy = {
      renewalCycle: customForm.renewalCycle,
      cycleQuota: customForm.cycleQuota,
      rolloverEnabled: customForm.rolloverEnabled,
      maxRolloverDays:
        customForm.rolloverEnabled && customForm.maxRolloverDays !== "" && Number(customForm.maxRolloverDays) > 0
          ? Number(customForm.maxRolloverDays)
          : undefined,
      prorateNewJoiners: customForm.prorateNewJoiners,
    };

    const nextLeaveTypes = [...(company.leaveTypes || []), newLt];
    const nextPolicies = {
      ...(company.leavePolicies || DEFAULT_LEAVE_POLICIES),
      [code]: newPolicy,
    };

    setCompany({
      leaveTypes: nextLeaveTypes,
      leavePolicies: nextPolicies,
    });

    try {
      await saveAllCompanySettings();
      toast.success(`Custom leave policy "${name} (${code})" created successfully!`);
      setAddCustomModalOpen(false);
      setCustomForm({
        name: "",
        code: "",
        paid: true,
        renewalCycle: "annual",
        cycleQuota: 10,
        rolloverEnabled: true,
        maxRolloverDays: "",
        prorateNewJoiners: true,
      });
    } catch (e: any) {
      toast.error("Failed to save custom leave: " + (e?.message || e));
    }
  };

  const handleDeleteCustomLeave = async () => {
    if (!deleteCustomConfirm) return;
    const { customId, code, name } = deleteCustomConfirm;

    const nextLeaveTypes = (company.leaveTypes || []).filter(
      (lt) => lt.code?.toUpperCase() !== code && lt.id !== customId
    );
    const nextPolicies = { ...(company.leavePolicies || DEFAULT_LEAVE_POLICIES) };
    delete nextPolicies[code];

    setCompany({
      leaveTypes: nextLeaveTypes,
      leavePolicies: nextPolicies,
    });

    try {
      await saveAllCompanySettings();
      toast.success(`Custom leave policy "${name}" deleted.`);
    } catch (e: any) {
      toast.error("Failed to delete custom leave: " + (e?.message || e));
    } finally {
      setDeleteCustomConfirm(null);
    }
  };

  const handleApplyIndustryStandard = async () => {
    // Standard Statutory Leaves:
    // • Sick Leave: Frequency = Annual, Days = 12
    // • Casual Leave: Frequency = Annual, Days = 12
    // • Earned Leave: Working Days = 20, Leave Granted = 1
    // Note: Only modifies EL, CL, and SL - all custom leaves remain intact.
    const currentPolicies = company.leavePolicies || DEFAULT_LEAVE_POLICIES;
    const updatedPolicies = {
      ...currentPolicies,
      CL: {
        ...(currentPolicies.CL || DEFAULT_LEAVE_POLICIES.CL),
        renewalCycle: "annual" as const,
        cycleQuota: 12,
      },
      SL: {
        ...(currentPolicies.SL || DEFAULT_LEAVE_POLICIES.SL),
        renewalCycle: "annual" as const,
        cycleQuota: 12,
      },
    };

    const updatedLeaveTypes = (company.leaveTypes || []).map((lt) => {
      const idLow = lt.id.toLowerCase();
      if (idLow === "cl") return { ...lt, days: 12 };
      if (idLow === "sl") return { ...lt, days: 12 };
      return lt;
    });

    setCompany({
      elWorkingDaysThreshold: 20,
      elDaysEarnedPerCycle: 1,
      leavePolicies: updatedPolicies,
      leaveTypes: updatedLeaveTypes,
    });

    try {
      await saveAllCompanySettings();
      toast.success("Applied Industry Standard: Sick Leave (12 Annual), Casual Leave (12 Annual), Earned Leave (20 Working Days → 1 Leave)");
    } catch (e: any) {
      toast.error("Failed to save Industry Standard policies: " + (e?.message || e));
    }
  };

  // ==========================================
  // EMPLOYEE LEAVE BALANCES STATE
  // ==========================================
  const [empSearch, setEmpSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [adjustingEmp, setAdjustingEmp] = useState<any | null>(null);
  const [adjustForm, setAdjustForm] = useState<{
    el: number;
    cl: number;
    sl: number;
    workingDays: number;
    customBalances: Record<string, number>;
  }>({ el: 15, cl: 10, sl: 8, workingDays: 0, customBalances: {} });

  // ==========================================
  // OFFICE HOLIDAY CALENDAR STATE
  // ==========================================
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedYear, setSelectedYear] = useState<string>(() => String(new Date().getFullYear()));

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [holidayName, setHolidayName] = useState("");
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayToDate, setHolidayToDate] = useState("");
  const [holidayType, setHolidayType] = useState<HolidayType>("Public Holiday");
  const [holidayBranches, setHolidayBranches] = useState<string>("all");
  const [holidayMandatory, setHolidayMandatory] = useState(true);
  const [holidayDesc, setHolidayDesc] = useState("");

  const [selectedHoliday, setSelectedHoliday] = useState<CompanyHoliday | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [parsedBulk, setParsedBulk] = useState<{
    parsedRows: ParsedHolidayRow[];
    totalCount: number;
    validCount: number;
    errorCount: number;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Bulk Employee Leave Balances State
  const [bulkBalanceModalOpen, setBulkBalanceModalOpen] = useState(false);
  const [parsedBulkBalances, setParsedBulkBalances] = useState<ParseBulkLeaveBalancesResult | null>(null);
  const [importingBalances, setImportingBalances] = useState(false);
  const balanceFileInputRef = useRef<HTMLInputElement>(null);

  const branches = useMemo(() => {
    return (company?.branches || []).map((b) => ({ id: b.id, name: b.name, code: b.code }));
  }, [company]);

    const availableYears = useMemo(() => {
    const currentY = new Date().getFullYear();
    const set = new Set<number>([currentY - 1, currentY, currentY + 1]);
    (holidays || []).forEach((h) => {
      if (h.date) {
        const y = parseInt(h.date.slice(0, 4), 10);
        if (!isNaN(y)) set.add(y);
      }
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [holidays]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthName = currentDate.toLocaleString("default", { month: "long" });

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const jumpToday = () => setCurrentDate(new Date());

  const calendarDays = useMemo(() => {
    const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7; // Monday-first (0=Mon...6=Sun)
    const totalDaysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const days: Array<{
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
    }> = [];

    const todayStr = new Date().toISOString().slice(0, 10);

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const m = month === 0 ? 12 : month;
      const y = month === 0 ? year - 1 : year;
      const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
      });
    }

    for (let d = 1; d <= totalDaysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
      });
    }

    const remaining = 42 - days.length;
    for (let d = 1; d <= remaining; d++) {
      const m = month + 2 > 12 ? 1 : month + 2;
      const y = month + 2 > 12 ? year + 1 : year;
      const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
      });
    }

    return days;
  }, [year, month]);

  const filteredHolidays = useMemo(() => {
    return (holidays || []).filter((h) => {
      if (viewMode === "list" && selectedYear !== "all") {
        if (!h.date.startsWith(selectedYear)) return false;
      }
      if (typeFilter !== "all" && h.type !== typeFilter) return false;
      if (branchFilter !== "all") {
        const hBranches = h.branchIds || ["all"];
        if (!hBranches.includes("all") && !hBranches.includes(branchFilter)) return false;
      }
      if (viewMode === "list" && searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = h.name.toLowerCase().includes(q);
        const matchesDesc = (h.description || "").toLowerCase().includes(q);
        if (!matchesName && !matchesDesc) return false;
      }
      return true;
    });
  }, [holidays, viewMode, selectedYear, typeFilter, branchFilter, searchQuery]);

  const holidaysByDate = useMemo(() => {
    const map = new Map<string, CompanyHoliday[]>();
    filteredHolidays.forEach((h) => {
      const list = map.get(h.date) || [];
      list.push(h);
      map.set(h.date, list);
    });
    return map;
  }, [filteredHolidays]);

  const stats = useMemo(() => {
    const totalCount = filteredHolidays.length;
    const mandatoryCount = filteredHolidays.filter((h) => h.isMandatory !== false).length;
    const optionalCount = filteredHolidays.filter((h) => h.isMandatory === false).length;

    const todayStr = new Date().toISOString().slice(0, 10);
    const upcoming = filteredHolidays
      .filter((h) => h.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date))[0];

    let daysRemaining = null;
    if (upcoming) {
      const diffTime = new Date(upcoming.date).getTime() - new Date(todayStr).getTime();
      daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    }

    return { totalCount, mandatoryCount, optionalCount, upcoming, daysRemaining };
  }, [filteredHolidays]);

  // Employee leave balances filtered data
  const filteredEmpLeaves = useMemo(() => {
    return (employees || []).filter((emp) => {
      if (deptFilter !== "all" && emp.department !== deptFilter) return false;
      if (empSearch.trim()) {
        const q = empSearch.toLowerCase();
        const matchesName = (emp.name || "").toLowerCase().includes(q);
        const matchesCode = (emp.empCode || "").toLowerCase().includes(q);
        const matchesDept = (emp.department || "").toLowerCase().includes(q);
        const matchesDesig = (emp.designation || "").toLowerCase().includes(q);
        if (!matchesName && !matchesCode && !matchesDept && !matchesDesig) return false;
      }
      return true;
    });
  }, [employees, deptFilter, empSearch]);

  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    (employees || []).forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set);
  }, [employees]);

  const empLeaveMetrics = useMemo(() => {
    let totalEL = 0;
    let totalCL = 0;
    let totalSL = 0;
    let nearAccrualCount = 0;
    const threshold = company.elWorkingDaysThreshold ?? 20;

    (employees || []).forEach((e) => {
      const el = elEnabled ? (e.leaveBalances?.EL ?? 15) : 0;
      const cl = clEnabled ? (e.leaveBalances?.CL ?? 10) : 0;
      const sl = slEnabled ? (e.leaveBalances?.SL ?? 8) : 0;
      const counter = e.qualifyingWorkingDaysCounter ?? 0;
      totalEL += el;
      totalCL += cl;
      totalSL += sl;
      if (elEnabled && counter >= Math.max(1, threshold - 5)) {
        nearAccrualCount++;
      }
    });

    return {
      totalEmployees: (employees || []).length,
      totalEL,
      totalCL,
      totalSL,
      totalPaid: totalEL + totalCL + totalSL,
      nearAccrualCount,
    };
  }, [employees, company.elWorkingDaysThreshold, elEnabled, clEnabled, slEnabled]);

  const handleExportLeaveCSV = () => {
    const customHeaders = customLeaveList.map((cl) => `"${cl.name} (${cl.code})"`);
    const headers = [
      "Employee Code",
      "Employee Name",
      "Department",
      "Designation",
      ...(elEnabled ? ["Earned Leave (EL)", "Qualifying Working Days Counter"] : []),
      ...(clEnabled ? ["Casual Leave (CL)"] : []),
      ...(slEnabled ? ["Sick Leave (SL)"] : []),
      ...customHeaders,
      "Total Available Paid Leaves",
    ];
    const rows = filteredEmpLeaves.map((e) => {
      const el = elEnabled ? (e.leaveBalances?.EL ?? 15) : 0;
      const cl = clEnabled ? (e.leaveBalances?.CL ?? 10) : 0;
      const sl = slEnabled ? (e.leaveBalances?.SL ?? 8) : 0;
      const customVals = customLeaveList.map(
        (c) => e.leaveBalances?.[c.code] ?? c.policy.cycleQuota ?? 0
      );
      const customPaidTotal = customLeaveList
        .filter((c) => c.paid !== false)
        .reduce((sum, c) => sum + (e.leaveBalances?.[c.code] ?? c.policy.cycleQuota ?? 0), 0);
      const totalPaid = el + cl + sl + customPaidTotal;

      return [
        e.empCode || "",
        `"${e.name}"`,
        `"${e.department || ""}"`,
        `"${e.designation || ""}"`,
        ...(elEnabled ? [el, e.qualifyingWorkingDaysCounter ?? 0] : []),
        ...(clEnabled ? [cl] : []),
        ...(slEnabled ? [sl] : []),
        ...customVals,
        totalPaid,
      ];
    });
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `employee_leave_balances_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Employee leave balances exported to CSV!");
  };

  const handleOpenAdd = () => {
    setEditingId(null);
    setHolidayName("");
    setHolidayDate(new Date().toISOString().slice(0, 10));
    setHolidayToDate("");
    setHolidayType("Public Holiday");
    setHolidayBranches("all");
    setHolidayMandatory(true);
    setHolidayDesc("");
    setModalOpen(true);
  };

  const handleOpenEdit = (h: CompanyHoliday) => {
    setEditingId(h.id);
    setHolidayName(h.name);
    setHolidayDate(h.date);
    setHolidayToDate(h.toDate || "");
    setHolidayType(h.type);
    setHolidayBranches(h.branchIds && h.branchIds.length ? h.branchIds[0] : "all");
    setHolidayMandatory(h.isMandatory !== false);
    setHolidayDesc(h.description || "");
    setModalOpen(true);
  };

  const handleSaveHoliday = () => {
    if (!holidayName.trim()) {
      toast.error("Please enter a holiday name");
      return;
    }
    if (!holidayDate) {
      toast.error("Please select a valid holiday date");
      return;
    }

    const branchIds = holidayBranches === "all" ? ["all"] : [holidayBranches];

    if (editingId) {
      updateHoliday(editingId, {
        name: holidayName.trim(),
        date: holidayDate,
        toDate: holidayToDate || undefined,
        type: holidayType,
        branchIds,
        isMandatory: holidayMandatory,
        description: holidayDesc.trim(),
      });
      toast.success(`Updated holiday "${holidayName}"`);
    } else {
      addHoliday({
        name: holidayName.trim(),
        date: holidayDate,
        toDate: holidayToDate || undefined,
        type: holidayType,
        branchIds,
        isMandatory: holidayMandatory,
        description: holidayDesc.trim(),
      });
      toast.success(`Added new holiday "${holidayName}"`);
    }
    setModalOpen(false);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const result = parseBulkHolidayCSV(text);
    setParsedBulk(result);
    setBulkModalOpen(true);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleConfirmImport = async () => {
    if (!parsedBulk || parsedBulk.validCount === 0) return;
    setImporting(true);
    try {
      const toAdd = parsedBulk.parsedRows
        .filter((r) => r.isValid)
        .map((r) => ({
          name: r.name,
          date: r.date,
          toDate: r.toDate || undefined,
          type: r.type,
          branchIds: r.branches ? [r.branches] : ["all"],
          isMandatory: r.isMandatory,
          description: r.description,
        }));

      await bulkAddHolidays(toAdd);
      toast.success(`Successfully imported ${toAdd.length} holidays into the calendar!`);
      setBulkModalOpen(false);
      setParsedBulk(null);
    } catch (_err) {
      toast.error("Failed to import holidays");
    } finally {
      setImporting(false);
    }
  };

  const handleBalanceFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseBulkLeaveBalancesCSV(text, employees, company);
      setParsedBulkBalances(result);
      setBulkBalanceModalOpen(true);
    } catch (_err) {
      toast.error("Failed to read the selected CSV file.");
    } finally {
      if (balanceFileInputRef.current) balanceFileInputRef.current.value = "";
    }
  };

  const handleDownloadBalanceTemplate = () => {
    downloadLeaveBalancesCSVTemplate(employees, company);
    toast.success("Downloaded leave balances CSV template pre-filled with company staff.");
  };

  const handleConfirmBalanceImport = async () => {
    if (!parsedBulkBalances || parsedBulkBalances.validCount === 0) return;
    setImportingBalances(true);
    try {
      const validRows = parsedBulkBalances.parsedRows.filter((r) => r.isValid && r.matchedEmployeeId);
      for (const row of validRows) {
        if (!row.matchedEmployeeId || !row.matchedEmployee) continue;
        const currentEmpBalances = row.matchedEmployee.leaveBalances || {};
        const updatedBalances = {
          ...currentEmpBalances,
          ...row.newBalances,
        };

        updateEmployee(row.matchedEmployeeId, {
          leaveBalances: updatedBalances,
          qualifyingWorkingDaysCounter: row.newWorkingDays,
        });
      }

      await saveAllCompanySettings();
      toast.success(`Successfully updated leave balances for ${validRows.length} employees!`);
      setBulkBalanceModalOpen(false);
      setParsedBulkBalances(null);
    } catch (_err) {
      toast.error("Failed to update employee leave balances");
    } finally {
      setImportingBalances(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border/80 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-gradient-brand text-white flex items-center justify-center shadow-soft">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-foreground">
                Leave Management
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Configure official company holidays, non-working days & office calendar schedule.
              </p>
            </div>
          </div>
        </div>

        {/* Hidden file input for CSV upload */}
        <input
          type="file"
          accept=".csv"
          ref={fileInputRef}
          onChange={handleFileSelect}
          className="hidden"
        />
        <input
          type="file"
          accept=".csv"
          ref={balanceFileInputRef}
          onChange={handleBalanceFileSelect}
          className="hidden"
        />
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-border/60">
        {canShowHolidays && (
          <Button
            variant={activeTab === "holidays" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("holidays")}
            className="text-xs h-9 gap-1.5 rounded-xl font-semibold"
          >
            <CalendarDays className="h-4 w-4" />
            <span>Office Holidays ({stats.totalCount})</span>
          </Button>
        )}

        {canShowBalances && (
          <Button
            variant={activeTab === "employee-balances" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("employee-balances")}
            className="text-xs h-9 gap-1.5 rounded-xl font-semibold"
          >
            <Users className="h-4 w-4" />
            <span>Employee Leave Balances ({(employees || []).length})</span>
          </Button>
        )}

        {canShowLeavePolicy && (
          <Button
            variant={activeTab === "leave-policy" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("leave-policy")}
            className="text-xs h-9 gap-1.5 rounded-xl font-semibold"
          >
            <Tag className="h-4 w-4" />
            <span>Leave Policy Types</span>
          </Button>
        )}

        {canShowPermissionPolicy && (
          <Button
            variant={activeTab === "permission-policy" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("permission-policy")}
            className="text-xs h-9 gap-1.5 rounded-xl font-semibold"
          >
            <Clock className="h-4 w-4" />
            <span>Permission Policy Types ({(company.permissionTypes || []).length})</span>
          </Button>
        )}

        {canShowAwolControl && (
          <Button
            variant={activeTab === "awol-control" ? "default" : "outline"}
            size="sm"
            onClick={() => setActiveTab("awol-control")}
            className="text-xs h-9 gap-1.5 rounded-xl font-semibold"
          >
            <ShieldAlert className="h-4 w-4 text-rose-500" />
            <span>Absence of Work (AWOL)</span>
          </Button>
        )}
      </div>

      {activeTab === "holidays" && (
        <div className="space-y-6">

          {/* Quick Metrics Row (Minimal with Colored Borders and Capitalized Titles) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Total Holidays */}
            <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-purple-500/40 hover:border-purple-500/80 transition-all">
              <span className="text-sm font-medium text-foreground/85 truncate">
                Total Holidays
              </span>
              <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                {stats.totalCount}
              </span>
            </div>

            {/* Mandatory / Public */}
            <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-emerald-500/40 hover:border-emerald-500/80 transition-all">
              <span className="text-sm font-medium text-foreground/85 truncate">
                Mandatory
              </span>
              <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                {stats.mandatoryCount}
              </span>
            </div>

            {/* Optional / Floating */}
            <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-sky-500/40 hover:border-sky-500/80 transition-all">
              <span className="text-sm font-medium text-foreground/85 truncate">
                Optional
              </span>
              <span className="text-base sm:text-lg font-semibold text-foreground shrink-0 ml-2">
                {stats.optionalCount}
              </span>
            </div>

            {/* Next */}
            <div className="grid grid-cols-5 items-center px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-amber-500/40 hover:border-amber-500/80 transition-all gap-2">
              <span className="col-span-1 text-sm font-medium text-foreground/85 truncate">
                Next
              </span>
              <span className="col-span-4 text-sm sm:text-base font-semibold text-foreground truncate text-right" title={stats.upcoming?.name}>
                {stats.upcoming
                  ? `${stats.upcoming.name} (${stats.daysRemaining === 0 ? "Today" : `${stats.daysRemaining}d`})`
                  : "None"}
              </span>
            </div>
          </div>

          {/* Horizontally Aligned Calendar Control & Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-card p-3 rounded-xl border border-border shadow-xs">
            {/* Left/Main Horizontal Group */}
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              {/* Calendar View: Month Navigation (< Month Year >) and Today Shortcut */}
              {viewMode === "calendar" && (
                <>
                  <div className="flex items-center gap-1 bg-muted/50 p-0.5 rounded-lg border border-border">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={prevMonth}
                      className="h-8 w-8 rounded-md hover:bg-background text-foreground transition-colors"
                      title="Previous month"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="font-display font-bold text-xs sm:text-sm px-2.5 text-foreground whitespace-nowrap min-w-[130px] text-center select-none">
                      {monthName} {year}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={nextMonth}
                      className="h-8 w-8 rounded-md hover:bg-background text-foreground transition-colors"
                      title="Next month"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={jumpToday}
                    className="h-8 px-3 text-xs font-semibold rounded-lg gap-1.5 shadow-2xs"
                    title="Jump to today's month"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-primary" />
                    <span>Today</span>
                  </Button>
                </>
              )}

              {/* Holiday List View: Search Input & Year Selection Dropdown */}
              {viewMode === "list" && (
                <>
                  <div className="relative min-w-[180px] max-w-[260px] flex-1">
                    <Search className={cn("absolute left-2.5 top-2 h-3.5 w-3.5 transition-colors", searchQuery.trim() ? "text-primary" : "text-muted-foreground")} />
                    <Input
                      placeholder="Search holiday name..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className={cn(
                        "pl-8 pr-7 h-8 text-xs rounded-lg transition-all",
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
                        title="Clear search"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <Select
                    value={selectedYear}
                    onValueChange={(val) => {
                      setSelectedYear(val);
                      if (val !== "all") {
                        setCurrentDate(new Date(parseInt(val, 10), month, 1));
                      }
                    }}
                  >
                    <SelectTrigger
                      className={cn(
                        "h-8 text-xs min-w-[115px] w-auto rounded-lg transition-all font-medium",
                        selectedYear !== "all"
                          ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                          : "bg-background"
                      )}
                    >
                      <CalendarIcon className="h-3.5 w-3.5 mr-1 text-primary shrink-0" />
                      <SelectValue placeholder="Select Year" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Years</SelectItem>
                      {availableYears.map((yr) => (
                        <SelectItem key={yr} value={String(yr)}>
                          {yr}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              )}

              {/* All Holiday Types Dropdown (visible in both Calendar and List views) */}
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger
                  className={cn(
                    "h-8 text-xs min-w-[145px] w-auto rounded-lg transition-all",
                    typeFilter !== "all"
                      ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                      : "bg-background"
                  )}
                >
                  <Tag className={cn("h-3.5 w-3.5 mr-1 shrink-0 transition-colors", typeFilter !== "all" ? "text-primary" : "text-muted-foreground")} />
                  <SelectValue placeholder="All Holiday Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Holiday Types</SelectItem>
                  {Object.entries(HOLIDAY_TYPE_CONFIG).map(([typeKey, cfg]) => (
                    <SelectItem key={typeKey} value={typeKey}>{cfg.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* All Branches Dropdown (visible in both Calendar and List views) */}
              <Select value={branchFilter} onValueChange={setBranchFilter}>
                <SelectTrigger
                  className={cn(
                    "h-8 text-xs min-w-[130px] w-auto rounded-lg transition-all",
                    branchFilter !== "all"
                      ? "bg-primary/15 border-primary/50 text-primary font-semibold ring-1 ring-primary/25 shadow-2xs [&>svg]:text-primary [&>svg]:opacity-100"
                      : "bg-background"
                  )}
                >
                  <Building2 className={cn("h-3.5 w-3.5 mr-1 shrink-0 transition-colors", branchFilter !== "all" ? "text-primary" : "text-muted-foreground")} />
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Branches</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Right Horizontal Group: View Toggle & Three-Dot Menu */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Calendar & Holiday List Toggle */}
              <div className="flex items-center border border-border rounded-lg p-0.5 bg-muted/40">
                <Button
                  variant={viewMode === "calendar" ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setViewMode("calendar")}
                  className="h-7 px-2.5 text-xs gap-1 rounded-md"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Calendar</span>
                </Button>
                <Button
                  variant={viewMode === "list" ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setViewMode("list")}
                  className="h-7 px-2.5 text-xs gap-1 rounded-md"
                >
                  <ListFilter className="h-3.5 w-3.5" />
                  <span>Holiday List</span>
                </Button>
              </div>

              {/* Three-Dot Action Menu Icon */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-lg border-border bg-background hover:bg-muted text-foreground transition-colors shadow-2xs"
                    title="Holiday Actions & Export"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 p-1.5 rounded-xl shadow-lg border-border">
                  <DropdownMenuItem
                    onClick={handleOpenAdd}
                    className="gap-2.5 cursor-pointer text-xs font-semibold py-2 rounded-lg text-primary focus:text-primary focus:bg-primary/10"
                  >
                    <Plus className="h-4 w-4 text-primary" />
                    <span>Add Office Holiday</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => fileInputRef.current?.click()}
                    className="gap-2.5 cursor-pointer text-xs font-medium py-2 rounded-lg"
                  >
                    <Upload className="h-4 w-4 text-muted-foreground" />
                    <span>Bulk Upload CSV</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => downloadHolidayCSVTemplate()}
                    className="gap-2.5 cursor-pointer text-xs font-medium py-2 rounded-lg"
                  >
                    <Download className="h-4 w-4 text-muted-foreground" />
                    <span>Download CSV Template</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Main Calendar Grid */}
          {viewMode === "calendar" && (
            <Card className="border-border/60 shadow-lg rounded-3xl overflow-hidden bg-card p-5 sm:p-7 transition-all">
              {/* Weekday Names (Mo, Tu, We, Th, Fr, Sa, Su) matching reference */}
              <div className="grid grid-cols-7 gap-2 mb-4 text-center select-none">
                {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day, idx) => (
                  <div
                    key={day}
                    className={`text-xs sm:text-sm font-semibold ${
                      idx >= 5 ? "text-muted-foreground/50" : "text-muted-foreground/75"
                    }`}
                  >
                    {day}
                  </div>
                ))}
              </div>

              {/* Calendar Days Grid with Rich Fill Look for Holidays */}
              <div className="grid grid-cols-7 gap-2 sm:gap-3">
                {calendarDays.map((cd, index) => {
                  const dayHolidays = holidaysByDate.get(cd.dateStr) || [];
                  const hasHoliday = dayHolidays.length > 0;
                  const primaryHoliday = dayHolidays[0];
                  const holidayTheme = primaryHoliday ? getHolidayTheme(primaryHoliday.type) : null;
                  const isWeekend = index % 7 === 5 || index % 7 === 6;

                  return (
                    <div
                      key={cd.dateStr}
                      className={`min-h-[96px] sm:min-h-[114px] p-2 rounded-2xl transition-all flex flex-col items-center justify-between group ${
                        !cd.isCurrentMonth
                          ? "opacity-35 bg-transparent border border-transparent"
                          : hasHoliday && holidayTheme
                          ? `${holidayTheme.cellBg} shadow-2xs`
                          : isWeekend
                          ? "bg-muted/20 hover:bg-muted/40 border border-transparent hover:border-border/40"
                          : "bg-muted/30 hover:bg-muted/60 border border-transparent hover:border-border/50"
                      }`}
                    >
                      {/* Date Number Squircle (Holiday = Solid Theme Fill, Today = Outlined Squircle) */}
                      <div className="w-full flex items-center justify-center pt-0.5">
                        <span
                          className={`h-9 w-9 sm:h-10 sm:w-10 rounded-xl sm:rounded-2xl flex items-center justify-center text-sm font-semibold transition-all select-none ${
                            hasHoliday && holidayTheme
                              ? holidayTheme.dateBadge
                              : cd.isToday
                              ? "border-2 border-primary bg-primary/10 text-primary font-bold shadow-xs"
                              : !cd.isCurrentMonth
                              ? "text-muted-foreground/40 font-normal"
                              : isWeekend
                              ? "text-muted-foreground/80 font-medium"
                              : "text-foreground font-semibold"
                          }`}
                        >
                          {cd.dayNumber}
                        </span>
                      </div>

                      {/* Holiday Badge Pills inside Cell with Solid Fill Look (No green dot circle) */}
                      <div className="w-full space-y-1 mt-1.5 flex-1 flex flex-col justify-end">
                        {dayHolidays.map((h) => {
                          const theme = getHolidayTheme(h.type);
                          return (
                            <div
                              key={h.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedHoliday(h);
                              }}
                              className={`cursor-pointer px-2 py-1 rounded-lg text-[11px] font-semibold truncate flex items-center justify-between gap-1 shadow-xs hover:scale-[1.02] transition-transform ${theme.pill}`}
                              title={`${h.name} (${theme.label})`}
                            >
                              <span className="truncate">{h.name}</span>
                              {h.isMandatory === false && (
                                <span className="text-[9px] px-1 py-0.5 bg-black/25 text-white rounded font-normal shrink-0">
                                  Opt
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {viewMode === "list" && (
            <Card className="border-border shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold">Annual Company Holidays {selectedYear !== "all" ? `(${selectedYear})` : ""} ({filteredHolidays.length})</CardTitle>
                <CardDescription>Official calendar of non-working days and festive leaves declared for employees.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/50 text-muted-foreground border-y border-border">
                      <tr>
                        <th className="p-3">Holiday Name</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Day of Week</th>
                        <th className="p-3">Holiday Type</th>
                        <th className="p-3">Applicable Branches</th>
                        <th className="p-3">Mandatory</th>
                        <th className="p-3">Description / Remarks</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredHolidays.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-8 text-center text-muted-foreground">
                            No official holidays found matching your filters.
                          </td>
                        </tr>
                      ) : (
                        filteredHolidays
                          .slice()
                          .sort((a, b) => a.date.localeCompare(b.date))
                          .map((h) => {
                            const cfg = getHolidayConfig(h.type);
                            const dayOfWeek = new Date(h.date).toLocaleDateString("en-US", { weekday: "long" });

                            return (
                              <tr key={h.id} className="hover:bg-muted/30 transition-colors">
                                <td className="p-3 font-bold text-foreground flex items-center gap-2">
                                  <span className={`h-2 w-2 rounded-full ${cfg.dot}`} />
                                  {h.name}
                                </td>
                                <td className="p-3 font-mono font-semibold">{h.date}</td>
                                <td className="p-3 text-muted-foreground">{dayOfWeek}</td>
                                <td className="p-3">
                                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${cfg.color}`}>
                                    {h.type}
                                  </span>
                                </td>
                                <td className="p-3 text-muted-foreground">
                                  {h.branchIds && !h.branchIds.includes("all")
                                    ? h.branchIds.map((bid) => branches.find((b) => b.id === bid)?.name || bid).join(", ")
                                    : "All Branches"}
                                </td>
                                <td className="p-3">
                                  {h.isMandatory !== false ? (
                                    <Badge className="bg-emerald-600 text-[10px] px-1.5 py-0">Mandatory</Badge>
                                  ) : (
                                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Optional</Badge>
                                  )}
                                </td>
                                <td className="p-3 max-w-[220px] truncate text-muted-foreground" title={h.description}>
                                  {h.description || "—"}
                                </td>
                                <td className="p-3 text-right">
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => handleOpenEdit(h)}
                                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                      title="Edit holiday"
                                    >
                                      <Edit2 className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => {
                                        deleteHoliday(h.id);
                                        toast.success(`Deleted "${h.name}" from holiday calendar`);
                                      }}
                                      className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                                      title="Delete holiday"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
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
              </CardContent>
            </Card>
          )}

      {/* ========================================================================= */}
      {/* 4. HOLIDAY DETAILS MODAL */}
      {/* ========================================================================= */}
      <Dialog open={!!selectedHoliday} onOpenChange={(open) => !open && setSelectedHoliday(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PartyPopper className="h-5 w-5 text-purple-600" />
              Official Holiday Details
            </DialogTitle>
            <DialogDescription>Overview of declared company holiday.</DialogDescription>
          </DialogHeader>

          {selectedHoliday && (
            <div className="space-y-3.5 py-2 text-xs">
              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/30">
                <span className="text-purple-700 block text-[11px] font-bold uppercase tracking-wider">Office Holiday</span>
                <span className="font-extrabold text-lg text-foreground mt-0.5 block">{selectedHoliday.name}</span>
                <span className="text-muted-foreground text-xs mt-1 block">
                  📅 {selectedHoliday.date} ({new Date(selectedHoliday.date).toLocaleDateString("en-US", { weekday: "long" })})
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg border border-border">
                  <span className="text-muted-foreground block text-[11px]">Holiday Type</span>
                  <span className="font-semibold text-foreground">{selectedHoliday.type}</span>
                </div>
                <div className="p-3 rounded-lg border border-border">
                  <span className="text-muted-foreground block text-[11px]">Mandatory Status</span>
                  <span className="font-semibold text-foreground">
                    {selectedHoliday.isMandatory !== false ? "Mandatory Paid Off" : "Optional / Floating"}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg border border-border">
                <span className="text-muted-foreground block text-[11px]">Description / Note</span>
                <p className="text-foreground mt-0.5">{selectedHoliday.description || "No notes provided"}</p>
              </div>
            </div>
          )}

          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (selectedHoliday) {
                  const toEdit = selectedHoliday;
                  setSelectedHoliday(null);
                  handleOpenEdit(toEdit);
                }
              }}
            >
              <Edit2 className="h-4 w-4 mr-1" /> Edit Holiday
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                if (selectedHoliday) {
                  deleteHoliday(selectedHoliday.id);
                  toast.success(`Deleted "${selectedHoliday.name}"`);
                  setSelectedHoliday(null);
                }
              }}
            >
              <Trash2 className="h-4 w-4 mr-1" /> Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

        </div>
      )}

      {/* TAB 2: EMPLOYEE LEAVE BALANCES */}
      {activeTab === "employee-balances" && (
        <div className="space-y-6">
          {/* Quick Metrics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-muted/80 hover:bg-muted dark:bg-muted/50 dark:hover:bg-muted/70 border border-border/80 transition-all">
              <div>
                <span className="text-[11px] text-muted-foreground block font-medium">Total Staff</span>
                <span className="text-lg font-bold text-foreground">{empLeaveMetrics.totalEmployees}</span>
              </div>
              <Users className="h-5 w-5 text-muted-foreground/70" />
            </div>

            {elEnabled && (
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-primary/5 hover:bg-primary/10 border border-primary/30 transition-all">
                <div>
                  <span className="text-[11px] text-primary block font-medium">Available EL</span>
                  <span className="text-lg font-bold text-primary">{empLeaveMetrics.totalEL} Days</span>
                </div>
                <Coins className="h-5 w-5 text-primary" />
              </div>
            )}

            {clEnabled && (
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/30 transition-all">
                <div>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block font-medium">Available CL</span>
                  <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400">{empLeaveMetrics.totalCL} Days</span>
                </div>
                <Tag className="h-5 w-5 text-emerald-600" />
              </div>
            )}

            {slEnabled && (
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-sky-500/10 hover:bg-sky-500/15 border border-sky-500/30 transition-all">
                <div>
                  <span className="text-[11px] text-sky-700 dark:text-sky-400 block font-medium">Available SL</span>
                  <span className="text-lg font-bold text-sky-700 dark:text-sky-400">{empLeaveMetrics.totalSL} Days</span>
                </div>
                <ShieldCheck className="h-5 w-5 text-sky-600" />
              </div>
            )}

            <div className="col-span-2 lg:col-span-1 flex items-center justify-between px-4 py-3 rounded-xl bg-purple-500/10 hover:bg-purple-500/15 border border-purple-500/30 transition-all">
              <div>
                <span className="text-[11px] text-purple-700 dark:text-purple-400 block font-medium">Total Paid Pool</span>
                <span className="text-lg font-bold text-purple-700 dark:text-purple-400">{empLeaveMetrics.totalPaid} Days</span>
              </div>
              <Sparkles className="h-5 w-5 text-purple-600" />
            </div>
          </div>

          {/* Table Container Card */}
          <Card className="rounded-2xl border-border bg-card shadow-xs">
            <CardHeader className="pb-4 border-b border-border/60">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                      <Users className="h-4 w-4" />
                    </div>
                    <CardTitle className="text-base font-bold">Employee Leave Balances</CardTitle>
                    <Badge variant="outline" className="text-xs font-semibold">
                      {filteredEmpLeaves.length} Employees
                    </Badge>
                  </div>
                  <CardDescription className="text-xs">
                    Live balance overview of Earned Leave (EL), Casual Leave (CL), Sick Leave (SL), and working-day accrual progress.
                  </CardDescription>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 text-xs rounded-xl font-semibold gap-1.5 border-primary/30 text-primary hover:bg-primary/5 shadow-xs"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Bulk Upload</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 rounded-xl">
                      <DropdownMenuItem
                        onClick={() => balanceFileInputRef.current?.click()}
                        className="gap-2 text-xs font-medium cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 text-primary" />
                        <span>Upload Balances CSV</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={handleDownloadBalanceTemplate}
                        className="gap-2 text-xs font-medium cursor-pointer"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Download CSV Template</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {elEnabled && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const res = evaluateEarnedLeaveAccrual();
                        if (res.affectedEmployees > 0) {
                          toast.success(`Accrued +${res.creditedCount} EL days across ${res.affectedEmployees} employees!`);
                        } else {
                          toast.info("All employee working day counters are currently evaluated.");
                        }
                      }}
                      className="h-9 text-xs rounded-xl font-semibold gap-1.5"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-primary" />
                      <span>Evaluate & Accrue Now</span>
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleExportLeaveCSV}
                    className="h-9 text-xs rounded-xl font-semibold gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Export CSV</span>
                  </Button>
                </div>
              </div>

              {/* Filters bar */}
              <div className="pt-3 flex flex-col sm:flex-row items-center gap-3">
                <div className="relative flex-1 w-full">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Search by employee name, code, designation..."
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    className="pl-9 h-9 text-xs rounded-xl"
                  />
                  {empSearch && (
                    <button
                      type="button"
                      onClick={() => setEmpSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="w-full sm:w-56 shrink-0">
                  <Select value={deptFilter} onValueChange={setDeptFilter}>
                    <SelectTrigger className="h-9 text-xs rounded-xl">
                      <SelectValue placeholder="All Departments" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Departments</SelectItem>
                      {uniqueDepartments.map((d) => (
                        <SelectItem key={d} value={d}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border/60">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Employee</th>
                      {elEnabled && <th className="py-3 px-3 font-semibold">Earned Leave (EL)</th>}
                      {clEnabled && <th className="py-3 px-3 font-semibold">Casual Leave (CL)</th>}
                      {slEnabled && <th className="py-3 px-3 font-semibold">Sick Leave (SL)</th>}
                      {customLeaveList.map((cl) => (
                        <th key={cl.code} className="py-3 px-3 font-semibold">
                          {cl.name} ({cl.code})
                        </th>
                      ))}
                      <th className="py-3 px-3 font-semibold">Total Paid Available</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredEmpLeaves.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3 + (elEnabled ? 1 : 0) + (clEnabled ? 1 : 0) + (slEnabled ? 1 : 0) + customLeaveList.length}
                          className="py-12 text-center text-muted-foreground"
                        >
                          <Users className="h-8 w-8 mx-auto mb-2 opacity-30" />
                          <p className="text-sm font-medium">No matching employees found</p>
                          <p className="text-xs">Try clearing the search query or department filter</p>
                        </td>
                      </tr>
                    ) : (
                      filteredEmpLeaves.map((emp) => {
                        const el = elEnabled ? (emp.leaveBalances?.EL ?? 15) : 0;
                        const cl = clEnabled ? (emp.leaveBalances?.CL ?? 10) : 0;
                        const sl = slEnabled ? (emp.leaveBalances?.SL ?? 8) : 0;
                        const customPaidTotal = customLeaveList
                          .filter((c) => c.paid !== false)
                          .reduce((sum, c) => sum + (emp.leaveBalances?.[c.code] ?? c.policy.cycleQuota ?? 0), 0);
                        const totalPaid = el + cl + sl + customPaidTotal;
                        const threshold = company.elWorkingDaysThreshold ?? 20;
                        const cycleDays = emp.qualifyingWorkingDaysCounter ?? 0;

                        return (
                          <tr key={emp.id} className="hover:bg-muted/20 transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className="h-8 w-8 rounded-full bg-gradient-brand text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                                  {emp.name
                                    ? emp.name
                                        .split(" ")
                                        .map((n: string) => n[0])
                                        .join("")
                                        .slice(0, 2)
                                        .toUpperCase()
                                    : "EM"}
                                </div>
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-foreground flex items-center gap-1.5">
                                    <span>{emp.name}</span>
                                    <Badge variant="outline" className="font-mono text-[9px] px-1.5 py-0 border-border">
                                      {emp.empCode}
                                    </Badge>
                                  </div>
                                  <p className="text-[10px] text-muted-foreground truncate max-w-[180px] font-medium">
                                    {emp.department || "General"}
                                  </p>
                                </div>
                              </div>
                            </td>

                            {elEnabled && (
                              <td className="py-3 px-3">
                                <div className="flex items-center gap-2">
                                  <Badge className="bg-primary/10 text-primary hover:bg-primary/15 border-primary/20 text-xs font-bold px-2.5 py-0.5">
                                    {el} Days
                                  </Badge>
                                  <span className="font-mono text-xs font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-md border border-border/60">
                                    {cycleDays}/{threshold}
                                  </span>
                                </div>
                              </td>
                            )}

                            {clEnabled && (
                              <td className="py-3 px-3">
                                <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-bold px-2 py-0.5">
                                  {cl} Days
                                </Badge>
                              </td>
                            )}

                            {slEnabled && (
                              <td className="py-3 px-3">
                                <Badge variant="outline" className="bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30 font-bold px-2 py-0.5">
                                  {sl} Days
                                </Badge>
                              </td>
                            )}

                            {customLeaveList.map((c) => {
                              const bal = emp.leaveBalances?.[c.code] ?? c.policy.cycleQuota ?? 0;
                              return (
                                <td key={c.code} className="py-3 px-3">
                                  <Badge
                                    variant="outline"
                                    className="bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/30 font-bold px-2 py-0.5"
                                  >
                                    {bal} Days
                                  </Badge>
                                </td>
                              );
                            })}

                            <td className="py-3 px-3">
                              <Badge className="bg-foreground text-background font-bold px-2.5 py-0.5 shadow-xs">
                                {totalPaid} Days
                              </Badge>
                            </td>

                            <td className="py-3 px-4 text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const customInit: Record<string, number> = {};
                                  customLeaveList.forEach((c) => {
                                    customInit[c.code] = emp.leaveBalances?.[c.code] ?? c.policy.cycleQuota ?? 0;
                                  });
                                  setAdjustingEmp(emp);
                                  setAdjustForm({
                                    el: emp.leaveBalances?.EL ?? 15,
                                    cl: emp.leaveBalances?.CL ?? 10,
                                    sl: emp.leaveBalances?.SL ?? 8,
                                    workingDays: emp.qualifyingWorkingDaysCounter ?? 0,
                                    customBalances: customInit,
                                  });
                                }}
                                className="h-8 text-xs font-semibold rounded-xl gap-1"
                              >
                                <SlidersHorizontal className="h-3 w-3 text-primary" />
                                <span>Adjust</span>
                              </Button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: LEAVE POLICY TYPES & EARNED LEAVE SETTINGS */}
      {activeTab === "leave-policy" && (
        <div className="space-y-6 w-full">
          {/* Header Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border/60">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-foreground">Leave Policy Configurations</h2>
              <p className="text-xs text-muted-foreground">
                Configure cycle quotas, renewal frequency, and rollover rules for standard and custom leaves.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
              <Button
                type="button"
                variant="outline"
                onClick={handleApplyIndustryStandard}
                className="text-xs h-9 rounded-xl font-semibold gap-1.5 border-border shadow-2xs hover:bg-muted"
                title="Apply Industry Standard inputs for EL, CL, and SL"
              >
                <Sparkles className="h-4 w-4 text-amber-500" />
                <span>Select Industry standard</span>
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setCustomForm({
                    name: "",
                    code: "",
                    paid: true,
                    renewalCycle: "annual",
                    cycleQuota: 10,
                    rolloverEnabled: true,
                    maxRolloverDays: "",
                    prorateNewJoiners: true,
                  });
                  setAddCustomModalOpen(true);
                }}
                className="text-xs h-9 rounded-xl font-semibold gap-1.5 bg-primary text-primary-foreground shadow-xs"
              >
                <Plus className="h-4 w-4" />
                <span>Add Custom Leave</span>
              </Button>
            </div>
          </div>

          {/* SECTION: Holiday-Bridging (Sandwich) Leave Rule */}
          <div
            className={`rounded-2xl border p-6 space-y-4 shadow-2xs transition-all ${
              company.sandwichHolidayLeaveEnabled
                ? "border-amber-500/40 bg-amber-500/[0.04]"
                : "border-border/60 bg-muted/15"
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-foreground tracking-tight">
                    Consecutive Holiday Leave Rule
                  </h3>
                  <Badge variant="outline" className="font-mono text-[10px] font-bold px-1.5 py-0">
                    BRIDGED / SANDWICH
                  </Badge>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      company.sandwichHolidayLeaveEnabled
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                        : "bg-slate-500/10 text-muted-foreground border-border"
                    }`}
                  >
                    {company.sandwichHolidayLeaveEnabled ? "Enabled" : "Disabled"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground max-w-3xl leading-relaxed">
                  Employees taking leave between two consecutive holidays will have both flanking holidays counted as leave across Leave Balances, Approvals, Attendance, Mobile App, and Payroll calculations.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl border border-border/70 bg-background/80">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {company.sandwichHolidayLeaveEnabled ? "Enabled" : "Disabled"}
                  </span>
                  <Switch
                    checked={Boolean(company.sandwichHolidayLeaveEnabled)}
                    onCheckedChange={async (checked) => {
                      setCompany({ sandwichHolidayLeaveEnabled: checked });
                      setSavingSandwichPolicy(true);
                      try {
                        await saveAllCompanySettings();
                        toast.success(
                          checked
                            ? "Consecutive Holiday Leave Rule enabled across Leaves, Attendance & Payroll!"
                            : "Consecutive Holiday Leave Rule disabled."
                        );
                      } catch (e: any) {
                        toast.error("Failed to save holiday rule: " + (e?.message || e));
                      } finally {
                        setSavingSandwichPolicy(false);
                      }
                    }}
                    aria-label="Toggle Consecutive Holiday Leave Rule"
                  />
                </div>

                <Button
                  type="button"
                  disabled={savingSandwichPolicy}
                  onClick={async () => {
                    setSavingSandwichPolicy(true);
                    try {
                      await saveAllCompanySettings();
                      toast.success("Consecutive Holiday Leave Rule saved!");
                    } catch (e: any) {
                      toast.error("Failed to save holiday rule: " + (e?.message || e));
                    } finally {
                      setSavingSandwichPolicy(false);
                    }
                  }}
                  className="text-xs h-8 rounded-xl font-semibold gap-1.5 bg-primary text-primary-foreground shadow-xs px-4"
                >
                  {savingSandwichPolicy ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>{savingSandwichPolicy ? "Saving..." : "Save Policy"}</span>
                </Button>
              </div>
            </div>

            {company.sandwichHolidayLeaveEnabled && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-amber-500/20">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-foreground">
                    Also include Weekly Offs (Sundays / Roster Offs) as holidays in bridging checks
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    When disabled, only declared Office / Public Holidays count; when enabled, a Weekly Off paired with a Holiday or another Weekly Off is also treated as a holiday boundary.
                  </div>
                </div>
                <Switch
                  checked={Boolean(company.sandwichIncludeWeekOffs)}
                  onCheckedChange={async (checked) => {
                    setCompany({ sandwichIncludeWeekOffs: checked });
                    try {
                      await saveAllCompanySettings();
                    } catch {}
                  }}
                  aria-label="Include Weekly Offs in Consecutive Holiday Leave Rule"
                />
              </div>
            )}
          </div>

          {/* SECTION: Standard Policies */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Standard Statutory Leaves</span>
              <Badge variant="outline" className="text-[10px] font-mono">{activeStandardCount}/3 Active</Badge>
            </div>

            {/* 1. Earned Leave (EL) Policy Card */}
            <div
              className={`rounded-2xl border p-6 space-y-5 shadow-2xs transition-opacity ${
                elEnabled ? "border-border/60 bg-muted/15" : "border-border/50 bg-muted/10 opacity-75"
              }`}
            >
              {/* Card Header matching Wireframe */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-foreground tracking-tight">Earned Leave Policy</h3>
                  <Badge variant="outline" className="font-mono text-[10px] font-bold px-1.5 py-0">
                    EL
                  </Badge>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                    Paid
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      elEnabled
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                        : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30"
                    }`}
                  >
                    {elEnabled ? "Enabled" : "Disabled"}
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl border border-border/70 bg-background/80">
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      {elEnabled ? "Active" : "Disabled"}
                    </span>
                    <Switch
                      checked={elEnabled}
                      onCheckedChange={(checked) => handleToggleStandardLeave("EL", checked)}
                      aria-label="Toggle Earned Leave Policy"
                    />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!elEnabled}
                    onClick={() => {
                      const res = evaluateEarnedLeaveAccrual();
                      if (res.affectedEmployees > 0) {
                        toast.success(`Accrued +${res.creditedCount} EL days across ${res.affectedEmployees} employees!`);
                      } else {
                        toast.info("All employee working day counters are currently evaluated.");
                      }
                    }}
                    className="text-xs h-8 rounded-xl font-semibold gap-1.5 shrink-0 shadow-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-primary" />
                    <span>Evaluate & Accrue Now</span>
                  </Button>

                  <Button
                    onClick={async () => {
                      setSavingELPolicy(true);
                      try {
                        await saveAllCompanySettings();
                        toast.success("Earned Leave policy saved successfully!");
                      } catch (e: any) {
                        toast.error("Failed to save EL policy: " + (e?.message || e));
                      } finally {
                        setSavingELPolicy(false);
                      }
                    }}
                    disabled={savingELPolicy}
                    className="text-xs h-8 rounded-xl font-semibold gap-1.5 bg-primary text-primary-foreground shadow-xs px-4"
                  >
                    {savingELPolicy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    <span>{savingELPolicy ? "Saving..." : "Save Policy"}</span>
                  </Button>
                </div>
              </div>

              {!elEnabled && (
                <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  Earned Leave Policy (EL) is disabled. Employees cannot apply for Earned Leave or Leave Encashment, and working-day accruals / year-end rollovers are paused.
                </div>
              )}

              {/* Row 1: Days Per Cycle & Allocation Accrual */}
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8 items-center pt-1 ${!elEnabled ? "pointer-events-none opacity-60" : ""}`}>
                <div className="flex items-center gap-3">
                  <Input
                    type="number"
                    min={1}
                    disabled={!elEnabled}
                    value={company.elWorkingDaysThreshold ?? 20}
                    onChange={(e) =>
                      setCompany({ elWorkingDaysThreshold: Math.max(1, +e.target.value || 20) })
                    }
                    className="w-32 h-10 text-sm bg-background border-border rounded-xl font-medium"
                  />
                  <span className="text-sm font-medium text-foreground">Qualifying Working Days</span>
                </div>

                <div className="flex items-center gap-3">
                  <Input
                    type="number"
                    step="0.5"
                    min={0.5}
                    disabled={!elEnabled}
                    value={company.elDaysEarnedPerCycle ?? 2}
                    onChange={(e) =>
                      setCompany({ elDaysEarnedPerCycle: Math.max(0.5, +e.target.value || 2) })
                    }
                    className="w-32 h-10 text-sm bg-background border-border rounded-xl font-medium"
                  />
                  <span className="text-sm font-medium text-foreground">Days Credited Per Cycle</span>
                  <PolicyInfoTip
                    title="Earned Leave - Working-Day Accrual Rule"
                    description={
                      <div className="space-y-1">
                        <p>Credits EL automatically after an employee completes qualifying working days.</p>
                        <p>
                          <strong>Helper Rule:</strong> For every{" "}
                          <strong>{company.elWorkingDaysThreshold ?? 20}</strong> actual working days completed
                          (excluding Sundays, roster week-offs, holiday Saturdays, and public holidays),{" "}
                          <strong>{company.elDaysEarnedPerCycle ?? 2}</strong> Earned Leave day(s) will be credited to
                          the employee&apos;s EL balance.
                        </p>
                      </div>
                    }
                  />
                </div>
              </div>

              {/* Row 2: [ Toggle ] Rollover / Carry Forward Policy (i) */}
              <div className={`flex items-center gap-3 pt-1 ${!elEnabled ? "pointer-events-none opacity-60" : ""}`}>
                <Switch
                  disabled={!elEnabled}
                  checked={company.elCarryForwardEnabled !== false}
                  onCheckedChange={(checked) => setCompany({ elCarryForwardEnabled: checked })}
                />
                <span className="text-sm font-medium text-foreground">Carry Forward Policy</span>
                <PolicyInfoTip
                  title="Earned Leave - Carry Forward Policy"
                  description={
                    company.elCarryForwardEnabled !== false
                      ? `At year-end reset, remaining EL balance is carried forward up to ${company.elMaxCarryForwardDays ?? 20} days. Any excess balance above the cap expires unless encashed.`
                      : "All unused Earned Leave balances expire at year-end. Employees start the new leave year with 0 EL."
                  }
                />
              </div>

              {/* Row 3: [ Input ] Days Cap */}
              <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${!elEnabled ? "pointer-events-none opacity-60" : ""}`}>
                <div className="flex items-center gap-3">
                  <Input
                    type="number"
                    min={0}
                    placeholder="No Cap"
                    disabled={!elEnabled || company.elCarryForwardEnabled === false}
                    value={company.elMaxCarryForwardDays ?? 20}
                    onChange={(e) =>
                      setCompany({ elMaxCarryForwardDays: Math.max(0, +e.target.value || 0) })
                    }
                    className="w-32 h-10 text-sm bg-background border-border rounded-xl font-medium disabled:opacity-50"
                  />
                  <span className="text-sm font-medium text-foreground">Days Cap</span>
                </div>

                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={!elEnabled}
                  onClick={() => setRolloverConfirmOpen(true)}
                  className="text-xs h-8 rounded-xl font-semibold gap-1.5 self-start sm:self-auto"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{company.elCarryForwardEnabled !== false ? "Run Year-End Rollover" : "Run Year-End Reset"}</span>
                </Button>
              </div>

              {/* Row 4: [ Toggle ] Leave Encashment Policy (i) */}
              <div className={`flex items-center gap-3 pt-1 ${!elEnabled ? "pointer-events-none opacity-60" : ""}`}>
                <Switch
                  disabled={!elEnabled}
                  checked={company.elEncashmentEnabled !== false}
                  onCheckedChange={(checked) => setCompany({ elEncashmentEnabled: checked })}
                />
                <span className="text-sm font-medium text-foreground">Leave Encashment Policy</span>
                <PolicyInfoTip
                  title="Earned Leave - Encashment Policy"
                  description="Allows employees to encash unused EL for direct monetary payout in monthly payroll based on their daily encashment rate."
                />
              </div>

              {/* Row 5: Encashment sub-options (when enabled) */}
              {elEnabled && company.elEncashmentEnabled !== false && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8 items-center pt-1">
                  <div className="flex items-center gap-3">
                    <Select
                      value={company.elEncashmentCalculationBase || "basic_plus_da"}
                      onValueChange={(val: any) => setCompany({ elEncashmentCalculationBase: val })}
                    >
                      <SelectTrigger className="w-48 h-10 text-sm bg-background border-border rounded-xl">
                        <SelectValue placeholder="Select Basis" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="basic_plus_da">Basic + DA (Statutory standard)</SelectItem>
                        <SelectItem value="gross_salary">Gross Salary (Fixed Monthly CTC)</SelectItem>
                      </SelectContent>
                    </Select>
                    <span className="text-sm font-medium text-foreground">Rate Basis</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <Input
                      type="number"
                      min={0}
                      value={company.elEncashmentMinBalanceRequired ?? 0}
                      onChange={(e) =>
                        setCompany({
                          elEncashmentMinBalanceRequired: Math.max(0, +e.target.value || 0),
                        })
                      }
                      className="w-32 h-10 text-sm bg-background border-border rounded-xl font-medium"
                    />
                    <span className="text-sm font-medium text-foreground">Min Balance Required</span>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Casual Leave (CL) Policy Card */}
            <PeriodicLeavePolicyCard
              leaveType="CL"
              title="Casual Leave Policy"
              code="CL"
              paid={true}
              enabled={clEnabled}
              onToggleEnabled={(checked) => handleToggleStandardLeave("CL", checked)}
              policy={company.leavePolicies?.CL || DEFAULT_LEAVE_POLICIES.CL}
              onUpdate={(updated) =>
                setCompany({
                  leavePolicies: {
                    ...(company.leavePolicies || DEFAULT_LEAVE_POLICIES),
                    CL: updated,
                  },
                })
              }
              onSave={async () => {
                await saveAllCompanySettings();
                toast.success("Casual Leave policy saved successfully!");
              }}
              onPreviewRun={(type) => {
                setRenewalModalType(type);
                setRenewalModalOpen(true);
              }}
            />

            {/* 3. Sick Leave (SL) Policy Card */}
            <PeriodicLeavePolicyCard
              leaveType="SL"
              title="Sick Leave Policy"
              code="SL"
              paid={true}
              enabled={slEnabled}
              onToggleEnabled={(checked) => handleToggleStandardLeave("SL", checked)}
              policy={company.leavePolicies?.SL || DEFAULT_LEAVE_POLICIES.SL}
              onUpdate={(updated) =>
                setCompany({
                  leavePolicies: {
                    ...(company.leavePolicies || DEFAULT_LEAVE_POLICIES),
                    SL: updated,
                  },
                })
              }
              onSave={async () => {
                await saveAllCompanySettings();
                toast.success("Sick Leave policy saved successfully!");
              }}
              onPreviewRun={(type) => {
                setRenewalModalType(type);
                setRenewalModalOpen(true);
              }}
            />
          </div>

          {/* SECTION: Custom Policies */}
          <div className="space-y-4 pt-4 border-t border-border/60">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Custom Company Leaves</span>
                <Badge variant="outline" className="text-[10px] font-mono">{customLeaveList.length} Active</Badge>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setCustomForm({
                    name: "",
                    code: "",
                    paid: true,
                    renewalCycle: "annual",
                    cycleQuota: 10,
                    rolloverEnabled: true,
                    maxRolloverDays: "",
                    prorateNewJoiners: true,
                  });
                  setAddCustomModalOpen(true);
                }}
                className="text-xs h-7 rounded-lg font-semibold gap-1"
              >
                <Plus className="h-3 w-3" />
                <span>Add Custom Policy</span>
              </Button>
            </div>

            {customLeaveList.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border/80 bg-muted/10 p-8 text-center space-y-3">
                <div className="h-10 w-10 mx-auto rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Tag className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-foreground">No Custom Leave Policies Configured</h4>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1">
                    Add custom company leaves like Maternity Leave, Paternity Leave, Comp Off, or Bereavement Leave with custom quotas and rollover rules.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setCustomForm({
                      name: "",
                      code: "",
                      paid: true,
                      renewalCycle: "annual",
                      cycleQuota: 10,
                      rolloverEnabled: true,
                      maxRolloverDays: "",
                      prorateNewJoiners: true,
                    });
                    setAddCustomModalOpen(true);
                  }}
                  className="text-xs font-semibold rounded-xl gap-1.5 bg-primary text-primary-foreground shadow-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Custom Leave</span>
                </Button>
              </div>
            ) : (
              <div className="space-y-5">
                {customLeaveList.map((custom) => (
                  <PeriodicLeavePolicyCard
                    key={custom.code}
                    leaveType={custom.code}
                    title={`${custom.name} Policy`}
                    code={custom.code}
                    isCustom={true}
                    paid={custom.paid}
                    policy={custom.policy}
                    onUpdate={(updated) => {
                      setCompany({
                        leavePolicies: {
                          ...(company.leavePolicies || DEFAULT_LEAVE_POLICIES),
                          [custom.code]: updated,
                        },
                      });
                    }}
                    onSave={async () => {
                      await saveAllCompanySettings();
                      toast.success(`${custom.name} policy saved successfully!`);
                    }}
                    onPreviewRun={(type) => {
                      setRenewalModalType(type);
                      setRenewalModalOpen(true);
                    }}
                    onDelete={() => {
                      setDeleteCustomConfirm({
                        open: true,
                        customId: custom.id,
                        code: custom.code,
                        name: custom.name,
                      });
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PERMISSION POLICY TYPES */}
      {activeTab === "permission-policy" && (
        <div className="space-y-6 w-full">
          <Card className="rounded-2xl border-border bg-card shadow-xs">
            <CardHeader className="pb-4 border-b border-border/60">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                      <Clock className="h-4 w-4" />
                    </div>
                    <CardTitle className="text-base font-bold">Permission Policy Types</CardTitle>
                    <Badge variant="outline" className="text-xs font-semibold">
                      {(company.permissionTypes || []).length} Types
                    </Badge>
                  </div>
                  <CardDescription className="text-xs">
                    Configure short-duration permission allowances (e.g. 2 hours per month). Employees apply in hours for late entry, early exit, or personal emergency. Quotas reset automatically based on selected frequency.
                  </CardDescription>
                </div>

                <Button
                  size="sm"
                  onClick={() => {
                    const currentList = company.permissionTypes ?? [
                      { id: "perm-gen", name: "Standard Permission", maxHours: 2, period: "month", maxRequestsPerMonth: 2, paid: true }
                    ];
                    setCompany({
                      permissionTypes: [
                        ...currentList,
                        {
                          id: crypto.randomUUID(),
                          name: "Personal Permission",
                          maxHours: 2,
                          period: "month",
                          maxRequestsPerMonth: 2,
                          paid: true,
                        },
                      ],
                    });
                  }}
                  className="gap-1.5 text-xs h-9 rounded-xl font-semibold bg-primary text-primary-foreground"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Permission Type</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-6 space-y-4">
              <div className="grid grid-cols-[1fr_130px_130px_140px_100px_40px] gap-3 text-xs text-muted-foreground font-semibold px-2 uppercase tracking-wider">
                <span>Permission Name</span>
                <span>Allowed Hours</span>
                <span>Reset Cycle</span>
                <span>Max Requests / Mo</span>
                <span className="text-center">Paid Status</span>
                <span />
              </div>

              {(company.permissionTypes ?? [
                { id: "perm-gen", name: "Standard Permission", maxHours: 2, period: "month", maxRequestsPerMonth: 2, paid: true }
              ]).map((p, i) => {
                const currentList = company.permissionTypes ?? [
                  { id: "perm-gen", name: "Standard Permission", maxHours: 2, period: "month", maxRequestsPerMonth: 2, paid: true }
                ];
                return (
                  <div
                    key={p.id}
                    className="grid grid-cols-[1fr_130px_130px_140px_100px_40px] gap-3 items-center p-2 rounded-xl border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors"
                  >
                    <Input
                      value={p.name}
                      placeholder="e.g. Standard Permission"
                      onChange={(e) => {
                        const copy = [...currentList];
                        copy[i] = { ...p, name: e.target.value };
                        setCompany({ permissionTypes: copy });
                      }}
                      className="font-medium text-xs h-9"
                    />

                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        value={p.maxHours}
                        min={0.5}
                        step={0.5}
                        onChange={(e) => {
                          const copy = [...currentList];
                          copy[i] = { ...p, maxHours: +e.target.value || 0 };
                          setCompany({ permissionTypes: copy });
                        }}
                        className="font-semibold text-xs h-9 text-center"
                      />
                      <span className="text-xs text-muted-foreground font-medium">hrs</span>
                    </div>

                    <div className="flex items-center rounded-lg border border-border overflow-hidden text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const copy = [...currentList];
                          copy[i] = { ...p, period: "month" };
                          setCompany({ permissionTypes: copy });
                        }}
                        className={`flex-1 py-1.5 text-center transition-colors ${
                          p.period === "month"
                            ? "bg-primary text-primary-foreground font-semibold"
                            : "text-muted-foreground hover:bg-muted/60"
                        }`}
                      >
                        /Mo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const copy = [...currentList];
                          copy[i] = { ...p, period: "year" };
                          setCompany({ permissionTypes: copy });
                        }}
                        className={`flex-1 py-1.5 text-center transition-colors ${
                          p.period === "year"
                            ? "bg-primary text-primary-foreground font-semibold"
                            : "text-muted-foreground hover:bg-muted/60"
                        }`}
                      >
                        /Yr
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        value={p.maxRequestsPerMonth ?? ""}
                        placeholder="2"
                        onChange={(e) => {
                          const copy = [...currentList];
                          const val = e.target.value === "" ? undefined : +e.target.value || 0;
                          copy[i] = { ...p, maxRequestsPerMonth: val };
                          setCompany({ permissionTypes: copy });
                        }}
                        className="font-semibold text-xs h-9 text-center"
                      />
                      <span className="text-xs text-muted-foreground font-medium">times</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const copy = [...currentList];
                        copy[i] = { ...p, paid: p.paid === false ? true : false };
                        setCompany({ permissionTypes: copy });
                      }}
                      className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        p.paid !== false
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {p.paid !== false ? "Paid" : "Unpaid"}
                    </button>

                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() =>
                        setCompany({
                          permissionTypes: currentList.filter((_, j) => j !== i),
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}

              <div className="flex items-center justify-between pt-4 border-t border-border/60">
                <p className="text-[11px] text-muted-foreground">
                  Short permissions deduct from monthly working hours and are cross-referenced during attendance regularization.
                </p>

                <Button
                  onClick={async () => {
                    setSavingLeavePolicy(true);
                    try {
                      await saveAllCompanySettings();
                      toast.success("Permission policy types saved to cloud database!");
                    } catch (e: any) {
                      toast.error("Failed to save permission policy: " + (e?.message || e));
                    } finally {
                      setSavingLeavePolicy(false);
                    }
                  }}
                  disabled={savingLeavePolicy}
                  className="gap-2 bg-primary text-primary-foreground font-semibold px-6 h-9 rounded-xl shadow-xs"
                >
                  {savingLeavePolicy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span>{savingLeavePolicy ? "Saving Policy..." : "Save Permission Policy"}</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: ABSENCE OF WORK CONTROL (AWOL) */}
      {activeTab === "awol-control" && (
        <div className="space-y-6 w-full">
          <div className="rounded-2xl border border-rose-500/25 bg-card p-6 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="h-11 w-11 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
                  <ShieldAlert className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-lg font-semibold text-foreground">
                      Unauthorized Absence (AWOL) Control
                    </h2>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                        company.awolControlEnabled
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {company.awolControlEnabled ? "Active" : "Disabled"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Monitor consecutive uninformed absences (Status: 'A'), trigger automated AWOL warnings or terminations, and apply daily penalty deductions in payroll.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-end sm:self-center bg-muted/40 px-3.5 py-2 rounded-xl border border-border">
                <span className="text-xs font-semibold text-foreground">
                  {company.awolControlEnabled ? "Enabled" : "Disabled"}
                </span>
                <Switch
                  checked={Boolean(company.awolControlEnabled)}
                  onCheckedChange={(checked) => {
                    setCompany({
                      awolControlEnabled: checked,
                      awolDaysLimit: company.awolDaysLimit ?? 3,
                      awolPenaltyAmountPerDay: company.awolPenaltyAmountPerDay ?? 500,
                    });
                    toast.success(
                      checked
                        ? "Unauthorized Absence (AWOL) Control enabled"
                        : "Unauthorized Absence (AWOL) Control disabled"
                    );
                  }}
                />
              </div>
            </div>

            <div
              className={`grid transition-all duration-300 ease-in-out ${
                company.awolControlEnabled
                  ? "grid-rows-[1fr] opacity-100 pt-2 border-t border-border/60"
                  : "grid-rows-[0fr] opacity-0 pointer-events-none"
              }`}
            >
              <div className="overflow-hidden space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* A. Termination Settings */}
                  <div className="rounded-xl border border-border bg-muted/15 p-4 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[11px] font-bold">
                            A
                          </span>
                          Termination Settings
                        </h3>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Track consecutive unauthorized absent working days and enforce AWOL thresholds.
                        </p>
                      </div>
                      <Switch
                        checked={Boolean(company.awolTerminationEnabled)}
                        onCheckedChange={(checked) =>
                          setCompany({
                            awolTerminationEnabled: checked,
                            awolDaysLimit: company.awolDaysLimit ?? 3,
                          })
                        }
                      />
                    </div>

                    <div
                      className={`grid transition-all duration-300 ease-in-out ${
                        company.awolTerminationEnabled
                          ? "grid-rows-[1fr] opacity-100 pt-3 border-t border-border/60"
                          : "grid-rows-[0fr] opacity-0 pointer-events-none"
                      }`}
                    >
                      <div className="overflow-hidden space-y-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-foreground">
                            Consecutive AWOL Days Limit
                          </Label>
                          <div className="flex items-center gap-2">
                            <Input
                              type="number"
                              min={1}
                              value={company.awolDaysLimit ?? 3}
                              onChange={(e) => {
                                const val = Math.max(1, Number(e.target.value) || 1);
                                setCompany({ awolDaysLimit: val });
                              }}
                              className="w-28 font-semibold"
                            />
                            <span className="text-xs text-muted-foreground font-medium">
                              Consecutive Working Days (triggers on Day {(company.awolDaysLimit ?? 3) + 1})
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            If set to 3 days, crossing into the 4th consecutive day of unauthorized absence (Status: 'A') triggers termination alerts and AWOL warning badges.
                          </p>
                        </div>

                        <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <Label className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                              Auto-Terminate Employee
                            </Label>
                            <Switch
                              checked={Boolean(company.awolAutoTerminate)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setConfirmAutoTerminateOpen(true);
                                } else {
                                  setCompany({ awolAutoTerminate: false });
                                  toast.info("Auto-Terminate Employee disabled");
                                }
                              }}
                            />
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            Automatically update employee status to 'Terminated (AWOL)' when they reach (Limit + 1) consecutive days of unauthorized absence.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* B. Penalty Deduction Settings */}
                  <div className="rounded-xl border border-border bg-muted/15 p-4 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[11px] font-bold">
                            B
                          </span>
                          Penalty Deduction Settings
                        </h3>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Apply a per-day flat fine on uninformed absences during monthly payroll runs.
                        </p>
                      </div>
                      <Switch
                        checked={Boolean(company.awolPenaltyEnabled)}
                        onCheckedChange={(checked) =>
                          setCompany({
                            awolPenaltyEnabled: checked,
                            awolPenaltyAmountPerDay: company.awolPenaltyAmountPerDay ?? 500,
                          })
                        }
                      />
                    </div>

                    <div
                      className={`grid transition-all duration-300 ease-in-out ${
                        company.awolPenaltyEnabled
                          ? "grid-rows-[1fr] opacity-100 pt-3 border-t border-border/60"
                          : "grid-rows-[0fr] opacity-0 pointer-events-none"
                      }`}
                    >
                      <div className="overflow-hidden space-y-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-foreground">
                            AWOL Penalty Amount (₹ per day)
                          </Label>
                          <div className="relative max-w-xs">
                            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-xs font-bold text-muted-foreground">
                              <IndianRupee className="h-3.5 w-3.5" />
                            </span>
                            <Input
                              type="number"
                              min={0}
                              value={company.awolPenaltyAmountPerDay ?? 500}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setCompany({ awolPenaltyAmountPerDay: val });
                              }}
                              className="pl-8 font-semibold"
                            />
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            Additional flat penalty deducted from Net Salary per unauthorized absent day (on top of standard Loss of Pay proration).
                          </p>
                        </div>

                        <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-[11px] text-muted-foreground space-y-1">
                          <div className="font-semibold text-blue-700 dark:text-blue-300">
                            Payroll Impact Preview
                          </div>
                          <div>
                            1 Uninformed Absent Day ('A') = Standard 1-Day LOP +{" "}
                            <span className="font-bold text-foreground">
                              ₹{(company.awolPenaltyAmountPerDay ?? 500).toLocaleString("en-IN")}/day
                            </span>{" "}
                            AWOL Penalty (excluded for Paid Leave 'PL' and Informed Leave 'IL').
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Save Button for AWOL Control */}
                <div className="flex justify-end pt-2">
                  <Button
                    onClick={async () => {
                      setSavingLeavePolicy(true);
                      try {
                        await saveAllCompanySettings();
                        toast.success("Unauthorized absence (AWOL) control settings saved!");
                      } catch (e: any) {
                        toast.error("Failed to save absence control: " + (e?.message || e));
                      } finally {
                        setSavingLeavePolicy(false);
                      }
                    }}
                    disabled={savingLeavePolicy}
                    className="gap-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold px-6 h-9 rounded-xl shadow-xs"
                  >
                    {savingLeavePolicy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    <span>{savingLeavePolicy ? "Saving Settings..." : "Save Absence Control"}</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Confirmation Modal for Auto-Terminate Option */}
          <Dialog open={confirmAutoTerminateOpen} onOpenChange={setConfirmAutoTerminateOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-5 w-5" />
                  Enable Auto-Terminate for AWOL?
                </DialogTitle>
                <DialogDescription className="pt-2 text-xs leading-relaxed text-muted-foreground">
                  Enabling <strong>Auto-Terminate Employee</strong> will automatically mark any active employee as{" "}
                  <span className="font-bold text-rose-600 dark:text-rose-400">Terminated (AWOL)</span> and revoke their portal access once they cross{" "}
                  <strong>{(company.awolDaysLimit ?? 3) + 1}+ consecutive working days</strong> of unauthorized absence (Status: 'A').
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                Are you sure you want to enable automatic termination on Day {(company.awolDaysLimit ?? 3) + 1} of consecutive AWOL?
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="outline"
                  onClick={() => setConfirmAutoTerminateOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  className="bg-rose-600 hover:bg-rose-700 text-white"
                  onClick={() => {
                    setCompany({ awolAutoTerminate: true });
                    setConfirmAutoTerminateOpen(false);
                    toast.warning(
                      `Auto-Terminate enabled: employees reaching ${(company.awolDaysLimit ?? 3) + 1}+ consecutive AWOL days will be automatically terminated.`
                    );
                  }}
                >
                  Yes, Enable Auto-Terminate
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}
      {/* ========================================================================= */}
      {/* 5. ADD / EDIT HOLIDAY MODAL */}
      {/* ========================================================================= */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Office Holiday" : "Add Office Holiday"}</DialogTitle>
            <DialogDescription>
              Declare an official company holiday that will be published to all employees.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div>
              <Label className="text-xs font-semibold">Holiday Name *</Label>
              <Input
                placeholder="e.g. Independence Day, Diwali, Eid al-Fitr"
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold">From Date *</Label>
                <Input
                  type="date"
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold">To Date (Optional)</Label>
                <Input
                  type="date"
                  value={holidayToDate}
                  onChange={(e) => setHolidayToDate(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold">Holiday Classification *</Label>
              <Select value={holidayType} onValueChange={(v) => setHolidayType(v as HolidayType)}>
                <SelectTrigger className="mt-1 text-xs">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(HOLIDAY_TYPE_CONFIG).map(([k, cfg]) => (
                    <SelectItem key={k} value={k}>
                      {cfg.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-semibold">Applicable Branch Location</Label>
              <Select value={holidayBranches} onValueChange={setHolidayBranches}>
                <SelectTrigger className="mt-1 text-xs">
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Branches & Locations</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-muted/20">
              <input
                type="checkbox"
                id="isMandatoryCheck"
                checked={holidayMandatory}
                onChange={(e) => setHolidayMandatory(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
              />
              <label htmlFor="isMandatoryCheck" className="text-xs font-medium cursor-pointer">
                Mandatory Paid Holiday (All employees off)
              </label>
            </div>

            <div>
              <Label className="text-xs font-semibold">Description / Notes</Label>
              <Textarea
                placeholder="Optional notes regarding celebrations, regional rules, etc."
                value={holidayDesc}
                onChange={(e) => setHolidayDesc(e.target.value)}
                className="mt-1 text-xs h-16"
              />
            </div>
          </div>

          <DialogFooter className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSaveHoliday} className="bg-gradient-brand text-white font-bold">
              {editingId ? "Save Changes" : "Create Holiday"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 6. BULK IMPORT MODAL */}
      {/* ========================================================================= */}
      <Dialog open={bulkModalOpen} onOpenChange={setBulkModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-purple-600" />
              Bulk Holiday CSV Import Preview
            </DialogTitle>
            <DialogDescription>
              Review the parsed rows from your CSV file before committing to the company calendar.
            </DialogDescription>
          </DialogHeader>

          {parsedBulk && (
            <div className="space-y-4 py-2 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-lg border border-border bg-muted/20 text-center">
                  <span className="text-muted-foreground block text-[11px]">Total Rows</span>
                  <span className="font-bold text-base">{parsedBulk.totalCount}</span>
                </div>
                <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-center">
                  <span className="text-emerald-700 block text-[11px]">Valid Holidays</span>
                  <span className="font-bold text-base text-emerald-700">{parsedBulk.validCount}</span>
                </div>
                <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-center">
                  <span className="text-rose-700 block text-[11px]">Errors / Skipped</span>
                  <span className="font-bold text-base text-rose-700">{parsedBulk.errorCount}</span>
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto border border-border rounded-lg">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-muted/60 sticky top-0 border-b border-border">
                    <tr>
                      <th className="p-2">Line</th>
                      <th className="p-2">Name</th>
                      <th className="p-2">Date</th>
                      <th className="p-2">Type</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {parsedBulk.parsedRows.map((r, i) => (
                      <tr key={i} className={r.isValid ? "hover:bg-muted/20" : "bg-rose-500/10"}>
                        <td className="p-2 text-muted-foreground">{i + 1}</td>
                        <td className="p-2 font-semibold">{r.name || "—"}</td>
                        <td className="p-2 font-mono">{r.date || "—"}</td>
                        <td className="p-2">{r.type}</td>
                        <td className="p-2">
                          {r.isValid ? (
                            <span className="text-emerald-600 font-bold">✓ Ready</span>
                          ) : (
                            <span className="text-rose-600 font-medium">{r.errors.join(", ")}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <DialogFooter className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setBulkModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmImport}
              disabled={importing || !parsedBulk || parsedBulk.validCount === 0}
              className="bg-gradient-brand text-white font-bold"
            >
              {importing ? "Importing..." : `Import ${parsedBulk?.validCount || 0} Holidays`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 6.5. BULK IMPORT EMPLOYEE LEAVE BALANCES MODAL */}
      {/* ========================================================================= */}
      <Dialog open={bulkBalanceModalOpen} onOpenChange={(open) => !open && setBulkBalanceModalOpen(false)}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col p-6 rounded-3xl border border-border shadow-2xl">
          <DialogHeader className="pb-3 border-b border-border/60">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-2xl bg-gradient-brand text-white flex items-center justify-center font-bold shadow-soft shrink-0">
                <Upload className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold">Bulk Import Employee Leave Balances</DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Review parsed records and preview changes before updating employee leave quotas and accrual counters.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {parsedBulkBalances && (
            <div className="flex-1 overflow-y-auto space-y-4 py-3 text-xs pr-1">
              {/* Metric summary badges */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-border bg-muted/30 text-center">
                  <span className="text-muted-foreground block text-[11px] font-medium">Total Staff in CSV</span>
                  <span className="font-bold text-base text-foreground">{parsedBulkBalances.totalCount}</span>
                </div>
                <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-center">
                  <span className="text-emerald-700 dark:text-emerald-400 block text-[11px] font-medium">Valid Records</span>
                  <span className="font-bold text-base text-emerald-700 dark:text-emerald-400">{parsedBulkBalances.validCount}</span>
                </div>
                <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-center">
                  <span className="text-rose-700 dark:text-rose-400 block text-[11px] font-medium">Errors / Skipped</span>
                  <span className="font-bold text-base text-rose-700 dark:text-rose-400">{parsedBulkBalances.errorCount}</span>
                </div>
                <div className="p-3 rounded-xl border border-primary/30 bg-primary/10 text-center">
                  <span className="text-primary block text-[11px] font-medium">Will Be Modified</span>
                  <span className="font-bold text-base text-primary">{parsedBulkBalances.changedCount}</span>
                </div>
              </div>

              {/* Info banner if there are errors */}
              {parsedBulkBalances.errorCount > 0 && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold">{parsedBulkBalances.errorCount} row(s) contain validation errors or unrecognised employee codes.</p>
                    <p className="text-[11px] opacity-90">Only valid rows will be imported. Rows with errors will be skipped automatically.</p>
                  </div>
                </div>
              )}

              {/* Detailed Preview Table */}
              <div className="border border-border/80 rounded-2xl overflow-hidden shadow-xs">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/70 text-muted-foreground font-semibold border-b border-border text-[11px] sticky top-0 backdrop-blur-sm z-10">
                      <tr>
                        <th className="py-2.5 px-3 text-left">#</th>
                        <th className="py-2.5 px-3 text-left">Employee</th>
                        <th className="py-2.5 px-3 text-left">Earned Leave (EL)</th>
                        <th className="py-2.5 px-3 text-left">Casual Leave (CL)</th>
                        <th className="py-2.5 px-3 text-left">Sick Leave (SL)</th>
                        <th className="py-2.5 px-3 text-left">Working Days</th>
                        {parsedBulkBalances.leaveKeys
                          .filter((k) => k.isCustom)
                          .map((k) => (
                            <th key={k.code} className="py-2.5 px-3 text-left">
                              {k.label}
                            </th>
                          ))}
                        <th className="py-2.5 px-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {parsedBulkBalances.parsedRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={cn(
                            "transition-colors",
                            !row.isValid
                              ? "bg-rose-500/5 hover:bg-rose-500/10"
                              : row.hasChanges
                              ? "bg-primary/5 hover:bg-primary/10"
                              : "hover:bg-muted/20"
                          )}
                        >
                          <td className="py-2.5 px-3 font-mono text-[10px] text-muted-foreground">{row.rowNumber}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-foreground flex items-center gap-1.5">
                              <span>{row.empName}</span>
                              {row.empCode && (
                                <Badge variant="outline" className="font-mono text-[9px] px-1 py-0">
                                  {row.empCode}
                                </Badge>
                              )}
                            </div>
                            {row.department && (
                              <p className="text-[10px] text-muted-foreground">{row.department}</p>
                            )}
                          </td>

                          {/* EL */}
                          <td className="py-2.5 px-3">
                            <DiffBalanceCell
                              current={row.currentBalances.EL ?? 0}
                              next={row.newBalances.EL ?? 0}
                            />
                          </td>

                          {/* CL */}
                          <td className="py-2.5 px-3">
                            <DiffBalanceCell
                              current={row.currentBalances.CL ?? 0}
                              next={row.newBalances.CL ?? 0}
                            />
                          </td>

                          {/* SL */}
                          <td className="py-2.5 px-3">
                            <DiffBalanceCell
                              current={row.currentBalances.SL ?? 0}
                              next={row.newBalances.SL ?? 0}
                            />
                          </td>

                          {/* Working days counter */}
                          <td className="py-2.5 px-3">
                            <DiffBalanceCell
                              current={row.currentWorkingDays}
                              next={row.newWorkingDays}
                              suffix="d"
                            />
                          </td>

                          {/* Custom Leaves */}
                          {parsedBulkBalances.leaveKeys
                            .filter((k) => k.isCustom)
                            .map((k) => (
                              <td key={k.code} className="py-2.5 px-3">
                                <DiffBalanceCell
                                  current={row.currentBalances[k.code] ?? 0}
                                  next={row.newBalances[k.code] ?? 0}
                                />
                              </td>
                            ))}

                          {/* Status / Errors */}
                          <td className="py-2.5 px-3 text-center">
                            {row.isValid ? (
                              row.hasChanges ? (
                                <Badge className="bg-primary/10 text-primary border-primary/20 text-[10px] font-semibold">
                                  Updated
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-muted-foreground text-[10px]">
                                  Unchanged
                                </Badge>
                              )
                            ) : (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Badge variant="destructive" className="text-[10px] cursor-help gap-1">
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      <span>Invalid</span>
                                    </Badge>
                                  </TooltipTrigger>
                                  <TooltipContent className="max-w-xs text-xs">
                                    {row.errors.join(", ")}
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-3 border-t border-border/60">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setBulkBalanceModalOpen(false)}
              className="rounded-xl text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmBalanceImport}
              disabled={importingBalances || !parsedBulkBalances || parsedBulkBalances.validCount === 0}
              className="bg-gradient-brand text-white font-bold rounded-xl text-xs gap-1.5"
            >
              {importingBalances ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Updating Balances...</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Apply to {parsedBulkBalances?.validCount || 0} Employees</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ADJUST EMPLOYEE LEAVE BALANCES DIALOG */}
      <Dialog open={Boolean(adjustingEmp)} onOpenChange={(open) => !open && setAdjustingEmp(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-primary" />
              <span>Adjust Leave Balances</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Manually modify available leave quotas or working-day counter for{" "}
              <strong className="text-foreground">{adjustingEmp?.name}</strong> ({adjustingEmp?.empCode}).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {(elEnabled || clEnabled || slEnabled) ? (
              <div className="grid grid-cols-3 gap-3">
                {elEnabled && (
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-primary">Earned Leave (EL)</Label>
                    <Input
                      type="number"
                      step="0.5"
                      min="0"
                      value={adjustForm.el}
                      onChange={(e) => setAdjustForm((p) => ({ ...p, el: +e.target.value || 0 }))}
                      className="text-xs h-9 text-center font-bold"
                    />
                    <span className="text-[10px] text-muted-foreground block text-center">Days</span>
                  </div>
                )}

                {clEnabled && (
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Casual Leave (CL)</Label>
                    <Input
                      type="number"
                      step="0.5"
                      min="0"
                      value={adjustForm.cl}
                      onChange={(e) => setAdjustForm((p) => ({ ...p, cl: +e.target.value || 0 }))}
                      className="text-xs h-9 text-center font-bold"
                    />
                    <span className="text-[10px] text-muted-foreground block text-center">Days</span>
                  </div>
                )}

                {slEnabled && (
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-sky-600 dark:text-sky-400">Sick Leave (SL)</Label>
                    <Input
                      type="number"
                      step="0.5"
                      min="0"
                      value={adjustForm.sl}
                      onChange={(e) => setAdjustForm((p) => ({ ...p, sl: +e.target.value || 0 }))}
                      className="text-xs h-9 text-center font-bold"
                    />
                    <span className="text-[10px] text-muted-foreground block text-center">Days</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
                All standard statutory leave policies (EL/CL/SL) are currently disabled.
              </div>
            )}

            {elEnabled && (
              <div className="space-y-1.5 p-3 rounded-xl border border-border bg-muted/20">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium">Qualifying Working Days Counter</Label>
                  <span className="text-[11px] font-bold text-primary font-mono">
                    {adjustForm.workingDays} / {company.elWorkingDaysThreshold ?? 20} days
                  </span>
                </div>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  value={adjustForm.workingDays}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, workingDays: Math.max(0, +e.target.value || 0) }))}
                  className="text-xs h-8"
                />
                <p className="text-[10px] text-muted-foreground">
                  Progress towards next cycle (+{company.elDaysEarnedPerCycle ?? 2} EL upon reaching {company.elWorkingDaysThreshold ?? 20} qualifying days).
                </p>
              </div>
            )}

            {customLeaveList.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/60">
                <Label className="text-xs font-semibold text-foreground">Custom Leave Policies</Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {customLeaveList.map((cl) => (
                    <div key={cl.code} className="space-y-1">
                      <Label className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 truncate block">
                        {cl.name} ({cl.code})
                      </Label>
                      <Input
                        type="number"
                        step="0.5"
                        min="0"
                        value={adjustForm.customBalances[cl.code] ?? 0}
                        onChange={(e) => {
                          const val = Math.max(0, +e.target.value || 0);
                          setAdjustForm((p) => ({
                            ...p,
                            customBalances: { ...p.customBalances, [cl.code]: val },
                          }));
                        }}
                        className="text-xs h-9 text-center font-bold"
                      />
                      <span className="text-[10px] text-muted-foreground block text-center">Days</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setAdjustingEmp(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={async () => {
                if (!adjustingEmp) return;
                updateEmployee(adjustingEmp.id, {
                  leaveBalances: {
                    ...(adjustingEmp.leaveBalances || {}),
                    ...(elEnabled ? { EL: Math.max(0, adjustForm.el) } : {}),
                    ...(clEnabled ? { CL: Math.max(0, adjustForm.cl) } : {}),
                    ...(slEnabled ? { SL: Math.max(0, adjustForm.sl) } : {}),
                    ...adjustForm.customBalances,
                  },
                  ...(elEnabled ? { qualifyingWorkingDaysCounter: Math.max(0, adjustForm.workingDays) } : {}),
                });
                await saveAllCompanySettings();
                toast.success(`Updated leave balances for ${adjustingEmp.name}`);
                setAdjustingEmp(null);
              }}
              className="bg-primary text-primary-foreground font-semibold"
            >
              Save Balances
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* YEAR-END LEAVE ROLLOVER CONFIRMATION MODAL */}
      <Dialog open={rolloverConfirmOpen} onOpenChange={setRolloverConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              <span>Confirm Year-End Leave Rollover</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {company.elCarryForwardEnabled !== false
                ? `This will process all employee EL balances. Unused EL above ${company.elMaxCarryForwardDays ?? 20} days will lapse, and up to ${company.elMaxCarryForwardDays ?? 20} days will carry forward into opening balance for next year.`
                : "Carry forward is disabled. All employee EL balances will lapse to 0 days for next year."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setRolloverConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={async () => {
                const res = processYearEndLeaveRollover();
                setRolloverConfirmOpen(false);
                toast.success(
                  `Year-end rollover complete: ${res.rolledOverEmployees} employees processed (${res.totalCarriedDays} days carried forward, ${res.totalLapsedDays} days lapsed).`
                );
                await saveAllCompanySettings();
              }}
            >
              Execute Year-End Rollover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PERIODIC LEAVE CYCLE RENEWAL PREVIEW & RUN MODAL */}
      <LeaveRenewalModal
        open={renewalModalOpen}
        onOpenChange={setRenewalModalOpen}
        defaultType={renewalModalType}
      />

      {/* ADD CUSTOM LEAVE MODAL */}
      <Dialog open={addCustomModalOpen} onOpenChange={setAddCustomModalOpen}>
        <DialogContent className="max-w-lg p-6 rounded-3xl border border-border shadow-2xl">
          <DialogHeader className="pb-3 border-b border-border/60">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-2xl bg-gradient-brand text-white flex items-center justify-center font-bold shadow-soft shrink-0">
                <Plus className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold">Add Custom Leave Policy</DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Define custom leave rules (such as Maternity, Paternity, Comp Off, or Bereavement Leave) with automated cycle renewal.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Leave Name *</Label>
                <Input
                  placeholder="e.g. Maternity Leave"
                  value={customForm.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    const autoCode = generateCodeFromName(name);
                    setCustomForm((prev) => ({
                      ...prev,
                      name,
                      code: prev.code === "" || prev.code === generateCodeFromName(prev.name) ? autoCode : prev.code,
                    }));
                  }}
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Short Code *</Label>
                <Input
                  placeholder="e.g. ML"
                  maxLength={6}
                  value={customForm.code}
                  onChange={(e) =>
                    setCustomForm((prev) => ({
                      ...prev,
                      code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                    }))
                  }
                  className="h-9 text-xs rounded-xl font-mono uppercase"
                />
              </div>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl border border-border/70 bg-muted/20">
              <div className="space-y-0.5">
                <Label className="text-xs font-semibold">Paid Leave</Label>
                <p className="text-[11px] text-muted-foreground">
                  Employees receive full pay for days taken under this policy.
                </p>
              </div>
              <Switch
                checked={customForm.paid}
                onCheckedChange={(checked) => setCustomForm((prev) => ({ ...prev, paid: checked }))}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Days Per Cycle *</Label>
                <Input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={customForm.cycleQuota}
                  onChange={(e) =>
                    setCustomForm((prev) => ({
                      ...prev,
                      cycleQuota: Math.max(0.5, +e.target.value || 1),
                    }))
                  }
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Allocation Frequency</Label>
                <Select
                  value={customForm.renewalCycle}
                  onValueChange={(val: any) =>
                    setCustomForm((prev) => ({ ...prev, renewalCycle: val }))
                  }
                >
                  <SelectTrigger className="h-9 text-xs rounded-xl bg-background border-border">
                    <SelectValue placeholder="Select Frequency" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="quarterly">Quarterly</SelectItem>
                    <SelectItem value="half_yearly">Half-Yearly</SelectItem>
                    <SelectItem value="annual">Annual</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-border/60">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-xs font-semibold">Rollover Policy</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Allow remaining days to carry forward to the next cycle.
                  </p>
                </div>
                <Switch
                  checked={customForm.rolloverEnabled}
                  onCheckedChange={(checked) =>
                    setCustomForm((prev) => ({ ...prev, rolloverEnabled: checked }))
                  }
                />
              </div>

              {customForm.rolloverEnabled && (
                <div className="flex items-center gap-3 pl-1">
                  <Input
                    type="number"
                    min="0"
                    placeholder="No Cap"
                    value={customForm.maxRolloverDays}
                    onChange={(e) =>
                      setCustomForm((prev) => ({
                        ...prev,
                        maxRolloverDays: e.target.value ? Math.max(0, +e.target.value) : "",
                      }))
                    }
                    className="w-32 h-9 text-xs rounded-xl"
                  />
                  <span className="text-xs font-medium text-muted-foreground">Days Cap (optional)</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <div className="space-y-0.5">
                  <Label className="text-xs font-semibold">Mid-Cycle Joiner Proration</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Prorate quota for employees joining mid-quarter or mid-year.
                  </p>
                </div>
                <Switch
                  checked={customForm.prorateNewJoiners}
                  onCheckedChange={(checked) =>
                    setCustomForm((prev) => ({ ...prev, prorateNewJoiners: checked }))
                  }
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAddCustomModalOpen(false)}
              className="text-xs h-8 rounded-xl font-semibold"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleCreateCustomLeave}
              className="text-xs h-8 rounded-xl font-semibold gap-1.5 bg-primary text-primary-foreground shadow-xs"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Create Leave Policy</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DELETE CUSTOM LEAVE CONFIRMATION MODAL */}
      <Dialog
        open={!!deleteCustomConfirm}
        onOpenChange={(open) => !open && setDeleteCustomConfirm(null)}
      >
        <DialogContent className="max-w-md p-6 rounded-3xl border border-border shadow-2xl">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center font-bold shadow-soft shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold">Delete Custom Leave Policy</DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Are you sure you want to delete <b>{deleteCustomConfirm?.name} ({deleteCustomConfirm?.code})</b>?
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <p className="text-xs text-muted-foreground py-2">
            This will permanently remove the automated renewal policy and card for this leave type. Existing employee historical requests and ledger transactions will not be deleted.
          </p>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteCustomConfirm(null)}
              className="text-xs h-8 rounded-xl font-semibold"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleDeleteCustomLeave}
              className="text-xs h-8 rounded-xl font-semibold gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Policy</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DiffBalanceCell({ current, next, suffix = "" }: { current: number; next: number; suffix?: string }) {
  if (current === next) {
    return <span className="font-mono text-muted-foreground font-medium">{current}{suffix}</span>;
  }
  return (
    <div className="flex items-center gap-1 font-mono text-[11px]">
      <span className="line-through text-muted-foreground/60">{current}{suffix}</span>
      <ArrowRight className="h-2.5 w-2.5 text-primary shrink-0" />
      <span className="font-bold text-primary">{next}{suffix}</span>
    </div>
  );
}
