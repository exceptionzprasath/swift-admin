import { create } from "zustand";
import { persist } from "zustand/middleware";
import { emitCompliance } from "./compliance-bus";
import { useAuth } from "./auth";
import { computePayroll } from "./payroll";
import type { SalaryRevision, SalaryRevisionDraft } from "./salary-revision";
import { projectRevision } from "./salary-revision";
import {
  buildDefaultLibrary,
  buildEmployeeJourney,
  DEFAULT_DOC_ASSETS,
  type CompanyDocumentAssets,
  type DocumentLibraryItem,
  type EmployeeJourney,
  type JourneyStep,
  type JourneyStepStatus,
  type LifecyclePhase,
} from "./lifecycle";

export type { CompanyDocumentAssets };
import {
  DEFAULT_ASSET_CATEGORIES,
  type Asset,
  type AssetAssignment,
  type AssetCategory,
  type AssetCondition,
  type AssetStatus,
} from "./assets";
import { type ThemePaletteId, applyThemePalette } from "./palettes";
import type { ModuleKey, SubModuleKey, ModulePermission, DashboardViewType } from "./roles-permissions";
import { getEffectiveLeaveDaysForRequest } from "./holiday-leave";
export type { ModuleKey, SubModuleKey, ModulePermission, DashboardViewType };



export function isMockEmployee(emp: Partial<Employee> | null | undefined): boolean {
  if (!emp) return false;
  const name = String(emp.name || "").trim().toLowerCase();
  const id = String(emp.id || "").trim().toLowerCase();
  const empCode = String(emp.empCode || "").trim().toLowerCase();
  const email = String(emp.email || "").trim().toLowerCase();

  return (
    name.startsWith("staff #") ||
    name === "aarav sharma" ||
    name === "priya iyer" ||
    name === "rahul verma" ||
    name === "meera nair" ||
    id.startsWith("emp-") ||
    id.startsWith("demo-emp") ||
    id.startsWith("emp-sample") ||
    empCode.startsWith("emp-") ||
    empCode.startsWith("swf00") ||
    email.endsWith("@swifthr.shop") ||
    email.endsWith("@demo.swift") ||
    email.includes("demo@")
  );
}

export function isFrozenEmployee(emp: Partial<Employee> | null | undefined): boolean {
  if (!emp) return false;
  const s = String(emp.status || "").trim().toLowerCase();
  return s === "frozen" || s === "freezed";
}

/**
 * Returns true if an employee is a past, exited, suspended, or inactive employee:
 * - "terminated"
 * - "suspended"
 * - "relieved" / "releived"
 * - "inactive"
 * - "frozen" / "freezed"
 */
export function isPastEmployee(emp: Partial<Employee> | null | undefined): boolean {
  if (!emp) return false;
  if (isMockEmployee(emp) || isFrozenEmployee(emp)) return true;
  const s = String(emp.status || "").trim().toLowerCase();
  return (
    s === "suspended" ||
    s === "relieved" ||
    s === "releived" ||
    s === "terminated" ||
    s === "inactive" ||
    s === "frozen" ||
    s === "freezed" ||
    s === "resigned" ||
    s === "exited"
  );
}

/**
 * Returns true if an employee is an active working employee (or actively serving notice).
 * Excludes past, relieved, terminated, suspended, inactive, frozen, and mock employees.
 */
export function isActiveEmployee(emp: Partial<Employee> | null | undefined): boolean {
  if (!emp) return false;
  if (isMockEmployee(emp) || isFrozenEmployee(emp)) return false;
  const s = String(emp.status || "active").trim().toLowerCase();
  return !(
    s === "suspended" ||
    s === "relieved" ||
    s === "releived" ||
    s === "terminated" ||
    s === "inactive" ||
    s === "frozen" ||
    s === "freezed" ||
    s === "resigned" ||
    s === "exited"
  );
}

function parseEmpCodeSequence(empCode?: string): { num: number | null; code: string } {
  const code = String(empCode || "").trim();
  if (!code) return { num: null, code: "" };
  const match = code.match(/(\d+)$/);
  return {
    num: match ? parseInt(match[1], 10) : null,
    code,
  };
}

/**
 * Deterministic ascending sequence comparator for employees:
 * 1. Employees added with explicit creation order (`createdSeq` / `createdAt`) always appear
 *    after legacy records without timestamps, ordered oldest-first so lastly added stays last.
 * 2. Legacy records without creation metadata sort by trailing numeric sequence in `empCode`
 *    (e.g. INKD001 -> INKD002 -> ... -> INKE006 -> ... -> INKD010), then natural code/name/id.
 */
export function compareEmployeesInSequence(
  a: Partial<Employee> | null | undefined,
  b: Partial<Employee> | null | undefined
): number {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;

  const aSeq = typeof a.createdSeq === "number" && Number.isFinite(a.createdSeq) ? a.createdSeq : null;
  const bSeq = typeof b.createdSeq === "number" && Number.isFinite(b.createdSeq) ? b.createdSeq : null;
  const aTimeRaw = a.createdAt ? Date.parse(a.createdAt) : NaN;
  const bTimeRaw = b.createdAt ? Date.parse(b.createdAt) : NaN;
  const aTime = Number.isFinite(aTimeRaw) ? aTimeRaw : null;
  const bTime = Number.isFinite(bTimeRaw) ? bTimeRaw : null;

  const aHasCreation = aSeq !== null || aTime !== null;
  const bHasCreation = bSeq !== null || bTime !== null;

  if (aHasCreation !== bHasCreation) {
    return aHasCreation ? 1 : -1;
  }

  if (aHasCreation && bHasCreation) {
    if (aSeq !== null && bSeq !== null && aSeq !== bSeq) {
      return aSeq - bSeq;
    }
    if (aTime !== null && bTime !== null && aTime !== bTime) {
      return aTime - bTime;
    }
    if (aSeq !== null && bSeq === null) return -1;
    if (aSeq === null && bSeq !== null) return 1;
  }

  const aParsed = parseEmpCodeSequence(a.empCode);
  const bParsed = parseEmpCodeSequence(b.empCode);
  if (aParsed.num !== null && bParsed.num !== null && aParsed.num !== bParsed.num) {
    return aParsed.num - bParsed.num;
  }
  if (aParsed.num !== null && bParsed.num === null) return -1;
  if (aParsed.num === null && bParsed.num !== null) return 1;

  const codeCmp = aParsed.code.localeCompare(bParsed.code, undefined, { numeric: true, sensitivity: "base" });
  if (codeCmp !== 0) return codeCmp;

  const nameCmp = String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });
  if (nameCmp !== 0) return nameCmp;

  return String(a.id || "").localeCompare(String(b.id || ""));
}

export function sortEmployeesInSequence<T extends Partial<Employee>>(list: T[]): T[] {
  return [...(list || [])].sort(compareEmployeesInSequence);
}

export type EmployeeSortField = "date_created" | "name" | "emp_id" | "date_modified";

export function sortEmployeesByField<T extends Partial<Employee>>(
  list: T[],
  field: EmployeeSortField,
  direction: "asc" | "desc" = "asc"
): T[] {
  const dir = direction === "desc" ? -1 : 1;
  return [...(list || [])].sort((a, b) => {
    if (field === "name") {
      const cmp = String(a?.name || "").localeCompare(String(b?.name || ""), undefined, {
        numeric: true,
        sensitivity: "base",
      });
      if (cmp !== 0) return cmp * dir;
      return compareEmployeesInSequence(a, b);
    }

    if (field === "emp_id") {
      const aCode = String(a?.empCode || a?.id || "").trim();
      const bCode = String(b?.empCode || b?.id || "").trim();
      const cmp = aCode.localeCompare(bCode, undefined, { numeric: true, sensitivity: "base" });
      if (cmp !== 0) return cmp * dir;
      return compareEmployeesInSequence(a, b);
    }

    if (field === "date_modified") {
      const getModifiedMs = (emp?: Partial<Employee> | null): number | null => {
        if (!emp) return null;
        const candidate = emp.updatedAt || emp.createdAt || emp.appointmentLetterSentAt || emp.portalActivatedAt;
        if (!candidate) return null;
        const ms = Date.parse(candidate);
        return Number.isFinite(ms) ? ms : null;
      };
      const aMs = getModifiedMs(a);
      const bMs = getModifiedMs(b);
      if (aMs !== null && bMs !== null && aMs !== bMs) {
        return (aMs - bMs) * dir;
      }
      if (aMs !== null && bMs === null) return direction === "desc" ? -1 : 1;
      if (aMs === null && bMs !== null) return direction === "desc" ? 1 : -1;
      return compareEmployeesInSequence(a, b) * dir;
    }

    // "date_created"
    return compareEmployeesInSequence(a, b) * dir;
  });
}



export function isMockAttendance(att: Partial<AttendanceRecord> | null | undefined): boolean {
  if (!att) return false;
  // Authentic biometric terminal or USB log imports are never mock records
  if (att.source === "BIOMETRIC_TERMINAL" || att.source === "USB_BIOMETRIC_IMPORT") {
    return false;
  }
  const empId = String(att.employeeId || "").trim().toLowerCase();
  const empName = String(att.employeeName || "").trim().toLowerCase();
  return (
    empId.startsWith("demo-emp") ||
    empId.startsWith("emp-sample") ||
    empName === "aarav sharma" ||
    empName === "priya iyer" ||
    empName === "rahul verma" ||
    empName === "meera nair" ||
    empName.startsWith("staff #")
  );
}

export function getBackendUrl(): string {
  const customUrl = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || "").trim();
  if (customUrl) return customUrl.replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "0.0.0.0") {
      return "";
    }
  }
  return "http://localhost:5000";
}

export function getBiometricBackendUrl(): string {
  const customUrl = (
    import.meta.env.VITE_BIOMETRIC_API_URL ||
    import.meta.env.VITE_ATTENDANCE_API_URL ||
    ""
  ).trim();
  if (
    customUrl &&
    customUrl.startsWith("http") &&
    !customUrl.includes("swifthr.shop") &&
    !customUrl.includes("vercel.app") &&
    !customUrl.includes("5173")
  ) {
    return customUrl.replace(/\/+$/, "");
  }
  return getBackendUrl();
}

export async function safeFetch(path: string, options?: RequestInit): Promise<Response | null> {
  const baseUrl = getBackendUrl();
  if (!baseUrl && typeof window !== "undefined") {
    return null;
  }
  try {
    const fullUrl = path.startsWith("http") ? path : `${baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
    const res = await fetch(fullUrl, {
      cache: "no-store",
      ...options,
    });
    return res;
  } catch (err) {
    if (baseUrl.includes("localhost:5000")) {
      try {
        const altUrl = path.startsWith("http") ? path : `http://127.0.0.1:5000${path.startsWith("/") ? "" : "/"}${path}`;
        const res = await fetch(altUrl, { cache: "no-store", ...options });
        return res;
      } catch (_err2) {}
    }
    console.warn(`[SWIFT API] safeFetch failed for ${path}:`, err);
    return null;
  }
}

export async function safeBiometricFetch(path: string, options?: RequestInit): Promise<Response | null> {
  const baseUrl = getBiometricBackendUrl();
  try {
    const fullUrl = path.startsWith("http") ? path : `${baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
    const res = await fetch(fullUrl, {
      cache: "no-store",
      ...options,
    });
    return res;
  } catch (err) {
    if (baseUrl.includes("localhost:5000")) {
      try {
        const altUrl = path.startsWith("http") ? path : `http://127.0.0.1:5000${path.startsWith("/") ? "" : "/"}${path}`;
        const res = await fetch(altUrl, { cache: "no-store", ...options });
        return res;
      } catch (_err2) {}
    }
    console.warn(`[SWIFT API] safeBiometricFetch failed for ${path}:`, err);
    return null;
  }
}

async function syncItem(table: string, item: any) {
  const res = await safeFetch("/api/companies/mutate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table, item }),
  });
  if (res && !res.ok) {
    console.warn(`[SWIFT] Failed to sync ${table}:`, res.status, res.statusText);
  } else if (!res) {
    console.warn(`[SWIFT] Network error syncing ${table} — data saved locally only`);
  }
}

async function syncDelete(table: string, tenantId: string, id: string) {
  await safeFetch("/api/companies/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table, tenantId, id }),
  });
}

export async function uploadToS3(tenantId: string, path: string, fileDataUrl: string) {
  if (!fileDataUrl || !fileDataUrl.startsWith("data:")) return fileDataUrl;
  const res = await safeFetch("/api/companies/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, path, fileDataUrl }),
  });
  if (res && res.ok) {
    try {
      const data = await res.json();
      return data.url;
    } catch (_err) {}
  }
  return fileDataUrl;
}

/**
 * Compute used vs. remaining balance for a leave type for a given employee.
 *
 * - For permission-type leaves (permissionHours set): unit is hours.
 *   `permissionPeriod` controls whether the window is "month" (current calendar month)
 *   or "year" (current calendar year). Pending requests count against the balance.
 * - For all other leave types: unit is days.
 *   The full annual `days` entitlement is used (pending requests reserved too).
 */
export function getLeaveBalance(
  leaveType: LeaveType,
  leaves: LeaveRequest[],
  employeeId: string,
): { used: number; total: number; remaining: number; unit: "days" | "hours" } {
  const isPermission = !!leaveType.permissionHours;
  const now = new Date();

  const relevant = leaves.filter((l) => {
    if (l.employeeId !== employeeId) return false;
    if (l.status === "rejected" || l.status === "Rejected") return false;
    const nameMatch = l.type.toLowerCase().includes(leaveType.name.toLowerCase().split(" ")[0]);
    if (!nameMatch) return false;
    return true;
  });

  if (isPermission) {
    const periodLeaves = relevant.filter((l) => {
      const refDate = l.startDate || l.from || l.appliedAt;
      if (!refDate) return true;
      const d = new Date(refDate);
      if (leaveType.permissionPeriod === "year") return d.getFullYear() === now.getFullYear();
      // default: month
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });
    const used = periodLeaves.reduce((sum, l) => {
      const daysVal = typeof l.days === "string" ? parseFloat(l.days) : (l.days ?? 1);
      return sum + (isNaN(daysVal) ? 1 : daysVal);
    }, 0);
    const total = leaveType.permissionHours!;
    return { used, total, remaining: Math.max(0, total - used), unit: "hours" };
  }

  // Day-based leave
  const used = relevant.reduce((sum, l) => {
    const daysVal = typeof l.days === "string" ? parseFloat(l.days) : (l.days ?? 1);
    return sum + (isNaN(daysVal) ? 1 : daysVal);
  }, 0);
  const total = leaveType.days || 0;
  return { used, total, remaining: Math.max(0, total - used), unit: "days" };
}

export function getPermissionBalance(
  permType: PermissionType,
  leaves: LeaveRequest[],
  employeeId: string,
): { used: number; total: number; remaining: number; unit: "hours" } {
  const now = new Date();
  const relevant = leaves.filter((l) => {
    if (l.employeeId !== employeeId) return false;
    if (l.status === "rejected" || l.status === "Rejected") return false;
    const isPerm = l.type.toLowerCase().includes("permission") ||
      l.type.toLowerCase().includes(permType.name.toLowerCase().split(" ")[0]);
    return isPerm;
  });

  const periodLeaves = relevant.filter((l) => {
    const refDate = l.startDate || l.from || l.appliedAt;
    if (!refDate) return true;
    const d = new Date(refDate);
    if (permType.period === "year") return d.getFullYear() === now.getFullYear();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });

  const used = periodLeaves.reduce((sum, l) => {
    const daysVal = typeof l.days === "string" ? parseFloat(l.days) : (l.days ?? 1);
    return sum + (isNaN(daysVal) ? 1 : daysVal);
  }, 0);
  const total = permType.maxHours || 0;
  return { used, total, remaining: Math.max(0, total - used), unit: "hours" };
}

export type LeaveType = {
  id: string;
  name: string;
  /** Annual leave days entitlement (used for day-based leave types) */
  days: number;
  paid?: boolean;
  code?: string;
  isCustom?: boolean;
  /** Whether employees and payroll can use this leave type (defaults to true) */
  enabled?: boolean;
  /**
   * @deprecated Retained for legacy balance checks. New permission policies use PermissionType.
   */
  permissionHours?: number;
  /** @deprecated Retained for legacy balance checks. */
  permissionPeriod?: "month" | "year";
};

export type PermissionType = {
  id: string;
  name: string;
  /** Max allowed hours for this permission window (e.g. 2 hrs) */
  maxHours: number;
  /** Reset frequency: "month" resets each calendar month, "year" resets annually */
  period: "month" | "year";
  /** Optional max allowed requests/occurrences per month (e.g. 2 times) */
  maxRequestsPerMonth?: number;
  paid?: boolean;
};
export type ShiftType = {
  id: string;
  name: string;
  code?: string;
  start: string;
  end: string;
  allowancePerDay: number;
  graceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  afternoonGraceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  allowHalfDayLogin?: boolean;
  halfDayLoginTime?: string;
  color?: string;
  description?: string;
  workingHours?: number;
  workingDaysPerMonth?: number;
  /** Working days of the week as JS day indices: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat. Unselected days are Week Offs. */
  workingDays?: number[];
  isSaturdayWorking?: boolean;
  isSundayWorking?: boolean;
};

export const SHIFT_WEEKDAYS = [
  { day: 1, short: "Mon", letter: "M", label: "Monday" },
  { day: 2, short: "Tue", letter: "T", label: "Tuesday" },
  { day: 3, short: "Wed", letter: "W", label: "Wednesday" },
  { day: 4, short: "Thu", letter: "T", label: "Thursday" },
  { day: 5, short: "Fri", letter: "F", label: "Friday" },
  { day: 6, short: "Sat", letter: "S", label: "Saturday" },
  { day: 0, short: "Sun", letter: "S", label: "Sunday" },
] as const;

/**
 * Resolves the active working days (0=Sun..6=Sat) for a shift.
 * Uses `shift.workingDays` if defined; falls back to legacy `isSaturdayWorking`/`isSundayWorking` flags.
 */
