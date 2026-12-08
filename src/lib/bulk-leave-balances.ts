import { isLeavePolicyEnabled, type Company, type Employee, type PeriodicLeavePolicy } from "./store";

export interface LeaveKeyMeta {
  code: string;
  label: string;
  isCustom?: boolean;
}

export interface ParsedLeaveBalanceRow {
  rowNumber: number;
  raw: Record<string, string>;
  empCode: string;
  empName: string;
  matchedEmployeeId?: string;
  matchedEmployee?: Employee;
  department?: string;
  currentBalances: Record<string, number>;
  newBalances: Record<string, number>;
  currentWorkingDays: number;
  newWorkingDays: number;
  hasChanges: boolean;
  isValid: boolean;
  errors: string[];
}

export interface ParseBulkLeaveBalancesResult {
  parsedRows: ParsedLeaveBalanceRow[];
  totalCount: number;
  validCount: number;
  errorCount: number;
  changedCount: number;
  leaveKeys: LeaveKeyMeta[];
}

/**
 * Extract active leave types from company policies:
 * Base: EL, CL, SL
 * Plus any custom leaves registered under company.leavePolicies
 */
export function getAvailableLeaveKeys(company?: Company): LeaveKeyMeta[] {
  const keys: LeaveKeyMeta[] = [];

  if (isLeavePolicyEnabled(company, "EL")) {
    keys.push({ code: "EL", label: "Earned Leave (EL)" });
  }
  if (isLeavePolicyEnabled(company, "CL")) {
    keys.push({ code: "CL", label: "Casual Leave (CL)" });
  }
  if (isLeavePolicyEnabled(company, "SL")) {
    keys.push({ code: "SL", label: "Sick Leave (SL)" });
  }

  if (company?.leaveTypes) {
    company.leaveTypes.forEach((lt) => {
      const code = (lt.code || lt.id).toUpperCase();
      if (code !== "CL" && code !== "SL" && code !== "EL") {
        if (!keys.some((k) => k.code === code)) {
          keys.push({
            code,
            label: `${lt.name || code} (${code})`,
            isCustom: true,
          });
        }
      }
    });
  }

  if (company?.leavePolicies) {
    Object.keys(company.leavePolicies).forEach((code) => {
      const upper = code.toUpperCase();
      if (upper !== "CL" && upper !== "SL" && upper !== "EL") {
        if (!keys.some((k) => k.code === upper)) {
          keys.push({
            code: upper,
            label: `${upper} (${upper})`,
            isCustom: true,
          });
        }
      }
    });
  }

  return keys;
}

/**
 * Generates CSV template content pre-populated with active company employees
 * and their current leave balances and working days counter.
 */
export function generateBulkLeaveBalancesTemplateCSV(
  employees: Employee[] = [],
  company?: Company
): string {
  const escapeCell = (val: string | number | undefined | null) => {
    const s = String(val ?? "").trim();
    if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const leaveKeys = getAvailableLeaveKeys(company);
  const elEnabled = isLeavePolicyEnabled(company, "EL");

  const headers = [
    "Employee Code",
    "Employee Name",
    "Department",
    ...(elEnabled ? ["Qualifying Working Days Counter"] : []),
    ...leaveKeys.map((k) => k.label),
  ];

  const headerLine = headers.map(escapeCell).join(",");

  const rows = (employees.length > 0 ? employees : getSampleEmployees()).map((emp) => {
    const empCode = emp.empCode || "";
    const empName = emp.name || "";
    const dept = emp.department || "";
    const workingDays = emp.qualifyingWorkingDaysCounter ?? 0;

    const leaveVals = leaveKeys.map((k) => {
      if (k.code === "EL") return emp.leaveBalances?.EL ?? 15;
      if (k.code === "CL") return emp.leaveBalances?.CL ?? 10;
      if (k.code === "SL") return emp.leaveBalances?.SL ?? 8;
      const customDefault =
        company?.leavePolicies?.[k.code]?.cycleQuota ??
        company?.leaveTypes?.find((lt) => (lt.code || lt.id).toUpperCase() === k.code)?.days ??
        0;
      return emp.leaveBalances?.[k.code] ?? customDefault;
    });

    return [empCode, empName, dept, ...(elEnabled ? [workingDays] : []), ...leaveVals].map(escapeCell).join(",");
  });

  return "\uFEFF" + [headerLine, ...rows].join("\r\n");
}

function getSampleEmployees(): Partial<Employee>[] {
  return [
    {
      empCode: "SW001",
      name: "Aarav Patel",
      department: "Engineering",
      qualifyingWorkingDaysCounter: 12,
      leaveBalances: { EL: 15, CL: 10, SL: 8 },
    },
    {
      empCode: "SW002",
      name: "Pooja Sundaram",
      department: "Operations",
      qualifyingWorkingDaysCounter: 19,
      leaveBalances: { EL: 14, CL: 8, SL: 7 },
    },
    {
      empCode: "SW003",
      name: "Karthik Raja",
      department: "Sales",
      qualifyingWorkingDaysCounter: 5,
      leaveBalances: { EL: 18, CL: 12, SL: 10 },
    },
  ];
}

/**
 * Downloads the CSV template for bulk leave balances directly to the user's browser.
 */
export function downloadLeaveBalancesCSVTemplate(
  employees: Employee[] = [],
  company?: Company,
  filename = "swift_hrms_employee_leave_balances_template.csv"
): void {
  const csvContent = generateBulkLeaveBalancesTemplateCSV(employees, company);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function parseCSVLine(line: string, delimiter = ","): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += char;
    }
  }
  result.push(cur.trim());
  return result;
}

