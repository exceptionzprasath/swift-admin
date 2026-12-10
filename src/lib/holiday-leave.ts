import { isShiftWorkingDay, type Company, type Employee, type LeaveRequest } from "./store";

export interface BridgedHolidayLeaveInfo {
  date: string;
  leaveId: string;
  leaveType: string;
  leaveKey: string;
  isLop: boolean;
  sourceLeave: LeaveRequest;
}

export interface BridgedHolidayEvaluationResult {
  /** Map keyed by YYYY-MM-DD of holiday/off dates counted as leave. */
  bridgedDates: Map<string, BridgedHolidayLeaveInfo>;
  /** Total count of extra holiday dates converted into leave days. */
  totalExtraDays: number;
  /** Map keyed by leave request ID -> holiday dates bridged onto that leave. */
  byLeaveId: Map<string, string[]>;
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

export function normalizeLeaveDateISO(input: any, isEnd = false): string | null {
  if (!input) return null;
  if (input instanceof Date) {
    if (isNaN(input.getTime())) return null;
    const y = input.getFullYear();
    const m = String(input.getMonth() + 1).padStart(2, "0");
    const d = String(input.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  let str = String(input).trim();
  if (str.includes("(")) str = str.split("(")[0].trim();
  if (str.includes(" - ")) {
    const parts = str.split(" - ");
    str = isEnd && parts[1] ? parts[1].trim() : parts[0].trim();
  }
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }
  const mdyMatch = str.match(/^([a-zA-Z]+)\s+(\d{1,2}),?\s*(\d{4})/);
  if (mdyMatch) {
    const mNum = MONTH_NAME_MAP[mdyMatch[1].toLowerCase()];
    if (mNum) return `${mdyMatch[3]}-${mNum}-${mdyMatch[2].padStart(2, "0")}`;
  }
  const dmyMatch = str.match(/^(\d{1,2})\s+([a-zA-Z]+),?\s*(\d{4})/);
  if (dmyMatch) {
    const mNum = MONTH_NAME_MAP[dmyMatch[2].toLowerCase()];
    if (mNum) return `${dmyMatch[3]}-${mNum}-${dmyMatch[1].padStart(2, "0")}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return null;
}

export function addDaysISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function expandLeaveDateRange(leave: any): string[] {
  const rawStart = leave?.from || leave?.startDate || leave?.date || "";
  const rawEnd = leave?.to || leave?.endDate || rawStart;
  const sISO = normalizeLeaveDateISO(rawStart, false);
  const eISO = normalizeLeaveDateISO(rawEnd, true) || sISO;
  if (!sISO) return [];
  if (!eISO || eISO < sISO) return [sISO];

  const dates: string[] = [];
  let cur = sISO;
  let guard = 0;
  while (cur <= eISO && guard < 366) {
    dates.push(cur);
    cur = addDaysISO(cur, 1);
    guard++;
  }
  return dates;
}

export function isPermissionLeave(leave: any): boolean {
  if (!leave) return false;
  if (String(leave.requestType || "").toLowerCase() === "permission") return true;
  const t = String(leave.type || leave.leaveCategory || "").toLowerCase();
  return t.includes("permission") || t.includes("short leave") || t.includes("short ");
}

export function isHalfDayLeave(leave: any): boolean {
  if (!leave) return false;
  const dur = String(leave.leaveDurationType || "").toLowerCase();
  if (dur === "half") return true;
  const num = parseFloat(String(leave.days ?? "1").replace(/[^\d.]/g, ""));
  return !isNaN(num) && num > 0 && num < 1;
}

export function isLopLeaveType(typeStr?: string): boolean {
  const t = String(typeStr || "").toLowerCase();
  return t.includes("lop") || t.includes("loss of pay") || t.includes("unpaid") || t === "il";
}

export function resolveEmployeeLeaveKey(typeStr?: string): string {
  const up = String(typeStr || "").toUpperCase();
  if (up.includes("LOP") || up.includes("LOSS") || up.includes("UNPAID")) return "LOP";
  if (up.includes("SICK") || up.includes("SL")) return "SL";
  if (up.includes("EARNED") || up.includes("EL")) return "EL";
  if (up.includes("CASUAL") || up.includes("CL")) return "CL";
  const match = up.match(/\(([^)]+)\)/);
  if (match) return match[1].trim();
  return "CL";
}

export function matchesEmployeeRecord(
  emp: { id: string; empCode?: string; name?: string } | undefined,
  rec: any
): boolean {
  if (!emp || !rec) return false;
  if (rec.employeeId && emp.id && rec.employeeId === emp.id) return true;
  if (emp.empCode && (rec.empCode === emp.empCode || rec.employeeId === emp.empCode)) return true;
  if (rec.employeeDbId && emp.id && rec.employeeDbId === emp.id) return true;
  if (emp.name && rec.employeeName && emp.name.trim().toLowerCase() === rec.employeeName.trim().toLowerCase()) {
    return true;
  }
  return false;
}

/**
 * Checks whether a given YYYY-MM-DD is an active holiday (or weekly off when `includeWeekOffs` is true)
 * for the target employee.
 */
export function isEmployeeHolidayOrOffDate(opts: {
  dateStr: string;
  emp?: Pick<Employee, "id" | "empCode" | "name" | "branchId" | "branchIds" | "shiftId">;
  holidays?: any[];
  company?: Partial<Company>;
  roster?: any[];
  includeWeekOffs?: boolean;
}): boolean {
  const { dateStr, emp, holidays, company, roster, includeWeekOffs } = opts;
  if (!dateStr) return false;

  const empBranches = new Set<string>();
  if (emp?.branchId) empBranches.add(emp.branchId);
  if (Array.isArray(emp?.branchIds)) {
    emp.branchIds.forEach((b) => b && empBranches.add(b));
  }

  const hasHoliday = (holidays || []).some((h: any) => {
    if (!h?.date || h.date !== dateStr) return false;
    if (h.status === "inactive") return false;
    const hBranches: string[] = Array.isArray(h.branchIds) ? h.branchIds : [];
    return (
      hBranches.length === 0 ||
      hBranches.includes("all") ||
      (empBranches.size > 0 && hBranches.some((b) => empBranches.has(b)))
    );
  });
  if (hasHoliday) return true;

  if (!includeWeekOffs) return false;

  const empShift = (company?.shifts || []).find((s) => s.id === emp?.shiftId) || company?.shifts?.[0];
  const matchedRoster = (roster || []).find(
    (r: any) => matchesEmployeeRecord(emp as any, r) && r.date === dateStr
  );
  const dow = new Date(dateStr + "T12:00:00Z").getUTCDay();
  if (matchedRoster) {
    const isOff =
      matchedRoster.shiftId === "off" ||
      String(matchedRoster.shiftName || "").toLowerCase().includes("off");
    if (
      isOff &&
      dow === 6 &&
      isShiftWorkingDay(empShift, 6) &&
      (!matchedRoster.shiftName || matchedRoster.shiftName === "Weekly Off")
    ) {
      return false;
    }
    return isOff;
  }

  return !isShiftWorkingDay(empShift, dow);
}

/**
 * Evaluates all holiday dates that should be counted as leave under the
 * "Leave Between Two Consecutive Holidays" (Sandwich / Holiday-Bridging) policy:
 *
 * When `company.sandwichHolidayLeaveEnabled` is true:
 * - For any contiguous leave block on working days [D_start..D_end], if there is at least one
 *   adjacent holiday block immediately preceding `D_start` AND at least one adjacent holiday block
 *   immediately following `D_end` (`Holiday -> Leave -> Holiday`), BOTH flanking holiday blocks
 *   count as leave.
 * - Additionally, if a holiday block [H_start..H_end] lies directly between two leaves
 *   (`Leave -> Holiday -> Leave`), that holiday block also counts as leave, and any holiday inside
 *   a multi-day leave span is counted as leave.
 */
export function evaluateBridgedHolidayLeaves(opts: {
  company?: Partial<Company>;
  emp?: Pick<Employee, "id" | "empCode" | "name" | "branchId" | "branchIds" | "shiftId">;
  leaves?: any[];
  holidays?: any[];
  roster?: any[];
  includePending?: boolean;
}): BridgedHolidayEvaluationResult {
  const bridgedDates = new Map<string, BridgedHolidayLeaveInfo>();
  const byLeaveId = new Map<string, string[]>();

  const { company, emp, leaves = [], holidays = [], roster = [], includePending = false } = opts;
  if (!company?.sandwichHolidayLeaveEnabled || !emp) {
    return { bridgedDates, totalExtraDays: 0, byLeaveId };
  }

  const includeWeekOffs = Boolean(company.sandwichIncludeWeekOffs);
  const isHol = (d: string) =>
    isEmployeeHolidayOrOffDate({ dateStr: d, emp, holidays, company, roster, includeWeekOffs });

  // Collect all active full-day leave dates for the employee
  const empLeaves = (leaves || []).filter((l) => {
    if (!matchesEmployeeRecord(emp, l)) return false;
    if (isPermissionLeave(l) || isHalfDayLeave(l)) return false;
    const st = String(l.status || "").trim().toLowerCase();
    if (st === "approved") return true;
    return includePending && st === "pending";
  });

  if (empLeaves.length === 0) {
    return { bridgedDates, totalExtraDays: 0, byLeaveId };
  }

  const leaveByDate = new Map<string, any>();
  for (const l of empLeaves) {
    for (const d of expandLeaveDateRange(l)) {
      // Approved takes precedence over pending if somehow overlapping
      const existing = leaveByDate.get(d);
      if (!existing || String(l.status || "").toLowerCase() === "approved") {
        leaveByDate.set(d, l);
      }
    }
  }

  const assignHolidayToLeave = (holidayDate: string, sourceLeave: any) => {
    if (bridgedDates.has(holidayDate)) return;
    const leaveType = String(sourceLeave.type || sourceLeave.leaveCategory || "Casual Leave");
    const info: BridgedHolidayLeaveInfo = {
      date: holidayDate,
      leaveId: sourceLeave.id,
      leaveType,
      leaveKey: resolveEmployeeLeaveKey(leaveType),
      isLop: isLopLeaveType(leaveType),
      sourceLeave,
    };
    bridgedDates.set(holidayDate, info);
    if (sourceLeave.id) {
      const list = byLeaveId.get(sourceLeave.id) || [];
      if (!list.includes(holidayDate)) list.push(holidayDate);
      byLeaveId.set(sourceLeave.id, list);
    }
  };

  // Separate explicit leave dates on working days vs holidays already inside an explicit leave span
  const sortedLeaveDates = Array.from(leaveByDate.keys()).sort();
  for (const d of sortedLeaveDates) {
    if (isHol(d)) {
      assignHolidayToLeave(d, leaveByDate.get(d));
    }
  }

  // Build maximal contiguous runs of leave dates (so multi-day leave Mon-Tue between Sun & Wed holidays is one run)
  const runs: string[][] = [];
  for (const d of sortedLeaveDates) {
    if (runs.length === 0) {
      runs.push([d]);
    } else {
      const lastRun = runs[runs.length - 1];
      const prevDate = lastRun[lastRun.length - 1];
      if (addDaysISO(prevDate, 1) === d) {
        lastRun.push(d);
      } else {
        runs.push([d]);
      }
    }
  }

  // Case 1: Leave run [D_start..D_end] flanked on BOTH sides by holidays (Holiday -> Leave -> Holiday)
  for (const run of runs) {
    const startDate = run[0];
    const endDate = run[run.length - 1];

    const leftHolidays: string[] = [];
    let cursor = addDaysISO(startDate, -1);
    let guard = 0;
    while (guard < 15 && isHol(cursor) && !leaveByDate.has(cursor)) {
      leftHolidays.push(cursor);
      cursor = addDaysISO(cursor, -1);
      guard++;
    }

    const rightHolidays: string[] = [];
    cursor = addDaysISO(endDate, 1);
    guard = 0;
    while (guard < 15 && isHol(cursor) && !leaveByDate.has(cursor)) {
      rightHolidays.push(cursor);
      cursor = addDaysISO(cursor, 1);
      guard++;
    }

    if (leftHolidays.length > 0 && rightHolidays.length > 0) {
      const firstLeave = leaveByDate.get(startDate);
      const lastLeave = leaveByDate.get(endDate);
      for (const hDate of leftHolidays) assignHolidayToLeave(hDate, firstLeave);
      for (const hDate of rightHolidays) assignHolidayToLeave(hDate, lastLeave);
    }
  }

  // Case 2: Classic sandwich (Leave -> Holiday(s) -> Leave) where another leave run resumes immediately after holidays
  for (const run of runs) {
    const endDate = run[run.length - 1];
    const middleHolidays: string[] = [];
    let cursor = addDaysISO(endDate, 1);
    let guard = 0;
    while (guard < 15 && isHol(cursor) && !leaveByDate.has(cursor)) {
      middleHolidays.push(cursor);
      cursor = addDaysISO(cursor, 1);
      guard++;
    }
    if (middleHolidays.length > 0 && leaveByDate.has(cursor)) {
      const sourceLeave = leaveByDate.get(endDate);
      for (const hDate of middleHolidays) assignHolidayToLeave(hDate, sourceLeave);
    }
  }

  return {
    bridgedDates,
    totalExtraDays: bridgedDates.size,
    byLeaveId,
  };
}

/**
 * Computes base days + any bridged holiday days for a single LeaveRequest (used on submit, approval, and UI display).
 */
export function getEffectiveLeaveDaysForRequest(
  leave: LeaveRequest,
  opts: {
    company?: Partial<Company>;
    emp?: Pick<Employee, "id" | "empCode" | "name" | "branchId" | "branchIds" | "shiftId">;
    leaves?: any[];
    holidays?: any[];
    roster?: any[];
    includePending?: boolean;
  }
): {
  baseDays: number;
  bridgedHolidayDates: string[];
  bridgedCount: number;
  effectiveDays: number;
} {
  const parsedRaw = parseFloat(String((leave as any).baseDays ?? leave.days ?? "1").replace(/[^\d.]/g, ""));
  const rangeDates = expandLeaveDateRange(leave);
  const baseDays = !isNaN(parsedRaw) && parsedRaw > 0 ? parsedRaw : Math.max(1, rangeDates.length || 1);

  if (!opts.company?.sandwichHolidayLeaveEnabled || !opts.emp || isPermissionLeave(leave) || isHalfDayLeave(leave)) {
    return { baseDays, bridgedHolidayDates: [], bridgedCount: 0, effectiveDays: baseDays };
  }

  const combinedLeaves = (opts.leaves || []).some((l) => l.id === leave.id)
    ? opts.leaves || []
    : [...(opts.leaves || []), leave];

  const evalRes = evaluateBridgedHolidayLeaves({
    company: opts.company,
    emp: opts.emp,
    leaves: combinedLeaves,
    holidays: opts.holidays,
    roster: opts.roster,
    includePending: opts.includePending ?? true,
  });

  const bridgedForThisLeave = (evalRes.byLeaveId.get(leave.id) || []).filter((d) => {
    // Only count holidays outside already counted explicit baseDays if baseDays didn't already span them
    return !rangeDates.includes(d);
  });

  return {
    baseDays,
    bridgedHolidayDates: bridgedForThisLeave,
    bridgedCount: bridgedForThisLeave.length,
    effectiveDays: baseDays + bridgedForThisLeave.length,
  };
}