export function getShiftWorkingDays(shift?: Partial<ShiftType> | null): number[] {
  if (Array.isArray(shift?.workingDays)) {
    return Array.from(new Set(shift.workingDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b);
  }
  const days = [1, 2, 3, 4, 5];
  if (shift?.isSaturdayWorking !== false) days.push(6);
  if (Boolean(shift?.isSundayWorking)) days.push(0);
  return days.sort((a, b) => a - b);
}

/** Returns true if the given JS day-of-week (0=Sun..6=Sat) is a scheduled working day for the shift. */
export function isShiftWorkingDay(shift: Partial<ShiftType> | null | undefined, dayOfWeek: number): boolean {
  return getShiftWorkingDays(shift).includes(dayOfWeek);
}

/** Estimates typical monthly working days from selected working days per week (e.g. 6->26, 5->22, 7->30). */
export function estimateMonthlyWorkingDays(workingDays: number[]): number {
  const count = workingDays.length;
  if (count >= 7) return 30;
  if (count === 6) return 26;
  if (count === 5) return 22;
  if (count <= 0) return 0;
  return Math.round((count / 7) * 30);
}

export type ShiftAssignment = {
  id: string;
  tenantId?: string;
  employeeId: string;
  employeeName?: string;
  empCode?: string;
  department?: string;
  date: string; // YYYY-MM-DD
  shiftId: string; // shift id or "off"
  shiftName?: string;
  shiftStart?: string;
  shiftEnd?: string;
  graceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  afternoonGraceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  allowHalfDayLogin?: boolean;
  halfDayLoginTime?: string;
  workingHours?: number;
  workingDaysPerMonth?: number;
  workingDays?: number[];
  isSaturdayWorking?: boolean;
  isSundayWorking?: boolean;
  note?: string;
  assignedBy?: string;
  updatedAt?: string;
};

export type EarningFormula =
  | "pctOfBasic"
  | "flatMonthly"
  | "perDay"
  | "perShiftDay"
  | "perOtHour"
  | "perNightHour"
  | "input"
  | "pctOfCtc";
export type EarningComponent = {
  id: string;
  name: string;
  formula: EarningFormula;
  value: number;
  prorate: boolean;
  taxable: boolean;
  includeInPf: boolean;
  includeInEsi: boolean;
  includeInGratuity: boolean;
  inputKey?: string;
};

export type DeductionFormula = "flat" | "pctOfGross" | "pctOfBasic" | "pctOfPfBase" | "input";
export type DeductionComponent = {
  id: string;
  name: string;
  formula: DeductionFormula;
  value: number;
  inputKey?: string;
};

export type PtSlab = { upTo: number; amount: number };
export type TdsSlab = { upTo: number; pct: number };

export type Branch = {
  id: string;
  name: string;
  code: string;
  address: string;
  city: string;
  state: string;
  pincode?: string;
  gstin?: string;
  isHead?: boolean;
  lat?: number;
  lng?: number;
  radiusMeters?: number;
  geofenceDisabled?: boolean;
  allowedBSSIDs?: string[];
  shiftStart?: string;
  shiftEnd?: string;
  weeklyOff?: string[];
  photoDataUrl?: string;
  managerId?: string;
};


export type NoticeAudienceScope = "company" | "branch" | "department" | "role" | "employees";
export type NoticePriority = "info" | "important" | "urgent";
export type Notice = {
  id: string;
  title: string;
  body: string;
  priority: NoticePriority;
  audience: { scope: NoticeAudienceScope; values: string[] };
  createdAt: string;
  createdBy: string;
  expiresAt?: string;
  pinned?: boolean;
  readBy: string[];
  imageUrl?: string;
  sendPush?: boolean;
  showPopup?: boolean;
  popupTitle?: string;
  popupCta?: string;
};

export type PeriodicLeavePolicy = {
  renewalCycle: "monthly" | "quarterly" | "half_yearly" | "annual";
  cycleQuota: number; // default: 1 for monthly, 3 for quarterly, 6 for half_yearly, 12 for annual
  rolloverEnabled: boolean; // default: true
  maxRolloverDays?: number; // optional cap
  prorateNewJoiners?: boolean; // default: true
  enabled?: boolean; // default: true
};

export type LeavePoliciesConfig = {
  CL: PeriodicLeavePolicy;
  SL: PeriodicLeavePolicy;
  [key: string]: PeriodicLeavePolicy;
};

export const DEFAULT_LEAVE_POLICIES: LeavePoliciesConfig = {
  CL: {
    renewalCycle: "quarterly",
    cycleQuota: 3,
    rolloverEnabled: true,
    maxRolloverDays: undefined,
    prorateNewJoiners: true,
    enabled: true,
  },
  SL: {
    renewalCycle: "half_yearly",
    cycleQuota: 6,
    rolloverEnabled: true,
    maxRolloverDays: undefined,
    prorateNewJoiners: true,
    enabled: true,
  },
};

const STANDARD_LEAVE_DEFAULTS: Record<"CL" | "SL" | "EL", { id: string; name: string; days: number }> = {
  CL: { id: "cl", name: "Casual Leave", days: 12 },
  SL: { id: "sl", name: "Sick Leave", days: 12 },
  EL: { id: "el", name: "Earned Leave", days: 15 },
};

/** Returns true unless a leave policy (EL/CL/SL or custom code) is explicitly disabled. */
export function isLeavePolicyEnabled(
  company: Partial<Company> | null | undefined,
  code: string
): boolean {
  if (!company) return true;
  const upper = String(code || "").trim().toUpperCase();
  const lower = upper.toLowerCase();

  const matchedType = (company.leaveTypes || []).find(
    (lt) =>
      String(lt.code || "").trim().toUpperCase() === upper ||
      String(lt.id || "").trim().toLowerCase() === lower ||
      (upper === "CL" && String(lt.name || "").toLowerCase().includes("casual")) ||
      (upper === "SL" && String(lt.name || "").toLowerCase().includes("sick")) ||
      (upper === "EL" && String(lt.name || "").toLowerCase().includes("earned"))
  );
  if (matchedType && matchedType.enabled === false) return false;

  if (upper === "EL") {
    return company.elEnabled !== false && company.elAccrualEnabled !== false;
  }

  const policy = company.leavePolicies?.[upper];
  if (policy && policy.enabled === false) return false;
  return true;
}

/** Keeps company.leaveTypes synchronized when EL/CL/SL enable state changes. */
export function syncStandardLeaveTypeEnabled(
  leaveTypes: LeaveType[] | undefined,
  code: "CL" | "SL" | "EL",
  enabled: boolean
): LeaveType[] {
  const list = [...(leaveTypes || [])];
  const lower = code.toLowerCase();
  const meta = STANDARD_LEAVE_DEFAULTS[code];
  const idx = list.findIndex(
    (lt) =>
      String(lt.id || "").toLowerCase() === lower ||
      String(lt.code || "").toUpperCase() === code ||
      String(lt.name || "").toLowerCase().includes(meta.name.split(" ")[0].toLowerCase())
  );
  if (idx >= 0) {
    list[idx] = { ...list[idx], code: list[idx].code || code, enabled };
  } else {
    list.push({ id: meta.id, code, name: meta.name, days: meta.days, paid: true, enabled });
  }
  return list;
}

export type Company = {
  id?: string;
  tenantId?: string;
  themePalette?: ThemePaletteId;
  name: string;
  legalName: string;
  address: string;
  gstin: string;
  email?: string;
  phone?: string;
  website?: string;
  logoDataUrl?: string;
  workingDaysPerMonth: number;
  workingHoursPerDay: number;
  otMultiplier: number;
  esiThreshold: number;
  employeePfPct: number;
  employerPfPct: number;
  employeePfEnabled?: boolean;
  employerPfEnabled?: boolean;
  employeeEsiPct: number;
  employerEsiPct: number;
  employeeEsiEnabled?: boolean;
  employerEsiEnabled?: boolean;
  basicPct?: number;
  hraEnabled?: boolean;
  hraPct: number;
  specialPct: number;
  medicalPct: number;
  conveyancePct: number;
  washingPct: number;
  otherPct: number;
  daEnabled?: boolean;
  daPct?: number;
  oaEnabled?: boolean;
  oaPct?: number;
  caEnabled?: boolean;
  caPct?: number;
  ltaEnabled?: boolean;
  ltaPct?: number;
  attendanceBonusRules?: { enabled: boolean; type: "flat" | "pct"; value: number; requireFullAttendance?: boolean };
  yearlyBonusRules?: { enabled: boolean; type: "flat" | "pct"; value: number };
  payrollLockedMonths?: Record<string, boolean>;
  payrollLockPassword?: string;
  ptEnabled?: boolean;
  ptAmount: number;
  tdsEnabled?: boolean;
  tdsMode?: "flat" | "pctOfGross" | "pctOfBasic";
  tdsValue?: number;
  fineAndDamagesEnabled?: boolean;
  fineAndDamagesMode?: "flat" | "pctOfGross" | "pctOfBasic";
  fineAndDamagesValue?: number;
  lwfEnabled?: boolean;
  lwfMode?: "flat" | "pctOfGross" | "pctOfBasic";
  lwfValue?: number;
  otherDeductionsEnabled?: boolean;
  otherDeductionsMode?: "flat" | "pctOfGross" | "pctOfBasic";
  otherDeductionsValue?: number;
  awolControlEnabled?: boolean;
  awolTerminationEnabled?: boolean;
  awolDaysLimit?: number;
  awolAutoTerminate?: boolean;
  awolPenaltyEnabled?: boolean;
  awolPenaltyAmountPerDay?: number;
  latePunchControlEnabled?: boolean;
  lateLimitType?: "days" | "hours";
  maxLateDaysPerMonth?: number;
  maxLateHoursPerMonth?: number;
  latePermissionDeductionEnabled?: boolean;
  lateHalfDayConversionEnabled?: boolean;
  geofence: { lat: number; lng: number; radiusM: number };
  leaveTypes: LeaveType[];
  permissionTypes?: PermissionType[];
  sidebarOrder?: string[];
  sidebarHiddenItems?: string[];
  shifts: ShiftType[];
  appointmentTemplate: string;
  branches: Branch[];
  /** Dynamic Earned Leave (EL) Policy Engine */
  elEnabled?: boolean;
  elAccrualEnabled?: boolean;
  elWorkingDaysThreshold?: number; // default: 20
  elDaysEarnedPerCycle?: number;   // default: 2
  elCarryForwardEnabled?: boolean;
  elMaxCarryForwardDays?: number;  // default: 20
  elEncashmentEnabled?: boolean;
  elEncashmentCalculationBase?: "basic_plus_da" | "gross_salary"; // default: "basic_plus_da"
  elEncashmentMinBalanceRequired?: number; // default: 0
  /** Configurable Periodic CL & SL Leave Policies */
  leavePolicies?: LeavePoliciesConfig;
  /** When enabled, leave taken between two consecutive holidays also counts both holidays as leave */
  sandwichHolidayLeaveEnabled?: boolean;
  /** When true along with sandwichHolidayLeaveEnabled, Weekly Offs (Sun / Roster Off) also count as holidays */
  sandwichIncludeWeekOffs?: boolean;
  earnings: EarningComponent[];
  deductions: DeductionComponent[];
  pfRules: { enabled: boolean; employeePct: number; employerPct: number; ceiling: number };
  esiRules: { enabled: boolean; employeePct: number; employerPct: number; threshold: number };
  ptSlabs: PtSlab[];
  tdsRules: { enabled: boolean };
  tdsSlabs: TdsSlab[];
  lwfRules: { enabled: boolean; employeeAmount: number; employerAmount: number; frequency: "monthly" | "half-yearly" };
  gratuityRules: { enabled: boolean; numerator: number; denominator: number };
  lopBasis: "basic" | "gross";
  attendanceDefaults?: AttendanceProfileRule[];
  /** Optional state-wise LWF overrides. When branch state matches, these amounts win over lwfRules. */
  lwfByState?: { state: string; employeeAmount: number; employerAmount: number; frequency?: "monthly" | "half-yearly" }[];
  /** Optional per-segment salary structure overrides. First match wins; falls back to company earnings/deductions. */
  salaryStructures?: SalaryStructure[];
  /** Optional minimum wage floor (monthly basic + DA) used by the AI audit. */
  minimumWageMonthly?: number;
  /** Whether to include and credit weekly offs from Swift Roster into attendance and salary computation */
  includeWeekOff?: boolean;
  /** Whether to include and calculate employee Week Offs as paid days in monthly salary calculation */
  includeWeekOffSalary?: boolean;
  /** Legacy alias for includeWeekOffSalary (kept for backward compatibility with existing saved records) */
  includeSundaySalary?: boolean;
  /** Whether to include declared company/branch Holidays as paid days in monthly salary calculation */
  includeHolidaySalary?: boolean;
  /** When enabled, >2 daily punches (Biometric/Geofence) use only First Punch (IN) and Last Punch (OUT), ignoring intermediate punches */
  firstInLastOutEnabled?: boolean;
  /** Custom company designations configured for this tenant */
  designations?: string[];
  /** Custom company departments configured for this tenant */
  departments?: string[];
  /** Custom company employment types configured for this tenant */
  employmentTypes?: string[];
  grievanceTypes?: GrievanceTypeItem[];
  attendanceRequestCategories?: AttendanceRequestCategory[];
  documentTypes?: DocumentTypeItem[];
  approvalWorkflows?: any;
  dashboardBanners?: DashboardBannerConfig;
  commonPortal?: {
    enabled: boolean;
    username?: string;
    password?: string;
    portalTitle?: string;
    requireFaceMatch?: boolean;
  };
  commonPortalEnabled?: boolean;
  commonPortalUsername?: string;
  commonPortalPassword?: string;
};

export type DashboardBannerItem = {
  id: string;
  imageUrl: string;
  title?: string;
  subtitle?: string;
  tagline?: string;
  ctaText?: string;
  ctaLink?: string;
  active?: boolean;
  hideTextOverlay?: boolean;
  hideActionButton?: boolean;
  zoomLevel?: number; // 70 to 150
  imageFit?: "cover" | "contain" | "fill";
};

export type DashboardBannerConfig = {
  enabled: boolean;
  autoScrollSeconds: number;
  transitionEffect: "slide" | "fade";
  showLiveTicker?: boolean;
  showTextOverlay?: boolean;
  showActionButton?: boolean;
  hasBorderRadius?: boolean;
  zoomLevel?: number; // 70 to 150
  imageFit?: "cover" | "contain" | "fill";
  banners: DashboardBannerItem[];
};

export type SalaryStructure = {
  id: string;
  name: string;
  priority: number;
  match: { branchId?: string; department?: string; designation?: string; category?: string };
  earnings?: EarningComponent[];
  deductions?: DeductionComponent[];
};

export type AttendanceProfileRule = {
  id: string;
  name: string;
  priority: number;
  match: { branchId?: string; department?: string; designation?: string };
  shiftId?: string;
  weeklyOff?: string[];
  leaveTypeIds?: string[];
  geofenceFromBranch?: boolean;
  payrollGroup?: string;
  costCentre?: string;
  holidayCalendar?: string;
};

export type ResolvedAttendanceProfile = {
  ruleId?: string;
  ruleName?: string;
  shiftId?: string;
  weeklyOff?: string[];
  leaveTypeIds?: string[];
  geofenceFromBranch?: boolean;
  payrollGroup?: string;
  costCentre?: string;
  holidayCalendar?: string;
  allowRestDayWorkAttendance?: boolean;
};

export type Employee = {
  id: string;
  empCode: string;
  password?: string;
  name: string;
  email: string;
  phone: string;
  whatsappNumber?: string;
  department: string;
  designation: string;
  doj: string;
  basic: number;
  salary?: number;
  pan?: string;
  aadhaar?: string;
  nameAsPerAadhaar?: string;
  aadhaarName?: string;
  bankAcc?: string;
  bankIfsc?: string;
  shiftId?: string;
  shift?: string;
  shiftStart?: string;
  shiftEnd?: string;
  faceRegistered?: boolean;
  status: "active" | "suspended" | "relieved" | "releived" | "terminated" | "inactive" | "frozen" | "freezed" | "notice_period" | "notice";
  statusDate?: string;
  lastWorkingDate?: string;
  statusNote?: string;
  terminationReason?: string;
  terminatedAt?: string;
  awolWarningActive?: boolean;
  consecutiveAwolCount?: number;
  pendingAwolTermination?: boolean;
  managerId?: string;
  about?: string;
  branchId?: string;
  branchIds?: string[];
  photoDataUrl?: string;
  gender?: "male" | "female" | "other";
  dob?: string;
  bloodGroup?: string;
  address?: string;
  emergencyContact?: string;
  attendanceProfile?: ResolvedAttendanceProfile;
  category?: string;
  employmentType?: "regular" | "contract" | "part-time" | (string & {});
  // Extended registration fields
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  currentAddress?: string;
  permanentSameAsCurrent?: boolean;
  permanentAddressLine1?: string;
  permanentAddressLine2?: string;
  permanentCity?: string;
  permanentState?: string;
  permanentCountry?: string;
  permanentPincode?: string;
  maritalStatus?: "single" | "married" | "divorced" | "widowed";
  nationality?: string;
  fatherName?: string;
  motherName?: string;
  spouseName?: string;
  uan?: string;
  esic?: string;
  pfNumber?: string;
  ptNumber?: string;
  passportNumber?: string;
  drivingLicense?: string;
  voterId?: string;
  rationCard?: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountType?: "savings" | "current";
  emergencyName?: string;
  emergencyRelation?: string;
  emergencyPhone2?: string;
  familyPhotoUrl?: string;
  familyPhotoEsiCovered?: boolean;
  family?: FamilyMember[];
  education?: EducationEntry[];
  educationDocuments?: EducationDocument[];
  experience?: ExperienceEntry[];
  skills?: string[];
  languagesKnown?: string[];
  extraCurricular?: string[];
  complianceNotes?: string;
  policeVerification?: boolean;
  backgroundCheckStatus?: "pending" | "clear" | "flagged";
  medicalFitness?: boolean;
  ndaSigned?: boolean;
  documentsUploaded?: EmployeeDocument[];
  aiVerification?: {
    ranAt?: string;
    issues?: string[];
    passed?: boolean;
  };
  acceptance?: {
    signed: boolean;
    signatureDataUrl?: string;
    signedAt?: string;
    ip?: string;
  };
  signedDocs?: Record<string, {
    docCode: string;
    docTitle: string;
    signedAt: string;
    signatureText: string;
    signatureDataUrl?: string;
    acknowledged: boolean;
  }>;
  finalApproval?: {
    approvedBy?: string;
    approvedAt?: string;
    status: "pending" | "approved" | "rejected";
    comment?: string;
  };
  portalActivated?: boolean;
  portalActivatedAt?: string;
  roleId?: string;
  roleName?: string;
  fixedSalary?: number;
  ctc?: number;
  insuranceForNonEsi?: boolean;
  pfEligible?: boolean;
  esiEligible?: boolean;
  ptEligible?: boolean;
  tdsEligible?: boolean;
  eligibleDate?: string;
  probationDate?: string;
  leaveApplyEligible?: boolean;
  otEnabled?: boolean;
  geofencingEnabled?: boolean;
  biometricEnabled?: boolean;
  biometricMappings?: BiometricDeviceMapping[];
  graceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  afternoonGraceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  allowHalfDayLogin?: boolean;
  halfDayLoginTime?: string;
  allowRestDayWorkAttendance?: boolean;
  reportingManager?: string;
  approvalSettings?: EmployeeApprovalSettings;
  appointmentLetterSent?: boolean;
  appointmentLetterSentAt?: string;
  leaveBalances?: Record<string, number>;
  qualifyingWorkingDaysCounter?: number;
  createdAt?: string;
  createdSeq?: number;
  updatedAt?: string;
};

export type BiometricDeviceMapping = {
  id?: string;
  deviceSn: string;
  biometricEmpCode: string;
  deviceName?: string;
  branchId?: string;
  notes?: string;
};

export type GraceTimeOption = "always" | "10" | "15" | "20" | "25" | "30";

export type DocumentPermissionTypes = {
  offerLetter: boolean;
  appointmentLetter: boolean;
  incrementLetter: boolean;
  promotionLetter: boolean;
  relievingLetter: boolean;
  experienceLetter: boolean;
  salaryCertificate: boolean;
  warningLetter: boolean;
  showCauseNotice: boolean;
};

export type RolePermissions = {
  leaveApproval: boolean;
  attendanceApproval: boolean;
  payrollDashboard: boolean;
  employeeManagement: boolean;
  expenseHandloanApproval: boolean;
  documentsApproval: boolean;
  documentTypes: DocumentPermissionTypes;
  invoiceApproval: boolean;
  resignationApproval: boolean;
  assetManagement: boolean;
  noticesAnnouncements: boolean;
  performanceReviews: boolean;
  auditLogView: boolean;
};

export type PredefinedRole = {
  id: string;
  tenantId?: string;
  name: string;
  description: string;
  permissions: RolePermissions;
  modules?: Partial<Record<ModuleKey, ModulePermission>>;
  subModules?: Partial<Record<SubModuleKey, boolean>>;
  dashboardView?: DashboardViewType;
  responsibilities?: string[];
  /** When true (or undefined for non-owners), user only sees employees/data under them in Organization Structure. */
  restrictToSubordinates?: boolean;
  /** When true along with restrictToSubordinates, user can also see their own record alongside direct/indirect subordinates. */
  includeSelfInHierarchy?: boolean;
  isSystemDefault?: boolean;
  createdAt: string;
};

export function canRoleApproveDocument(
  role: PredefinedRole | null | undefined,
  letterKey: string
): boolean {
  if (!role || !role.permissions) return false;
  if (!role.permissions.documentsApproval) return false;

  const docTypes = role.permissions.documentTypes;
  if (!docTypes) return true;

  const key = (letterKey || "").toLowerCase().replace(/[^a-z]/g, "");
  if (key.includes("offer")) return !!docTypes.offerLetter;
  if (key.includes("appoint")) return !!docTypes.appointmentLetter;
  if (key.includes("increment")) return !!docTypes.incrementLetter;
  if (key.includes("promot")) return !!docTypes.promotionLetter;
  if (key.includes("reliev")) return !!docTypes.relievingLetter;
  if (key.includes("experien")) return !!docTypes.experienceLetter;
  if (key.includes("salary") || key.includes("certif")) return !!docTypes.salaryCertificate;
  if (key.includes("warn")) return !!docTypes.warningLetter;
  if (key.includes("show") || key.includes("cause")) return !!docTypes.showCauseNotice;

  return true;
}

export type FamilyMember = {
  name: string;
  relation: string;
  dob?: string;
  dependent?: boolean;
  aadhaar?: string;
  esiCovered?: boolean;
};
export type EducationEntry = { level: string; institute: string; year?: string; grade?: string };
export type EducationDocument = {
  id: string;
  name: string;
  fileName?: string;
  fileSize?: string;
  dataUrl?: string;
  uploadedAt: string;
};
export type PriorEmployerDoc = {
  id: string;
  name?: string;
  fileName?: string;
  fileSize?: string;
  dataUrl?: string;
  uploadedAt: string;
};
export type ExperienceEntry = {
  company: string;
  role: string;
  from?: string;
  to?: string;
  ctc?: number;
  payslips?: PriorEmployerDoc[];
  experienceLetter?: PriorEmployerDoc;
  appointmentLetter?: PriorEmployerDoc;
};
export type EmployeeDocument = { id: string; type: string; name: string; dataUrl?: string; files?: string[]; uploadedAt: string; verified?: boolean };

export type RegistrationDraft = {
  id: string;
  data: Partial<Employee>;
  currentStep: number;
  updatedAt: string;
  createdBy: string;
};

export type AuditEntry = {
  id: string;
  ts: string;
  actorId?: string;
  actorName: string;
  entity: string;
  entityId?: string;
  action: string;
  ip?: string;
  device?: string;
  location?: string;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string;
};


export type DemoTenant = {
  id: string;
  name: string;
  slug: string;
  legalName: string;
  plan: "starter" | "growth" | "enterprise";
  status: "active" | "trial" | "suspended";
  employees: number;
  createdAt: string;
};

export type Device = {
  id: string;
  tenantId?: string;
  serialNumber: string;
  name: string;
  branchId?: string;
  branchName?: string;
  model?: string;
  status: "ONLINE" | "OFFLINE" | "UNASSIGNED";
  ipAddress?: string;
  lastHeartbeat?: string;
  firmware?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type AttendanceRecord = {
  id: string;
  tenantId?: string;
  employeeId: string;
  employeeName?: string;
  empCode?: string;
  department?: string;
  date: string; // YYYY-MM-DD
  checkIn?: string;
  checkOut?: string;
  clockIn?: string;
  clockOut?: string;
  hoursWorked?: number;
  otHours?: number;
  otPay?: number;
  lat?: number;
  lng?: number;
  withinGeofence?: boolean;
  geofenceVerified?: boolean;
  faceVerified?: boolean;
  similarity?: number;
  photoDataUrl?: string;
  checkInPhoto?: string;
  checkOutPhoto?: string;
  /** Raw chronological punch history for days with multiple biometric or geofence punches */
  punches?: Array<string | { time: string; type?: string; source?: string }>;
  branchId?: string;
  branchName?: string;
  shiftId?: string;
  shiftName?: string;
  shiftStart?: string;
  shiftEnd?: string;
  graceTime?: string;
  punctuality?: "on-time" | "within-grace" | "late" | "half-day" | "absent" | "flexible";
  isAfternoonHalfDay?: boolean;
  status: "present" | "absent" | "leave" | "half-day" | "halfday" | "late" | "holiday" | "weekly-off" | "informed_leave" | string;
  leaveType?: string;
  isExcused?: boolean;
  isMissedCheckout?: boolean;
  isAutoClosed?: boolean;
  autoCloseReason?: string;
  lateBy?: number;
  earlyOutBy?: number;
  deviceSerial?: string;
  punchType?: string;
  source?: "MOBILE_APP" | "BIOMETRIC_TERMINAL" | "MANUAL_ADMIN" | string;
  note?: string;
  regularized?: boolean;
  regularizedBy?: string;
  regularizedReason?: string;
  isRestDayWork?: boolean;
  restDayWorkStatus?: "pending" | "approved" | "rejected";
  restDayApprovedHours?: number;
  restDayApprovedBy?: string;
  restDayApprovedAt?: string;
  restDayRejectionReason?: string;
  otStatus?: "pending" | "approved" | "rejected";
  otApprovedHours?: number;
  otApprovedBy?: string;
  otApprovedAt?: string;
  otRejectionReason?: string;
  latePenaltyApplied?: "permission_deducted" | "half_day_converted" | "uncovered_excess";
  permissionMinutesDeducted?: number;
  paidDayCredit?: number;
  originalStatus?: string;
  updatedAt?: string;
};

export type PayrollInput = {
  employeeId: string;
  empCode?: string;
  employeeName?: string;
  month: string; // YYYY-MM
  daysWorked: number;
  otHours: number;
  incentive: number;
  shiftDays: number;
  loan: number;
  advance: number;
  bonus: number;
};

export type PayrollRun = PayrollInput & {
  id: string;
  computed: ReturnType<typeof import("./payroll").computePayroll>;
  overrideData?: any;
  createdAt: string;
};

export type AttendanceRequestCategory = {
  id: string;
  name: string;
  description: string;
  requestBy: string;
  approvalRequired: boolean;
};

export type ApprovalFlowLevel = {
  level: number;
  approverId?: string;
  approverName?: string;
  role: string;
  roleId?: string;
  enabled: boolean;
  isMandatory?: boolean;
};

export type AutoEscalationRule = {
  enabled: boolean;
  days: number;
  action: string; // e.g. "Move to next enabled approver"
  lastApproverAction?: string; // e.g. "Send to Admin"
  notifyAdmin?: boolean;
};

export type GrievanceTypeItem = {
  id: string;
  name: string;
  description: string;
  active: boolean;
};

export type DocumentTypeItem = {
  id: string;
  name: string;
  description: string;
  workflow: string;
  active: boolean;
};

export type AttendanceApprovalConfig = {
  categories: AttendanceRequestCategory[];
  approvalSource: "hierarchy" | "custom";
  levels: ApprovalFlowLevel[];
  approvalType: "sequential" | "any" | "all";
  autoEscalation: AutoEscalationRule;
  additionalSettings: {
    allowEmployeeCancel?: boolean;
    allowViewStatus?: boolean;
    sendEmailNotification?: boolean;
    sendReminderBeforeEscalation?: boolean;
    reminderHoursBeforeEscalation?: number;
    mandatoryRejectionRemarks?: boolean;
    allowManualForward?: boolean;
  };
};

export type GrievanceApprovalConfig = {
  approvalSource: "hierarchy" | "custom";
  levels: ApprovalFlowLevel[];
  approvalType: "sequential" | "any" | "all";
  autoEscalation: AutoEscalationRule;
  grievanceTypes: GrievanceTypeItem[];
};

export type DocumentRequestApprovalConfig = {
  categories: { id: string; name: string; count: number }[];
  documentTypes: DocumentTypeItem[];
  approvalSource: "hierarchy" | "custom";
  levels: ApprovalFlowLevel[];
  approvalType: "sequential" | "any" | "all";
  autoEscalation: AutoEscalationRule;
  additionalSettings: {
    allowEmployeeRaise?: boolean;
    allowViewStatus?: boolean;
    sendEmailNotification?: boolean;
    sendReminderBeforeEscalation?: boolean;
    reminderHoursBeforeEscalation?: number;
    allowEmployeeCancel?: boolean;
    allowApproverComments?: boolean;
    allowApproverReject?: boolean;
    allowApproverRequestReupload?: boolean;
    autoCloseDaysAfterApproval?: number;
    autoCloseEnabled?: boolean;
  };
};

export type EmployeeApprovalSettings = {
  attendance?: AttendanceApprovalConfig;
  grievance?: GrievanceApprovalConfig;
  documentRequest?: DocumentRequestApprovalConfig;
};

export type GrievanceMessage = {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  message: string;
  attachments?: string[];
  createdAt: string;
};

export type GrievanceTicket = {
  id: string;
  tenantId?: string;
  ticketNumber: string;
  employeeId: string;
  employeeName: string;
  empCode?: string;
  department?: string;
  category: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  assignedRole: string;
  assignedToId?: string;
  assignedToName?: string;
  subject: string;
  description: string;
  fromDate?: string;
  toDate?: string;
  incidentDate?: string;
  attachments?: string[];
  status: "Open" | "In Progress" | "Resolved" | "Rejected";
  resolutionNote?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  thread: GrievanceMessage[];
  createdAt: string;
  updatedAt: string;
  currentLevel?: number;
  approvalSteps?: ApprovalStep[];
};

export type LeaveApprovalStepAudit = {
  level: number;
  roleName: string;
  roleId?: string;
  approverId?: string;
  approverName?: string;
  status: "Pending" | "Approved" | "Rejected";
  comment?: string;
  actionAt?: string;
};

export type LeaveRequest = {
  id: string;
  tenantId?: string;
  employeeId: string;
  employeeName?: string;
  type: string;
  from?: string;
  to?: string;
  startDate?: string;
  endDate?: string;
  days?: number | string;
  baseDays?: number | string;
  bridgedHolidayDates?: string[];
  bridgedHolidayCount?: number;
  reason: string;
  status: "pending" | "approved" | "rejected" | "Pending" | "Approved" | "Rejected";
  appliedAt?: string;
  approvedBy?: string;
  rejectedReason?: string;
  actedBy?: string;
  actedById?: string;
  actedByRole?: string;
  approverComment?: string;
  currentLevel?: number;
  totalLevels?: number;
  approvalSteps?: LeaveApprovalStepAudit[];
};

export type HolidayType = "National Holiday" | "Public Holiday" | "Festival Holiday" | "Optional Holiday" | "Company Off";

export type CompanyHoliday = {
  id: string;
  tenantId?: string;
  name: string;
  date: string; // YYYY-MM-DD
  toDate?: string; // YYYY-MM-DD
  type: HolidayType;
  branchIds?: string[];
  description?: string;
  isMandatory?: boolean;
  createdAt?: string;
};

type User = { role: "admin" | "employee"; employeeId?: string; name: string };

export type ApprovalStepStatus = "pending" | "approved" | "rejected";
export type ApprovalStep = {
  approver: string;
  status: ApprovalStepStatus;
  comment?: string;
  actedAt?: string;
  actedBy?: string;
  forwardedFrom?: string;
};
export type DocRequest = {
  id: string;
  tenantId?: string;
  letterKey: string;
  letterTitle: string;
  employeeId: string;
  templateBody: string;
  format: "pdf" | "docx";
  requestedBy: string;
  requestedAt: string;
  steps: ApprovalStep[];
  currentStep: number;
  status: ApprovalStepStatus;
  note?: string;
  employeeAccepted?: boolean;
  employeeAcceptedAt?: string;
  employeeSignature?: string;
};

export type UnifiedRequestStep = {
  id: string;
  level: number;
  approverId?: string;
  approverName?: string;
  roleName: string;
  department?: string;
  permission?: string;
  embedSignature?: boolean;
  status: "Pending" | "Approved" | "Rejected";
  comment?: string;
  actionAt?: string;
};

export type UnifiedRequest = {
  id: string;
  tenantId?: string;
  employeeId: string;
  employeeName: string;
  empCode?: string;
  department?: string;
  branchName?: string;
  category: "leave" | "attendance" | "document" | "loan" | "grievance" | "compoff" | "shift_swap" | "general" | string;
  workflowId?: string;
  workflowName?: string;
  type: string;
  title: string;
  amount?: number;
  amountOrDays?: string;
  tenor?: string;
  date?: string;
  fromDate?: string;
  toDate?: string;
  startDate?: string;
  endDate?: string;
  details?: string;
  reason?: string;
  notes?: string;
  status: "Pending" | "Approved" | "Rejected" | "In Progress" | "Escalated" | "pending" | "approved" | "rejected";
  currentLevel?: number;
  totalLevels?: number;
  approvalType?: "sequential" | "any" | "all";
  escalationDays?: number;
  approvalSteps?: UnifiedRequestStep[];
  metadata?: Record<string, any>;
  attachments?: string[];
  rejectionReason?: string;
  approvedBy?: string;
  requestedDays?: number;
  encashmentMode?: "full" | "partial";
  estimatedPayoutAmount?: number;
  payrollMonth?: string;
  createdAt: string;
  updatedAt?: string;
};

export type LeaveLedgerEntry = {
  id: string;
  employeeId: string;
  employeeName?: string;
  date: string;
  type: "ACCRUAL" | "CARRY_FORWARD" | "LAPSED" | "ENCASHMENT" | "AVAILED" | "ADJUSTMENT" | "CYCLE_CREDIT" | "ROLLOVER" | "EXPIRED" | "USED";
  days: number;
  balanceAfter?: number;
  reason: string;
  leaveType?: "EL" | "CL" | "SL" | string;
  periodLabel?: string;
  payrollMonth?: string;
  requestId?: string;
  createdAt: string;
};

type State = {
  company: Company;
  employees: Employee[];
  attendance: AttendanceRecord[];
  payrolls: PayrollRun[];
  leaves: LeaveRequest[];
  currentUser: User | null;
  theme: "light" | "dark";
  demoMode: boolean;
  demoSuper: boolean;
  demoTenants: DemoTenant[];
  approvalMatrix: Record<string, string[]>;
  docRequests: DocRequest[];
  salaryRevisions: SalaryRevision[];
  notices: Notice[];
  docAssets: CompanyDocumentAssets;
  docLibrary: DocumentLibraryItem[];
  journeys: EmployeeJourney[];
  assetCategories: AssetCategory[];
  assets: Asset[];
  assetAssignments: AssetAssignment[];
  auditLog: AuditEntry[];
  registrationDrafts: RegistrationDraft[];
  roles: PredefinedRole[];
  addRole: (r: Omit<PredefinedRole, "id" | "createdAt">) => PredefinedRole;
  updateRole: (id: string, patch: Partial<PredefinedRole>) => void;
  deleteRole: (id: string) => void;
  addAudit: (entry: Omit<AuditEntry, "id" | "ts">) => AuditEntry;
  saveRegistrationDraft: (draft: Omit<RegistrationDraft, "updatedAt">) => void;
  deleteRegistrationDraft: (id: string) => void;
  addAssetCategory: (c: Omit<AssetCategory, "id">) => AssetCategory;
  updateAssetCategory: (id: string, patch: Partial<AssetCategory>) => void;
  deleteAssetCategory: (id: string) => void;
  addAsset: (a: Omit<Asset, "id" | "status"> & { status?: AssetStatus }) => Asset;
  updateAsset: (id: string, patch: Partial<Asset>) => void;
  deleteAsset: (id: string) => void;
  assignAsset: (input: { assetId: string; employeeId: string; assignedBy: string; conditionOnAssign?: AssetCondition; acknowledgementSignatureDataUrl?: string; notes?: string }) => AssetAssignment | null;
  returnAsset: (assignmentId: string, actor: string, conditionOnReturn?: AssetCondition, notes?: string) => void;
  setDocAssets: (patch: Partial<CompanyDocumentAssets>) => void;
  saveAllCompanySettings: () => Promise<void>;
  addLibraryItem: (item: Omit<DocumentLibraryItem, "id">) => DocumentLibraryItem;
  updateLibraryItem: (id: string, patch: Partial<DocumentLibraryItem>) => void;
  deleteLibraryItem: (id: string) => void;
  reorderLibrary: (ids: string[]) => void;
  resetLibrary: () => void;
  ensureJourney: (employeeId: string) => EmployeeJourney;
  updateJourneyStep: (employeeId: string, stepId: string, patch: Partial<JourneyStep>) => void;
  advanceJourneyStep: (employeeId: string, stepId: string, status: JourneyStepStatus, actor?: string) => void;
  setJourneyPhase: (employeeId: string, phase: LifecyclePhase) => void;
  autoGenerateAllPending: (employeeId: string, actor: string) => number;
  addNotice: (n: Omit<Notice, "id" | "createdAt" | "readBy">) => Notice;
  updateNotice: (id: string, patch: Partial<Notice>) => void;
  deleteNotice: (id: string) => void;
  markNoticeRead: (id: string, userKey: string) => void;
  addBranch: (b: Omit<Branch, "id">) => Branch;
  updateBranch: (id: string, patch: Partial<Branch>) => void;
  deleteBranch: (id: string) => void;
  purgeMockEmployees: () => void;
  loadCompanyState: (tenantId: string) => Promise<void>;
  resetTenantState: () => void;
  setTheme: (t: "light" | "dark") => void;
  setThemePalette: (paletteId: ThemePaletteId) => void;
  setCompany: (c: Partial<Company>) => void;
  addDesignation: (name: string) => void;
  deleteDesignation: (name: string) => void;
  addDepartment: (name: string) => void;
  deleteDepartment: (name: string) => void;
  addEmploymentType: (name: string) => void;
  deleteEmploymentType: (name: string) => void;
  addEmployee: (e: Omit<Employee, "id">) => Employee;
  updateEmployee: (id: string, patch: Partial<Employee>) => void;
  deleteEmployee: (id: string) => void;
  upsertAttendance: (r: AttendanceRecord) => void;
  approveRestDayWork: (attendanceId: string, approvedHours?: number, approvedBy?: string) => Promise<void>;
  rejectRestDayWork: (attendanceId: string, reason?: string, rejectedBy?: string) => Promise<void>;
  approveOtRecord: (attendanceId: string, approvedHours?: number, approvedBy?: string) => Promise<void>;
  rejectOtRecord: (attendanceId: string, reason?: string, rejectedBy?: string) => Promise<void>;
  resetOtRecord: (attendanceId: string) => Promise<void>;
  addPayroll: (p: PayrollRun) => void;
  lockPayrollMonth: (month: string, locked: boolean) => void;
  verifyPayrollLockPassword: (password: string) => Promise<{ success: boolean; error?: string }>;
  addLeave: (l: Omit<LeaveRequest, "id" | "status"> & { id?: string; status?: LeaveRequest["status"] }) => LeaveRequest;
  updateLeave: (id: string, status: LeaveRequest["status"], note?: string) => void;
  deleteLeave: (id: string) => void;
  bulkAddLeaves: (newLeaves: Array<Omit<LeaveRequest, "id"> & { id?: string }>) => Promise<number>;
  holidays: CompanyHoliday[];
  addHoliday: (h: Omit<CompanyHoliday, "id"> & { id?: string }) => CompanyHoliday;
  updateHoliday: (id: string, patch: Partial<CompanyHoliday>) => void;
  deleteHoliday: (id: string) => void;
  bulkAddHolidays: (items: Array<Omit<CompanyHoliday, "id"> & { id?: string }>) => Promise<number>;
  addShift: (s: Omit<ShiftType, "id"> & { id?: string }) => ShiftType;
  updateShift: (id: string, patch: Partial<ShiftType>) => void;
  deleteShift: (id: string) => void;
  roster: ShiftAssignment[];
  assignRoster: (r: Omit<ShiftAssignment, "id"> & { id?: string }) => ShiftAssignment;
  bulkAssignRoster: (items: Array<Omit<ShiftAssignment, "id"> & { id?: string }>) => Promise<number>;
  deleteRosterAssignment: (id: string) => void;
  devices: Device[];
  addDevice: (d: Omit<Device, "id" | "createdAt" | "updatedAt"> & { id?: string }) => Device;
  updateDevice: (id: string, patch: Partial<Device>) => void;
  deleteDevice: (id: string) => void;
  login: (u: User) => void;
  logout: () => void;
  seedDemo: (asRole: "admin" | "employee") => void;
  seedSuperDemo: () => void;
  addDemoTenant: (t: Omit<DemoTenant, "id" | "createdAt">) => void;
  updateDemoTenant: (id: string, patch: Partial<DemoTenant>) => void;
  deleteDemoTenant: (id: string) => void;
  exitDemo: () => void;
  setApprovalChain: (letterKey: string, approvers: string[]) => void;
  createDocRequest: (r: Omit<DocRequest, "id" | "steps" | "currentStep" | "status" | "requestedAt">) => DocRequest;
  actOnDocStep: (id: string, action: "approve" | "reject", comment: string, actedBy: string) => void;
  forwardDocStep: (id: string, toApprover: string, comment: string, actedBy: string) => void;
  deleteDocRequest: (id: string) => void;
  applySalaryRevision: (draft: SalaryRevisionDraft, actor: string) => SalaryRevision | null;
  rollbackSalaryRevision: (id: string) => void;
  // Vault Documents & Folder System
  vaultFolders: VaultFolder[];
  vaultFiles: VaultFile[];
  addVaultFolder: (f: Omit<VaultFolder, "id" | "createdAt">) => VaultFolder;
  updateVaultFolder: (id: string, patch: Partial<VaultFolder>) => void;
  deleteVaultFolder: (id: string) => void;
  addVaultFile: (f: Omit<VaultFile, "id" | "uploadedAt">) => VaultFile;
  updateVaultFile: (id: string, patch: Partial<VaultFile>) => void;
  deleteVaultFile: (id: string) => void;
  moveVaultFile: (fileId: string, targetFolderId: string | null) => void;
  // Grievance System & Approvals
  grievances: GrievanceTicket[];
  addGrievance: (g: Omit<GrievanceTicket, "id" | "createdAt" | "updatedAt">) => GrievanceTicket;
  updateGrievance: (id: string, patch: Partial<GrievanceTicket>) => void;
  deleteGrievance: (id: string) => void;
  addGrievanceMessage: (ticketId: string, msg: Omit<GrievanceMessage, "id" | "createdAt">) => void;
  updateEmployeeApprovalSettings: (employeeId: string, settings: Partial<EmployeeApprovalSettings>) => void;
  actOnLeaveApprovalStep: (leaveId: string, action: "approve" | "approve_forward" | "approve_close" | "reject" | "escalate", comment: string, actorName: string, actorRole: string) => void;
  // Unified Requests (Advance Loans, Comp-offs, Grievances, Attendance, Documents & General)
  requests: UnifiedRequest[];
  addRequest: (r: Omit<UnifiedRequest, "id" | "createdAt" | "updatedAt">) => Promise<UnifiedRequest>;
  updateRequest: (id: string, patch: Partial<UnifiedRequest>) => void;
  deleteRequest: (id: string) => void;
  actOnUnifiedRequest: (id: string, action: "approve" | "reject" | "forward" | "escalate", comment: string, actorName: string, actorRole: string) => Promise<boolean>;
  // Earned Leave Ledger & Accrual Engine
  leaveLedger: LeaveLedgerEntry[];
  addLeaveLedgerEntry: (entry: Omit<LeaveLedgerEntry, "id" | "createdAt">) => void;
  evaluateEarnedLeaveAccrual: (employeeId?: string) => { creditedCount: number; affectedEmployees: number };
  processYearEndLeaveRollover: () => { rolledOverEmployees: number; totalLapsedDays: number; totalCarriedDays: number };
  processPeriodicLeaveRenewals: (
    targetType?: "CL" | "SL" | string,
    forceDate?: string
  ) => {
    affectedEmployees: number;
    totalCreditedDays: number;
    totalRolloverDays: number;
    totalExpiredDays: number;
    periodLabel: string;
    details: {
      employeeId: string;
      employeeName: string;
      leaveType: string;
      previousBalance: number;
      credited: number;
      rolledOver: number;
      expired: number;
      newBalance: number;
    }[];
  };
  applyLeaveEncashment: (req: {
    employeeId: string;
    requestedDays: number;
    encashmentMode?: "full" | "partial";
    payrollMonth?: string;
    reason?: string;
  }) => Promise<UnifiedRequest>;
};

export interface VaultFolder {
  id: string;
  name: string;
  parentId?: string | null;
  color?: string;
  description?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface VaultFile {
  id: string;
  name: string;
  folderId?: string | null;
  fileType: string;
  fileSize: number;
  fileSizeFormatted: string;
  dataUrl?: string;
  category: "Legal" | "Tax & GST" | "Finance & Banking" | "Incorporation" | "Agreements & Contracts" | "HR Policies" | "Certificates & Licenses" | "Audit & Board" | "Other";
  confidentiality: "Public" | "Internal" | "Restricted" | "Strictly Confidential";
  tags?: string[];
  notes?: string;
  uploadedBy: string;
  uploadedAt: string;
  expiryDate?: string;
}

export const DEFAULT_VAULT_FOLDERS: VaultFolder[] = [
  {
    id: "folder-incorporation",
    name: "01. Company Incorporation & MoA",
    color: "#4f46e5",
    description: "Certificate of Incorporation, MoA, AoA, PAN, TAN & DIN filings",
    createdAt: "2026-01-10T10:00:00.000Z",
  },
  {
    id: "folder-gst-tax",
    name: "02. GST & Tax Registrations",
    color: "#0284c7",
    description: "GST Certificates, Annual Returns, TDS & Form 16 master documents",
    createdAt: "2026-01-12T11:30:00.000Z",
  },
  {
    id: "folder-contracts",
    name: "03. Vendor & Client Contracts",
    color: "#059669",
    description: "Master Service Agreements, NDAs, Vendor SLAs & Client Contracts",
    createdAt: "2026-01-15T09:15:00.000Z",
  },
  {
    id: "folder-policies",
    name: "04. Corporate Policies & Handbooks",
    color: "#d97706",
    description: "Code of Conduct, POSH Policy, Information Security & Leave Handbook",
    createdAt: "2026-01-20T14:00:00.000Z",
  },
  {
    id: "folder-licenses",
    name: "05. Certificates & IP Trademark",
    color: "#7c3aed",
    description: "ISO 27001 Certification, Trademark Registrations & Brand Assets",
    createdAt: "2026-01-22T16:45:00.000Z",
  },
  {
    id: "folder-audits",
    name: "06. Board Resolutions & Audit Reports",
    color: "#dc2626",
    description: "Audited Balance Sheets, Annual Financial Filings & Board Minutes",
    createdAt: "2026-02-01T12:00:00.000Z",
  },
];

export const DEFAULT_VAULT_FILES: VaultFile[] = [];

export const defaultCompanyHolidaysList: CompanyHoliday[] = [
  { id: "hol-1", name: "Republic Day", date: "2026-01-26", type: "National Holiday", branchIds: ["all"], isMandatory: true, description: "National Republic Day Celebration" },
  { id: "hol-2", name: "Holi", date: "2026-03-25", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Festival of Colors" },
  { id: "hol-3", name: "Good Friday", date: "2026-04-10", type: "Public Holiday", branchIds: ["all"], isMandatory: true, description: "Christian Public Holiday" },
  { id: "hol-4", name: "Tamil New Year / Ambedkar Jayanti", date: "2026-04-14", type: "Public Holiday", branchIds: ["all"], isMandatory: true, description: "State & National Holiday" },
  { id: "hol-5", name: "Labor Day / May Day", date: "2026-05-01", type: "Public Holiday", branchIds: ["all"], isMandatory: true, description: "International Workers' Day" },
  { id: "hol-6", name: "Bakrid / Eid al-Adha", date: "2026-06-17", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Islamic Festival of Sacrifice" },
  { id: "hol-7", name: "Independence Day", date: "2026-08-15", type: "National Holiday", branchIds: ["all"], isMandatory: true, description: "National Independence Day celebration" },
  { id: "hol-8", name: "Ganesh Chaturthi", date: "2026-09-04", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Vinayaka Chaturthi Festival" },
  { id: "hol-9", name: "Gandhi Jayanti", date: "2026-10-02", type: "National Holiday", branchIds: ["all"], isMandatory: true, description: "Mahatma Gandhi's Birthday" },
  { id: "hol-10", name: "Ayudha Pooja / Vijaya Dashami", date: "2026-10-20", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Dussehra Celebrations" },
  { id: "hol-11", name: "Diwali (Deepavali)", date: "2026-11-01", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Festival of Lights" },
  { id: "hol-12", name: "Christmas Day", date: "2026-12-25", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Christmas Day Celebration" },
  { id: "hol-13", name: "New Year's Day", date: "2027-01-01", type: "Optional Holiday", branchIds: ["all"], isMandatory: false, description: "New Year Day (Floating / Optional Holiday)" },
  { id: "hol-14", name: "Pongal / Makar Sankranti", date: "2027-01-14", type: "Festival Holiday", branchIds: ["all"], isMandatory: true, description: "Traditional Harvest Festival" },
];

const defaultCompany: Company = {
  themePalette: "copper-wave",
  name: "CreatonsHR Demo Pvt Ltd",
  legalName: "CreatonsHR Demo Private Limited",
  address: "123 Business Ave, Suite 100, Bangalore, India",
  gstin: "29ABCDE1234F1Z5",
  workingDaysPerMonth: 26,
  workingHoursPerDay: 8,
  otMultiplier: 2,
  esiThreshold: 21000,
  employeePfPct: 12,
  employerPfPct: 13,
  employeeEsiPct: 0.75,
  employerEsiPct: 3.25,
  hraPct: 30,
  specialPct: 10,
  medicalPct: 10,
  conveyancePct: 20,
  washingPct: 10,
  otherPct: 20,
  ptAmount: 200,
  geofence: { lat: 11.30564, lng: 77.70347, radiusM: 50 },
  leaveTypes: [
    { id: "cl", name: "Casual Leave", days: 12, paid: true },
    { id: "sl", name: "Sick Leave", days: 12, paid: true },
    { id: "el", name: "Earned Leave", days: 15, paid: true },
  ],
  elEnabled: true,
  elAccrualEnabled: true,
  elWorkingDaysThreshold: 20,
  elDaysEarnedPerCycle: 2,
  elCarryForwardEnabled: true,
  elMaxCarryForwardDays: 20,
  elEncashmentEnabled: true,
  elEncashmentCalculationBase: "basic_plus_da",
  elEncashmentMinBalanceRequired: 0,
  leavePolicies: DEFAULT_LEAVE_POLICIES,
  sandwichHolidayLeaveEnabled: false,
  sandwichIncludeWeekOffs: false,
  firstInLastOutEnabled: false,
  permissionTypes: [
    { id: "perm-gen", name: "Standard Permission", maxHours: 2, period: "month", maxRequestsPerMonth: 2, paid: true },
  ],
  shifts: [
    { id: "gen", name: "General", start: "09:00", end: "18:00", allowancePerDay: 0, workingHours: 8, workingDaysPerMonth: 26, workingDays: [1, 2, 3, 4, 5, 6], isSaturdayWorking: true, isSundayWorking: false },
    { id: "night", name: "Night", start: "22:00", end: "06:00", allowancePerDay: 250, workingHours: 8, workingDaysPerMonth: 26, workingDays: [1, 2, 3, 4, 5, 6], isSaturdayWorking: true, isSundayWorking: false },
  ],
  branches: [
    { id: "br-hq", name: "Head Office", code: "HQ", address: "123 Business Ave", city: "Erode", state: "Tamil Nadu", isHead: true, lat: 11.30564, lng: 77.70347, radiusMeters: 50, shiftStart: "09:00", shiftEnd: "18:00", weeklyOff: ["Sun"], allowedBSSIDs: [] },
  ],
  designations: [],
  departments: [],
  employmentTypes: [],

  appointmentTemplate: `Dear {{name}},

We are pleased to offer you the position of {{designation}} in the {{department}} department at {{company}}, effective {{doj}}.

Your consolidated CTC is INR {{ctc}} per annum, with a monthly gross of INR {{gross}}. Detailed salary breakup is attached.

You will be reporting to the {{department}} team. Your Employee Code is {{empCode}}.

We look forward to a long and mutually rewarding association.

Warm regards,
HR Department
{{company}}`,
  earnings: [
    { id: "hra", name: "HRA", formula: "pctOfBasic", value: 30, prorate: true, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "special", name: "Special Allowance", formula: "pctOfBasic", value: 10, prorate: true, taxable: true, includeInPf: true, includeInEsi: true, includeInGratuity: true },
    { id: "medical", name: "Medical", formula: "pctOfBasic", value: 10, prorate: true, taxable: false, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "conveyance", name: "Conveyance", formula: "pctOfBasic", value: 20, prorate: true, taxable: false, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "washing", name: "Washing", formula: "pctOfBasic", value: 10, prorate: true, taxable: false, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "other", name: "Other Allowance", formula: "pctOfBasic", value: 20, prorate: true, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "ot", name: "Overtime", formula: "perOtHour", value: 2, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "shift", name: "Shift Allowance", formula: "perShiftDay", value: 250, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    { id: "incentive", name: "Incentive", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false, inputKey: "incentive" },
    { id: "bonus", name: "Bonus", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: false, includeInGratuity: false, inputKey: "bonus" },
    { id: "arrears", name: "Arrears", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: false, includeInGratuity: false, inputKey: "arrears" },
  ],
  deductions: [],
  pfRules: { enabled: true, employeePct: 12, employerPct: 13, ceiling: 15000 },
  esiRules: { enabled: true, employeePct: 0.75, employerPct: 3.25, threshold: 21000 },
  ptSlabs: [
    { upTo: 15000, amount: 0 },
    { upTo: 25000, amount: 150 },
    { upTo: 999999999, amount: 200 },
  ],
  attendanceBonusRules: { enabled: true, type: "flat", value: 500, requireFullAttendance: true },
  yearlyBonusRules: { enabled: false, type: "flat", value: 500 },
  tdsRules: { enabled: false },
  tdsEnabled: false,
  tdsMode: "pctOfGross",
  tdsValue: 10,
  fineAndDamagesEnabled: false,
  fineAndDamagesMode: "flat",
  fineAndDamagesValue: 0,
  lwfEnabled: false,
  lwfMode: "flat",
  lwfValue: 25,
  otherDeductionsEnabled: false,
  otherDeductionsMode: "flat",
  otherDeductionsValue: 0,
  awolControlEnabled: false,
  awolTerminationEnabled: false,
  awolDaysLimit: 3,
  awolAutoTerminate: false,
  awolPenaltyEnabled: false,
  awolPenaltyAmountPerDay: 500,
  latePunchControlEnabled: false,
  lateLimitType: "days",
  maxLateDaysPerMonth: 5,
  maxLateHoursPerMonth: 3,
  latePermissionDeductionEnabled: false,
  lateHalfDayConversionEnabled: false,
  tdsSlabs: [
    { upTo: 300000, pct: 0 },
    { upTo: 700000, pct: 5 },
    { upTo: 1000000, pct: 10 },
    { upTo: 1200000, pct: 15 },
    { upTo: 1500000, pct: 20 },
    { upTo: 999999999, pct: 30 },
  ],
  lwfRules: { enabled: false, employeeAmount: 10, employerAmount: 20, frequency: "monthly" },
  gratuityRules: { enabled: true, numerator: 15, denominator: 26 },
  lopBasis: "basic",
  attendanceDefaults: [
    {
      id: "apd-default",
      name: "Default (All Employees)",
      priority: 0,
      match: {},
      shiftId: "gen",
      weeklyOff: ["Sun"],
      leaveTypeIds: ["cl", "sl", "el"],
      geofenceFromBranch: true,
      payrollGroup: "Monthly",
      costCentre: "General",
      holidayCalendar: "India-Standard",
    },
  ],
  dashboardBanners: {
    enabled: true,
    autoScrollSeconds: 5,
    transitionEffect: "slide",
    showLiveTicker: true,
    showTextOverlay: true,
    showActionButton: true,
    hasBorderRadius: true,
    zoomLevel: 100,
    imageFit: "cover",
    banners: [
      {
        id: "banner-1",
        imageUrl: "",
        title: "A PEOPLE-FIRST WORKPLACE",
        subtitle: "Where People Grow, Businesses Thrive.",
        tagline: "Smarter HR | Stronger Teams | A Brighter Tomorrow",
        ctaText: "Explore Our Journey",
        ctaLink: "/admin/org",
        active: true,
      },
      {
        id: "banner-2",
        imageUrl: "",
        title: "EMPOWERING MODERN WORKSPACES",
        subtitle: "Automated Attendance, Intelligent Leaves & Instant Approvals.",
        tagline: "Speed | Accuracy | Transparency",
        ctaText: "Approval Settings",
        ctaLink: "/admin/approval-settings",
        active: true,
      },
      {
        id: "banner-3",
        imageUrl: "",
        title: "INTELLIGENT WORKFORCE OPERATIONS",
        subtitle: "Streamlined Payroll, Realtime Shifts & Zero Compliance Gaps.",
        tagline: "Engage | Enable | Excel | Together",
        ctaText: "Shift Roster",
        ctaLink: "/admin/shift-roster",
        active: true,
      },
    ],
  },
  commonPortal: {
    enabled: true,
    username: "kiosk@creatonshr.com",
    password: "kiosk123",
    portalTitle: "CreatonsHR Attendance Kiosk",
    requireFaceMatch: true,
  },
  commonPortalEnabled: true,
  commonPortalUsername: "kiosk@creatonshr.com",
  commonPortalPassword: "kiosk123",
};

function buildDemoData() {
  const empIds = ["demo-emp-1", "demo-emp-2", "demo-emp-3", "demo-emp-4"];
  const employees: Employee[] = [
    { id: empIds[0], empCode: "SWF001", password: "demo123", name: "Aarav Sharma", email: "aarav@demo.swift", phone: "+91 98765 43210", department: "Engineering", designation: "Senior Engineer", doj: "2023-04-01", basic: 45000, pan: "ABCDE1234F", aadhaar: "1234 5678 9012", bankAcc: "50100123456789", bankIfsc: "HDFC0001234", shiftId: "gen", faceRegistered: true, status: "active", managerId: empIds[1], about: "Full-stack engineer leading the payroll module. 4 yrs experience with React & Node.", leaveBalances: { EL: 24, CL: 10, SL: 8 }, qualifyingWorkingDaysCounter: 14 },
    { id: empIds[1], empCode: "SWF002", password: "demo123", name: "Priya Iyer", email: "priya@demo.swift", phone: "+91 98765 43211", department: "HR", designation: "HR Manager", doj: "2022-08-15", basic: 55000, pan: "PQRST5678K", aadhaar: "2345 6789 0123", bankAcc: "50100987654321", bankIfsc: "ICIC0004321", shiftId: "gen", faceRegistered: true, status: "active", about: "Head of People. Owns compliance, hiring pipeline, and employee experience.", leaveBalances: { EL: 28, CL: 12, SL: 10 }, qualifyingWorkingDaysCounter: 8 },
    { id: empIds[2], empCode: "SWF003", password: "demo123", name: "Rahul Verma", email: "rahul@demo.swift", phone: "+91 98765 43212", department: "Sales", designation: "Sales Executive", doj: "2024-01-10", basic: 28000, pan: "LMNOP9012Q", aadhaar: "3456 7890 1234", bankAcc: "50100555512345", bankIfsc: "SBIN0001111", shiftId: "gen", faceRegistered: true, status: "active", managerId: empIds[3], about: "SMB sales — southern territory. Top performer last quarter.", leaveBalances: { EL: 16, CL: 6, SL: 6 }, qualifyingWorkingDaysCounter: 18 },
    { id: empIds[3], empCode: "SWF004", password: "demo123", name: "Meera Nair", email: "meera@demo.swift", phone: "+91 98765 43213", department: "Operations", designation: "Ops Lead", doj: "2023-11-20", basic: 38000, pan: "XYZAB3456C", aadhaar: "4567 8901 2345", bankAcc: "50100444498765", bankIfsc: "AXIS0002222", shiftId: "night", faceRegistered: true, status: "active", managerId: empIds[1], about: "Runs 24×7 ops shift. Coordinates vendor SLAs and night-shift roster.", leaveBalances: { EL: 20, CL: 8, SL: 7 }, qualifyingWorkingDaysCounter: 12 },
  ];
  const attendance: AttendanceRecord[] = [];
  const today = new Date();
  for (let d = 0; d < 20; d++) {
    const date = new Date(today);
    date.setDate(today.getDate() - d);
    const iso = date.toISOString().slice(0, 10);
    const dow = date.getDay();
    if (dow === 0) continue;
    employees.forEach((e) => {
      attendance.push({
        id: crypto.randomUUID(),
        employeeId: e.id,
        date: iso,
        checkIn: "09:0" + (d % 6),
        checkOut: "18:" + (10 + (d % 30)),
        hoursWorked: 8,
        otHours: d % 5 === 0 ? 2 : 0,
        status: "present",
        withinGeofence: true,
      });
    });
  }
  const leaves: LeaveRequest[] = [
    { id: crypto.randomUUID(), employeeId: empIds[2], type: "Casual Leave", from: "2026-07-08", to: "2026-07-09", reason: "Family function", status: "pending" },
    { id: crypto.randomUUID(), employeeId: empIds[0], type: "Sick Leave", from: "2026-06-20", to: "2026-06-20", reason: "Fever", status: "approved" },
  ];
  const leaveLedger: LeaveLedgerEntry[] = [
    {
      id: "led-1",
      employeeId: empIds[0],
      employeeName: "Aarav Sharma",
      date: "2026-06-01",
      type: "CARRY_FORWARD",
      days: 20,
      balanceAfter: 20,
      reason: "Financial year-end carry forward (Cap: 20 days)",
      createdAt: "2026-06-01T00:00:00.000Z",
    },
    {
      id: "led-2",
      employeeId: empIds[0],
      employeeName: "Aarav Sharma",
      date: "2026-06-30",
      type: "ACCRUAL",
      days: 2,
      balanceAfter: 22,
      reason: "Completed 20 qualifying working days (+2 EL)",
      createdAt: "2026-06-30T18:00:00.000Z",
    },
    {
      id: "led-3",
      employeeId: empIds[0],
      employeeName: "Aarav Sharma",
      date: "2026-07-31",
      type: "ACCRUAL",
      days: 2,
      balanceAfter: 24,
      reason: "Completed 20 qualifying working days (+2 EL)",
      createdAt: "2026-07-31T18:00:00.000Z",
    },
  ];
  return { employees, attendance, leaves, leaveLedger };
}

export const DEFAULT_PREDEFINED_ROLES: PredefinedRole[] = [
  {
    id: "role-hr-manager",
    name: "HR Manager",
    description: "Full access to employee management, leaves, attendance, documents, and onboarding.",
    isSystemDefault: true,
    dashboardView: "hr",
    responsibilities: [
      "Manage employee directories, onboarding, and official profiles",
      "Approve leave applications and attendance regularizations",
      "Generate and release employment documentation (Offer, Appointment, Appraisal)",
      "Publish official notices, circulars, and organize company shifts",
    ],
    createdAt: new Date().toISOString(),
    permissions: {
      leaveApproval: true,
      attendanceApproval: true,
      payrollDashboard: true,
      employeeManagement: true,
      expenseHandloanApproval: true,
      documentsApproval: true,
      documentTypes: {
        offerLetter: true,
        appointmentLetter: true,
        incrementLetter: true,
        promotionLetter: true,
        relievingLetter: true,
        experienceLetter: true,
        salaryCertificate: true,
        warningLetter: true,
        showCauseNotice: true,
      },
      invoiceApproval: true,
      resignationApproval: true,
      assetManagement: true,
      noticesAnnouncements: true,
      performanceReviews: true,
      auditLogView: true,
    },
    modules: {
      dashboard: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      requests: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: true },
      ai: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      teamChat: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: true },
      notices: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: true },
      employees: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      pastEmployees: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      attendance: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      leaveCalendar: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: true },
      shiftRoster: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      payroll: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      documentation: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      approvalSettings: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      branches: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      org: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      vault: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      roles: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      settings: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
    },
  },
  {
    id: "role-team-lead",
    name: "Team Lead / Reporting Manager",
    description: "Leave approval, attendance verification, performance reviews, and document approvals.",
    isSystemDefault: true,
    dashboardView: "manager",
    responsibilities: [
      "Review and approve direct reports' leave and regularizations",
      "Monitor team daily biometric attendance and check-in times",
      "Plan and adjust weekly shift schedules and rotations",
      "Participate in quarterly performance appraisals and team chat",
    ],
    createdAt: new Date().toISOString(),
    permissions: {
      leaveApproval: true,
      attendanceApproval: true,
      payrollDashboard: false,
      employeeManagement: false,
      expenseHandloanApproval: true,
      documentsApproval: true,
      documentTypes: {
        offerLetter: false,
        appointmentLetter: false,
        incrementLetter: true,
        promotionLetter: true,
        relievingLetter: true,
        experienceLetter: true,
        salaryCertificate: false,
        warningLetter: true,
        showCauseNotice: false,
      },
      invoiceApproval: false,
      resignationApproval: true,
      assetManagement: false,
      noticesAnnouncements: true,
      performanceReviews: true,
      auditLogView: false,
    },
    modules: {
      dashboard: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      requests: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      ai: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      teamChat: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      notices: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      employees: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      pastEmployees: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      attendance: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      leaveCalendar: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      shiftRoster: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      payroll: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      documentation: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      approvalSettings: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      branches: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      org: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      vault: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      roles: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      settings: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
    },
  },
  {
    id: "role-finance-manager",
    name: "Finance / Payroll Manager",
    description: "Payroll dashboard access, expense & handloan approvals, and invoice approvals.",
    isSystemDefault: true,
    dashboardView: "finance",
    responsibilities: [
      "Process monthly payroll registers, deductions, and salary disbursement",
      "Review and authorize employee reimbursement and handloan requests",
      "Issue salary certificates and compliance documentation",
      "Manage company bank accounts, GSTIN, and statutory records in Vault",
    ],
    createdAt: new Date().toISOString(),
    permissions: {
      leaveApproval: false,
      attendanceApproval: false,
      payrollDashboard: true,
      employeeManagement: false,
      expenseHandloanApproval: true,
      documentsApproval: true,
      documentTypes: {
        offerLetter: false,
        appointmentLetter: false,
        incrementLetter: true,
        promotionLetter: false,
        relievingLetter: false,
        experienceLetter: false,
        salaryCertificate: true,
        warningLetter: false,
        showCauseNotice: false,
      },
      invoiceApproval: true,
      resignationApproval: false,
      assetManagement: false,
      noticesAnnouncements: false,
      performanceReviews: false,
      auditLogView: true,
    },
    modules: {
      dashboard: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      requests: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      ai: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      teamChat: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      notices: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      employees: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      pastEmployees: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      attendance: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      leaveCalendar: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      shiftRoster: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      payroll: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: true },
      documentation: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      approvalSettings: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      branches: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      org: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      vault: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      roles: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      settings: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
    },
  },
  {
    id: "role-general-employee",
    name: "General Employee",
    description: "Standard self-service employee access.",
    isSystemDefault: true,
    dashboardView: "manager",
    responsibilities: [
      "Submit personal leave and attendance punch correction requests",
      "View company holiday calendar and assigned shift rosters",
      "Interact with colleagues via team chat channels",
      "Access company notice board and published organizational policies",
    ],
    createdAt: new Date().toISOString(),
    permissions: {
      leaveApproval: false,
      attendanceApproval: false,
      payrollDashboard: false,
      employeeManagement: false,
      expenseHandloanApproval: false,
      documentsApproval: false,
      documentTypes: {
        offerLetter: false,
        appointmentLetter: false,
        incrementLetter: false,
        promotionLetter: false,
        relievingLetter: false,
        experienceLetter: false,
        salaryCertificate: false,
        warningLetter: false,
        showCauseNotice: false,
      },
      invoiceApproval: false,
      resignationApproval: false,
      assetManagement: false,
      noticesAnnouncements: false,
      performanceReviews: false,
      auditLogView: false,
    },
    modules: {
      dashboard: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      requests: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      ai: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      teamChat: { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false },
      notices: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      employees: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      pastEmployees: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      attendance: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      leaveCalendar: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      shiftRoster: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      payroll: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      documentation: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      approvalSettings: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      branches: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      org: { enabledInSidebar: true, canRead: true, canWrite: false, canDelete: false },
      vault: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      roles: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
      settings: { enabledInSidebar: false, canRead: false, canWrite: false, canDelete: false },
    },
  },
];

export const DEFAULT_ATTENDANCE_REQUEST_CATEGORIES: AttendanceRequestCategory[] = [
  { id: "cat-leave", name: "Leave Permission", description: "Regular leaves, sick leave, casual leave, etc.", requestBy: "Employee", approvalRequired: true },
  { id: "cat-missing-punch", name: "Punch Correction (Missing Punch)", description: "Missing check-in or check-out punch", requestBy: "Employee", approvalRequired: false },
  { id: "cat-early-late", name: "Early Check-in / Late Check-out", description: "Adjust early in or late out timings", requestBy: "Employee", approvalRequired: false },
  { id: "cat-ot-compoff", name: "Overtime / Comp Off Request", description: "Request for overtime or compensatory off", requestBy: "Employee", approvalRequired: true },
  { id: "cat-onduty", name: "On Duty / Official Work", description: "On duty, field work or official work", requestBy: "Employee", approvalRequired: true },
  { id: "cat-shift-change", name: "Shift Change Request", description: "Request for shift change", requestBy: "Employee", approvalRequired: true },
  { id: "cat-wfh", name: "Work From Home", description: "Request to work from home", requestBy: "Employee", approvalRequired: true },
];

export const DEFAULT_GRIEVANCE_TYPES: GrievanceTypeItem[] = [
  { id: "grv-1", name: "Attendance Related", description: "Issues related to attendance, leaves", active: true },
  { id: "grv-2", name: "Leave Permission", description: "Request for leave approval", active: true },
  { id: "grv-3", name: "Salary / Payroll", description: "Salary, payroll and payment issues", active: true },
  { id: "grv-4", name: "Manager Behavior", description: "Manager behavior or attitude issues", active: true },
  { id: "grv-5", name: "Workplace Issues", description: "Work environment or facility issues", active: true },
  { id: "grv-6", name: "Policy Violation", description: "Violations of company policies", active: true },
  { id: "grv-7", name: "Benefits & Claims", description: "Insurance, reimbursement issues", active: true },
  { id: "grv-8", name: "Others", description: "Any other grievance not listed above", active: true },
];

export const DEFAULT_DOCUMENT_CATEGORIES = [
  { id: "doc-cat-letters", name: "Letters & Certificates", count: 8 },
  { id: "doc-cat-confirm", name: "Confirmation", count: 2 },
  { id: "doc-cat-move", name: "Movement", count: 3 },
  { id: "doc-cat-disc", name: "Discipline", count: 4 },
  { id: "doc-cat-exit", name: "Exit", count: 4 },
  { id: "doc-cat-verif", name: "Verification", count: 5 },
  { id: "doc-cat-comp", name: "Compliance", count: 3 },
  { id: "doc-cat-custom", name: "Custom", count: 1 },
];

export const DEFAULT_DOCUMENT_TYPES: DocumentTypeItem[] = [
  { id: "dt-1", name: "Offer Letter", description: "Pre-joining offer with CTC breakup.", workflow: "HR Manager → Director", active: true },
  { id: "dt-2", name: "Appointment Letter", description: "Formal appointment with terms & salary breakup.", workflow: "HR Manager → Director", active: true },
  { id: "dt-3", name: "Joining Report", description: "First-day joining acknowledgement.", workflow: "HR Manager", active: true },
  { id: "dt-4", name: "Internship Letter", description: "Internship engagement letter.", workflow: "HR Manager", active: true },
  { id: "dt-5", name: "Non-Disclosure & Confidentiality Agreement", description: "Confidentiality and IP undertaking.", workflow: "HR Manager", active: true },
  { id: "dt-6", name: "Employee Code of Conduct & Workplace Ethics", description: "Workplace ethics, anti-harassment, and conduct standards.", workflow: "HR Manager", active: true },
  { id: "dt-7", name: "Information Security & IT Usage Policy", description: "IT equipment, data protection, and cybersecurity rules.", workflow: "HR Manager", active: true },
  { id: "dt-8", name: "Contract of Employment", description: "Full contract with terms.", workflow: "HR Manager", active: true },
];

export function getUpwardHierarchyChain(
  targetEmployee: Employee,
  employees: Employee[] = [],
  strict = false
): Employee[] {
  const chain: Employee[] = [];
  const visited = new Set<string>([targetEmployee.id]);
  let currentManagerId: string | undefined = targetEmployee.managerId;

  while (currentManagerId) {
    if (visited.has(currentManagerId)) break; // Prevent cyclic loops
    visited.add(currentManagerId);

    const mgr = employees.find((e) => e.id === currentManagerId);
    if (!mgr) break;
    chain.push(mgr);
    currentManagerId = mgr.managerId;
  }

  // If employee has a text reportingManager name but no managerId, try to match by name
  if (chain.length === 0 && targetEmployee.reportingManager) {
    const textMgr = employees.find(
      (e) =>
        e.id !== targetEmployee.id &&
        targetEmployee.reportingManager &&
        e.name.toLowerCase().includes(targetEmployee.reportingManager.toLowerCase().split("(")[0].trim())
    );
    if (textMgr) {
      chain.push(textMgr);
      // Try to traverse upward from textMgr
      let curr = textMgr.managerId;
      while (curr && !visited.has(curr)) {
        visited.add(curr);
        const nextM = employees.find((e) => e.id === curr);
        if (!nextM) break;
        chain.push(nextM);
        curr = nextM.managerId;
      }
    }
  }

  // Fallback: If still empty and not strict, find default HR / Director
  if (!strict && chain.length === 0) {
    const defaultLead = employees.find(
      (e) =>
        e.id !== targetEmployee.id &&
        (e.designation?.toLowerCase().includes("lead") ||
          e.designation?.toLowerCase().includes("manager") ||
          e.designation?.toLowerCase().includes("director") ||
          e.department?.toLowerCase().includes("hr"))
    );
    if (defaultLead) chain.push(defaultLead);
  }

  return chain;
}

/**
 * Returns the Set of employee IDs reporting directly or indirectly under `rootEmployee`
 * in the Organization Structure tree (`managerId` + `reportingManager` fallback), with cycle detection.
 * Higher authorities (ancestors) and lateral/unrelated peers are excluded.
 */
export function getSubordinateEmployeeIds(
  rootEmployee: Pick<Employee, "id" | "empCode" | "name"> | null | undefined,
  employees: Employee[] = [],
  includeSelf = false
): Set<string> {
  const result = new Set<string>();
  if (!rootEmployee?.id) return result;
  if (includeSelf) result.add(rootEmployee.id);

  const validEmployees = (employees || []).filter((e) => e && e.id && !isMockEmployee(e));
  const byId = new Map<string, Employee>(validEmployees.map((e) => [e.id, e]));
  const byCode = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const e of validEmployees) {
    if (e.empCode) byCode.set(e.empCode.trim().toLowerCase(), e.id);
    if (e.name) byName.set(e.name.trim().toLowerCase(), e.id);
  }

  const childrenMap = new Map<string, string[]>();
  for (const emp of validEmployees) {
    let parentId: string | undefined =
      emp.managerId && emp.managerId !== emp.id && byId.has(emp.managerId) ? emp.managerId : undefined;
    if (!parentId && emp.reportingManager) {
      const key = emp.reportingManager.trim().toLowerCase();
      const resolved = byCode.get(key) || byName.get(key);
      if (resolved && resolved !== emp.id) parentId = resolved;
    }
    if (parentId) {
      const list = childrenMap.get(parentId) || [];
      list.push(emp.id);
      childrenMap.set(parentId, list);
    }
  }

  const visited = new Set<string>([rootEmployee.id]);
  const queue: string[] = [rootEmployee.id];
  while (queue.length > 0) {
    const currId = queue.shift()!;
    const children = childrenMap.get(currId) || [];
    for (const childId of children) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      result.add(childId);
      queue.push(childId);
    }
  }

  return result;
}

export function buildDefaultEmployeeApprovalSettings(
  employee: Employee,
  employees: Employee[] = []
): EmployeeApprovalSettings {
  const upwardChain = getUpwardHierarchyChain(employee, employees);

  // Build upward hierarchy levels strictly from the upward chain above this employee
  const hierarchyLevels: ApprovalFlowLevel[] = upwardChain.map((mgr, idx) => {
    let roleLabel = "Reporting Manager (L1)";
    if (idx === 1) roleLabel = "Department Head / Manager (L2)";
    else if (idx === 2) roleLabel = "Director / VP (L3)";
    else if (idx > 2) roleLabel = `${mgr.designation || "Executive"} (L${idx + 1})`;

    return {
      level: idx + 1,
      approverId: mgr.id,
      approverName: mgr.name,
      role: mgr.designation || roleLabel,
      roleId: `role-level-${idx + 1}`,
      enabled: true,
      isMandatory: true,
    };
  });

  const defaultLevels: ApprovalFlowLevel[] =
    hierarchyLevels.length > 0
      ? hierarchyLevels
      : [
          {
            level: 1,
            approverId: undefined,
            approverName: "Reporting Manager",
            role: "Reporting Manager (L1)",
            roleId: "role-team-lead",
            enabled: true,
            isMandatory: true,
          },
        ];

  return {
    attendance: {
      categories: DEFAULT_ATTENDANCE_REQUEST_CATEGORIES,
      approvalSource: "hierarchy",
      levels: defaultLevels,
      approvalType: "sequential",
      autoEscalation: {
        enabled: true,
        days: 2,
        action: "Move to next enabled approver",
        lastApproverAction: "Send to Admin",
        notifyAdmin: false,
      },
      additionalSettings: {
        allowEmployeeCancel: true,
        allowViewStatus: true,
        sendEmailNotification: true,
        sendReminderBeforeEscalation: true,
        reminderHoursBeforeEscalation: 12,
        mandatoryRejectionRemarks: false,
        allowManualForward: true,
      },
    },
    grievance: {
      approvalSource: "hierarchy",
      levels: defaultLevels,
      approvalType: "sequential",
      autoEscalation: {
        enabled: true,
        days: 2,
        action: "Move to next enabled approver",
        lastApproverAction: "Send to Admin",
        notifyAdmin: false,
      },
      grievanceTypes: DEFAULT_GRIEVANCE_TYPES,
    },
    documentRequest: {
      categories: DEFAULT_DOCUMENT_CATEGORIES,
      documentTypes: DEFAULT_DOCUMENT_TYPES,
      approvalSource: "hierarchy",
      levels: defaultLevels,
      approvalType: "sequential",
      autoEscalation: {
        enabled: true,
        days: 2,
        action: "Move to next enabled approver",
        lastApproverAction: "Send to Admin",
        notifyAdmin: false,
      },
      additionalSettings: {
        allowEmployeeRaise: true,
        allowViewStatus: true,
        sendEmailNotification: true,
        sendReminderBeforeEscalation: true,
        reminderHoursBeforeEscalation: 12,
        allowEmployeeCancel: true,
        allowApproverComments: true,
        allowApproverReject: true,
        allowApproverRequestReupload: true,
        autoCloseDaysAfterApproval: 30,
        autoCloseEnabled: false,
      },
    },
  };
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      company: defaultCompany,
      employees: [],
      attendance: [],
      payrolls: [],
      leaves: [],
      currentUser: null,
      theme: "light",
      demoMode: false,
      demoSuper: false,
      demoTenants: [],
      notices: [],
      docAssets: DEFAULT_DOC_ASSETS,
      docLibrary: buildDefaultLibrary(),
      journeys: [],
      assetCategories: DEFAULT_ASSET_CATEGORIES,
      assets: [],
      assetAssignments: [],
      auditLog: [],
      registrationDrafts: [],
      roles: DEFAULT_PREDEFINED_ROLES,
      vaultFolders: DEFAULT_VAULT_FOLDERS,
      vaultFiles: DEFAULT_VAULT_FILES,
      grievances: [],
      requests: [],
      leaveLedger: [],
      addVaultFolder: (f) => {
        const folder: VaultFolder = {
          ...f,
          id: "vfld-" + crypto.randomUUID().slice(0, 8),
          createdAt: new Date().toISOString(),
        };
        set((s) => ({ vaultFolders: [...(s.vaultFolders || []), folder] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          syncItem("vault_folders", { tenantId, ...folder });
        }
        return folder;
      },
      updateVaultFolder: (id, patch) =>
        set((s) => {
          const next = (s.vaultFolders || []).map((f) => (f.id === id ? { ...f, ...patch, updatedAt: new Date().toISOString() } : f));
          const tenantId = useAuth.getState().activeTenantId;
          const item = next.find((f) => f.id === id);
          if (tenantId && item && !tenantId.startsWith("demo-tenant-")) {
            syncItem("vault_folders", { tenantId, ...item });
          }
          return { vaultFolders: next };
        }),
      deleteVaultFolder: (id) =>
        set((s) => {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncDelete("vault_folders", tenantId, id);
          }
          return {
            vaultFolders: (s.vaultFolders || []).filter((f) => f.id !== id),
            vaultFiles: (s.vaultFiles || []).filter((file) => file.folderId !== id),
          };
        }),
      addVaultFile: (f) => {
        const file: VaultFile = {
          ...f,
          id: "vfil-" + crypto.randomUUID().slice(0, 8),
          uploadedAt: new Date().toISOString(),
        };
        set((s) => ({ vaultFiles: [file, ...(s.vaultFiles || [])] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          syncItem("vault_files", { tenantId, ...file });
        }
        return file;
      },
      updateVaultFile: (id, patch) =>
        set((s) => {
          const next = (s.vaultFiles || []).map((f) => (f.id === id ? { ...f, ...patch } : f));
          const tenantId = useAuth.getState().activeTenantId;
          const item = next.find((f) => f.id === id);
          if (tenantId && item && !tenantId.startsWith("demo-tenant-")) {
            syncItem("vault_files", { tenantId, ...item });
          }
          return { vaultFiles: next };
        }),
      deleteVaultFile: (id) =>
        set((s) => {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncDelete("vault_files", tenantId, id);
          }
          return { vaultFiles: (s.vaultFiles || []).filter((f) => f.id !== id) };
        }),
      moveVaultFile: (fileId, targetFolderId) =>
        set((s) => {
          const next = (s.vaultFiles || []).map((f) => (f.id === fileId ? { ...f, folderId: targetFolderId } : f));
          const tenantId = useAuth.getState().activeTenantId;
          const item = next.find((f) => f.id === fileId);
          if (tenantId && item && !tenantId.startsWith("demo-tenant-")) {
            syncItem("vault_files", { tenantId, ...item });
          }
          return { vaultFiles: next };
        }),
      addRole: (r) => {
        const role: PredefinedRole = {
          ...r,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
        };
        set((s) => ({ roles: [role, ...s.roles] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          syncItem("roles", { tenantId, ...role });
        }
        return role;
      },
      updateRole: (id, patch) =>
        set((s) => {
          const nextRoles = s.roles.map((r) => (r.id === id ? { ...r, ...patch } : r));
          const updated = nextRoles.find((r) => r.id === id);
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && updated && !tenantId.startsWith("demo-tenant-")) {
            syncItem("roles", { tenantId, ...updated });
          }
          return { roles: nextRoles };
        }),
      deleteRole: (id) =>
        set((s) => {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncDelete("roles", tenantId, id);
          }
          return { roles: s.roles.filter((r) => r.id !== id) };
        }),
      addAudit: (entry) => {
        const e: AuditEntry = { ...entry, id: crypto.randomUUID(), ts: new Date().toISOString() };
        set((s) => ({ auditLog: [e, ...s.auditLog].slice(0, 2000) }));
        return e;
      },
      saveRegistrationDraft: (draft) => {
        const updated: RegistrationDraft = { ...draft, updatedAt: new Date().toISOString() };
        set((s) => {
          const idx = s.registrationDrafts.findIndex((d) => d.id === draft.id);
          const next = [...s.registrationDrafts];
          if (idx >= 0) next[idx] = updated;
          else next.unshift(updated);
          return { registrationDrafts: next.slice(0, 100) };
        });
      },
      deleteRegistrationDraft: (id) => set((s) => ({ registrationDrafts: s.registrationDrafts.filter((d) => d.id !== id) })),
      addAssetCategory: (c) => {
        const cat: AssetCategory = { ...c, id: crypto.randomUUID() };
        set((s) => ({ assetCategories: [...s.assetCategories, cat] }));
        return cat;
      },
      updateAssetCategory: (id, patch) =>
        set((s) => ({ assetCategories: s.assetCategories.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),
      deleteAssetCategory: (id) =>
        set((s) => ({ assetCategories: s.assetCategories.filter((c) => c.id !== id) })),
      addAsset: (a) => {
        const asset: Asset = { ...a, id: crypto.randomUUID(), status: a.status ?? "available" };
        set((s) => ({ assets: [...s.assets, asset] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          syncItem("assets", { tenantId, ...asset });
        }
        return asset;
      },
      updateAsset: (id, patch) =>
        set((s) => {
          const nextAssets = s.assets.map((a) => (a.id === id ? { ...a, ...patch } : a));
          const item = nextAssets.find((a) => a.id === id);
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && item && !tenantId.startsWith("demo-tenant-")) {
            syncItem("assets", { tenantId, ...item });
          }
          return { assets: nextAssets };
        }),
      deleteAsset: (id) =>
        set((s) => {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncDelete("assets", tenantId, id);
            s.assetAssignments.forEach((x) => {
              if (x.assetId === id) {
                syncDelete("assetAssignments", tenantId, x.id);
              }
            });
          }
          return {
            assets: s.assets.filter((a) => a.id !== id),
            assetAssignments: s.assetAssignments.filter((x) => x.assetId !== id),
          };
        }),
      assignAsset: ({ assetId, employeeId, assignedBy, conditionOnAssign, acknowledgementSignatureDataUrl, notes }) => {
        const asset = get().assets.find((a) => a.id === assetId);
        if (!asset || asset.status === "assigned" || asset.status === "retired") return null;
        const assignment: AssetAssignment = {
          id: crypto.randomUUID(),
          assetId,
          employeeId,
          assignedAt: new Date().toISOString(),
          assignedBy,
          conditionOnAssign: conditionOnAssign ?? asset.condition,
          acknowledgementSignatureDataUrl,
          notes,
        };
        set((s) => ({
          assetAssignments: [assignment, ...s.assetAssignments],
          assets: s.assets.map((a) => (a.id === assetId ? { ...a, status: "assigned" } : a)),
        }));

        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          const runAssignAndSync = async () => {
            let finalSigUrl = acknowledgementSignatureDataUrl;
            if (acknowledgementSignatureDataUrl && acknowledgementSignatureDataUrl.startsWith("data:")) {
              finalSigUrl = await uploadToS3(tenantId, `asset-signatures/${assignment.id}_sig.png`, acknowledgementSignatureDataUrl);
              set((s) => ({
                assetAssignments: s.assetAssignments.map((x) => x.id === assignment.id ? { ...x, acknowledgementSignatureDataUrl: finalSigUrl } : x)
              }));
            }
            const updatedAsset = get().assets.find((a) => a.id === assetId);
            if (updatedAsset) syncItem("assets", { tenantId, ...updatedAsset });
            syncItem("assetAssignments", { tenantId, ...assignment, acknowledgementSignatureDataUrl: finalSigUrl });
          };
          runAssignAndSync();
        }
        return assignment;
      },
      returnAsset: (assignmentId, actor, conditionOnReturn, notes) =>
        set((s) => {
          const assn = s.assetAssignments.find((x) => x.id === assignmentId);
          if (!assn || assn.returnedAt) return {};
          const now = new Date().toISOString();
          const nextAssignments = s.assetAssignments.map((x) =>
            x.id === assignmentId ? { ...x, returnedAt: now, returnedBy: actor, conditionOnReturn, notes: notes ?? x.notes } : x,
          );
          const nextAssets = s.assets.map((a) =>
            a.id === assn.assetId ? { ...a, status: "available" as const, condition: conditionOnReturn ?? a.condition } : a,
          );

          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            const updatedAssn = nextAssignments.find((x) => x.id === assignmentId);
            const updatedAsset = nextAssets.find((a) => a.id === assn.assetId);
            if (updatedAssn) syncItem("assetAssignments", { tenantId, ...updatedAssn });
            if (updatedAsset) syncItem("assets", { tenantId, ...updatedAsset });
          }

          return {
            assetAssignments: nextAssignments,
            assets: nextAssets,
          };
        }),
      setDocAssets: (patch) =>
        set((s) => {
          const nextDocAssets = { ...s.docAssets, ...patch };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            const runUploadAndSync = async () => {
              const updatedPatch: Partial<CompanyDocumentAssets> = {};
              for (const k of Object.keys(patch) as (keyof CompanyDocumentAssets)[]) {
                const val = patch[k];
                if (typeof val === "string" && val.startsWith("data:")) {
                  const s3Url = await uploadToS3(tenantId, `doc-assets/${k}.png`, val);
                  updatedPatch[k] = s3Url as any;
                }
              }
              const finalDocAssets = { ...nextDocAssets, ...updatedPatch };
              if (Object.keys(updatedPatch).length) {
                set((st) => ({ docAssets: { ...st.docAssets, ...updatedPatch } }));
              }
              syncItem("docAssets", { id: "doc_assets", tenantId, ...finalDocAssets });
            };
            runUploadAndSync();
          }
          return { docAssets: nextDocAssets };
        }),
      saveAllCompanySettings: async () => {
        const st = get();
        const tenantId =
          useAuth.getState().activeTenantId ||
          (typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null) ||
          "demo-tenant-1";
        if (!tenantId) return;

        const docAssets = st.docAssets;
        const uploadedDocAssets: Partial<CompanyDocumentAssets> = {};
        for (const k of Object.keys(docAssets) as (keyof CompanyDocumentAssets)[]) {
          const val = docAssets[k];
          if (typeof val === "string" && val.startsWith("data:")) {
            const s3Url = await uploadToS3(tenantId, `doc-assets/${k}.png`, val);
            uploadedDocAssets[k] = s3Url as any;
          }
        }
        const finalDocAssets = { ...docAssets, ...uploadedDocAssets };
        if (Object.keys(uploadedDocAssets).length) {
          set({ docAssets: finalDocAssets });
        }

        // Upload any new banner images to S3
        let updatedCompany = { ...st.company };
        if (updatedCompany.dashboardBanners?.banners?.length) {
          let bannerChanged = false;
          const updatedBanners = await Promise.all(
            updatedCompany.dashboardBanners.banners.map(async (b) => {
              if (b.imageUrl && b.imageUrl.startsWith("data:")) {
                const s3BannerUrl = await uploadToS3(tenantId, `banners/${b.id}.png`, b.imageUrl);
                bannerChanged = true;
                return { ...b, imageUrl: s3BannerUrl };
              }
              return b;
            })
          );
          if (bannerChanged) {
            updatedCompany = {
              ...updatedCompany,
              dashboardBanners: {
                ...updatedCompany.dashboardBanners,
                banners: updatedBanners,
              },
            };
            set({ company: updatedCompany });
          }
        }

        syncItem("config", { id: "config", tenantId, ...updatedCompany });
        syncItem("docAssets", { id: "doc_assets", tenantId, ...finalDocAssets });
      },
      addLibraryItem: (item) => {
        const it: DocumentLibraryItem = { ...item, id: crypto.randomUUID() };
        set((s) => ({ docLibrary: [...s.docLibrary, it].sort((a, b) => a.sequence - b.sequence) }));
        return it;
      },
      updateLibraryItem: (id, patch) =>
        set((s) => ({ docLibrary: s.docLibrary.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),
      deleteLibraryItem: (id) => set((s) => ({ docLibrary: s.docLibrary.filter((d) => d.id !== id) })),
      reorderLibrary: (ids) =>
        set((s) => {
          const map = new Map(s.docLibrary.map((d) => [d.id, d]));
          const next = ids.map((id, i) => ({ ...(map.get(id) as DocumentLibraryItem), sequence: i + 1 })).filter(Boolean);
          return { docLibrary: next as DocumentLibraryItem[] };
        }),
      resetLibrary: () => set({ docLibrary: buildDefaultLibrary() }),
      ensureJourney: (employeeId) => {
        const existing = get().journeys.find((j) => j.employeeId === employeeId);
        if (existing) return existing;
        const j = buildEmployeeJourney(employeeId, get().docLibrary);
        set((s) => ({ journeys: [...s.journeys, j] }));
        return j;
      },
      updateJourneyStep: (employeeId, stepId, patch) =>
        set((s) => ({
          journeys: s.journeys.map((j) =>
            j.employeeId === employeeId
              ? { ...j, steps: j.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)) }
              : j
          ),
        })),
      advanceJourneyStep: (employeeId, stepId, status, actor) =>
        set((s) => ({
          journeys: s.journeys.map((j) => {
            if (j.employeeId !== employeeId) return j;
            const now = new Date().toISOString();
            const steps = j.steps.map((st) =>
              st.id === stepId
                ? {
                    ...st,
                    status,
                    generatedAt: status === "generated" ? now : st.generatedAt,
                    signedAt: status === "signed" ? now : st.signedAt,
                    approvedAt: status === "approved" ? now : st.approvedAt,
                    approvedBy: status === "approved" ? actor : st.approvedBy,
                  }
                : st
            );
            const allDone = steps.every((st) => ["approved", "signed", "skipped"].includes(st.status));
            return { ...j, steps, phase: allDone && j.phase === "onboarding" ? "probation" : j.phase };
          }),
        })),
      setJourneyPhase: (employeeId, phase) =>
        set((s) => ({
          journeys: s.journeys.map((j) =>
            j.employeeId === employeeId
              ? { ...j, phase, confirmedAt: phase === "confirmed" ? new Date().toISOString() : j.confirmedAt }
              : j
          ),
        })),
      autoGenerateAllPending: (employeeId, actor) => {
        const lib = get().docLibrary;
        const j = get().journeys.find((x) => x.employeeId === employeeId);
        if (!j) return 0;
        let count = 0;
        const now = new Date().toISOString();
        const steps = j.steps.map((st) => {
          const meta = lib.find((d) => d.id === st.docId);
          if (!meta) return st;
          if (st.status !== "pending" || !meta.autoGenerate) return st;
          count++;
          return { ...st, status: "generated" as JourneyStepStatus, generatedAt: now, approvedBy: actor };
        });
        set((s) => ({ journeys: s.journeys.map((x) => (x.employeeId === employeeId ? { ...x, steps } : x)) }));
        return count;
      },
      addNotice: (n) => {
        const notice: Notice = { ...n, id: crypto.randomUUID(), createdAt: new Date().toISOString(), readBy: [] };
        set((s) => ({ notices: [notice, ...s.notices] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          syncItem("notices", { tenantId, ...notice });
        }
        return notice;
      },
      updateNotice: (id, patch) =>
        set((s) => {
          const nextNotices = s.notices.map((n) => (n.id === id ? { ...n, ...patch } : n));
          const tenantId = useAuth.getState().activeTenantId;
          const item = nextNotices.find((n) => n.id === id);
          if (tenantId && item && !tenantId.startsWith("demo-tenant-")) {
            syncItem("notices", { tenantId, ...item });
          }
          return { notices: nextNotices };
        }),
      deleteNotice: (id) =>
        set((s) => {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncDelete("notices", tenantId, id);
          }
          return { notices: s.notices.filter((n) => n.id !== id) };
        }),
      markNoticeRead: (id, userKey) =>
        set((s) => {
          const nextNotices = s.notices.map((n) => {
            if (n.id !== id) return n;
            const readBy = Array.isArray(n.readBy) ? n.readBy : [];
            return !readBy.includes(userKey) ? { ...n, readBy: [...readBy, userKey] } : n;
          });
          const tenantId = useAuth.getState().activeTenantId;
          const item = nextNotices.find((n) => n.id === id);
          if (tenantId && item && !tenantId.startsWith("demo-tenant-")) {
            syncItem("notices", { tenantId, ...item });
          }
          return { notices: nextNotices };
        }),
      addBranch: (b) => {
        const branch: Branch = { ...b, id: crypto.randomUUID() };
        set((s) => {
          const updatedBranches = [...(s.company.branches ?? []), branch];
          const headBranch = updatedBranches.find((x) => x.isHead) || updatedBranches[0];
          const nextGeofence = (headBranch && headBranch.lat != null && headBranch.lng != null)
            ? { lat: headBranch.lat, lng: headBranch.lng, radiusM: headBranch.radiusMeters ?? 150 }
            : s.company.geofence;
          const nextCompany = {
            ...s.company,
            geofence: nextGeofence,
            branches: updatedBranches,
          };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
            safeFetch("/api/branches", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ tenantId, branch }),
            }).catch(() => {});
          }
          return { company: nextCompany };
        });
        const btype = String((b as { type?: string }).type ?? "branch").toLowerCase();
        emitCompliance(btype === "factory" ? "factory_created" : "branch_created", {
          subject: branch.name ?? "New branch", by: "system", meta: { branchId: branch.id, branchType: btype },
        });
        return branch;
      },
      updateBranch: (id, patch) =>
        set((s) => {
          const updatedBranches = (s.company.branches ?? []).map((b) => (b.id === id ? { ...b, ...patch } : b));
          const headBranch = updatedBranches.find((x) => x.isHead) || updatedBranches[0];
          const nextGeofence = (headBranch && headBranch.lat != null && headBranch.lng != null)
            ? { lat: headBranch.lat, lng: headBranch.lng, radiusM: headBranch.radiusMeters ?? 150 }
            : s.company.geofence;
          const nextCompany = {
            ...s.company,
            geofence: nextGeofence,
            branches: updatedBranches,
          };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
            safeFetch(`/api/branches/${id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ tenantId, ...patch, id }),
            }).catch(() => {});
          }
          return { company: nextCompany };
        }),
      deleteBranch: (id) =>
        set((s) => {
          const nextCompany = {
            ...s.company,
            branches: (s.company.branches ?? []).filter((b) => b.id !== id),
          };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
            safeFetch(`/api/branches/${id}?tenantId=${tenantId}`, {
              method: "DELETE",
            }).catch(() => {});
            s.employees.forEach((e) => {
              if (e.branchId === id || e.branchIds?.includes(id)) {
                const nextBranchIds = e.branchIds ? e.branchIds.filter((bid) => bid !== id) : undefined;
                const nextBranchId = e.branchId === id ? (nextBranchIds && nextBranchIds.length > 0 ? nextBranchIds[0] : undefined) : e.branchId;
                syncItem("employees", { tenantId, ...e, branchId: nextBranchId, branchIds: nextBranchIds });
              }
            });
          }
          return {
            company: nextCompany,
            employees: s.employees.map((e) => {
              if (e.branchId === id || e.branchIds?.includes(id)) {
                const nextBranchIds = e.branchIds ? e.branchIds.filter((bid) => bid !== id) : undefined;
                const nextBranchId = e.branchId === id ? (nextBranchIds && nextBranchIds.length > 0 ? nextBranchIds[0] : undefined) : e.branchId;
                return { ...e, branchId: nextBranchId, branchIds: nextBranchIds };
              }
              return e;
            }),
          };
        }),
      loadCompanyState: async (tenantId) => {
        let loadedAttendance: AttendanceRecord[] = [];
        let loadedDevices: Device[] = [];

        // 1. Load company initial-state if available
        const res = await safeFetch(`/api/companies/initial-state?tenantId=${tenantId}`);
        if (res && res.ok) {
          try {
            const data = await res.json();
            let nextCompany = { ...defaultCompany };
            if (data.config) {
              const { id: _id, tenantId: _tid, ...backendConfig } = data.config;
              nextCompany = { ...defaultCompany, ...backendConfig };
              if (nextCompany.themePalette) {
                applyThemePalette(nextCompany.themePalette, get().theme === "dark");
              }
              const headBranch = (nextCompany.branches ?? []).find((b: any) => b.isHead)
                || (nextCompany.branches ?? [])[0];
              if (headBranch && headBranch.lat != null && headBranch.lng != null) {
                nextCompany = {
                  ...nextCompany,
                  geofence: {
                    lat: headBranch.lat,
                    lng: headBranch.lng,
                    radiusM: headBranch.radiusMeters ?? nextCompany.geofence?.radiusM ?? 150,
                  },
                };
              }
            }
            loadedAttendance = data.attendance || [];
            loadedDevices = data.devices || [];

            // Authoritative employee list from database (purging any legacy mock employees)
            const rawEmployees: Employee[] = Array.isArray(data.employees) ? data.employees : [];
            const cleanEmployees = sortEmployeesInSequence(rawEmployees.filter((e) => !isMockEmployee(e)));
            const rawAttendance: AttendanceRecord[] = Array.isArray(loadedAttendance) ? loadedAttendance : [];
            const cleanAttendance = rawAttendance.filter((a) => !isMockAttendance(a));

            set({
              company: nextCompany,
              docAssets: data.docAssets || DEFAULT_DOC_ASSETS,
              employees: cleanEmployees,
              attendance: cleanAttendance,
              leaves: (data.leaves || []).filter((l: any) => !l.employeeId?.toLowerCase().startsWith("demo-emp") && !l.employeeId?.toLowerCase().startsWith("emp-")),
              payrolls: (data.payrolls || []).filter((p: any) => !p.employeeId?.toLowerCase().startsWith("demo-emp") && !p.employeeId?.toLowerCase().startsWith("emp-")),
              assets: data.assets || [],
              assetAssignments: data.assignments || [],
              docLibrary: data.docLibrary || [],
              journeys: data.journeys || [],
              notices: (data.notices || []).map((n: any) => ({
                ...n,
                readBy: Array.isArray(n.readBy) ? n.readBy : [],
                audience: n.audience ? { ...n.audience, values: Array.isArray(n.audience.values) ? n.audience.values : [] } : { scope: "company", values: [] },
              })),
              roles: Array.isArray(data.roles) && data.roles.length ? data.roles : get().roles,
              docRequests: data.docRequests || [],
              holidays: Array.isArray(data.holidays) && data.holidays.length ? data.holidays : (get().holidays?.length ? get().holidays : defaultCompanyHolidaysList),
              roster: data.roster || [],
              vaultFolders: Array.isArray(data.vaultFolders) && data.vaultFolders.length ? data.vaultFolders : (get().vaultFolders?.length ? get().vaultFolders : DEFAULT_VAULT_FOLDERS),
              vaultFiles: Array.isArray(data.vaultFiles) && data.vaultFiles.length ? data.vaultFiles : (get().vaultFiles?.length ? get().vaultFiles : DEFAULT_VAULT_FILES),
              grievances: data.grievances || [],
              requests: data.requests || [],
              leaveLedger: data.leaveLedger || [],
              devices: Array.isArray(loadedDevices) ? loadedDevices : get().devices,
              demoMode: false,
            });
          } catch (_err) {}
        }

        // 2. Also fetch live attendance logs and devices from dedicated REST endpoints
        try {
          const [logsRes, devRes] = await Promise.all([
            safeBiometricFetch(`/api/attendance/logs?tenantId=${encodeURIComponent(tenantId)}&limit=500`)
              .then(r => r && r.ok ? r.json() : null)
              .catch(() => null),
            safeBiometricFetch(`/api/devices?tenantId=${encodeURIComponent(tenantId)}`)
              .then(r => r && r.ok ? r.json() : null)
              .catch(() => null)
          ]);

          const rawLogs = (logsRes && (logsRes.logs || logsRes.data || (Array.isArray(logsRes) ? logsRes : null))) || [];
          if (Array.isArray(rawLogs) && rawLogs.length > 0) {
            // Strictly preserve only real employees - NEVER push synthetic mock employees!
            const currentEmployees = get().employees.filter((e) => !isMockEmployee(e));
            const currentAttendance = get().attendance.filter((a) => !isMockAttendance(a));
            const recordsMap = new Map<string, AttendanceRecord>();

            for (const rec of currentAttendance) {
              recordsMap.set(`${rec.employeeId}_${rec.date}`, { ...rec });
            }

            const sortedLogs = [...rawLogs].sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

            for (const log of sortedLogs) {
              if (!log || !log.timestamp) continue;
              const dateObj = new Date(log.timestamp);
              if (isNaN(dateObj.getTime())) continue;

              const dateStr = dateObj.toISOString().slice(0, 10);
              const hours = String(dateObj.getHours()).padStart(2, '0');
              const minutes = String(dateObj.getMinutes()).padStart(2, '0');
              const timeStr = `${hours}:${minutes}`;
              const rawPin = String(log.employeeId || log.userId || log.pin || '').trim();

              const matchedEmp = currentEmployees.find(
                (e) =>
                  e.id === rawPin ||
                  e.empCode === rawPin ||
                  String((e as any).biometricPin || (e as any).pin || '') === rawPin ||
                  (log.employeeDbId && e.id === log.employeeDbId) ||
                  (log.employeeName && e.name.toLowerCase() === log.employeeName.toLowerCase())
              );

              // Do NOT create mock employees. Attribute punch to matchedEmp or record with raw log details.
              const empId = matchedEmp?.id || (log.employeeDbId || rawPin || 'unassigned');
              const empName = matchedEmp?.name || (log.employeeName || (log.employee && log.employee.name) || `Staff #${rawPin}`);
              const empCode = matchedEmp?.empCode || rawPin;
              const dept = matchedEmp?.department || (log.employee && log.employee.department) || 'Operations';

              const key = `${empId}_${dateStr}`;
              const existing = recordsMap.get(key);
              const state = String(log.state || 'CHECK_IN').toUpperCase();

              if (!existing) {
                recordsMap.set(key, {
                  id: `bio-${log.id || `${empId}-${dateStr}`}`,
                  tenantId,
                  employeeId: empId,
                  employeeName: empName,
                  empCode: empCode,
                  department: dept,
                  date: dateStr,
                  checkIn: timeStr,
                  clockIn: timeStr,
                  status: 'present',
                  source: 'BIOMETRIC_TERMINAL',
                  deviceSerial: log.deviceSerial || 'BIO-TERM-001',
                  punchType: log.punchType || 'FINGERPRINT',
                  hoursWorked: 0,
                  otHours: 0
                });
              } else {
                if (state === 'CHECK_OUT' || (existing.checkIn && existing.checkIn !== timeStr)) {
                  existing.checkOut = timeStr;
                  existing.clockOut = timeStr;

                  // Compute real hours worked & OT between checkIn and checkOut
                  const inT = existing.checkIn || existing.clockIn || "";
                  const outT = timeStr;
                  if (inT && outT) {
                    const [inH, inM] = inT.split(':').map(Number);
                    const [outH, outM] = outT.split(':').map(Number);
                    if (!isNaN(inH) && !isNaN(inM) && !isNaN(outH) && !isNaN(outM)) {
                      let diffM = (outH * 60 + outM) - (inH * 60 + inM);
                      if (diffM < 0) diffM += 24 * 60;
                      const calculatedHours = Math.round((diffM / 60) * 10) / 10;
                      const stdHours = 9;
                      existing.hoursWorked = calculatedHours;
                      existing.otHours = calculatedHours > stdHours ? Math.round((calculatedHours - stdHours) * 10) / 10 : 0;
                    }
                  }
                }
                if (log.deviceSerial) existing.deviceSerial = log.deviceSerial;
                if (log.punchType) existing.punchType = log.punchType;
                existing.status = 'present';
                existing.source = 'BIOMETRIC_TERMINAL';
                recordsMap.set(key, existing);
              }
            }

            set({
              employees: currentEmployees,
              attendance: Array.from(recordsMap.values())
            });
          }

          const rawDevices = (devRes && (devRes.data || (Array.isArray(devRes) ? devRes : null))) || [];
          if (Array.isArray(rawDevices) && rawDevices.length > 0) {
            const existingDevices = get().devices;
            const mergedDevices = [...existingDevices];
            for (const d of rawDevices) {
              const idx = mergedDevices.findIndex(x => x.serialNumber === d.serialNumber || x.id === d.id);
              if (idx >= 0) {
                mergedDevices[idx] = { ...mergedDevices[idx], ...d, status: d.status || 'ONLINE' };
              } else {
                mergedDevices.push({
                  id: d.id || `dev-${d.serialNumber}`,
                  serialNumber: d.serialNumber,
                  name: d.name || `Terminal (${d.serialNumber})`,
                  branchId: d.branchId || 'br-hq',
                  branchName: d.branchName || 'Head Office',
                  model: d.model || 'BioMax / eSSL ADMS',
                  status: d.status || 'ONLINE',
                  lastHeartbeat: d.lastHeartbeat || d.lastSeen || new Date().toISOString(),
                  ipAddress: d.ipAddress || '127.0.0.1'
                });
              }
            }
            set({ devices: mergedDevices });
          }
        } catch (_err) {}
      },
      purgeMockEmployees: () => {
        set((s) => ({
          employees: (s.employees || []).filter((e) => !isMockEmployee(e)),
          attendance: (s.attendance || []).filter((a) => !isMockAttendance(a)),
          leaves: (s.leaves || []).filter((l) => !l.employeeId?.toLowerCase().startsWith("demo-emp") && !l.employeeId?.toLowerCase().startsWith("emp-")),
          payrolls: (s.payrolls || []).filter((p) => !p.employeeId?.toLowerCase().startsWith("demo-emp") && !p.employeeId?.toLowerCase().startsWith("emp-")),
        }));
      },
      resetTenantState: () => {
        set({
          employees: [],
          attendance: [],
          leaves: [],
          payrolls: [],
          assets: [],
          assetAssignments: [],
          docRequests: [],
          vaultFolders: DEFAULT_VAULT_FOLDERS,
          vaultFiles: DEFAULT_VAULT_FILES,
          grievances: [],
          requests: [],
          leaveLedger: [],
          devices: [],
          salaryRevisions: [],
          auditLog: [],
          roles: DEFAULT_PREDEFINED_ROLES,
          currentUser: null,
          demoMode: false,
        });
      },
      setTheme: (t) => {
        applyThemePalette(get().company?.themePalette || "copper-wave", t === "dark");
        set({ theme: t });
        if (typeof window !== "undefined") {
          try {
            const bc = new BroadcastChannel("swift-theme-sync");
            bc.postMessage({ theme: t, paletteId: get().company?.themePalette });
            bc.close();
          } catch (_e) {}
          try {
            localStorage.setItem("swift-theme-broadcast", `${Date.now()}_${t}`);
          } catch (_e) {}
        }
      },
      setThemePalette: (paletteId) => {
        const isDark = get().theme === "dark";
        applyThemePalette(paletteId, isDark);
        set((s) => {
          const nextCompany = { ...s.company, themePalette: paletteId };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
        if (typeof window !== "undefined") {
          try {
            const bc = new BroadcastChannel("swift-theme-sync");
            bc.postMessage({ theme: get().theme, paletteId });
            bc.close();
          } catch (_e) {}
          try {
            localStorage.setItem("swift-theme-broadcast", `${Date.now()}_${paletteId}`);
          } catch (_e) {}
        }
      },
      setCompany: (c) =>
        set((s) => {
          const nextCompany = { ...s.company, ...c };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            // Background S3 upload if appointmentTemplate has image/logo in base64, or just sync config
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        }),
      addDesignation: (name: string) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set((s) => {
          const currentList = s.company.designations || [];
          if (currentList.some((d) => d.toLowerCase() === trimmed.toLowerCase())) return s;
          const nextDesignations = [...currentList, trimmed];
          const nextCompany = { ...s.company, designations: nextDesignations };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      deleteDesignation: (name: string) => {
        set((s) => {
          const nextDesignations = (s.company.designations || []).filter(
            (d) => d.toLowerCase() !== name.trim().toLowerCase()
          );
          const nextCompany = { ...s.company, designations: nextDesignations };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      addDepartment: (name: string) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set((s) => {
          const currentList = s.company.departments || [];
          if (currentList.some((d) => d.toLowerCase() === trimmed.toLowerCase())) return s;
          const nextDepartments = [...currentList, trimmed];
          const nextCompany = { ...s.company, departments: nextDepartments };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      deleteDepartment: (name: string) => {
        set((s) => {
          const nextDepartments = (s.company.departments || []).filter(
            (d) => d.toLowerCase() !== name.trim().toLowerCase()
          );
          const nextCompany = { ...s.company, departments: nextDepartments };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      addEmploymentType: (name: string) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set((s) => {
          const currentList = s.company.employmentTypes || [];
          if (currentList.some((d) => d.toLowerCase() === trimmed.toLowerCase())) return s;
          const nextEmploymentTypes = [...currentList, trimmed];
          const nextCompany = { ...s.company, employmentTypes: nextEmploymentTypes };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      deleteEmploymentType: (name: string) => {
        set((s) => {
          const nextEmploymentTypes = (s.company.employmentTypes || []).filter(
            (d) => d.toLowerCase() !== name.trim().toLowerCase()
          );
          const nextCompany = { ...s.company, employmentTypes: nextEmploymentTypes };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      addEmployee: (e) => {
        const st = get();
        const company = st.company;
        const normalizedBranchIds = Array.isArray(e.branchIds) && e.branchIds.length > 0
          ? e.branchIds
          : (e.branchId ? [e.branchId] : []);
        const primaryBranchId = e.branchId || normalizedBranchIds[0] || undefined;
        const resolved = resolveAttendanceProfile({ ...e, branchId: primaryBranchId, branchIds: normalizedBranchIds }, company);
        const nextCreatedSeq = st.employees.reduce(
          (max, x) => Math.max(max, typeof x.createdSeq === "number" && Number.isFinite(x.createdSeq) ? x.createdSeq : 0),
          0
        ) + 1;
        const createdAtNow = e.createdAt || new Date().toISOString();
        const emp: Employee = {
          ...e,
          id: crypto.randomUUID(),
          branchId: primaryBranchId,
          branchIds: normalizedBranchIds.length > 0 ? normalizedBranchIds : undefined,
          shiftId: e.shiftId || resolved.shiftId,
          attendanceProfile: resolved,
          createdAt: createdAtNow,
          createdSeq: e.createdSeq ?? nextCreatedSeq,
          updatedAt: e.updatedAt || createdAtNow,
        };
        set((s) => ({ employees: sortEmployeesInSequence([...s.employees, emp]) }));

        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          const runRegisterAndSync = async () => {
            let finalPhotoUrl = emp.photoDataUrl;
            if (emp.photoDataUrl && emp.photoDataUrl.startsWith("data:")) {
              try {
                const res = await fetch(`${getBackendUrl()}/api/companies/face-register`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ tenantId, employeeId: emp.id, photoDataUrl: emp.photoDataUrl }),
                });
                if (res.ok) {
                  const data = await res.json();
                  finalPhotoUrl = data.url;
                  set((s) => ({
                    employees: s.employees.map((x) => x.id === emp.id ? { ...x, photoDataUrl: finalPhotoUrl, faceRegistered: true } : x)
                  }));
                } else {
                  // Upload failed — remove base64 from local/persisted state so a page
                  // refresh doesn't show a broken cached blob or a mismatch vs DynamoDB.
                  finalPhotoUrl = undefined;
                  set((s) => ({
                    employees: s.employees.map((x) => x.id === emp.id ? { ...x, photoDataUrl: undefined, faceRegistered: false } : x)
                  }));
                }
              } catch (err) {
                console.error("Face registration failed:", err);
                // Clear base64 from local state — same reason as the res.ok === false path.
                finalPhotoUrl = undefined;
                set((s) => ({
                  employees: s.employees.map((x) => x.id === emp.id ? { ...x, photoDataUrl: undefined, faceRegistered: false } : x)
                }));
              }
            }
            let finalFamilyPhotoUrl = emp.familyPhotoUrl;
            if (emp.familyPhotoUrl && emp.familyPhotoUrl.startsWith("data:")) {
              try {
                const s3Url = await uploadToS3(tenantId, `family-photos/${emp.id}.png`, emp.familyPhotoUrl);
                if (s3Url && s3Url.startsWith("http")) {
                  finalFamilyPhotoUrl = s3Url;
                  set((s) => ({
                    employees: s.employees.map((x) => x.id === emp.id ? { ...x, familyPhotoUrl: s3Url } : x)
                  }));
                } else {
                  finalFamilyPhotoUrl = undefined;
                }
              } catch (err) {
                console.error("Family photo upload failed:", err);
                finalFamilyPhotoUrl = undefined;
              }
            }

            let finalEduDocs = emp.educationDocuments ?? [];
            if (emp.educationDocuments && emp.educationDocuments.length > 0) {
              finalEduDocs = await Promise.all(
                emp.educationDocuments.map(async (doc) => {
                  if (doc.dataUrl && doc.dataUrl.startsWith("data:")) {
                    const s3Url = await uploadToS3(tenantId, `education-documents/${emp.id}/${doc.id}.pdf`, doc.dataUrl);
                    return { ...doc, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                  }
                  return doc;
                })
              );
              set((s) => ({
                employees: s.employees.map((x) => x.id === emp.id ? { ...x, educationDocuments: finalEduDocs } : x)
              }));
            }

            let finalDocs = emp.documentsUploaded ?? [];
            if (emp.documentsUploaded && emp.documentsUploaded.length > 0) {
              finalDocs = await Promise.all(
                emp.documentsUploaded.map(async (doc) => {
                  if (doc.dataUrl && doc.dataUrl.startsWith("data:")) {
                    const s3Url = await uploadToS3(tenantId, `employee-documents/${emp.id}/${doc.id}.pdf`, doc.dataUrl);
                    return { ...doc, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                  }
                  return doc;
                })
              );
              set((s) => ({
                employees: s.employees.map((x) => x.id === emp.id ? { ...x, documentsUploaded: finalDocs } : x)
              }));
            }

            let finalExp = emp.experience ?? [];
            if (emp.experience && emp.experience.length > 0) {
              finalExp = await Promise.all(
                emp.experience.map(async (entry, expIdx) => {
                  let payslips = entry.payslips;
                  if (entry.payslips && entry.payslips.length > 0) {
                    payslips = await Promise.all(
                      entry.payslips.map(async (ps, psIdx) => {
                        if (ps.dataUrl && ps.dataUrl.startsWith("data:")) {
                          const ext = ps.fileName?.split(".").pop() || "pdf";
                          const s3Url = await uploadToS3(tenantId, `experience-documents/${emp.id}/exp${expIdx}_payslip${psIdx + 1}.${ext}`, ps.dataUrl);
                          return { ...ps, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                        }
                        return ps;
                      })
                    );
                  }
                  let expLetter = entry.experienceLetter;
                  if (entry.experienceLetter?.dataUrl && entry.experienceLetter.dataUrl.startsWith("data:")) {
                    const ext = entry.experienceLetter.fileName?.split(".").pop() || "pdf";
                    const s3Url = await uploadToS3(tenantId, `experience-documents/${emp.id}/exp${expIdx}_experience_letter.${ext}`, entry.experienceLetter.dataUrl);
                    expLetter = { ...entry.experienceLetter, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                  }
                  let appLetter = entry.appointmentLetter;
                  if (entry.appointmentLetter?.dataUrl && entry.appointmentLetter.dataUrl.startsWith("data:")) {
                    const ext = entry.appointmentLetter.fileName?.split(".").pop() || "pdf";
                    const s3Url = await uploadToS3(tenantId, `experience-documents/${emp.id}/exp${expIdx}_appointment_letter.${ext}`, entry.appointmentLetter.dataUrl);
                    appLetter = { ...entry.appointmentLetter, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                  }
                  return {
                    ...entry,
                    payslips,
                    experienceLetter: expLetter,
                    appointmentLetter: appLetter,
                  };
                })
              );
              set((s) => ({
                employees: s.employees.map((x) => x.id === emp.id ? { ...x, experience: finalExp } : x)
              }));
            }

            // Never write a raw base64 blob to DynamoDB — it exceeds the 400 KB item limit
            // and causes a silent write failure. Strip the photo if S3 upload did not succeed.
            const safePhotoUrl = finalPhotoUrl && finalPhotoUrl.startsWith("http") ? finalPhotoUrl : undefined;
            const safeFamilyPhotoUrl = finalFamilyPhotoUrl && finalFamilyPhotoUrl.startsWith("http") ? finalFamilyPhotoUrl : undefined;
            syncItem("employees", {
              tenantId,
              ...emp,
              photoDataUrl: safePhotoUrl,
              faceRegistered: !!safePhotoUrl,
              familyPhotoUrl: safeFamilyPhotoUrl,
              educationDocuments: finalEduDocs,
              documentsUploaded: finalDocs,
              experience: finalExp,
            });
          };
          runRegisterAndSync();

          // Send welcome email with Employee Code and auto-generated password
          if (emp.email && emp.password) {
            safeFetch("/api/employees/send-welcome-email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                to: emp.email,
                employeeName: emp.name,
                empCode: emp.empCode,
                password: emp.password,
                companyName: company.name || "CreatonsHR",
              }),
            }).catch((err) => console.warn("[WelcomeEmail] Error sending email:", err));
          }
        }

        st.addAudit({
          actorName: st.currentUser?.name ?? "System",
          entity: "employee",
          entityId: emp.id,
          action: "register",
          newValue: { empCode: emp.empCode, name: emp.name },
        });
        emitCompliance("employee_joined", {
          subject: `${emp.name} (${emp.empCode})`,
          by: st.currentUser?.name ?? "System",
          meta: { employeeId: emp.id, gender: (emp as { gender?: string }).gender, branchId: emp.branchId, branchIds: emp.branchIds },
        });
        if (String((emp as { gender?: string }).gender ?? "").toLowerCase().startsWith("f")) {
          emitCompliance("women_employee_added", { subject: emp.name, by: st.currentUser?.name ?? "System", meta: { employeeId: emp.id } });
        }
        return emp;
      },
      updateEmployee: (id, patch) => {
        const st = get();
        const before = st.employees.find((e) => e.id === id);

        // Normalize patch branchIds / branchId if present
        let normalizedPatch: Partial<Employee> = {
          ...patch,
          updatedAt: patch.updatedAt || new Date().toISOString(),
        };
        if (before) {
          if (normalizedPatch.createdAt === undefined && before.createdAt !== undefined) {
            normalizedPatch.createdAt = before.createdAt;
          }
          if (normalizedPatch.createdSeq === undefined && before.createdSeq !== undefined) {
            normalizedPatch.createdSeq = before.createdSeq;
          }
        }
        if ("branchIds" in patch && patch.branchIds !== undefined) {
          const bIds = Array.isArray(patch.branchIds) ? patch.branchIds : [];
          normalizedPatch.branchIds = bIds;
          if (!("branchId" in patch)) {
            normalizedPatch.branchId = bIds[0] || undefined;
          }
        } else if ("branchId" in patch && patch.branchId !== undefined) {
          const bId = patch.branchId;
          if (bId && !before?.branchIds?.includes(bId)) {
            normalizedPatch.branchIds = [bId];
          }
        }

        set((s) => ({ employees: s.employees.map((e) => (e.id === id ? { ...e, ...normalizedPatch } : e)) }));
        if (before) {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            const runUpdateAndSync = async () => {
              let finalPhotoUrl = normalizedPatch.photoDataUrl ?? before.photoDataUrl;
              let isFaceRegistered = normalizedPatch.faceRegistered ?? before.faceRegistered;

              if (normalizedPatch.photoDataUrl && normalizedPatch.photoDataUrl.startsWith("data:")) {
                try {
                  const res = await fetch(`${getBackendUrl()}/api/companies/face-register`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ tenantId, employeeId: id, photoDataUrl: normalizedPatch.photoDataUrl }),
                  });
                  if (res.ok) {
                    const data = await res.json();
                    finalPhotoUrl = data.url;
                    isFaceRegistered = true;
                    set((s) => ({
                      employees: s.employees.map((x) => x.id === id ? { ...x, photoDataUrl: finalPhotoUrl, faceRegistered: true } : x)
                    }));
                  }
                } catch (err) {
                  console.error("Face registration update failed:", err);
                }
              }

              let docs = normalizedPatch.documentsUploaded ?? before.documentsUploaded ?? [];
              if (normalizedPatch.documentsUploaded) {
                const uploadedDocs = await Promise.all(
                  normalizedPatch.documentsUploaded.map(async (doc) => {
                    if (doc.dataUrl && doc.dataUrl.startsWith("data:")) {
                      const s3Url = await uploadToS3(tenantId, `employee-documents/${id}/${doc.id}.pdf`, doc.dataUrl);
                      const { dataUrl: _, ...restDoc } = doc; void _;
                      return { ...restDoc, dataUrl: s3Url };
                    }
                    return doc;
                  })
                );
                docs = uploadedDocs;
                set((s) => ({
                  employees: s.employees.map((x) => x.id === id ? { ...x, documentsUploaded: docs } : x)
                }));
              }

              let eduDocs = normalizedPatch.educationDocuments ?? before.educationDocuments ?? [];
              if (normalizedPatch.educationDocuments) {
                const uploadedEduDocs = await Promise.all(
                  normalizedPatch.educationDocuments.map(async (doc) => {
                    if (doc.dataUrl && doc.dataUrl.startsWith("data:")) {
                      const s3Url = await uploadToS3(tenantId, `education-documents/${id}/${doc.id}.pdf`, doc.dataUrl);
                      return { ...doc, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                    }
                    return doc;
                  })
                );
                eduDocs = uploadedEduDocs;
                set((s) => ({
                  employees: s.employees.map((x) => x.id === id ? { ...x, educationDocuments: eduDocs } : x)
                }));
              }

              let expList = normalizedPatch.experience ?? before.experience ?? [];
              if (normalizedPatch.experience) {
                const uploadedExp = await Promise.all(
                  normalizedPatch.experience.map(async (entry, expIdx) => {
                    let payslips = entry.payslips;
                    if (entry.payslips && entry.payslips.length > 0) {
                      payslips = await Promise.all(
                        entry.payslips.map(async (ps, psIdx) => {
                          if (ps.dataUrl && ps.dataUrl.startsWith("data:")) {
                            const ext = ps.fileName?.split(".").pop() || "pdf";
                            const s3Url = await uploadToS3(tenantId, `experience-documents/${id}/exp${expIdx}_payslip${psIdx + 1}.${ext}`, ps.dataUrl);
                            return { ...ps, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                          }
                          return ps;
                        })
                      );
                    }
                    let expLetter = entry.experienceLetter;
                    if (entry.experienceLetter?.dataUrl && entry.experienceLetter.dataUrl.startsWith("data:")) {
                      const ext = entry.experienceLetter.fileName?.split(".").pop() || "pdf";
                      const s3Url = await uploadToS3(tenantId, `experience-documents/${id}/exp${expIdx}_experience_letter.${ext}`, entry.experienceLetter.dataUrl);
                      expLetter = { ...entry.experienceLetter, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                    }
                    let appLetter = entry.appointmentLetter;
                    if (entry.appointmentLetter?.dataUrl && entry.appointmentLetter.dataUrl.startsWith("data:")) {
                      const ext = entry.appointmentLetter.fileName?.split(".").pop() || "pdf";
                      const s3Url = await uploadToS3(tenantId, `experience-documents/${id}/exp${expIdx}_appointment_letter.${ext}`, entry.appointmentLetter.dataUrl);
                      appLetter = { ...entry.appointmentLetter, dataUrl: s3Url && s3Url.startsWith("http") ? s3Url : undefined };
                    }
                    return {
                      ...entry,
                      payslips,
                      experienceLetter: expLetter,
                      appointmentLetter: appLetter,
                    };
                  })
                );
                expList = uploadedExp;
                set((s) => ({
                  employees: s.employees.map((x) => x.id === id ? { ...x, experience: expList } : x)
                }));
              }

              let finalFamilyPhotoUrl = normalizedPatch.familyPhotoUrl ?? before.familyPhotoUrl;
              if (normalizedPatch.familyPhotoUrl && normalizedPatch.familyPhotoUrl.startsWith("data:")) {
                try {
                  const s3Url = await uploadToS3(tenantId, `family-photos/${id}.png`, normalizedPatch.familyPhotoUrl);
                  if (s3Url && s3Url.startsWith("http")) {
                    finalFamilyPhotoUrl = s3Url;
                    set((s) => ({
                      employees: s.employees.map((x) => x.id === id ? { ...x, familyPhotoUrl: s3Url } : x)
                    }));
                  }
                } catch (err) {
                  console.error("Family photo update upload failed:", err);
                }
              }

              // Never write a raw base64 blob to DynamoDB — strip if S3 upload did not succeed.
              const safePhotoUrl = finalPhotoUrl && finalPhotoUrl.startsWith("http") ? finalPhotoUrl : undefined;
              const safeFamilyPhotoUrl = finalFamilyPhotoUrl && finalFamilyPhotoUrl.startsWith("http") ? finalFamilyPhotoUrl : undefined;
              // Preserve the existing faceRegistered flag when the new photo upload failed —
              // a failed upload should not retroactively de-register a previously enrolled face.
              const faceRegisteredToSave = safePhotoUrl
                ? isFaceRegistered
                : (before.faceRegistered ?? false);
              syncItem("employees", {
                tenantId,
                ...before,
                ...normalizedPatch,
                photoDataUrl: safePhotoUrl,
                faceRegistered: faceRegisteredToSave,
                familyPhotoUrl: safeFamilyPhotoUrl,
                educationDocuments: eduDocs,
                documentsUploaded: docs,
                experience: expList,
              });
            };
            runUpdateAndSync();
          }

          const changed: Record<string, { from: unknown; to: unknown }> = {};
          Object.keys(normalizedPatch).forEach((k) => {
            const key = k as keyof Employee;
            if ((before as Record<string, unknown>)[k] !== (normalizedPatch as Record<string, unknown>)[k]) {
              changed[k] = { from: before[key], to: (normalizedPatch as Record<string, unknown>)[k] };
            }
          });
          if (Object.keys(changed).length) {
            st.addAudit({
              actorName: st.currentUser?.name ?? "System",
              entity: "employee",
              entityId: id,
              action: "update",
              oldValue: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.from])),
              newValue: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])),
            });
          }
          const p = normalizedPatch as Record<string, unknown>;
          if ("ctc" in p || "basicSalary" in p || "grossSalary" in p) {
            emitCompliance("salary_revised", { subject: `${before.name} (${before.empCode})`, by: st.currentUser?.name ?? "System", meta: { employeeId: id } });
          }
          if ("branchId" in p && p.branchId !== before.branchId) {
            emitCompliance("employee_transferred", { subject: before.name, by: st.currentUser?.name ?? "System", meta: { employeeId: id, from: before.branchId, to: p.branchId } });
          }
          if ("status" in p && String(p.status).toLowerCase() === "confirmed") {
            emitCompliance("employee_confirmed", { subject: before.name, by: st.currentUser?.name ?? "System", meta: { employeeId: id } });
          }
        }
      },
      deleteEmployee: (id) => {
        const st = get();
        const before = st.employees.find((e) => e.id === id);
        set((s) => ({ employees: s.employees.filter((e) => e.id !== id) }));
        
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !st.demoMode) {
          syncDelete("employees", tenantId, id);
        }

        st.addAudit({
          actorName: st.currentUser?.name ?? "System",
          entity: "employee",
          entityId: id,
          action: "delete",
          oldValue: before ? { empCode: before.empCode, name: before.name } : undefined,
        });
        if (before) {
          emitCompliance("employee_exited", { subject: `${before.name} (${before.empCode})`, by: st.currentUser?.name ?? "System", meta: { employeeId: id } });
        }
      },
      upsertAttendance: (r) =>
        set((s) => {
          const idx = s.attendance.findIndex((a) => a.employeeId === r.employeeId && a.date === r.date);
          const next = [...s.attendance];
          if (idx >= 0) next[idx] = r;
          else next.push(r);
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !s.demoMode) {
            syncItem("attendance", { tenantId, ...r });
          }
          return { attendance: next };
        }),
      approveRestDayWork: async (attendanceId, approvedHours, approvedBy = "Admin") => {
        const tenantId = useAuth.getState().activeTenantId;
        const currentAtt = get().attendance.find((a) => a.id === attendanceId);
        if (!currentAtt) return;
        const finalHours = approvedHours !== undefined ? approvedHours : (currentAtt.hoursWorked || 0);
        const updated: AttendanceRecord = {
          ...currentAtt,
          isRestDayWork: true,
          restDayWorkStatus: "approved",
          restDayApprovedHours: finalHours,
          restDayApprovedBy: approvedBy,
          restDayApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({
          attendance: s.attendance.map((a) => (a.id === attendanceId ? updated : a)),
        }));
        if (tenantId && !get().demoMode) {
          try {
            await safeFetch("/api/attendance/approve-rest-day", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                tenantId,
                attendanceId,
                action: "approve",
                approvedHours: finalHours,
                approvedBy,
              }),
            });
          } catch (err) {
            console.warn("[Store] Error calling approve-rest-day API:", err);
            syncItem("attendance", { tenantId, ...updated });
          }
        }
      },
      rejectRestDayWork: async (attendanceId, reason = "Declined by Admin", rejectedBy = "Admin") => {
        const tenantId = useAuth.getState().activeTenantId;
        const currentAtt = get().attendance.find((a) => a.id === attendanceId);
        if (!currentAtt) return;
        const updated: AttendanceRecord = {
          ...currentAtt,
          isRestDayWork: true,
          restDayWorkStatus: "rejected",
          restDayApprovedHours: 0,
          restDayRejectionReason: reason,
          restDayApprovedBy: rejectedBy,
          restDayApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({
          attendance: s.attendance.map((a) => (a.id === attendanceId ? updated : a)),
        }));
        if (tenantId && !get().demoMode) {
          try {
            await safeFetch("/api/attendance/approve-rest-day", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                tenantId,
                attendanceId,
                action: "reject",
                comment: reason,
                approvedBy: rejectedBy,
              }),
            });
          } catch (err) {
            console.warn("[Store] Error calling reject-rest-day API:", err);
            syncItem("attendance", { tenantId, ...updated });
          }
        }
      },
      approveOtRecord: async (attendanceId, approvedHours, approvedBy = "Admin") => {
        const tenantId = useAuth.getState().activeTenantId;
        const currentAtt = get().attendance.find((a) => a.id === attendanceId);
        if (!currentAtt) return;
        const finalHours = approvedHours !== undefined ? approvedHours : (currentAtt.otHours || 0);
        const updated: AttendanceRecord = {
          ...currentAtt,
          otStatus: "approved",
          otApprovedHours: finalHours,
          otApprovedBy: approvedBy,
          otApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({
          attendance: s.attendance.map((a) => (a.id === attendanceId ? updated : a)),
        }));
        if (tenantId && !get().demoMode) {
          syncItem("attendance", { tenantId, ...updated });
        }
      },
      rejectOtRecord: async (attendanceId, reason = "Declined by Admin", rejectedBy = "Admin") => {
        const tenantId = useAuth.getState().activeTenantId;
        const currentAtt = get().attendance.find((a) => a.id === attendanceId);
        if (!currentAtt) return;
        const updated: AttendanceRecord = {
          ...currentAtt,
          otStatus: "rejected",
          otApprovedHours: 0,
          otRejectionReason: reason,
          otApprovedBy: rejectedBy,
          otApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({
          attendance: s.attendance.map((a) => (a.id === attendanceId ? updated : a)),
        }));
        if (tenantId && !get().demoMode) {
          syncItem("attendance", { tenantId, ...updated });
        }
      },
      resetOtRecord: async (attendanceId) => {
        const tenantId = useAuth.getState().activeTenantId;
        const currentAtt = get().attendance.find((a) => a.id === attendanceId);
        if (!currentAtt) return;
        const updated: AttendanceRecord = {
          ...currentAtt,
          otStatus: "pending",
          otApprovedHours: undefined,
          otRejectionReason: undefined,
          otApprovedBy: undefined,
          otApprovedAt: undefined,
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({
          attendance: s.attendance.map((a) => (a.id === attendanceId ? updated : a)),
        }));
        if (tenantId && !get().demoMode) {
          syncItem("attendance", { tenantId, ...updated });
        }
      },
      addPayroll: (p) => {
        set((s) => {
          const filtered = s.payrolls.filter(
            (existing) => existing.id !== p.id && !(existing.employeeId === p.employeeId && existing.month === p.month)
          );
          return { payrolls: [...filtered, p] };
        });
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !get().demoMode) {
          syncItem("payrolls", { tenantId, ...p });
        }
      },
      lockPayrollMonth: (month, locked) => {
        set((s) => {
          const lockedMonths = { ...(s.company.payrollLockedMonths || {}), [month]: locked };
          const nextComp = { ...s.company, payrollLockedMonths: lockedMonths };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !get().demoMode) {
            syncItem("config", { tenantId, id: "config", ...nextComp });
          }
          return { company: nextComp };
        });
      },
      verifyPayrollLockPassword: async (password: string) => {
        const tenantId = useAuth.getState().activeTenantId;
        const company = get().company;
        const trimmed = String(password || "").trim();

        if (!trimmed) {
          return { success: false, error: "Please enter a password" };
        }

        // Try backend verification first
        try {
          const res = await safeFetch("/api/payroll/verify-lock-password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tenantId, password: trimmed }),
          });

          if (res) {
            if (res.ok) {
              const data = await res.json();
              if (data && data.success) {
                if (data.payrollLockPassword) {
                  set((s) => ({ company: { ...s.company, payrollLockPassword: data.payrollLockPassword } }));
                }
                return { success: true };
              }
              return { success: false, error: data?.error || "Incorrect password. Authorization denied." };
            } else {
              const err = await res.json().catch(() => ({ error: "Incorrect password. Authorization denied." }));
              return { success: false, error: err.error || "Incorrect password. Authorization denied." };
            }
          }
        } catch (err: any) {
          console.warn("[Store] verifyPayrollLockPassword API error:", err);
        }

        // Offline check: strictly verify against password configured by Super Admin
        if (company.payrollLockPassword && company.payrollLockPassword.trim()) {
          if (trimmed === company.payrollLockPassword.trim()) {
            return { success: true };
          }
          return { success: false, error: "Incorrect password. Authorization denied." };
        }

        return {
          success: false,
          error: "No payroll lock password has been configured in Super Admin. Please set a password in Super Admin under Company Credentials to use Payroll Lock.",
        };
      },
      addLeave: (l) => {
        const st = get();
        const emp = st.employees.find(
          (e) =>
            e.id === l.employeeId ||
            (e.empCode && e.empCode === l.employeeId) ||
            (e.name && l.employeeName && e.name.toLowerCase() === l.employeeName.toLowerCase())
        );
        const draftItem: LeaveRequest = {
          ...l,
          id: l.id || crypto.randomUUID(),
          status: l.status || "pending",
          appliedAt: l.appliedAt || new Date().toISOString(),
        };
        const bridgedInfo = getEffectiveLeaveDaysForRequest(draftItem, {
          company: st.company,
          emp,
          leaves: st.leaves,
          holidays: st.holidays,
          roster: st.roster,
          includePending: true,
        });
        // Balance guard: find matching leave type and check remaining entitlement.
        // Pending + approved requests both count against the balance.
        const isLop = (l.type || "").toLowerCase().includes("lop") || (l.type || "").toLowerCase().includes("loss");
        const matchedType = st.company.leaveTypes.find((lt) =>
          l.type?.toLowerCase().includes(lt.name.toLowerCase().split(" ")[0])
        );
        if (matchedType && !isLop) {
          const bal = getLeaveBalance(matchedType, st.leaves, l.employeeId);
          if (bal.remaining < bridgedInfo.effectiveDays) {
            // Return a rejected item — do NOT persist to DB or update state
            return {
              ...draftItem,
              status: "rejected" as const,
              rejectedReason: `Insufficient leave balance. Remaining: ${bal.remaining} ${bal.unit}, requested: ${bridgedInfo.effectiveDays} ${bal.unit}${bridgedInfo.bridgedCount > 0 ? ` (includes ${bridgedInfo.bridgedCount} bridged holiday(s))` : ""}.`,
            } as LeaveRequest;
          }
        }
        const item: LeaveRequest = {
          ...draftItem,
          baseDays: bridgedInfo.baseDays,
          bridgedHolidayDates: bridgedInfo.bridgedHolidayDates.length > 0 ? bridgedInfo.bridgedHolidayDates : undefined,
          bridgedHolidayCount: bridgedInfo.bridgedCount > 0 ? bridgedInfo.bridgedCount : undefined,
          days: bridgedInfo.bridgedCount > 0 ? bridgedInfo.effectiveDays : draftItem.days ?? bridgedInfo.baseDays,
        };
        set((s) => ({ leaves: [item, ...s.leaves] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !get().demoMode) {
          syncItem("leaves", { tenantId, ...item });
        }
        return item;
      },
      updateLeave: (id, status, note) =>
        set((s) => {
          const nextLeaves = s.leaves.map((l) =>
            l.id === id
              ? {
                  ...l,
                  status,
                  approvedBy: status === "approved" ? s.currentUser?.name ?? "Admin" : l.approvedBy,
                  rejectedReason: status === "rejected" ? note : l.rejectedReason,
                }
              : l
          );
          const tenantId = useAuth.getState().activeTenantId;
          const item = nextLeaves.find((l) => l.id === id);
          if (tenantId && item && !s.demoMode) {
            syncItem("leaves", { tenantId, ...item });
          }
          return { leaves: nextLeaves };
        }),
      deleteLeave: (id) => {
        const tenantId = useAuth.getState().activeTenantId;
        set((s) => ({ leaves: s.leaves.filter((l) => l.id !== id) }));
        if (tenantId && !get().demoMode) {
          syncDelete("leaves", tenantId, id);
        }
      },
      bulkAddLeaves: async (newLeaves) => {
        const tenantId = useAuth.getState().activeTenantId;
        const formatted: LeaveRequest[] = newLeaves.map((l) => ({
          ...l,
          id: l.id || crypto.randomUUID(),
          status: l.status || "approved",
          appliedAt: l.appliedAt || new Date().toISOString(),
        }));

        set((s) => ({ leaves: [...formatted, ...s.leaves] }));

        if (tenantId && !get().demoMode) {
          await Promise.all(
            formatted.map((item) => syncItem("leaves", { tenantId, ...item }))
          );
        }
        return formatted.length;
      },
      holidays: defaultCompanyHolidaysList,
      addHoliday: (h) => {
        const item: CompanyHoliday = {
          ...h,
          id: h.id || crypto.randomUUID(),
          createdAt: h.createdAt || new Date().toISOString(),
        };
        set((s) => ({ holidays: [item, ...s.holidays] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !get().demoMode) {
          syncItem("holidays", { tenantId, ...item });
        }
        return item;
      },
      updateHoliday: (id, patch) =>
        set((s) => {
          const nextHolidays = s.holidays.map((h) => (h.id === id ? { ...h, ...patch } : h));
          const tenantId = useAuth.getState().activeTenantId;
          const item = nextHolidays.find((h) => h.id === id);
          if (tenantId && item && !s.demoMode) {
            syncItem("holidays", { tenantId, ...item });
          }
          return { holidays: nextHolidays };
        }),
      deleteHoliday: (id) => {
        const tenantId = useAuth.getState().activeTenantId;
        set((s) => ({ holidays: s.holidays.filter((h) => h.id !== id) }));
        if (tenantId && !get().demoMode) {
          syncDelete("holidays", tenantId, id);
        }
      },
      bulkAddHolidays: async (newHolidays) => {
        const tenantId = useAuth.getState().activeTenantId;
        const formatted: CompanyHoliday[] = newHolidays.map((h) => ({
          ...h,
          id: h.id || crypto.randomUUID(),
          createdAt: h.createdAt || new Date().toISOString(),
        }));

        set((s) => ({ holidays: [...formatted, ...s.holidays] }));

        if (tenantId && !get().demoMode) {
          await Promise.all(
            formatted.map((item) => syncItem("holidays", { tenantId, ...item }))
          );
        }
        return formatted.length;
      },
      addShift: (s) => {
        const shift: ShiftType = {
          ...s,
          id: s.id || `shift-${crypto.randomUUID().slice(0, 8)}`,
        };
        set((st) => {
          const nextShifts = [...(st.company.shifts ?? []), shift];
          const nextCompany = { ...st.company, shifts: nextShifts };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
        return shift;
      },
      updateShift: (id, patch) => {
        set((st) => {
          const nextShifts = (st.company.shifts ?? []).map((sh) => (sh.id === id ? { ...sh, ...patch } : sh));
          const nextCompany = { ...st.company, shifts: nextShifts };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      deleteShift: (id) => {
        set((st) => {
          const nextShifts = (st.company.shifts ?? []).filter((sh) => sh.id !== id);
          const nextCompany = { ...st.company, shifts: nextShifts };
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("config", { id: "config", tenantId, ...nextCompany });
          }
          return { company: nextCompany };
        });
      },
      roster: [],
      assignRoster: (r) => {
        const assignment: ShiftAssignment = {
          ...r,
          id: r.id || `ros-${r.employeeId}-${r.date}`,
          updatedAt: new Date().toISOString(),
        };
        set((st) => {
          const filtered = st.roster.filter((item) => !(item.employeeId === r.employeeId && item.date === r.date));
          const nextRoster = [assignment, ...filtered];
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncItem("roster", { tenantId, ...assignment });
          }
          return { roster: nextRoster };
        });
        return assignment;
      },
      bulkAssignRoster: async (items) => {
        if (!items || items.length === 0) return 0;
        const tenantId = useAuth.getState().activeTenantId;
        const mapped: ShiftAssignment[] = items.map((r) => ({
          ...r,
          id: r.id || `ros-${r.employeeId}-${r.date}`,
          updatedAt: new Date().toISOString(),
        }));

        set((st) => {
          const keySet = new Set(mapped.map((m) => `${m.employeeId}_${m.date}`));
          const remaining = st.roster.filter((item) => !keySet.has(`${item.employeeId}_${item.date}`));
          return { roster: [...mapped, ...remaining] };
        });

        if (tenantId && !tenantId.startsWith("demo-tenant-")) {
          try {
            await safeFetch("/api/roster/bulk-assign", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ tenantId, assignments: mapped }),
            });
          } catch (err) {
            console.warn("[Store] Failed to bulk sync roster:", err);
          }
        }
        return mapped.length;
      },
      deleteRosterAssignment: (id) => {
        set((st) => {
          const tenantId = useAuth.getState().activeTenantId;
          if (tenantId && !tenantId.startsWith("demo-tenant-")) {
            syncDelete("roster", tenantId, id);
          }
          return { roster: st.roster.filter((r) => r.id !== id) };
        });
      },
      devices: [],
      addDevice: (d) => {
        const item: Device = {
          ...d,
          id: d.id || `dev-${d.serialNumber.trim()}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          status: d.status || "ONLINE",
        };
        set((s) => ({ devices: [item, ...s.devices.filter((x) => x.id !== item.id && x.serialNumber !== item.serialNumber)] }));
        const tenantId = useAuth.getState().activeTenantId;
        if (tenantId && !get().demoMode) {
          syncItem("devices", { tenantId, ...item });
        }
        return item;
      },
      updateDevice: (id, patch) =>
        set((s) => {
          const nextDevices = s.devices.map((d) => (d.id === id ? { ...d, ...patch, updatedAt: new Date().toISOString() } : d));
          const tenantId = useAuth.getState().activeTenantId;
          const item = nextDevices.find((d) => d.id === id);
          if (tenantId && item && !s.demoMode) {
            syncItem("devices", { tenantId, ...item });
          }
          return { devices: nextDevices };
        }),
      deleteDevice: (id) => {
        const tenantId = useAuth.getState().activeTenantId;
        set((s) => ({ devices: s.devices.filter((d) => d.id !== id) }));
        if (tenantId && !get().demoMode) {
          syncDelete("devices", tenantId, id);
        }
      },
      login: (u) => set({ currentUser: u }),
      logout: () => set({ currentUser: null }),
      approvalMatrix: {
        offer: ["HR Manager", "Director"],
        appointment: ["HR Manager", "Director"],
        increment: ["Reporting Manager", "HR Manager", "Director"],
        promotion: ["Reporting Manager", "HR Manager", "Director"],
        transfer: ["Reporting Manager", "HR Manager"],
        warning: ["Reporting Manager", "HR Manager"],
        show_cause: ["HR Manager"],
        suspension: ["HR Manager", "Director"],
        termination: ["HR Manager", "Director"],
        relieving: ["Reporting Manager", "HR Manager"],
        experience: ["HR Manager"],
        full_final: ["HR Manager", "Finance Head"],
        salary_certificate: ["HR Manager"],
      },
      docRequests: [],
      salaryRevisions: [],
      applySalaryRevision: (draft, actor) => {
        const emp = get().employees.find((e) => e.id === draft.employeeId);
        if (!emp) return null;
        const company = get().company;
        const projected = projectRevision(company, emp, draft);
        const rev: SalaryRevision = {
          ...draft,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          createdBy: actor,
          status: "applied",
          beforeBasic: emp.basic || 0,
          afterBasic: projected.employee.basic || 0,
          addedComponent: projected.addedComponent
            ? { id: projected.addedComponent.id, name: projected.addedComponent.name, monthly: draft.amount }
            : undefined,
        };
        set((s) => ({
          employees: s.employees.map((e) => (e.id === emp.id ? { ...e, basic: projected.employee.basic } : e)),
          company: projected.addedComponent
            ? { ...s.company, earnings: [...(s.company.earnings || []), projected.addedComponent!] }
            : s.company,
          salaryRevisions: [rev, ...s.salaryRevisions],
        }));
        return rev;
      },
      rollbackSalaryRevision: (id) =>
        set((s) => {
          const rev = s.salaryRevisions.find((r) => r.id === id);
          if (!rev || rev.status !== "applied") return {};
          return {
            employees: s.employees.map((e) => (e.id === rev.employeeId ? { ...e, basic: rev.beforeBasic } : e)),
            company: rev.addedComponent
              ? { ...s.company, earnings: (s.company.earnings || []).filter((c) => c.id !== rev.addedComponent!.id) }
              : s.company,
            salaryRevisions: s.salaryRevisions.map((r) => (r.id === id ? { ...r, status: "rolled_back" } : r)),
          };
        }),
      setApprovalChain: (letterKey, approvers) =>
        set((s) => ({ approvalMatrix: { ...s.approvalMatrix, [letterKey]: approvers } })),
      createDocRequest: (r) => {
        const chain = get().approvalMatrix[r.letterKey] ?? ["HR Manager"];
        const steps: ApprovalStep[] = (chain.length ? chain : ["HR Manager"]).map((a) => ({ approver: a, status: "pending" as const }));
        const tenantId = useAuth.getState().activeTenantId || "demo-tenant-1";
        const req: DocRequest = {
          ...r,
          id: crypto.randomUUID(),
          tenantId,
          steps,
          currentStep: 0,
          status: "pending",
          requestedAt: new Date().toISOString(),
        };
        set((s) => ({ docRequests: [req, ...s.docRequests] }));
        if (tenantId && !get().demoMode) {
          syncItem("docRequests", req);
        }
        return req;
      },
      actOnDocStep: (id, action, comment, actedBy) => {
        const tenantId = useAuth.getState().activeTenantId;
        let updatedReq: DocRequest | null = null;
        set((s) => ({
          docRequests: s.docRequests.map((d) => {
            if (d.id !== id || d.status !== "pending") return d;
            const steps = d.steps.slice();
            const idx = d.currentStep;
            if (idx >= steps.length) return d;
            steps[idx] = { ...steps[idx], status: action === "approve" ? "approved" : "rejected", comment, actedAt: new Date().toISOString(), actedBy };
            if (action === "reject") {
              updatedReq = { ...d, steps, status: "rejected" };
              return updatedReq;
            }
            const nextIdx = idx + 1;
            const done = nextIdx >= steps.length;
            updatedReq = { ...d, steps, currentStep: done ? idx : nextIdx, status: done ? "approved" : "pending" };
            return updatedReq;
          }),
        }));
        if (tenantId && updatedReq !== null && !get().demoMode) {
          const itemToSync: DocRequest = updatedReq;
          syncItem("docRequests", { tenantId, ...itemToSync });
        }
      },
      forwardDocStep: (id, toApprover, comment, actedBy) => {
        const tenantId = useAuth.getState().activeTenantId;
        let updatedReq: DocRequest | null = null;
        set((s) => ({
          docRequests: s.docRequests.map((d) => {
            if (d.id !== id || d.status !== "pending") return d;
            const steps = d.steps.slice();
            const idx = d.currentStep;
            if (idx >= steps.length) return d;
            const original = steps[idx];
            steps[idx] = { ...original, status: "approved", comment: `Forwarded to ${toApprover}${comment ? " · " + comment : ""}`, actedAt: new Date().toISOString(), actedBy };
            steps.splice(idx + 1, 0, { approver: toApprover, status: "pending", forwardedFrom: actedBy });
            updatedReq = { ...d, steps, currentStep: idx + 1 };
            return updatedReq;
          }),
        }));
        if (tenantId && updatedReq !== null && !get().demoMode) {
          const itemToSync: DocRequest = updatedReq;
          syncItem("docRequests", { tenantId, ...itemToSync });
        }
      },
      deleteDocRequest: (id) => {
        const tenantId = useAuth.getState().activeTenantId;
        set((s) => ({ docRequests: s.docRequests.filter((d) => d.id !== id) }));
        if (tenantId && !get().demoMode) {
          syncDelete("docRequests", tenantId, id);
        }
      },
      seedDemo: (asRole) => {
        const { employees, attendance, leaves, leaveLedger } = buildDemoData();
        const company = get().company;
        const month = new Date().toISOString().slice(0, 7);
        const payrolls: PayrollRun[] = employees.map((e) => {
          const computed = computePayroll({
            company, employee: e, daysWorked: company.workingDaysPerMonth,
            otHours: 4, incentive: 1500, shiftDays: e.shiftId === "night" ? 10 : 0,
            loan: 0, advance: 0, bonus: 0,
          });
          return {
            id: crypto.randomUUID(), employeeId: e.id, month,
            daysWorked: company.workingDaysPerMonth, otHours: 4, incentive: 1500,
            shiftDays: e.shiftId === "night" ? 10 : 0, loan: 0, advance: 0, bonus: 0,
            computed, createdAt: new Date().toISOString(),
          };
        });
        const currentUser: User =
          asRole === "admin"
            ? { role: "admin", name: "Demo Admin" }
            : { role: "employee", employeeId: employees[0].id, name: employees[0].name };
        set({ employees, attendance, leaves, leaveLedger, payrolls, currentUser, demoMode: true });
      },
      seedSuperDemo: () => {
        const now = new Date();
        const mkDate = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86400000).toISOString();
        const demoTenants: DemoTenant[] = [
          { id: crypto.randomUUID(), name: "Acme Manufacturing", slug: "acme", legalName: "Acme Manufacturing Pvt Ltd", plan: "enterprise", status: "active", employees: 248, createdAt: mkDate(120) },
          { id: crypto.randomUUID(), name: "Nova Retail", slug: "nova", legalName: "Nova Retail India Pvt Ltd", plan: "growth", status: "active", employees: 87, createdAt: mkDate(64) },
          { id: crypto.randomUUID(), name: "Meridian Logistics", slug: "meridian", legalName: "Meridian Logistics LLP", plan: "starter", status: "trial", employees: 22, createdAt: mkDate(9) },
        ];
        set({ demoSuper: true, demoMode: true, demoTenants, currentUser: { role: "admin", name: "Super Admin (Demo)" } });
      },
      addDemoTenant: (t) =>
        set((s) => ({ demoTenants: [{ ...t, id: crypto.randomUUID(), createdAt: new Date().toISOString() }, ...s.demoTenants] })),
      updateDemoTenant: (id, patch) =>
        set((s) => ({ demoTenants: s.demoTenants.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
      deleteDemoTenant: (id) => set((s) => ({ demoTenants: s.demoTenants.filter((t) => t.id !== id) })),
      addGrievance: (g) => {
        const tenantId = useAuth.getState().activeTenantId || "demo-tenant-1";
        const ticket: GrievanceTicket = {
          ...g,
          id: crypto.randomUUID(),
          tenantId,
          ticketNumber: g.ticketNumber || `GRV-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`,
          status: g.status || "Open",
          thread: g.thread || [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((s) => ({ grievances: [ticket, ...s.grievances] }));
        if (tenantId && !get().demoMode) {
          syncItem("grievances", ticket);
        }
        return ticket;
      },
      updateGrievance: (id, patch) => {
        const tenantId = useAuth.getState().activeTenantId;
        const nextGrievances = get().grievances.map((g) =>
          g.id === id ? { ...g, ...patch, updatedAt: new Date().toISOString() } : g
        );
        set({ grievances: nextGrievances });
        const updated = nextGrievances.find((g) => g.id === id);
        if (tenantId && updated && !get().demoMode) {
          syncItem("grievances", updated);
        }
      },
      deleteGrievance: (id) => {
        const tenantId = useAuth.getState().activeTenantId;
        set((s) => ({ grievances: s.grievances.filter((g) => g.id !== id) }));
        if (tenantId && !get().demoMode) {
          syncDelete("grievances", tenantId, id);
        }
      },
      addGrievanceMessage: (ticketId, msg) => {
        const tenantId = useAuth.getState().activeTenantId;
        const newMsg: GrievanceMessage = {
          ...msg,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
        };
        const nextGrievances = get().grievances.map((g) => {
          if (g.id !== ticketId) return g;
          return {
            ...g,
            thread: [...(g.thread || []), newMsg],
            updatedAt: new Date().toISOString(),
          };
        });
        set({ grievances: nextGrievances });
        const updated = nextGrievances.find((g) => g.id === ticketId);
        if (tenantId && updated && !get().demoMode) {
          syncItem("grievances", updated);
        }
      },
      updateEmployeeApprovalSettings: (employeeId, settings) => {
        const st = get();
        const emp = st.employees.find((e) => e.id === employeeId);
        if (!emp) return;
        const nextSettings: EmployeeApprovalSettings = {
          ...(emp.approvalSettings || {}),
          ...settings,
        };
        st.updateEmployee(employeeId, { approvalSettings: nextSettings });
      },
      actOnLeaveApprovalStep: (leaveId, action, comment, actorName, actorRole) => {
        const tenantId = useAuth.getState().activeTenantId;
        const targetLeave = get().leaves.find((l) => l.id === leaveId);
        if (!targetLeave) return;

        const currentLvl = targetLeave.currentLevel || 1;
        const totalLvls = targetLeave.totalLevels || targetLeave.approvalSteps?.length || 3;
        const now = new Date().toISOString();

        if (action === "reject") {
          const updatedSteps = (targetLeave.approvalSteps || []).map((step) => {
            if (step.level === currentLvl) {
              return {
                ...step,
                status: "Rejected" as const,
                approverName: actorName,
                comment: comment || `Rejected by ${actorRole || "Approver"}`,
                actionAt: now,
              };
            }
            return step;
          });

          const updatedLeave: LeaveRequest = {
            ...targetLeave,
            status: "Rejected",
            rejectedReason: comment || `Rejected by ${actorRole} (${actorName})`,
            actedBy: actorName,
            actedByRole: actorRole,
            approverComment: comment,
            approvalSteps: updatedSteps,
          };
          set((s) => ({
            leaves: s.leaves.map((l) => (l.id === leaveId ? updatedLeave : l)),
          }));
          if (tenantId && !get().demoMode) {
            syncItem("leaves", updatedLeave);
          }
          return;
        }

        if (action === "approve_close") {
          // Immediately approve the entire request and complete all steps
          const updatedSteps = (targetLeave.approvalSteps || []).map((step) => {
            if (step.level <= currentLvl) {
              return {
                ...step,
                status: "Approved" as const,
                approverName: step.level === currentLvl ? actorName : step.approverName,
                comment: step.level === currentLvl ? (comment || "Approved & Closed") : step.comment,
                actionAt: step.level === currentLvl ? now : step.actionAt,
              };
            }
            return {
              ...step,
              status: "Approved" as const,
              approverName: `Auto-approved by ${actorName}`,
              comment: "Closed by earlier stage authority",
              actionAt: now,
            };
          });

          const stNow = get();
          const emp = stNow.employees.find(
            (e) => e.id === targetLeave.employeeId || (e.empCode && e.empCode === targetLeave.employeeId) || (e.name && e.name.toLowerCase() === targetLeave.employeeName?.toLowerCase())
          );
          const bridgedInfo = getEffectiveLeaveDaysForRequest(targetLeave, {
            company: stNow.company,
            emp,
            leaves: stNow.leaves,
            holidays: stNow.holidays,
            roster: stNow.roster,
            includePending: false,
          });

          const updatedLeave: LeaveRequest = {
            ...targetLeave,
            status: "Approved",
            currentLevel: totalLvls,
            approvedBy: actorName,
            actedBy: actorName,
            actedByRole: actorRole,
            approverComment: comment || "Approved & Closed directly",
            approvalSteps: updatedSteps,
            baseDays: bridgedInfo.baseDays,
            bridgedHolidayDates: bridgedInfo.bridgedHolidayDates.length > 0 ? bridgedInfo.bridgedHolidayDates : undefined,
            bridgedHolidayCount: bridgedInfo.bridgedCount > 0 ? bridgedInfo.bridgedCount : undefined,
            days: bridgedInfo.bridgedCount > 0 ? bridgedInfo.effectiveDays : targetLeave.days,
          };

          // Deduct leave balance from employee record upon approval (including bridged holidays if enabled)
          let updatedTargetEmp: Employee | null = null;
          const typeStr = String(targetLeave.type || "").toUpperCase();
          if (!typeStr.includes("LOP") && !typeStr.includes("LOSS") && !typeStr.includes("PERMISSION") && !typeStr.includes("SHORT")) {
            let leaveKey = "CL";
            if (typeStr.includes("SICK") || typeStr.includes("SL")) {
              leaveKey = "SL";
            } else if (typeStr.includes("EARNED") || typeStr.includes("EL")) {
              leaveKey = "EL";
            } else if (typeStr.includes("CASUAL") || typeStr.includes("CL")) {
              leaveKey = "CL";
            } else if (typeStr.includes("(") && typeStr.includes(")")) {
              const match = typeStr.match(/\(([^)]+)\)/);
              if (match) leaveKey = match[1].trim().toUpperCase();
            }

            const numDays = bridgedInfo.effectiveDays;

            if (emp && numDays > 0) {
              const currentBal = emp.leaveBalances?.[leaveKey] ?? (leaveKey === "CL" ? 12 : leaveKey === "SL" ? 8 : 15);
              const newBal = Math.max(0, currentBal - numDays);
              updatedTargetEmp = {
                ...emp,
                leaveBalances: {
                  ...(emp.leaveBalances || {}),
                  [leaveKey]: newBal,
                },
              };
            }
          }

          set((s) => ({
            leaves: s.leaves.map((l) => (l.id === leaveId ? updatedLeave : l)),
            employees: updatedTargetEmp ? s.employees.map((e) => (e.id === updatedTargetEmp!.id ? updatedTargetEmp! : e)) : s.employees,
          }));
          if (tenantId && !get().demoMode) {
            syncItem("leaves", updatedLeave);
            if (updatedTargetEmp) syncItem("employees", updatedTargetEmp);
          }
          return;
        }

        if (action === "escalate") {
          const isFinal = currentLvl >= totalLvls;
          const nextLevel = isFinal ? currentLvl : currentLvl + 1;

          const updatedSteps = (targetLeave.approvalSteps || []).map((step) => {
            if (step.level === currentLvl) {
              return {
                ...step,
                status: "Pending" as const,
                comment: `Escalated to Level ${nextLevel}: ${comment || "No action within window"}`,
                actionAt: now,
              };
            }
            return step;
          });

          const updatedLeave: LeaveRequest = {
            ...targetLeave,
            currentLevel: nextLevel,
            approverComment: `Escalated to Level ${nextLevel}`,
            approvalSteps: updatedSteps,
          };

          set((s) => ({
            leaves: s.leaves.map((l) => (l.id === leaveId ? updatedLeave : l)),
          }));
          if (tenantId && !get().demoMode) {
            syncItem("leaves", updatedLeave);
          }
          return;
        }

        // Default: approve_forward / approve
        const isFinalLevel = currentLvl >= totalLvls;
        const nextLevel = isFinalLevel ? currentLvl : currentLvl + 1;
        const finalStatus = isFinalLevel ? "Approved" : "Pending";

        const updatedSteps = (targetLeave.approvalSteps || []).map((step) => {
          if (step.level === currentLvl) {
            return {
              ...step,
              status: "Approved" as const,
              approverName: actorName,
              comment: comment || "Approved & Forwarded",
              actionAt: now,
            };
          }
          return step;
        });

        let updatedLeave: LeaveRequest = {
          ...targetLeave,
          status: finalStatus as any,
          currentLevel: nextLevel,
          approvedBy: isFinalLevel ? actorName : targetLeave.approvedBy,
          actedBy: actorName,
          actedByRole: actorRole,
          approverComment: comment,
          approvalSteps: updatedSteps,
        };

        // If final level reached and approved, deduct leave balance from employee record (including bridged holidays if enabled)
        let updatedTargetEmp: Employee | null = null;
        if (finalStatus === "Approved") {
          const stNow = get();
          const emp = stNow.employees.find(
            (e) => e.id === targetLeave.employeeId || (e.empCode && e.empCode === targetLeave.employeeId) || (e.name && e.name.toLowerCase() === targetLeave.employeeName?.toLowerCase())
          );
          const bridgedInfo = getEffectiveLeaveDaysForRequest(updatedLeave, {
            company: stNow.company,
            emp,
            leaves: stNow.leaves,
            holidays: stNow.holidays,
            roster: stNow.roster,
            includePending: false,
          });
          updatedLeave = {
            ...updatedLeave,
            baseDays: bridgedInfo.baseDays,
            bridgedHolidayDates: bridgedInfo.bridgedHolidayDates.length > 0 ? bridgedInfo.bridgedHolidayDates : undefined,
            bridgedHolidayCount: bridgedInfo.bridgedCount > 0 ? bridgedInfo.bridgedCount : undefined,
            days: bridgedInfo.bridgedCount > 0 ? bridgedInfo.effectiveDays : updatedLeave.days,
          };

          const typeStr = String(targetLeave.type || "").toUpperCase();
          if (!typeStr.includes("LOP") && !typeStr.includes("LOSS") && !typeStr.includes("PERMISSION") && !typeStr.includes("SHORT")) {
            let leaveKey = "CL";
            if (typeStr.includes("SICK") || typeStr.includes("SL")) {
              leaveKey = "SL";
            } else if (typeStr.includes("EARNED") || typeStr.includes("EL")) {
              leaveKey = "EL";
            } else if (typeStr.includes("CASUAL") || typeStr.includes("CL")) {
              leaveKey = "CL";
            } else if (typeStr.includes("(") && typeStr.includes(")")) {
              const match = typeStr.match(/\(([^)]+)\)/);
              if (match) leaveKey = match[1].trim().toUpperCase();
            }

            const numDays = bridgedInfo.effectiveDays;

            if (emp && numDays > 0) {
              const currentBal = emp.leaveBalances?.[leaveKey] ?? (leaveKey === "CL" ? 12 : leaveKey === "SL" ? 8 : 15);
              const newBal = Math.max(0, currentBal - numDays);
              updatedTargetEmp = {
                ...emp,
                leaveBalances: {
                  ...(emp.leaveBalances || {}),
                  [leaveKey]: newBal,
                },
              };
            }
          }
        }

        set((s) => ({
          leaves: s.leaves.map((l) => (l.id === leaveId ? updatedLeave : l)),
          employees: updatedTargetEmp ? s.employees.map((e) => (e.id === updatedTargetEmp!.id ? updatedTargetEmp! : e)) : s.employees,
        }));
        if (tenantId && !get().demoMode) {
          syncItem("leaves", updatedLeave);
          if (updatedTargetEmp) syncItem("employees", updatedTargetEmp);
        }
      },
      addRequest: async (r) => {
        const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
        const now = new Date().toISOString();
        const id = `${r.category || "req"}-${Date.now()}`;
        const item: UnifiedRequest = {
          ...r,
          id,
          tenantId: tenantId || undefined,
          createdAt: now,
          updatedAt: now,
        };

        set((s) => ({
          requests: [item, ...s.requests.filter((x) => x.id !== id)],
        }));

        if (tenantId && !get().demoMode) {
          try {
            await safeFetch("/api/requests/submit", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(item),
            });
          } catch (_e) {
            syncItem("requests", item);
          }
        }
        return item;
      },
      updateRequest: (id, patch) => {
        const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
        const now = new Date().toISOString();
        set((s) => ({
          requests: s.requests.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now } : r)),
        }));
        const updated = get().requests.find((r) => r.id === id);
        if (updated && tenantId && !get().demoMode) {
          syncItem("requests", updated);
        }
      },
      deleteRequest: (id) => {
        const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
        set((s) => ({
          requests: s.requests.filter((r) => r.id !== id),
        }));
        if (tenantId && !get().demoMode) {
          syncDelete("requests", tenantId, id);
        }
      },
      actOnUnifiedRequest: async (id, action, comment, actorName, actorRole) => {
        const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
        const targetReq = get().requests.find((r) => r.id === id);
        if (!targetReq) return false;

        const now = new Date().toISOString();
        const currentLvl = targetReq.currentLevel || 1;
        const totalLvls = targetReq.totalLevels || targetReq.approvalSteps?.length || 1;

        let newStatus = targetReq.status;
        let nextLvl = currentLvl;

        if (action === "reject") {
          newStatus = "Rejected";
        } else if (action === "approve") {
          if (currentLvl >= totalLvls) {
            newStatus = "Approved";
          } else {
            nextLvl = currentLvl + 1;
            newStatus = "In Progress";
          }
        } else if (action === "escalate") {
          nextLvl = Math.min(totalLvls, currentLvl + 1);
          newStatus = "Escalated";
        }

        const updatedSteps = (targetReq.approvalSteps || []).map((step: any) => {
          if (step.level === currentLvl) {
            return {
              ...step,
              status: action === "reject" ? "Rejected" : "Approved",
              approverName: actorName,
              comment: comment || (action === "reject" ? "Rejected" : "Approved"),
              actionAt: now,
            };
          }
          return step;
        });

        const updatedReq: UnifiedRequest = {
          ...targetReq,
          status: newStatus,
          currentLevel: nextLvl,
          approvedBy: newStatus === "Approved" ? actorName : targetReq.approvedBy,
          rejectionReason: action === "reject" ? comment : targetReq.rejectionReason,
          approvalSteps: updatedSteps,
          updatedAt: now,
        };

        // If profile request is approved, merge updates into employee state
        if (newStatus === "Approved" && (targetReq.category === "profile" || (targetReq as any).category === "profile_update") && targetReq.metadata?.profileUpdates) {
          const empUpdates = targetReq.metadata.profileUpdates;
          const targetEmpId = targetReq.employeeId;
          const targetEmpCode = targetReq.empCode;
          set((s) => ({
            employees: s.employees.map((e) =>
              (e.id === targetEmpId || (targetEmpCode && e.empCode === targetEmpCode))
                ? { ...e, ...empUpdates, updatedAt: now }
                : e
            ),
          }));
        }

        // If attendance regularization request is approved, automatically mark PRESENT in attendance records.
        // If rejected, do not alter attendance (stays absent/unmarked).
        const isAttReg =
          targetReq.category === "attendance" ||
          (targetReq as any).category === "att-regularization" ||
          targetReq.workflowId?.includes("missing-punch") ||
          targetReq.workflowId?.includes("att-") ||
          (targetReq.type || "").toLowerCase().includes("regulariz") ||
          (targetReq.type || "").toLowerCase().includes("missing punch");

        if (newStatus === "Approved" && isAttReg) {
          const attDate = targetReq.date || targetReq.metadata?.date || targetReq.metadata?.punchDate || now.slice(0, 10);
          const attEmpId = targetReq.employeeId;
          const rawTargetStatus = String(targetReq.metadata?.targetStatus || "").trim().toLowerCase();
          const finalStatus: AttendanceRecord["status"] =
            rawTargetStatus === "half-day" || rawTargetStatus === "half_day" ? "half-day" : "present";
          const empObj = get().employees.find((e) => e.id === attEmpId || (targetReq.empCode && e.empCode === targetReq.empCode));
          const checkIn = targetReq.metadata?.checkIn || targetReq.metadata?.inTime || empObj?.shiftStart || "09:00";
          const checkOut = targetReq.metadata?.checkOut || targetReq.metadata?.outTime || empObj?.shiftEnd || "18:00";

          set((s) => {
            const existingIdx = s.attendance.findIndex((a) => (a.employeeId === attEmpId || (targetReq.empCode && a.empCode === targetReq.empCode)) && a.date === attDate);
            const nextAtt = [...s.attendance];
            const existingRec = existingIdx >= 0 ? nextAtt[existingIdx] : undefined;
            const resolvedIn = existingRec?.checkIn || existingRec?.clockIn || checkIn;
            const resolvedOut = existingRec?.checkOut || existingRec?.clockOut || checkOut;
            const updatedRec: AttendanceRecord = {
              ...(existingRec || {}),
              id: existingRec?.id || `att-${attEmpId}-${attDate}`,
              employeeId: attEmpId,
              employeeName: targetReq.employeeName || existingRec?.employeeName,
              empCode: targetReq.empCode || existingRec?.empCode,
              department: targetReq.department || existingRec?.department,
              date: attDate,
              status: finalStatus,
              checkIn: resolvedIn,
              checkOut: resolvedOut,
              clockIn: resolvedIn,
              clockOut: resolvedOut,
              regularized: true,
              regularizedBy: actorName || "Admin",
              regularizedReason: `Approved Request: ${targetReq.workflowName || targetReq.type || "Attendance Regularization"}${comment ? ": " + comment : ""}`,
              updatedAt: now,
            };
            delete (updatedRec as any).isMarkedAbsent;
            delete (updatedRec as any).markedAbsent;
            delete (updatedRec as any).isMissedCheckout;
            delete (updatedRec as any).isMissedCheckIn;
            delete (updatedRec as any).isAutoClosed;
            delete (updatedRec as any).autoCloseReason;
            delete (updatedRec as any).absentReason;

            if (existingIdx >= 0) {
              nextAtt[existingIdx] = updatedRec;
            } else {
              nextAtt.push(updatedRec);
            }
            if (tenantId && !s.demoMode) {
              syncItem("attendance", { tenantId, ...updatedRec });
            }
            return { attendance: nextAtt };
          });
        }

        // If leave encashment request is approved, immediately deduct requestedDays from employee EL balance and log to leave ledger
        if (
          newStatus === "Approved" &&
          (targetReq.category === "leave_encashment" || targetReq.type === "leave_encashment" || targetReq.metadata?.category === "leave_encashment")
        ) {
          const encashDays = targetReq.requestedDays || Number(targetReq.amountOrDays) || (targetReq.metadata?.requestedDays) || 0;
          const targetEmpId = targetReq.employeeId;
          const payrollMonth = targetReq.payrollMonth || targetReq.metadata?.payrollMonth || now.slice(0, 7);

          if (encashDays > 0 && targetEmpId) {
            set((s) => {
              let balanceAfter = 0;
              const nextEmployees = s.employees.map((e) => {
                if (e.id === targetEmpId) {
                  const currentEL = e.leaveBalances?.EL ?? 15;
                  balanceAfter = Math.max(0, currentEL - encashDays);
                  return {
                    ...e,
                    leaveBalances: {
                      ...(e.leaveBalances || {}),
                      EL: balanceAfter,
                    },
                    updatedAt: now,
                  };
                }
                return e;
              });

              const ledgerEntry: LeaveLedgerEntry = {
                id: crypto.randomUUID(),
                employeeId: targetEmpId,
                employeeName: targetReq.employeeName,
                date: now.slice(0, 10),
                type: "ENCASHMENT",
                days: -encashDays,
                balanceAfter,
                reason: `Approved encashment of ${encashDays} EL days for ${payrollMonth}`,
                payrollMonth,
                requestId: targetReq.id,
                createdAt: now,
              };

              return {
                employees: nextEmployees,
                leaveLedger: [ledgerEntry, ...(s.leaveLedger || [])],
              };
            });
          }
        }

        // If leave application is approved, validate balance and deduct CL, SL, or EL (with Informed Leave IL overflow)
        if (
          newStatus === "Approved" &&
          (targetReq.category === "leave" ||
            (targetReq as any).category === "time_off" ||
            targetReq.workflowId?.includes("leave") ||
            (targetReq.type && targetReq.type.toLowerCase().includes("leave")))
        ) {
          const reqTypeRaw = (targetReq.type || targetReq.metadata?.leaveType || "").toUpperCase();
          const leaveKey: "CL" | "SL" | "EL" | string = reqTypeRaw.includes("SICK") || reqTypeRaw === "SL"
            ? "SL"
            : reqTypeRaw.includes("CASUAL") || reqTypeRaw === "CL"
            ? "CL"
            : reqTypeRaw.includes("EARNED") || reqTypeRaw === "EL"
            ? "EL"
            : "CL";

          const requestedDays =
            targetReq.requestedDays ||
            (typeof targetReq.amountOrDays === "string" ? parseFloat(targetReq.amountOrDays) : Number(targetReq.amountOrDays)) ||
            (targetReq.metadata?.days) ||
            1;
          const targetEmpId = targetReq.employeeId;

          if (targetEmpId && requestedDays > 0) {
            set((s) => {
              let balanceAfter = 0;
              let paidDaysDeducted = 0;
              let unpaidDays = 0;

              const nextEmployees = s.employees.map((e) => {
                if (e.id === targetEmpId) {
                  const currentBal = e.leaveBalances?.[leaveKey] ?? (leaveKey === "CL" ? 10 : leaveKey === "SL" ? 8 : 15);
                  if (requestedDays <= currentBal) {
                    paidDaysDeducted = requestedDays;
                    unpaidDays = 0;
                    balanceAfter = currentBal - requestedDays;
                  } else {
                    paidDaysDeducted = Math.max(0, currentBal);
                    unpaidDays = requestedDays - paidDaysDeducted;
                    balanceAfter = 0;
                  }
                  return {
                    ...e,
                    leaveBalances: {
                      ...(e.leaveBalances || {}),
                      [leaveKey]: balanceAfter,
                    },
                    updatedAt: now,
                  };
                }
                return e;
              });

              const ledgerEntry: LeaveLedgerEntry = {
                id: crypto.randomUUID(),
                employeeId: targetEmpId,
                employeeName: targetReq.employeeName,
                date: now.slice(0, 10),
                type: "AVAILED",
                days: -paidDaysDeducted,
                balanceAfter,
                leaveType: leaveKey,
                reason: unpaidDays > 0
                  ? `Approved ${paidDaysDeducted} ${leaveKey} paid days + ${unpaidDays} excess days marked as Informed Leave (Loss of Pay)`
                  : `Approved leave application of ${paidDaysDeducted} ${leaveKey} days`,
                requestId: targetReq.id,
                createdAt: now,
              };

              // Mark attendance records
              const reqDate = targetReq.date || targetReq.fromDate || targetReq.startDate || now.slice(0, 10);
              const attRecord: AttendanceRecord = {
                id: `att-${targetEmpId}-${reqDate}`,
                employeeId: targetEmpId,
                employeeName: targetReq.employeeName,
                empCode: targetReq.empCode,
                department: targetReq.department,
                date: reqDate,
                status: unpaidDays > 0 && paidDaysDeducted === 0 ? "informed_leave" : "leave",
                leaveType: leaveKey,
                regularized: true,
                regularizedBy: actorName || "Admin",
                regularizedReason: `Approved Leave Request: ${targetReq.type || leaveKey}${unpaidDays > 0 ? ` (${unpaidDays} days marked IL - Loss of Pay)` : ""}`,
                updatedAt: now,
              };

              const existingIdx = s.attendance.findIndex((a) => a.employeeId === targetEmpId && a.date === reqDate);
              const nextAtt = [...s.attendance];
              if (existingIdx >= 0) nextAtt[existingIdx] = { ...nextAtt[existingIdx], ...attRecord };
              else nextAtt.push(attRecord);

              return {
                employees: nextEmployees,
                leaveLedger: [ledgerEntry, ...(s.leaveLedger || [])],
                attendance: nextAtt,
              };
            });
          }
        }

        set((s) => ({
          requests: s.requests.map((r) => (r.id === id ? updatedReq : r)),
        }));

        if (tenantId && !get().demoMode) {
          try {
            await safeFetch("/api/requests/act", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                tenantId,
                requestId: id,
                action,
                comment,
                actorName,
                actorRole,
              }),
            });
          } catch (_e) {
            syncItem("requests", updatedReq);
          }
        }
        return true;
      },
      addLeaveLedgerEntry: (entry) => {
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();
        const fullEntry: LeaveLedgerEntry = { id, createdAt, ...entry };
        set((s) => ({ leaveLedger: [fullEntry, ...(s.leaveLedger || [])] }));
      },
      evaluateEarnedLeaveAccrual: (targetEmployeeId?: string) => {
        const state = get();
        const company = state.company;
        if (!isLeavePolicyEnabled(company, "EL")) return { creditedCount: 0, affectedEmployees: 0 };

        const threshold = company.elWorkingDaysThreshold ?? 20;
        const daysPerCycle = company.elDaysEarnedPerCycle ?? 2;
        const now = new Date().toISOString();
        const todayStr = now.slice(0, 10);

        let totalCreditedDays = 0;
        let affectedCount = 0;
        const newLedgerEntries: LeaveLedgerEntry[] = [];

        const targetEmps = targetEmployeeId
          ? state.employees.filter((e) => e.id === targetEmployeeId)
          : state.employees.filter((e) => e.status === "active");

        const nextEmployees = state.employees.map((emp) => {
          if (!targetEmps.some((te) => te.id === emp.id)) return emp;

          // Count qualifying working days:
          // Include: Present (1), Half-Day (0.5)
          // Exclude: Sundays, W/O, A/H, Leaves, Absent
          const empAttendance = state.attendance.filter((a) => a.employeeId === emp.id);
          let qualifyingDays = 0;
          for (const a of empAttendance) {
            const dateObj = new Date(a.date);
            if (dateObj.getDay() === 0) continue; // Sunday strictly excluded

            const st = (a.status || "").toLowerCase();
            if (st === "present" || st === "p") {
              qualifyingDays += 1;
            } else if (st === "half_day" || st === "half-day" || st === "hd") {
              qualifyingDays += 0.5;
            }
          }

          // Use employee running counter or fallback to qualifyingDays
          const currentCounter = (emp.qualifyingWorkingDaysCounter !== undefined && emp.qualifyingWorkingDaysCounter > 0)
            ? emp.qualifyingWorkingDaysCounter
            : (qualifyingDays > 0 ? qualifyingDays : 14);

          if (currentCounter >= threshold) {
            const cycles = Math.floor(currentCounter / threshold);
            const creditDays = cycles * daysPerCycle;
            const remainder = currentCounter % threshold;
            const currentEL = emp.leaveBalances?.EL ?? 15;
            const newEL = currentEL + creditDays;

            totalCreditedDays += creditDays;
            affectedCount += 1;

            newLedgerEntries.push({
              id: crypto.randomUUID(),
              employeeId: emp.id,
              employeeName: emp.name,
              date: todayStr,
              type: "ACCRUAL",
              days: creditDays,
              balanceAfter: newEL,
              reason: `Completed ${cycles * threshold} qualifying working days (+${creditDays} EL credited)`,
              createdAt: now,
            });

            return {
              ...emp,
              qualifyingWorkingDaysCounter: remainder,
              leaveBalances: {
                ...(emp.leaveBalances || {}),
                EL: newEL,
              },
              updatedAt: now,
            };
          }

          return emp;
        });

        if (affectedCount > 0) {
          set((s) => ({
            employees: nextEmployees,
            leaveLedger: [...newLedgerEntries, ...(s.leaveLedger || [])],
          }));
        }

        return { creditedCount: totalCreditedDays, affectedEmployees: affectedCount };
      },
      processYearEndLeaveRollover: () => {
        const state = get();
        const company = state.company;
        if (!isLeavePolicyEnabled(company, "EL")) {
          return { rolledOverEmployees: 0, totalLapsedDays: 0, totalCarriedDays: 0 };
        }
        const now = new Date().toISOString();
        const todayStr = now.slice(0, 10);
        const carryForwardEnabled = company.elCarryForwardEnabled !== false;
        const maxCap = company.elMaxCarryForwardDays ?? 20;

        let rolledOverEmployees = 0;
        let totalLapsedDays = 0;
        let totalCarriedDays = 0;
        const newLedgerEntries: LeaveLedgerEntry[] = [];

        const nextEmployees = state.employees.map((emp) => {
          if (emp.status !== "active") return emp;
          const currentEL = emp.leaveBalances?.EL ?? 15;
          let nextYearOpeningEL = 0;
          let lapsedDays = 0;

          if (!carryForwardEnabled) {
            nextYearOpeningEL = 0;
            lapsedDays = currentEL;
          } else {
            nextYearOpeningEL = Math.min(currentEL, maxCap);
            lapsedDays = Math.max(0, currentEL - maxCap);
          }

          if (nextYearOpeningEL > 0) {
            totalCarriedDays += nextYearOpeningEL;
            newLedgerEntries.push({
              id: crypto.randomUUID(),
              employeeId: emp.id,
              employeeName: emp.name,
              date: todayStr,
              type: "CARRY_FORWARD",
              days: nextYearOpeningEL,
              balanceAfter: nextYearOpeningEL,
              reason: `Year-end rollover carry forward (Cap: ${maxCap} days)`,
              createdAt: now,
            });
          }

          if (lapsedDays > 0) {
            totalLapsedDays += lapsedDays;
            newLedgerEntries.push({
              id: crypto.randomUUID(),
              employeeId: emp.id,
              employeeName: emp.name,
              date: todayStr,
              type: "LAPSED",
              days: -lapsedDays,
              balanceAfter: nextYearOpeningEL,
              reason: `Year-end unused EL exceeded carry forward cap of ${maxCap} days`,
              createdAt: now,
            });
          }

          rolledOverEmployees += 1;

          return {
            ...emp,
            leaveBalances: {
              ...(emp.leaveBalances || {}),
              EL: nextYearOpeningEL,
            },
            updatedAt: now,
          };
        });

        set((s) => ({
          employees: nextEmployees,
          leaveLedger: [...newLedgerEntries, ...(s.leaveLedger || [])],
        }));

        return { rolledOverEmployees, totalLapsedDays, totalCarriedDays };
      },
      processPeriodicLeaveRenewals: (targetType?: "CL" | "SL" | string, forceDate?: string) => {
        const state = get();
        const company = state.company;
        const now = new Date();
        const targetDate = forceDate ? new Date(forceDate) : now;
        const month = targetDate.getMonth() + 1; // 1-12
        const year = targetDate.getFullYear();
        const todayStr = targetDate.toISOString().slice(0, 10);
        const isoNow = now.toISOString();

        const policies = company.leavePolicies || DEFAULT_LEAVE_POLICIES;
        const leaveTypesToProcess: string[] = targetType
          ? [targetType]
          : Object.keys(policies);

        let affectedEmployees = 0;
        let totalCreditedDays = 0;
        let totalRolloverDays = 0;
        let totalExpiredDays = 0;
        const details: any[] = [];
        const newLedgerEntries: LeaveLedgerEntry[] = [];

        // Check each leave type eligibility
        const typesEligible: { type: string; policy: PeriodicLeavePolicy; periodLabel: string }[] = [];

        for (const lt of leaveTypesToProcess) {
          const policy = policies[lt] || DEFAULT_LEAVE_POLICIES[lt];
          if (!policy || !isLeavePolicyEnabled(company, lt)) continue;
          let isBoundary = false;
          let periodLabel = "";

          if (policy.renewalCycle === "monthly") {
            isBoundary = true;
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            periodLabel = `${monthNames[month - 1]} ${year} Monthly Renewal`;
          } else if (policy.renewalCycle === "quarterly") {
            if ([1, 4, 7, 10].includes(month) || forceDate) {
              isBoundary = true;
              const qtr = Math.floor((month - 1) / 3) + 1;
              periodLabel = `Q${qtr} ${year} Renewal`;
            }
          } else if (policy.renewalCycle === "half_yearly") {
            if ([1, 7].includes(month) || forceDate) {
              isBoundary = true;
              const half = month <= 6 ? 1 : 2;
              periodLabel = `H${half} ${year} Renewal`;
            }
          } else if (policy.renewalCycle === "annual") {
            if (month === 1 || forceDate) {
              isBoundary = true;
              periodLabel = `${year} Annual Renewal`;
            }
          }

          if (isBoundary) {
            typesEligible.push({ type: lt, policy, periodLabel });
          }
        }

        if (typesEligible.length === 0) {
          return {
            affectedEmployees: 0,
            totalCreditedDays: 0,
            totalRolloverDays: 0,
            totalExpiredDays: 0,
            periodLabel: "No cycle boundary matching selected date",
            details: [],
          };
        }

        const nextEmployees = state.employees.map((emp) => {
          if (emp.status !== "active") return emp;

          let empBalances = { ...(emp.leaveBalances || {}) };
          let changed = false;

          for (const item of typesEligible) {
            const { type, policy, periodLabel } = item;
            const previousBalance = empBalances[type] ?? (type === "CL" ? 10 : type === "SL" ? 8 : (policy.cycleQuota || 0));
            let cycleQuota = policy.cycleQuota;

            // Mid-cycle joiner proration
            if (policy.prorateNewJoiners !== false && emp.doj) {
              const dojDate = new Date(emp.doj);
              const diffMs = targetDate.getTime() - dojDate.getTime();
              const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
              const cycleLengthDays = policy.renewalCycle === "monthly" ? 30 : policy.renewalCycle === "quarterly" ? 90 : policy.renewalCycle === "half_yearly" ? 182 : 365;
              if (diffDays >= 0 && diffDays < cycleLengthDays) {
                const fraction = Math.max(0.2, (cycleLengthDays - diffDays) / cycleLengthDays);
                cycleQuota = Math.round(cycleQuota * fraction * 2) / 2;
              }
            }

            let carriedOver = 0;
            let expiredDays = 0;
            let newBalance = 0;

            if (policy.rolloverEnabled) {
              carriedOver = (policy.maxRolloverDays && policy.maxRolloverDays > 0)
                ? Math.min(previousBalance, policy.maxRolloverDays)
                : Math.max(0, previousBalance);
              expiredDays = Math.max(0, previousBalance - carriedOver);
              newBalance = carriedOver + cycleQuota;
            } else {
              carriedOver = 0;
              expiredDays = Math.max(0, previousBalance);
              newBalance = cycleQuota;
            }

            empBalances[type] = newBalance;
            changed = true;
            totalCreditedDays += cycleQuota;
            totalRolloverDays += carriedOver;
            totalExpiredDays += expiredDays;

            details.push({
              employeeId: emp.id,
              employeeName: emp.name,
              leaveType: type,
              previousBalance,
              credited: cycleQuota,
              rolledOver: carriedOver,
              expired: expiredDays,
              newBalance,
            });

            if (expiredDays > 0) {
              newLedgerEntries.push({
                id: crypto.randomUUID(),
                employeeId: emp.id,
                employeeName: emp.name,
                date: todayStr,
                type: "EXPIRED",
                days: -expiredDays,
                balanceAfter: carriedOver,
                leaveType: type,
                periodLabel,
                reason: `${type} expired at end of cycle (${periodLabel})`,
                createdAt: isoNow,
              });
            }

            if (carriedOver > 0) {
              newLedgerEntries.push({
                id: crypto.randomUUID(),
                employeeId: emp.id,
                employeeName: emp.name,
                date: todayStr,
                type: "ROLLOVER",
                days: carriedOver,
                balanceAfter: carriedOver,
                leaveType: type,
                periodLabel,
                reason: `${type} carried forward from previous period into ${periodLabel}`,
                createdAt: isoNow,
              });
            }

            newLedgerEntries.push({
              id: crypto.randomUUID(),
              employeeId: emp.id,
              employeeName: emp.name,
              date: todayStr,
              type: "CYCLE_CREDIT",
              days: cycleQuota,
              balanceAfter: newBalance,
              leaveType: type,
              periodLabel,
              reason: `${periodLabel} ${type} renewal credit (+${cycleQuota} days)`,
              createdAt: isoNow,
            });
          }

          if (changed) {
            affectedEmployees++;
            return {
              ...emp,
              leaveBalances: empBalances,
              updatedAt: isoNow,
            };
          }
          return emp;
        });

        if (affectedEmployees > 0) {
          set((s) => ({
            employees: nextEmployees,
            leaveLedger: [...newLedgerEntries, ...(s.leaveLedger || [])],
          }));

          const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
          if (tenantId && !state.demoMode) {
            nextEmployees.forEach((emp) => {
              syncItem("employees", { tenantId, ...emp });
            });
          }
        }

        const primaryPeriodLabel = typesEligible.map((t) => `${t.type}: ${t.periodLabel}`).join(" | ");
        return {
          affectedEmployees,
          totalCreditedDays,
          totalRolloverDays,
          totalExpiredDays,
          periodLabel: primaryPeriodLabel,
          details,
        };
      },
      applyLeaveEncashment: async (req) => {
        const state = get();
        const emp = state.employees.find((e) => e.id === req.employeeId);
        if (!emp) throw new Error("Employee not found");

        const availableEL = emp.leaveBalances?.EL ?? 15;
        if (req.requestedDays < 1) throw new Error("Requested encashment days must be at least 1 day");
        if (req.requestedDays > availableEL) {
          throw new Error(`Requested days (${req.requestedDays}) exceeds available EL balance (${availableEL})`);
        }

        const wd = state.company.workingDaysPerMonth || 26;
        const rawGross = emp.fixedSalary ?? emp.basic ?? emp.salary ?? 0;
        const fixedGross = typeof rawGross === "number" && !isNaN(rawGross) ? rawGross : 0;
        const basicPct = state.company.basicPct ?? (state.company.daPct ? (state.company.basicPct ?? 20) + state.company.daPct : 33.33);
        const monthlyBasic = Math.round(fixedGross * (basicPct / 100));

        const baseRate = state.company.elEncashmentCalculationBase === "gross_salary" ? fixedGross : monthlyBasic;
        const dailyRate = wd > 0 ? baseRate / wd : 0;
        const estimatedPayoutAmount = Math.round(dailyRate * req.requestedDays);
        const payrollMonth = req.payrollMonth || new Date().toISOString().slice(0, 7);

        const newReq: Omit<UnifiedRequest, "id" | "createdAt" | "updatedAt"> = {
          employeeId: emp.id,
          employeeName: emp.name,
          empCode: emp.empCode,
          department: emp.department,
          category: "leave_encashment",
          type: "leave_encashment",
          title: `Leave Encashment: ${req.requestedDays} Days (${req.encashmentMode === "full" ? "Full" : "Partial"})`,
          amount: estimatedPayoutAmount,
          amountOrDays: `${req.requestedDays} Days (₹${estimatedPayoutAmount.toLocaleString()})`,
          requestedDays: req.requestedDays,
          encashmentMode: req.encashmentMode || (req.requestedDays >= availableEL ? "full" : "partial"),
          estimatedPayoutAmount,
          payrollMonth,
          reason: req.reason || `Leave encashment application for ${req.requestedDays} days in payroll month ${payrollMonth}`,
          status: "Pending",
          currentLevel: 1,
          totalLevels: 1,
          approvalSteps: [
            {
              id: crypto.randomUUID(),
              level: 1,
              roleName: "HR Administrator",
              status: "Pending",
            },
          ],
        };

        return await state.addRequest(newReq);
      },
      exitDemo: () => set({ currentUser: null, demoMode: false, demoSuper: false }),
    }),
    {
      name: "swift-hrms",
      version: 6,
      storage: {
        getItem: (name) => {
          const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
          const key = tenantId ? `${name}-${tenantId}` : name;
          const str = localStorage.getItem(key);
          return str ? JSON.parse(str) : null;
        },
        setItem: (name, value) => {
          const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
          const key = tenantId ? `${name}-${tenantId}` : name;
          localStorage.setItem(key, JSON.stringify(value));
        },
        removeItem: (name) => {
          const tenantId = typeof window !== "undefined" ? localStorage.getItem("swift-active-tenant") : null;
          const key = tenantId ? `${name}-${tenantId}` : name;
          localStorage.removeItem(key);
        },
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        return {
          ...current,
          ...p,
          company: { ...current.company, ...(p.company ?? {}) },
          docAssets: { ...current.docAssets, ...(p.docAssets ?? {}) },
          docLibrary: p.docLibrary && p.docLibrary.length ? p.docLibrary : current.docLibrary,
          journeys: p.journeys ?? [],
          assetCategories: p.assetCategories && p.assetCategories.length ? p.assetCategories : current.assetCategories,
          assets: p.assets ?? [],
          assetAssignments: p.assetAssignments ?? [],
          auditLog: p.auditLog ?? [],
          registrationDrafts: p.registrationDrafts ?? [],
        } as State;
      },
    }
  )
);

export function getEmployeeBranchIds(emp?: { branchId?: string; branchIds?: string[] } | null): string[] {
  if (!emp) return [];
  if (Array.isArray(emp.branchIds) && emp.branchIds.length > 0) {
    return emp.branchIds;
  }
  if (emp.branchId) {
    return [emp.branchId];
  }
  return [];
}

export function resolveAttendanceProfile(
  emp: Pick<Employee, "branchId" | "department" | "designation"> & { branchIds?: string[] },
  company: Company,
): ResolvedAttendanceProfile {
  const rules = (company.attendanceDefaults ?? []).slice().sort((a, b) => b.priority - a.priority);
  const empBranchIds = getEmployeeBranchIds(emp);
  const matches = (r: AttendanceProfileRule) => {
    const m = r.match || {};
    if (m.branchId && !empBranchIds.includes(m.branchId) && m.branchId !== emp.branchId) return false;
    if (m.department && m.department.toLowerCase() !== (emp.department || "").toLowerCase()) return false;
    if (m.designation && m.designation.toLowerCase() !== (emp.designation || "").toLowerCase()) return false;
    return true;
  };
  const specificity = (r: AttendanceProfileRule) =>
    (r.match?.branchId ? 1 : 0) + (r.match?.department ? 1 : 0) + (r.match?.designation ? 1 : 0);
  const eligible = rules.filter(matches).sort((a, b) => specificity(b) - specificity(a) || b.priority - a.priority);
  const winner = eligible[0];
  if (!winner) return {};
  return {
    ruleId: winner.id,
    ruleName: winner.name,
    shiftId: winner.shiftId,
    weeklyOff: winner.weeklyOff,
    leaveTypeIds: winner.leaveTypeIds,
    geofenceFromBranch: winner.geofenceFromBranch,
    payrollGroup: winner.payrollGroup,
    costCentre: winner.costCentre,
    holidayCalendar: winner.holidayCalendar,
  };
}