/**
 * Parses a bulk leave balance CSV file, validates employee identity & balance numbers,
 * and produces detailed diffs between current balances and uploaded balances.
 */
export function parseBulkLeaveBalancesCSV(
  fileContent: string,
  employees: Employee[] = [],
  company?: Company
): ParseBulkLeaveBalancesResult {
  const clean = fileContent.replace(/^\uFEFF/, "").trim();
  if (!clean) {
    return {
      parsedRows: [],
      totalCount: 0,
      validCount: 0,
      errorCount: 0,
      changedCount: 0,
      leaveKeys: getAvailableLeaveKeys(company),
    };
  }

  const rawLines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length < 2) {
    return {
      parsedRows: [],
      totalCount: 0,
      validCount: 0,
      errorCount: 0,
      changedCount: 0,
      leaveKeys: getAvailableLeaveKeys(company),
    };
  }

  const firstLine = rawLines[0];
  let delimiter = ",";
  if (firstLine.includes("\t")) delimiter = "\t";
  else if (firstLine.includes(";")) delimiter = ";";

  const rawHeaders = parseCSVLine(firstLine, delimiter);
  const normalizedHeaders = rawHeaders.map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, "")
  );

  const getColIdx = (aliases: string[]): number => {
    for (const alias of aliases) {
      const cleanAlias = alias.replace(/[^a-z0-9]/g, "");
      const idx = normalizedHeaders.findIndex((h) => h.includes(cleanAlias));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const empCodeIdx = getColIdx(["employeecode", "empcode", "staffid", "employeeid", "empid", "code"]);
  const empNameIdx = getColIdx(["employeename", "empname", "staffname", "name"]);
  const deptIdx = getColIdx(["department", "dept"]);
  const workingDaysIdx = getColIdx([
    "qualifyingworkingdayscounter",
    "qualifyingworkingdays",
    "workingdayscounter",
    "workingdays",
    "accrualcounter",
  ]);

  const leaveKeys = getAvailableLeaveKeys(company);

  // Map each leave key to its corresponding column index in the CSV
  const leaveColMap: Record<string, number> = {};
  leaveKeys.forEach((k) => {
    const codeClean = k.code.toLowerCase();
    let idx = -1;

    // Check specific aliases
    if (k.code === "EL") {
      idx = getColIdx(["earnedleaveel", "earnedleave", "el", "annualleave", "privilegeleave"]);
    } else if (k.code === "CL") {
      idx = getColIdx(["casualleavecl", "casualleave", "cl"]);
    } else if (k.code === "SL") {
      idx = getColIdx(["sickleavesl", "sickleave", "sl", "medicalleave"]);
    } else {
      const labelClean = k.label.toLowerCase().replace(/[^a-z0-9]/g, "");
      const nameOnly = k.label.replace(/\s*\([^)]*\)/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
      idx = getColIdx([labelClean, nameOnly, codeClean]);
    }

    if (idx !== -1) {
      leaveColMap[k.code] = idx;
    }
  });

  const parsedRows: ParsedLeaveBalanceRow[] = [];

  for (let rowIdx = 1; rowIdx < rawLines.length; rowIdx++) {
    const line = rawLines[rowIdx];
    const tokens = parseCSVLine(line, delimiter);

    // Skip empty lines
    if (tokens.every((t) => !t.trim())) continue;

    const rowNumber = rowIdx + 1;
    const raw: Record<string, string> = {};
    rawHeaders.forEach((h, i) => {
      raw[h] = tokens[i] ?? "";
    });

    const rawEmpCode = empCodeIdx !== -1 ? (tokens[empCodeIdx] || "").trim() : "";
    const rawEmpName = empNameIdx !== -1 ? (tokens[empNameIdx] || "").trim() : "";
    const rawDept = deptIdx !== -1 ? (tokens[deptIdx] || "").trim() : "";

    const errors: string[] = [];

    // Find employee by code first, then by name
    let matchedEmp: Employee | undefined;
    if (rawEmpCode) {
      matchedEmp = employees.find(
        (e) => (e.empCode || "").trim().toLowerCase() === rawEmpCode.toLowerCase()
      );
    }
    if (!matchedEmp && rawEmpName) {
      matchedEmp = employees.find(
        (e) => (e.name || "").trim().toLowerCase() === rawEmpName.toLowerCase()
      );
    }

    if (!matchedEmp) {
      if (!rawEmpCode && !rawEmpName) {
        errors.push("Missing both Employee Code and Employee Name.");
      } else {
        errors.push(`Employee not found in organization (Code: "${rawEmpCode || "N/A"}", Name: "${rawEmpName || "N/A"}").`);
      }
    }

    const currentBalances: Record<string, number> = {};
    const newBalances: Record<string, number> = {};

    let hasBalanceChange = false;

    // Resolve balances for each leave key
    leaveKeys.forEach((k) => {
      const customDefault =
        company?.leavePolicies?.[k.code]?.cycleQuota ??
        company?.leaveTypes?.find((lt) => (lt.code || lt.id).toUpperCase() === k.code)?.days ??
        0;

      const curVal = matchedEmp
        ? (k.code === "EL"
            ? (matchedEmp.leaveBalances?.EL ?? 15)
            : k.code === "CL"
            ? (matchedEmp.leaveBalances?.CL ?? 10)
            : k.code === "SL"
            ? (matchedEmp.leaveBalances?.SL ?? 8)
            : (matchedEmp.leaveBalances?.[k.code] ?? customDefault))
        : 0;

      currentBalances[k.code] = curVal;

      const colIdx = leaveColMap[k.code];
      if (colIdx !== undefined && colIdx !== -1 && tokens[colIdx] !== undefined) {
        const valStr = tokens[colIdx].trim();
        if (valStr === "") {
          // Empty cell: keep current balance
          newBalances[k.code] = curVal;
        } else {
          const num = Number(valStr);
          if (isNaN(num)) {
            errors.push(`Invalid ${k.label}: "${valStr}" is not a valid number.`);
            newBalances[k.code] = curVal;
          } else if (num < 0) {
            errors.push(`${k.label} cannot be negative: ${num}.`);
            newBalances[k.code] = curVal;
          } else {
            // Valid number (allows half days like 0.5, 1.5, etc.)
            const rounded = Math.round(num * 100) / 100;
            newBalances[k.code] = rounded;
            if (rounded !== curVal) {
              hasBalanceChange = true;
            }
          }
        }
      } else {
        newBalances[k.code] = curVal;
      }
    });

    // Resolve working days counter
    const currentWorkingDays = matchedEmp?.qualifyingWorkingDaysCounter ?? 0;
    let newWorkingDays = currentWorkingDays;

    if (workingDaysIdx !== -1 && tokens[workingDaysIdx] !== undefined) {
      const valStr = tokens[workingDaysIdx].trim();
      if (valStr !== "") {
        const num = Number(valStr);
        if (isNaN(num)) {
          errors.push(`Invalid Qualifying Working Days: "${valStr}" is not a valid number.`);
        } else if (num < 0) {
          errors.push(`Qualifying Working Days cannot be negative: ${num}.`);
        } else {
          newWorkingDays = Math.round(num);
          if (newWorkingDays !== currentWorkingDays) {
            hasBalanceChange = true;
          }
        }
      }
    }

    const isValid = errors.length === 0 && Boolean(matchedEmp);

    parsedRows.push({
      rowNumber,
      raw,
      empCode: rawEmpCode || matchedEmp?.empCode || "",
      empName: rawEmpName || matchedEmp?.name || "Unknown Staff",
      matchedEmployeeId: matchedEmp?.id,
      matchedEmployee: matchedEmp,
      department: rawDept || matchedEmp?.department || "",
      currentBalances,
      newBalances,
      currentWorkingDays,
      newWorkingDays,
      hasChanges: hasBalanceChange,
      isValid,
      errors,
    });
  }

  const validCount = parsedRows.filter((r) => r.isValid).length;
  const errorCount = parsedRows.filter((r) => !r.isValid).length;
  const changedCount = parsedRows.filter((r) => r.isValid && r.hasChanges).length;

  return {
    parsedRows,
    totalCount: parsedRows.length,
    validCount,
    errorCount,
    changedCount,
    leaveKeys,
  };
}
