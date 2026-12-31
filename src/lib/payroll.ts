import { isShiftWorkingDay, type Company, type Employee, type EarningComponent, type DeductionComponent, type SalaryStructure } from "./store";
import { evaluateMonthlyLatePunches } from "./late-punch";
import { resolveEffectiveRecordPunches, computeSafePunchDurationAndOt, parsePunchTimeMinutes } from "./punch-utils";
import {
  evaluateBridgedHolidayLeaves,
  expandLeaveDateRange,
  isHalfDayLeave,
  isLopLeaveType,
  isPermissionLeave,
  matchesEmployeeRecord,
} from "./holiday-leave";

export type DeductionCalculationMode = "flat" | "pctOfGross" | "pctOfBasic";

export type DeductionInput =
  | number
  | {
      enabled?: boolean;
      mode?: DeductionCalculationMode;
      value?: number;
      amount?: number;
    };

export type PayrollInputs = {
  daysWorked: number;
  otHours: number;
  incentive: number;
  shiftDays: number;
  loan: number;
  advance: number;
  bonus: number;
  arrears?: number;
  reimbursement?: number;
  nightHours?: number;
  variablePay?: number;
  otherEarnings?: number;
  leaveEncashmentPay?: number;
  leaveEncashmentDays?: number;
  otherDeductions?: DeductionInput;
  tds?: DeductionInput;
  fineAndDamages?: DeductionInput;
  lwf?: DeductionInput;
  unexcusedAbsentDays?: number;
};

export function evaluateDeductionValue(
  input: DeductionInput | undefined,
  gross: number,
  earnedBasic: number,
  defaultEnabled = true,
  defaultMode: DeductionCalculationMode = "flat",
  defaultValue = 0
): number {
  if (input === undefined || input === null) {
    if (!defaultEnabled) return 0;
    if (defaultMode === "pctOfGross") return Math.max(0, Math.round(gross * (defaultValue / 100)));
    if (defaultMode === "pctOfBasic") return Math.max(0, Math.round(earnedBasic * (defaultValue / 100)));
    return Math.max(0, Math.round(defaultValue));
  }

  if (typeof input === "number") {
    return Math.max(0, Math.round(input));
  }

  if (input.enabled === false) return 0;

  const mode = input.mode || defaultMode;
  const val = input.value !== undefined ? input.value : (input.amount !== undefined ? input.amount : defaultValue);

  if (mode === "pctOfGross") {
    return Math.max(0, Math.round(gross * (val / 100)));
  }
  if (mode === "pctOfBasic") {
    return Math.max(0, Math.round(earnedBasic * (val / 100)));
  }
  return Math.max(0, Math.round(val));
}

export type PayrollComputation = ReturnType<typeof computePayroll>;

const asNum = (v: unknown) => (typeof v === "number" && !isNaN(v) ? v : 0);

/** Resolve the best matching salary structure for an employee (highest priority match wins). */
export function resolveSalaryStructure(company: Company, employee: Employee): SalaryStructure | undefined {
  const list = company.salaryStructures || [];
  if (list.length === 0) return undefined;
  const branchId = employee.branchId;
  const matches = list.filter((s) => {
    const m = s.match || {};
    if (m.branchId && m.branchId !== branchId) return false;
    if (m.department && m.department !== employee.department) return false;
    if (m.designation && m.designation !== employee.designation) return false;
    if (m.category && m.category !== employee.category) return false;
    return true;
  });
  matches.sort((a, b) => (b.priority || 0) - (a.priority || 0));
  return matches[0];
}

function evalEarning(
  c: EarningComponent,
  ctx: {
    company: Company;
    employee: Employee;
    proratedBasic: number;
    inputs: PayrollInputs;
    hourly: number;
  }
): number {
  const { company, employee, proratedBasic, inputs, hourly } = ctx;
  const prorateFactor = c.prorate ? (inputs.daysWorked / company.workingDaysPerMonth) : 1;
  switch (c.formula) {
    case "pctOfBasic":
      return proratedBasic * (c.value / 100);
    case "flatMonthly":
      return c.value * prorateFactor;
    case "perDay":
      return c.value * inputs.daysWorked;
    case "perShiftDay":
      return c.value * inputs.shiftDays;
    case "perOtHour":
      return employee.otEnabled !== false ? hourly * inputs.otHours * (c.value || company.otMultiplier) : 0;
    case "perNightHour":
      return hourly * (inputs.nightHours || 0) * (c.value || 1.15);
    case "input": {
      const map: Record<string, number> = {
        incentive: inputs.incentive,
        bonus: inputs.bonus,
        arrears: inputs.arrears || 0,
        reimbursement: inputs.reimbursement || 0,
        variablePay: inputs.variablePay || 0,
        otherEarnings: inputs.otherEarnings || 0,
      };
      return asNum(map[c.inputKey || c.id]);
    }
    case "pctOfCtc": {
      const ctcMonthly = (employee.fixedSalary ?? employee.basic ?? employee.salary ?? 0) * (c.value / 100);
      return ctcMonthly * prorateFactor;
    }
    default:
      return 0;
  }
}

function evalDeduction(
  d: DeductionComponent,
  ctx: { gross: number; basic: number; inputs: PayrollInputs; pfBase: number; net: number }
): number {
  const { gross, basic, inputs, pfBase } = ctx;
  switch (d.formula) {
    case "flat":
      return d.value;
    case "pctOfGross":
      return gross * (d.value / 100);
    case "pctOfBasic":
      return basic * (d.value / 100);
    case "pctOfPfBase":
      return pfBase * (d.value / 100);
    case "input": {
      const map: Record<string, number> = {
        loan: inputs.loan,
        advance: inputs.advance,
        otherDeductions: typeof inputs.otherDeductions === "number" ? inputs.otherDeductions : (inputs.otherDeductions?.amount ?? inputs.otherDeductions?.value ?? 0),
      };
      return asNum(map[d.inputKey || d.id]);
    }
    default:
      return 0;
  }
}

function ptFromSlabs(gross: number, slabs: Company["ptSlabs"]): number {
  if (!slabs || slabs.length === 0) return 0;
  const sorted = [...slabs].sort((a, b) => a.upTo - b.upTo);
  for (const s of sorted) if (gross <= s.upTo) return s.amount;
  return sorted[sorted.length - 1].amount;
}

function tdsFromSlabs(annualTaxable: number, slabs: Company["tdsSlabs"]): number {
  if (!slabs || slabs.length === 0) return 0;
  const sorted = [...slabs].sort((a, b) => a.upTo - b.upTo);
  let tax = 0;
  let prev = 0;
  for (const s of sorted) {
    if (annualTaxable > s.upTo) {
      tax += (s.upTo - prev) * (s.pct / 100);
      prev = s.upTo;
    } else {
      tax += (annualTaxable - prev) * (s.pct / 100);
      return Math.max(0, tax);
    }
  }
  tax += (annualTaxable - prev) * (sorted[sorted.length - 1].pct / 100);
  return Math.max(0, tax);
}

/** State-wise LWF resolver — branch state wins, falls back to company lwfRules. */
function resolveLwf(company: Company, employee: Employee) {
  const branch = (company.branches || []).find((b) => b.id === employee.branchId);
  const state = branch?.state;
  if (state && company.lwfByState) {
    const hit = company.lwfByState.find((r) => r.state.toLowerCase() === state.toLowerCase());
    if (hit) return { enabled: true, employee: hit.employeeAmount, employer: hit.employerAmount, source: `LWF (${state})` };
  }
  if (company.lwfRules?.enabled) {
    return { enabled: true, employee: company.lwfRules.employeeAmount, employer: company.lwfRules.employerAmount, source: "LWF (default)" };
  }
  return { enabled: false, employee: 0, employer: 0, source: "LWF" };
}

export function computePayroll(opts: {
  company: Company;
  employee: Employee;
} & PayrollInputs) {
  const { company: c, employee: e, ...inputs } = opts;
  const empShift = c.shifts?.find((s) => s.id === e.shiftId);
  const wd = empShift?.workingDaysPerMonth ?? c.workingDaysPerMonth ?? 26;
  const stdHours = empShift?.workingHours ?? c.workingHoursPerDay ?? 8;
  const paidDays = Math.max(0, inputs.daysWorked !== undefined ? inputs.daysWorked : wd);
  const prorateFactor = wd > 0 ? paidDays / wd : 1;

  // The employee's monthly fixed gross salary (e.g. ₹25,000 or ₹30,000)
  const rawGross = e.fixedSalary ?? e.basic ?? e.salary ?? 0;
  const fixedGross = typeof rawGross === "number" && !isNaN(rawGross) ? rawGross : 0;
  const hourly = wd > 0 && stdHours > 0 && fixedGross > 0 ? fixedGross / (wd * stdHours) : 0;

  // 1. Resolve Salary Structure Components according to Company Master & Toggles
  // Merged Basic + DA (Core Mandatory Wage Head)
  const basicPct = c.basicPct ?? (c.daPct ? (c.basicPct ?? 20) + c.daPct : 33.33);
  const monthlyBasic = Math.round(fixedGross * (basicPct / 100));
  const earnedBasic = Math.round(monthlyBasic * prorateFactor);

  const earningsList: { id: string; name: string; amount: number; c: EarningComponent }[] = [];

  // 1. Basic + DA (Always active core wage)
  earningsList.push({
    id: "basic",
    name: "Basic + DA",
    amount: earnedBasic,
    c: { id: "basic", name: "Basic + DA", formula: "pctOfBasic", value: 100, prorate: true, taxable: true, includeInPf: true, includeInEsi: true, includeInGratuity: true },
  });

  // 3. HRA (House Rent Allowance - if enabled)
  let earnedHRA = 0;
  if (c.hraEnabled !== false) {
    const hraPct = c.hraPct ?? 16.67;
    const monthlyHRA = Math.round(fixedGross * (hraPct / 100));
    earnedHRA = Math.round(monthlyHRA * prorateFactor);
    earningsList.push({
      id: "hra",
      name: "House Rent Allowance (HRA)",
      amount: earnedHRA,
      c: { id: "hra", name: "House Rent Allowance (HRA)", formula: "pctOfBasic", value: hraPct, prorate: true, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 4. OA (Other Allowance - if enabled)
  let earnedOA = 0;
  if (c.oaEnabled !== false) {
    const oaPct = c.oaPct ?? 16.67;
    const monthlyOA = Math.round(fixedGross * (oaPct / 100));
    earnedOA = Math.round(monthlyOA * prorateFactor);
    earningsList.push({
      id: "oa",
      name: "Other Allowance (OA)",
      amount: earnedOA,
      c: { id: "oa", name: "Other Allowance (OA)", formula: "pctOfBasic", value: oaPct, prorate: true, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 5. CA (Conveyance Allowance - if enabled)
  let earnedCA = 0;
  if (c.caEnabled !== false) {
    const caPct = c.caPct ?? 16.67;
    const monthlyCA = Math.round(fixedGross * (caPct / 100));
    earnedCA = Math.round(monthlyCA * prorateFactor);
    earningsList.push({
      id: "ca",
      name: "Conveyance Allowance (CA)",
      amount: earnedCA,
      c: { id: "ca", name: "Conveyance Allowance (CA)", formula: "pctOfBasic", value: caPct, prorate: true, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 6. LTA (Leave Travel Allowance - if enabled)
  let earnedLTA = 0;
  if (c.ltaEnabled !== false) {
    const ltaPct = c.ltaPct ?? 16.67;
    const monthlyLTA = Math.round(fixedGross * (ltaPct / 100));
    earnedLTA = Math.round(monthlyLTA * prorateFactor);
    earningsList.push({
      id: "lta",
      name: "Leave Travel Allowance (LTA)",
      amount: earnedLTA,
      c: { id: "lta", name: "Leave Travel Allowance (LTA)", formula: "pctOfBasic", value: ltaPct, prorate: true, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 7. Custom Configurable Allowances
  const customEarnings = (c.earnings || []).filter(
    (item) => !["basic", "da", "hra", "oa", "ca", "lta", "ot", "shift", "incentive", "bonus", "arrears"].includes(item.id)
  );

  for (const comp of customEarnings) {
    if ((comp as any).enabled === false) continue;
    let monthlyVal = 0;
    if (comp.formula === "pctOfBasic") {
      monthlyVal = Math.round(monthlyBasic * (comp.value / 100));
    } else if ((comp as any).formula === "pctOfGross") {
      monthlyVal = Math.round(fixedGross * (comp.value / 100));
    } else {
      monthlyVal = comp.value || 0;
    }
    const earnedVal = comp.prorate !== false ? Math.round(monthlyVal * prorateFactor) : monthlyVal;
    if (earnedVal > 0) {
      earningsList.push({
        id: comp.id,
        name: comp.name,
        amount: earnedVal,
        c: comp,
      });
    }
  }

  // 8. Overtime Pay
  const isOtAllowed = e.otEnabled !== false;
  const otHours = isOtAllowed ? (inputs.otHours || 0) : 0;
  const otMultiplier = c.otMultiplier || 2;
  const otPay = isOtAllowed && otHours > 0 ? Math.round(hourly * otHours * otMultiplier) : 0;
  if (otPay > 0) {
    earningsList.push({
      id: "overtime",
      name: "Overtime Pay (OT)",
      amount: otPay,
      c: { id: "overtime", name: "Overtime Pay (OT)", formula: "perOtHour", value: otMultiplier, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 9. Shift / Night Allowance
  if ((inputs.nightHours || 0) > 0) {
    const nightAmt = Math.round(hourly * (inputs.nightHours || 0) * 1.15);
    earningsList.push({
      id: "night",
      name: "Night Shift Allowance",
      amount: nightAmt,
      c: { id: "night", name: "Night Shift Allowance", formula: "perNightHour", value: 1.15, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 10. Performance Incentive & Variable Pay
  if ((inputs.incentive || 0) > 0) {
    earningsList.push({
      id: "incentive",
      name: "Performance Incentive",
      amount: inputs.incentive || 0,
      c: { id: "incentive", name: "Performance Incentive", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }
  if ((inputs.variablePay || 0) > 0) {
    earningsList.push({
      id: "variablePay",
      name: "Variable Pay / Commission",
      amount: inputs.variablePay || 0,
      c: { id: "variablePay", name: "Variable Pay", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }
  if ((inputs.otherEarnings || 0) > 0) {
    earningsList.push({
      id: "otherEarnings",
      name: "Other Earnings",
      amount: inputs.otherEarnings || 0,
      c: { id: "otherEarnings", name: "Other Earnings", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 11. Attendance & Yearly Bonuses
  if ((inputs.bonus || 0) > 0) {
    earningsList.push({
      id: "bonus",
      name: "Attendance & Performance Bonus",
      amount: inputs.bonus || 0,
      c: { id: "bonus", name: "Bonus", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: true, includeInGratuity: false },
    });
  }

  // 12. Leave Encashment Payout
  let encashmentPayout = inputs.leaveEncashmentPay || 0;
  if (!encashmentPayout && (inputs.leaveEncashmentDays || 0) > 0) {
    const encashDays = inputs.leaveEncashmentDays!;
    const calcBase = c.elEncashmentCalculationBase || "basic_plus_da";
    const baseAmount = calcBase === "gross_salary" ? fixedGross : (monthlyBasic + (c.daEnabled !== false ? Math.round(fixedGross * ((c.daPct ?? 13.33) / 100)) : 0));
    const dailyRate = wd > 0 ? baseAmount / wd : 0;
    encashmentPayout = Math.round(dailyRate * encashDays);
  }
  if (encashmentPayout > 0) {
    earningsList.push({
      id: "leaveEncashment",
      name: "Leave Encashment",
      amount: encashmentPayout,
      c: { id: "leaveEncashment", name: "Leave Encashment", formula: "input", value: 0, prorate: false, taxable: true, includeInPf: false, includeInEsi: false, includeInGratuity: false },
    });
  }

  // TOTAL GROSS EARNINGS (Earned for this month based on days present)
  const gross = earningsList.reduce((sum, item) => sum + item.amount, 0);

  // =========================================================================
  // STATUTORY DEDUCTIONS
  // =========================================================================

  // 1. Provident Fund (EPF Act 1952)
  // PF Wage = Earned Basic + DA
  const pfRules = c.pfRules;
  const pfEnabled = pfRules?.enabled !== false && e.pfEligible !== false;
  let employeePF = 0;
  let employerPF = 0;
  let eps = 0;
  let epfEmployer = 0;
  let edli = 0;
  let pfAdmin = 0;

  // Basic + DA wage base for PF (including any earning heads flagged includeInPf)
  const pfQualifyingWage = earningsList
    .filter((item) => item.c?.includeInPf)
    .reduce((sum, item) => sum + item.amount, 0) || earnedBasic;
  const basicPlusDA = pfQualifyingWage;
  const pfBaseRaw = basicPlusDA;
  const PF_CEILING = pfRules?.ceiling ?? 15000;
  const pfBase = Math.min(basicPlusDA, PF_CEILING);

  if (pfEnabled && basicPlusDA > 0) {
    const empEnabled = (c.pfRules as any)?.employeeEnabled !== false && c.employeePfEnabled !== false;
    const emplyrEnabled = (c.pfRules as any)?.employerEnabled !== false && c.employerPfEnabled !== false;
    const empPct = pfRules?.employeePct ?? c.employeePfPct ?? 12;
    const emplyrPct = pfRules?.employerPct ?? c.employerPfPct ?? 13;

    // Rule: If Basic Pay + DA is less than 15000, deduction is as per percentage entered in PF.
    // When Basic Pay + DA is 15000 or more, deduction amount is standard ₹1800.
    if (empEnabled) {
      if (basicPlusDA >= PF_CEILING) {
        employeePF = Math.round(PF_CEILING * (empPct / 100));
      } else {
        employeePF = Math.round(basicPlusDA * (empPct / 100));
      }
    } else {
      employeePF = 0;
    }

    if (emplyrEnabled) {
      employerPF = Math.round(pfBase * (emplyrPct / 100));
      // EPS diversion: 8.33% up to ceiling (max 1250)
      eps = Math.round(pfBase * 0.0833);
      epfEmployer = Math.max(0, employerPF - eps);
      edli = Math.round(pfBase * 0.005);
      pfAdmin = Math.round(pfBase * 0.005);
    }
  }

  // 2. Employee State Insurance (ESI Act 1948)
  // ESI Wage barrier and deduction evaluated from Fixed Salary (Gross), not gross earned
  const esiRules = c.esiRules;
  const esiEnabled = esiRules?.enabled !== false;
  let employeeESI = 0;
  let employerESI = 0;
  let esiEligible = false;
  let esiBase = 0;

  if (esiEnabled && gross > 0) {
    const esiThreshold = esiRules?.threshold ?? c.esiThreshold ?? 21000;
    if (e.esiEligible === false) {
      esiEligible = false;
    } else if (e.esiEligible === true) {
      esiEligible = true;
    } else {
      esiEligible = fixedGross <= esiThreshold || Boolean((esiRules as any)?.applyToAll);
    }


    if (esiEligible) {
      const empEsiEnabled = (c.esiRules as any)?.employeeEnabled !== false && c.employeeEsiEnabled !== false;
      const emplyrEsiEnabled = (c.esiRules as any)?.employerEnabled !== false && c.employerEsiEnabled !== false;
      const empEsiPct = esiRules?.employeePct ?? c.employeeEsiPct ?? 0.75;
      const emplyrEsiPct = esiRules?.employerPct ?? c.employerEsiPct ?? 3.25;

      const earnedFixedGross = Math.round(fixedGross * prorateFactor);
      esiBase = earnedFixedGross;
      employeeESI = empEsiEnabled ? Math.round(esiBase * (empEsiPct / 100)) : 0;
      employerESI = emplyrEsiEnabled ? Math.round(esiBase * (emplyrEsiPct / 100)) : 0;
    }
  }

  // 3. Professional Tax (PT)
  let professionalTax = 0;
  if (c.ptEnabled !== false && e.ptEligible !== false && gross > 0) {
    if (typeof c.ptAmount === "number" && !isNaN(c.ptAmount)) {
      professionalTax = c.ptAmount;
    } else if (c.ptSlabs && c.ptSlabs.length > 0) {
      professionalTax = ptFromSlabs(gross, c.ptSlabs);
    } else {
      professionalTax = 208;
    }
  }

  // 4. Labour Welfare Fund (LWF)
  let lwf = 0;
  let employerLwf = 0;
  const lwfInfo = resolveLwf(c, e);

  if (inputs.lwf !== undefined) {
    lwf = evaluateDeductionValue(inputs.lwf, gross, earnedBasic, c.lwfEnabled !== false, c.lwfMode || "flat", c.lwfValue ?? (lwfInfo.enabled ? lwfInfo.employee : 0));
    employerLwf = lwf > 0 ? (lwfInfo.employer || lwf * 2) : 0;
  } else if (c.lwfEnabled !== undefined) {
    lwf = evaluateDeductionValue(undefined, gross, earnedBasic, c.lwfEnabled !== false, c.lwfMode || "flat", c.lwfValue ?? (lwfInfo.enabled ? lwfInfo.employee : 0));
    employerLwf = lwf > 0 ? (lwfInfo.employer || lwf * 2) : 0;
  } else {
    lwf = (lwfInfo.enabled && gross > 0) ? lwfInfo.employee : 0;
    employerLwf = (lwfInfo.enabled && gross > 0) ? lwfInfo.employer : 0;
  }

  // 5. TDS (Tax Deducted at Source)
  const taxableAnnual = gross * 12;
  const slabTds = c.tdsRules?.enabled ? Math.round(tdsFromSlabs(taxableAnnual, c.tdsSlabs || []) / 12) : 0;
  let tds = 0;

  if (inputs.tds !== undefined) {
    tds = evaluateDeductionValue(inputs.tds, gross, earnedBasic, c.tdsEnabled !== false, c.tdsMode || (slabTds > 0 ? "flat" : "pctOfGross"), c.tdsValue ?? slabTds);
  } else if (c.tdsEnabled !== undefined) {
    tds = evaluateDeductionValue(undefined, gross, earnedBasic, c.tdsEnabled !== false, c.tdsMode || (slabTds > 0 ? "flat" : "pctOfGross"), c.tdsValue ?? slabTds);
  } else {
    tds = slabTds;
  }

  // 6. Fine and Damages + AWOL Penalty Deduction
  let baseFineAndDamages = 0;
  if (inputs.fineAndDamages !== undefined) {
    baseFineAndDamages = evaluateDeductionValue(inputs.fineAndDamages, gross, earnedBasic, c.fineAndDamagesEnabled !== false, c.fineAndDamagesMode || "flat", c.fineAndDamagesValue ?? 0);
  } else if (c.fineAndDamagesEnabled) {
    baseFineAndDamages = evaluateDeductionValue(undefined, gross, earnedBasic, true, c.fineAndDamagesMode || "flat", c.fineAndDamagesValue ?? 0);
  }
  const unexcusedAbsentDays = Math.max(0, inputs.unexcusedAbsentDays ?? 0);
  const awolPenaltyEnabled = Boolean(c.awolControlEnabled && c.awolPenaltyEnabled);
  const awolPenaltyAmountPerDay = c.awolPenaltyAmountPerDay ?? 500;
  const awolPenaltyTotal = awolPenaltyEnabled && unexcusedAbsentDays > 0 ? Math.round(unexcusedAbsentDays * awolPenaltyAmountPerDay) : 0;
  const fineAndDamages = baseFineAndDamages + awolPenaltyTotal;

  // 7. Loans, Advance & Other Ad-hoc Deductions
  const loan = inputs.loan || 0;
  const advance = inputs.advance || 0;

  let otherDeductions = 0;
  if (inputs.otherDeductions !== undefined) {
    otherDeductions = evaluateDeductionValue(inputs.otherDeductions, gross, earnedBasic, c.otherDeductionsEnabled !== false, c.otherDeductionsMode || "flat", c.otherDeductionsValue ?? 0);
  } else if (c.otherDeductionsEnabled) {
    otherDeductions = evaluateDeductionValue(undefined, gross, earnedBasic, true, c.otherDeductionsMode || "flat", c.otherDeductionsValue ?? 0);
  }

  const extraDeductionsList: { id: string; name: string; amount: number }[] = [];

  // Attendance Proration & Loss of Pay (LOP):
  const absentDays = Math.max(0, wd - paidDays);
  const dailyRate = c.lopBasis === "gross"
    ? fixedGross / wd
    : (monthlyBasic + (c.daEnabled !== false ? Math.round(fixedGross * ((c.daPct ?? 13.33) / 100)) : 0)) / wd;
  const lopAmount = absentDays > 0 ? Math.round(dailyRate * absentDays) : 0;

  if (otherDeductions > 0) {
    extraDeductionsList.push({ id: "otherDeductions", name: "Other Deductions", amount: otherDeductions });
  }
  if (fineAndDamages > 0) {
    extraDeductionsList.push({ id: "fineAndDamages", name: awolPenaltyTotal > 0 ? "Fines / AWOL Penalty" : "Fine & Damages", amount: fineAndDamages });
  }

  // Configured extra deductions
  const effectiveDeductions = c.deductions || [];
  for (const d of effectiveDeductions) {
    const amt = evalDeduction(d, { gross, basic: earnedBasic, inputs, pfBase, net: 0 });
    if (amt > 0) {
      extraDeductionsList.push({ id: d.id, name: d.name, amount: amt });
    }
  }

  const deductions = {
    employeePF,
    employeeESI,
    professionalTax,
    tds,
    lwf,
    fineAndDamages,
    fines: fineAndDamages,
    baseFineAndDamages,
    awolPenaltyTotal,
    loan,
    advance,
    otherDeductions,
  };

  const totalDeductions =
    employeePF +
    employeeESI +
    professionalTax +
    tds +
    lwf +
    fineAndDamages +
    loan +
    advance +
    otherDeductions +
    extraDeductionsList.filter((x) => x.id !== "otherDeductions" && x.id !== "fineAndDamages").reduce((sum, item) => sum + item.amount, 0);

  // NET SALARY PAYABLE IN-HAND
  const net = Math.max(0, gross - totalDeductions);

  // Gratuity & Cost to Company (CTC)
  const gratuity = c.gratuityRules?.enabled
    ? Math.round(earnedBasic * ((c.gratuityRules.numerator || 15) / (c.gratuityRules.denominator || 26)) / 12)
    : 0;

  const employerContrib = { employerPF, employerESI, employerLwf, gratuity, eps, epfEmployer, edli, pfAdmin };
  const totalEmployer = employerPF + employerESI + employerLwf + gratuity + edli + pfAdmin;
  const monthlyCTC = gross + totalEmployer;
  const annualCTC = monthlyCTC * 12;

  // Legacy earnings map for old UI compatibility
  const earnings = {
    basic: earnedBasic,
    hra: earnedHRA,
    special: earnedOA,
    medical: 0,
    conveyance: earnedCA,
    washing: 0,
    other: earnedLTA,
    bonus: inputs.bonus || 0,
    incentive: inputs.incentive || 0,
    overtime: otPay,
    shiftAllowance: 0,
    night: 0,
    variablePay: inputs.variablePay || 0,
    leaveEncashment: encashmentPayout,
  };

  const deductionsList: { id: string; name: string; amount: number }[] = [];
  if (employeePF > 0) deductionsList.push({ id: "pf", name: "Provident Fund (PF)", amount: employeePF });
  if (employeeESI > 0) deductionsList.push({ id: "esi", name: "ESI (Employee)", amount: employeeESI });
  deductionsList.push({ id: "pt", name: "Professional Tax (PT)", amount: professionalTax || 0 });
  deductionsList.push({ id: "tds", name: "TDS / Income Tax", amount: tds || 0 });
  deductionsList.push({ id: "advance", name: "Advance / Loan", amount: (advance || 0) + (loan || 0) });
  deductionsList.push({ id: "fineAndDamages", name: awolPenaltyTotal > 0 ? "Fines / AWOL Penalty" : "Fine & Damages", amount: fineAndDamages || 0 });
  deductionsList.push({ id: "lwf", name: "Labour Welfare Fund (LWF)", amount: lwf || 0 });
  deductionsList.push({ id: "otherDeductions", name: "Other Deductions", amount: otherDeductions || 0 });
  for (const ed of extraDeductionsList) {
    if (!deductionsList.some((d) => d.id === ed.id)) {
      deductionsList.push(ed);
    }
  }

  // Resolve structure & age
  const structure = resolveSalaryStructure(c, e);
  const age = e.dob ? Math.floor((Date.now() - new Date(e.dob).getTime()) / (365.25 * 24 * 3600 * 1000)) : undefined;

  return {
    earnings,
    deductions,
    deductionsList,
    extraDeductions: extraDeductionsList,
    earningsList: (earningsList || []).map(({ id, name, amount }) => ({ id, name, amount })),
    employerContrib,
    hourly,
    gross,
    pfBase,
    pfBaseRaw,
    pfCeiling: PF_CEILING,
    esiBase,
    esiEligible,
    totalDeductions,
    net,
    totalEmployer,
    monthlyCTC,
    annualCTC,
    daysWorked: paidDays,
    absentDays,
    unexcusedAbsentDays,
    awolPenaltyTotal,
    awolPenaltyAmountPerDay,
    baseFineAndDamages,
    lopAmount,
    prorateFactor,
    fixedGross,
    leaveEncashment: encashmentPayout,
    structureId: structure?.id,
    structureName: structure?.name,
    lwfSource: lwfInfo.source,
    age,
    epsEligible: eps > 0,
  };
}

/** HR-facing plain-English explanation of every line item — feeds SWIFT AI Copilot and the payslip footer. */
export function explainPayroll(company: Company, employee: Employee, p: PayrollComputation): { id: string; text: string }[] {
  const c = company;
  const out: { id: string; text: string }[] = [];
  const wd = c.workingDaysPerMonth || 26;

  const baseSalary = employee.fixedSalary ?? employee.basic ?? 0;
  out.push({ id: "basic", text: `Basic = ₹${Math.round(baseSalary).toLocaleString("en-IN")} × days worked ÷ ${wd} working days.` });

  for (const row of p.earningsList) {
    if (row.id === "basic") continue;
    if (/hra/i.test(row.name)) out.push({ id: row.id, text: `HRA is computed as a % of basic per company policy. Metro cities can claim up to 50%, non-metro up to 40% for tax exemption.` });
    else if (/special/i.test(row.name)) out.push({ id: row.id, text: `Special Allowance balances CTC to target and is fully taxable.` });
    else if (/medical/i.test(row.name)) out.push({ id: row.id, text: `Medical Allowance is a flat monthly component; post-2018 it is fully taxable (standard deduction replaced it).` });
    else if (/conveyance/i.test(row.name)) out.push({ id: row.id, text: `Conveyance is paid for travel to work; fully taxable post-2018.` });
    else if (/overtime|OT/i.test(row.name)) out.push({ id: row.id, text: `OT = hourly rate × OT hours × ${c.otMultiplier}× multiplier (Factories Act: 2× for factory workers).` });
    else if (/night/i.test(row.name)) out.push({ id: row.id, text: `Night Allowance covers night-shift hours; taxable, generally excluded from PF, included in ESI base.` });
    else if (/shift/i.test(row.name)) out.push({ id: row.id, text: `Shift Allowance is paid per shift day worked.` });
    else if (/bonus/i.test(row.name)) out.push({ id: row.id, text: `Bonus per Payment of Bonus Act — 8.33% to 20% of Basic+DA, statutory min applies where Basic ≤ ₹21,000.` });
    else if (/incentive/i.test(row.name)) out.push({ id: row.id, text: `Incentive is variable performance pay; taxable, included in ESI.` });
    else if (/reimburse/i.test(row.name)) out.push({ id: row.id, text: `Reimbursements are against bills; not taxable when supported by receipts.` });
    else if (/variable/i.test(row.name)) out.push({ id: row.id, text: `Variable Pay is a quarterly/annual bonus paid pro-rata; fully taxable.` });
    else if (/arrears/i.test(row.name)) out.push({ id: row.id, text: `Arrears from prior months added this cycle. Section 89(1) tax relief may apply.` });
  }

  if (c.pfRules?.enabled) {
    out.push({
      id: "employeePF",
      text:
        p.pfBaseRaw >= 15000
          ? `Employee PF = standard ₹1,800 (Basic+DA ₹${Math.round(p.pfBaseRaw).toLocaleString("en-IN")} ≥ ₹15,000 ceiling). Statutory: EPF Act 1952.`
          : `Employee PF = ${c.pfRules.employeePct}% of Basic+DA ₹${Math.round(p.pfBaseRaw).toLocaleString("en-IN")} (< ₹15,000). Statutory: EPF Act 1952.`,
    });
    out.push({ id: "employerPF", text: `Employer PF = ${c.pfRules.employerPct}% of PF base — includes 8.33% pension diversion (EPS) up to ceiling.` });
  }
  if (c.esiRules?.enabled) {
    out.push({
      id: "employeeESI",
      text: p.esiEligible
        ? `Employee ESI = ${c.esiRules.employeePct}% of attendance-prorated wage base ₹${Math.round(p.esiBase).toLocaleString("en-IN")}. Eligible while Fixed Salary ≤ ₹${c.esiRules.threshold.toLocaleString("en-IN")}/mo.`
        : `Not eligible: Fixed Salary ₹${Math.round(p.fixedGross).toLocaleString("en-IN")} exceeds ESI threshold ₹${c.esiRules.threshold.toLocaleString("en-IN")}.`,
    });
  }
  if (c.ptEnabled !== false) out.push({ id: "professionalTax", text: `Professional Tax uses state slabs configured under Payroll Settings. Deducted every month; deposited to state treasury.` });
  if (c.tdsRules?.enabled) out.push({ id: "tds", text: `TDS = tax on annualised taxable income divided by 12. Recomputed each month using declared exemptions.` });
  if (p.deductions.lwf > 0 || p.employerContrib.employerLwf > 0) out.push({ id: "lwf", text: `${p.lwfSource} — state-specific Labour Welfare Fund. Employer contribution is typically 2×–3× employee.` });
  if (p.deductions.loan > 0) out.push({ id: "loan", text: `Loan EMI as per sanctioned repayment plan.` });
  if (p.deductions.advance > 0) out.push({ id: "advance", text: `Salary advance recovery this cycle.` });
  if (p.deductions.fineAndDamages > 0) {
    if (p.awolPenaltyTotal > 0) {
      out.push({
        id: "fineAndDamages",
        text: `AWOL Penalty: ${p.unexcusedAbsentDays} Uninformed Absent Days × ₹${(p.awolPenaltyAmountPerDay ?? 500).toLocaleString("en-IN")}/day = ₹${Math.round(p.awolPenaltyTotal).toLocaleString("en-IN")}${p.baseFineAndDamages > 0 ? ` (+ ₹${Math.round(p.baseFineAndDamages).toLocaleString("en-IN")} Fine & Damages)` : ""}.`,
      });
    } else {
      out.push({ id: "fineAndDamages", text: `Fine & Damages = ₹${Math.round(p.deductions.fineAndDamages).toLocaleString("en-IN")} penalty / property damage recovery deduction.` });
    }
  }
  if (p.deductions.otherDeductions > 0) out.push({ id: "otherDeductions", text: `Other Deductions = ₹${Math.round(p.deductions.otherDeductions).toLocaleString("en-IN")} ad-hoc authorized deduction.` });
  if (p.absentDays && p.absentDays > 0) {
    out.push({ id: "lop", text: `Attendance Proration: ${p.daysWorked} of ${wd} working days worked (${p.absentDays} absent day(s)). Gross earnings are prorated accordingly without duplicate deduction.` });
  }
  if (c.gratuityRules?.enabled) out.push({ id: "gratuity", text: `Gratuity accrual = Basic × ${c.gratuityRules.numerator}/${c.gratuityRules.denominator} ÷ 12 (Payment of Gratuity Act 1972; payable on 5 yrs service).` });

  out.push({ id: "net", text: `Net Pay = Gross ₹${Math.round(p.gross).toLocaleString("en-IN")} − Total Deductions ₹${Math.round(p.totalDeductions).toLocaleString("en-IN")}. Employer cost adds ₹${Math.round(p.totalEmployer).toLocaleString("en-IN")}/mo making CTC ₹${Math.round(p.annualCTC).toLocaleString("en-IN")}/yr.` });
  return out;
}

export const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    Math.round(n)
  );

export interface MonthlyAttendanceSummary {
  monthAtt: any[];
  daysPresent: number;
  daysHalf: number;
  daysLeave: number;
  daysAbsent: number;
  informedLopDays: number;
  unexcusedAbsentDays: number;
  rawPresentDays: number;
  basePresentDays: number;
  totalLateDays: number;
  totalLateMinutes: number;
  permissionMinutesUsedForLate: number;
  lateConvertedHalfDays: number;
  restDayWorkDays: number;
  bridgedHolidayDates?: string[];
  bridgedPaidLeaveDays?: number;
  bridgedLopLeaveDays?: number;
}

/**
 * Authoritative monthly attendance aggregation for payroll calculations.
 * - Handles case-insensitive status matching ("present", "Present", "half-day", "Half-Day", "leave").
 * - Filters out future date records when computing current ongoing month.
 * - Deduplicates multi-punch / multiple records on the same calendar day for an employee.
 */
export function computeMonthlyAttendanceSummary(
  attendance: any[],
  emp: { id: string; name?: string; empCode?: string; shiftId?: string; graceTime?: string; halfDayLoginTime?: string },
  selectedMonth: string,
  customRange?: { start?: string; end?: string },
  company?: Company,
  leaves?: any[],
  roster?: any[],
  holidays?: any[]
): MonthlyAttendanceSummary {
  const lateSummary = evaluateMonthlyLatePunches(
    emp,
    selectedMonth,
    attendance || [],
    leaves || [],
    company || ({} as Company),
    roster || [],
    holidays || [],
    customRange
  );
  const todayStr = new Date().toISOString().slice(0, 10);
  const currentMonth = todayStr.slice(0, 7);

  const rawAtt = (attendance || []).filter((a) => {
    if (!a || !a.date) return false;
    const matchesEmp =
      a.employeeId === emp.id ||
      (emp.empCode && (a.empCode === emp.empCode || a.employeeId === emp.empCode)) ||
      (a.employeeDbId && a.employeeDbId === emp.id) ||
      (emp.name && a.employeeName && a.employeeName.trim().toLowerCase() === emp.name.trim().toLowerCase());
    if (!matchesEmp) return false;

    if (customRange?.start && customRange?.end) {
      return a.date >= customRange.start && a.date <= customRange.end;
    }

    if (!a.date.startsWith(selectedMonth)) return false;
    // Disallow future date attendance records for current ongoing month
    if (selectedMonth === currentMonth && a.date > todayStr) return false;
    return true;
  });

  // Helper to recognize Informed Leave / Excused Loss of Pay (IL)
  const isInformedLeave = (a: any) => {
    const s = (a.status || "").toLowerCase().trim();
    if (s === "informed_leave" || s === "il") return true;
    if (s === "leave" && (a.leaveType === "LOP" || a.isExcused)) return true;
    if (a.leaveType === "LOP" && a.isExcused) return true;
    return false;
  };

  const empShiftForAtt = (company?.shifts || []).find((s) => s.id === emp.shiftId) || company?.shifts?.[0];
  const isDateShiftOrRosterWeekOff = (dateStr?: string) => {
    if (!dateStr) return false;
    const matchedRoster = (roster || []).find(
      (r: any) =>
        (r.employeeId === emp.id ||
          (emp.empCode && (r.empCode === emp.empCode || r.employeeId === emp.empCode)) ||
          (emp.name && r.employeeName === emp.name)) &&
        r.date === dateStr
    );
    const dow = new Date(dateStr + "T12:00:00Z").getUTCDay();
    if (matchedRoster) {
      const isOff = matchedRoster.shiftId === "off" || matchedRoster.shiftName?.toLowerCase().includes("off");
      if (isOff && dow === 6 && isShiftWorkingDay(empShiftForAtt, 6) && (!matchedRoster.shiftName || matchedRoster.shiftName === "Weekly Off")) {
        return false;
      }
      return isOff;
    }
    return !isShiftWorkingDay(empShiftForAtt, dow);
  };

  const isRestDayPendingOrRejected = (a: any) => {
    const isWeekOff = isDateShiftOrRosterWeekOff(a.date);
    const isHoliday = (holidays || []).some((h: any) => h.date === a.date && h.status !== "inactive");
    const isRest = Boolean(isWeekOff || isHoliday || a.isRestDayWork);
    return isRest && a.restDayWorkStatus !== "approved";
  };

  const parseTimeMins = (raw?: string): number => {
    if (!raw) return -1;
    let cleaned = String(raw).trim().replace(/[\u202F\u00A0]/g, " ").toLowerCase();
    if (cleaned.includes("t")) {
      const part = cleaned.split("t")[1];
      if (part) cleaned = part.split(".")[0].replace("z", "").trim();
    }
    const m = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
    if (!m) return -1;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const mer = m[3]?.toLowerCase();
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
    return h * 60 + min;
  };

  // Resolve effective attendance status matching Attendance Hub's evaluatePunctuality rules
  const resolveEffectiveStatus = (a: any): "present" | "half-day" | "leave" | "informed_leave" | "absent" | "ignore" => {
    if (isRestDayPendingOrRejected(a)) return "ignore";
    if (isInformedLeave(a)) return "informed_leave";
    const s = (a.status || "").toLowerCase().trim();
    if (s === "leave") return "leave";

    const hasIn = Boolean(a.checkIn || a.clockIn || a.inTime);
    const outVal = a.checkOut || a.clockOut || a.outTime;
    const hasOut = Boolean(outVal && outVal !== "--:--" && outVal !== "-");
    const isPastDate = Boolean(a.date && a.date < todayStr);
    const isMissedOut = Boolean(
      a.isMissedCheckout ||
      (a.clockOut === "22:00" && (a.isAutoClosed || a.autoCloseReason)) ||
      (hasIn && !hasOut && isPastDate && !a.regularized)
    );

    const punchInMins = parseTimeMins(a.checkIn || a.clockIn || a.inTime);
    const shiftStartMins = parseTimeMins(empShiftForAtt?.start || "09:00");
    const shiftEndMins = parseTimeMins(empShiftForAtt?.end || "18:00");
    const effectiveShiftEnd = shiftEndMins >= 0 && shiftStartMins >= 0 && shiftEndMins <= shiftStartMins ? shiftEndMins + 1440 : shiftEndMins;
    const isFalseInvalidPunch =
      (a.punctuality || "").toLowerCase() === "invalid_punch" &&
      punchInMins >= 0 &&
      effectiveShiftEnd > 0 &&
      punchInMins < effectiveShiftEnd;

    if (s === "absent" && !isFalseInvalidPunch) return "absent";

    if (isMissedOut) {
      const graceMins = parseInt(emp.graceTime || empShiftForAtt?.graceTime || "15", 10) || 0;
      const isLate = isFalseInvalidPunch
        ? (shiftStartMins >= 0 ? punchInMins > shiftStartMins + graceMins : false)
        : (s === "late" || (a.punctuality || "").toLowerCase() === "late" || (Number(a.lateBy) || 0) > 0);
      return isLate ? "absent" : "half-day";
    }

    if (isFalseInvalidPunch) {
      const halfMins = parseTimeMins(emp.halfDayLoginTime || empShiftForAtt?.halfDayLoginTime || "12:00");
      if (halfMins > shiftStartMins && punchInMins >= halfMins) return "half-day";
      return "present";
    }

    if (hasIn && hasOut && !a.regularized) {
      const requiredHours = Number(empShiftForAtt?.workingHours ?? company?.workingHoursPerDay ?? 8) || 8;
      const isOvernightShift = shiftStartMins >= 0 && shiftEndMins >= 0 && shiftEndMins < shiftStartMins;
      const workedHours = computeSafePunchDurationAndOt(a.checkIn || a.clockIn || a.inTime, outVal, requiredHours, isOvernightShift).hoursWorked;
      if (workedHours > 0 && workedHours < requiredHours) {
        return workedHours >= requiredHours / 2 ? "half-day" : "absent";
      }
    }

    if (
      s === "half-day" ||
      s === "half_day" ||
      s === "halfday" ||
      a.latePenaltyApplied === "half_day_converted" ||
      lateSummary.byDate[a.date]?.latePenaltyApplied === "half_day_converted"
    ) {
      return "half-day";
    }
    if (
      s === "present" ||
      s === "late" ||
      s === "on-time" ||
      s === "on_time" ||
      s === "grace" ||
      s === "within-grace" ||
      s === "within_grace"
    ) {
      return "present";
    }

    if ((Number(a.hoursWorked) || 0) >= 5) return "present";
    if ((Number(a.hoursWorked) || 0) >= 3) return "half-day";

    return "ignore";
  };

  // Group raw records by date so multi-punch days (Biometric/Geofence) can resolve First-IN & Last-OUT cleanly
  const byDateGroups = new Map<string, any[]>();
  rawAtt.forEach((rec) => {
    const arr = byDateGroups.get(rec.date) || [];
    arr.push(rec);
    byDateGroups.set(rec.date, arr);
  });

  // Deduplicate by date for each employee (priority: present > half-day > leave > informed_leave > absent)
  const dateMap = new Map<string, any>();
  rawAtt.forEach((rec) => {
    const existing = dateMap.get(rec.date);
    if (!existing) {
      dateMap.set(rec.date, rec);
    } else {
      const priority = (r: any) => {
        const eff = resolveEffectiveStatus(r);
        if (eff === "present") return 4;
        if (eff === "half-day") return 3;
        if (eff === "leave") return 2;
        if (eff === "informed_leave") return 1;
        return 0;
      };
      if (priority(rec) > priority(existing)) {
        dateMap.set(rec.date, rec);
      }
    }
  });

  if (company?.firstInLastOutEnabled) {
    byDateGroups.forEach((dayRecs, dateStr) => {
      const base = dateMap.get(dateStr);
      if (!base) return;
      const resolved = resolveEffectiveRecordPunches(base, company, dayRecs);
      if (resolved.inTime || resolved.outTime) {
        const stdHours = Number(empShiftForAtt?.workingHours ?? company?.workingHoursPerDay ?? 8) || 8;
        const sStartM = parsePunchTimeMinutes(empShiftForAtt?.start);
        const sEndM = parsePunchTimeMinutes(empShiftForAtt?.end);
        const isOvernightShift = sStartM >= 0 && sEndM >= 0 && sEndM < sStartM;
        let recomputedHours = base.hoursWorked;
        let recomputedOt = base.otHours;
        if (resolved.inTime && resolved.outTime) {
          const calc = computeSafePunchDurationAndOt(resolved.inTime, resolved.outTime, stdHours, isOvernightShift);
          recomputedHours = calc.hoursWorked;
          recomputedOt = calc.otHours;
        }
        const promotedStatus =
          resolved.usedFirstInLastOut &&
          !base.regularized &&
          base.status !== "leave" &&
          base.status !== "informed_leave" &&
          base.status !== "il" &&
          recomputedHours >= stdHours
            ? "present"
            : base.status;
        dateMap.set(dateStr, {
          ...base,
          status: promotedStatus,
          checkIn: resolved.inTime ?? base.checkIn,
          clockIn: resolved.inTime ?? base.clockIn,
          checkOut: resolved.outTime ?? base.checkOut,
          clockOut: resolved.outTime ?? base.clockOut,
          hoursWorked: recomputedHours,
          otHours: recomputedOt,
          punches: resolved.punches,
        });
      }
    });
  }

  const monthAtt = Array.from(dateMap.values());

  const daysPresent = monthAtt.filter((a) => resolveEffectiveStatus(a) === "present").length;
  const daysHalf = monthAtt.filter((a) => resolveEffectiveStatus(a) === "half-day").length;

  // Paid leave only (deducted from balance or standard paid leave bank)
  let daysLeave = monthAtt.filter((a) => resolveEffectiveStatus(a) === "leave").length;

  // Informed Leave / Loss of Pay (approved absence with prior permission, amber, 0.0 paid days)
  let informedLopDays = monthAtt.filter((a) => resolveEffectiveStatus(a) === "informed_leave").length;

  // Apply Consecutive Holiday Leave Rule (Sandwich Policy) & approved full-day leaves when enabled
  const bridgedHolidayDates: string[] = [];
  let bridgedPaidLeaveDays = 0;
  let bridgedLopLeaveDays = 0;

  if (company?.sandwichHolidayLeaveEnabled) {
    const periodSet = new Set(getPayrollPeriodDates(selectedMonth, customRange));
    const isWorkedOnDate = (rec: any) => {
      if (!rec) return false;
      const st = resolveEffectiveStatus(rec);
      return st === "present" || st === "half-day";
    };

    // Include approved full-day leaves in this period that have no attendance row yet
    const matchedApprovedLeaves = (leaves || []).filter(
      (l) =>
        matchesEmployeeRecord(emp, l) &&
        String(l.status || "").trim().toLowerCase() === "approved" &&
        !isPermissionLeave(l) &&
        !isHalfDayLeave(l)
    );
    const countedLeaveDates = new Set<string>();
    for (const l of matchedApprovedLeaves) {
      const isLop = isLopLeaveType(l.type || l.leaveCategory);
      for (const d of expandLeaveDateRange(l)) {
        if (!periodSet.has(d) || countedLeaveDates.has(d)) continue;
        const isHol = (holidays || []).some((h: any) => h.date === d && h.status !== "inactive");
        if (isHol || isDateShiftOrRosterWeekOff(d)) continue;
        const existingRec = dateMap.get(d);
        if (existingRec && resolveEffectiveStatus(existingRec) !== "absent" && resolveEffectiveStatus(existingRec) !== "ignore") {
          continue;
        }
        countedLeaveDates.add(d);
        if (isLop) informedLopDays += 1;
        else daysLeave += 1;
      }
    }

    // Count both flanking / bridged holidays as Paid Leave or LOP Leave
    const bridgedEval = evaluateBridgedHolidayLeaves({
      company,
      emp: emp as any,
      leaves,
      holidays,
      roster,
      includePending: false,
    });
    bridgedEval.bridgedDates.forEach((info, d) => {
      if (!periodSet.has(d)) return;
      const existingRec = dateMap.get(d);
      if (isWorkedOnDate(existingRec)) return;
      if (
        existingRec &&
        (resolveEffectiveStatus(existingRec) === "leave" || resolveEffectiveStatus(existingRec) === "informed_leave")
      ) {
        return;
      }
      bridgedHolidayDates.push(d);
      if (info.isLop) {
        bridgedLopLeaveDays += 1;
        informedLopDays += 1;
      } else {
        bridgedPaidLeaveDays += 1;
        daysLeave += 1;
      }
    });
  }

  // Unexcused Absent (uninformed absence, red, 0.0 paid days)
  const unexcusedAbsentDays = monthAtt.filter((a) => resolveEffectiveStatus(a) === "absent").length;

  // Total absent / LOP days
  const daysAbsent = unexcusedAbsentDays + informedLopDays;

  // Raw and Base present calculations (IL and A are strictly 0.0 paid days)
  const rawPresentDays = daysPresent + daysHalf * 0.5;
  const basePresentDays = rawPresentDays + daysLeave;

  // Rest day / Week Off / Holiday working days (approved rest day work where employee was present)
  const restDayWorkDays = monthAtt.filter((a) => {
    const isWeekOff = isDateShiftOrRosterWeekOff(a.date);
    const isHoliday = (holidays || []).some((h: any) => h.date === a.date && h.status !== "inactive");
    const isRest = Boolean(isWeekOff || isHoliday || a.isRestDayWork);
    const eff = resolveEffectiveStatus(a);
    return isRest && (eff === "present" || eff === "half-day") && a.restDayWorkStatus === "approved";
  }).reduce((sum, a) => {
    const eff = resolveEffectiveStatus(a);
    return sum + (eff === "half-day" ? 0.5 : 1);
  }, 0);

  return {
    monthAtt,
    daysPresent,
    daysHalf,
    daysLeave,
    daysAbsent,
    informedLopDays,
    unexcusedAbsentDays,
    rawPresentDays,
    basePresentDays,
    totalLateDays: lateSummary.totalLateDays,
    totalLateMinutes: lateSummary.totalLateMinutes,
    permissionMinutesUsedForLate: lateSummary.permissionMinutesUsedForLate,
    lateConvertedHalfDays: lateSummary.lateConvertedHalfDays,
    restDayWorkDays,
    bridgedHolidayDates,
    bridgedPaidLeaveDays,
    bridgedLopLeaveDays,
  };
}

/**
 * Generates all YYYY-MM-DD calendar date strings for a payroll month (YYYY-MM) or custom date range.
 */
export function getPayrollPeriodDates(
  monthStr: string,
  customRange?: { start?: string; end?: string }
): string[] {
  const dates: string[] = [];
  if (customRange?.start && customRange?.end) {
    const cur = new Date(customRange.start + "T12:00:00Z");
    const end = new Date(customRange.end + "T12:00:00Z");
    if (!isNaN(cur.getTime()) && !isNaN(end.getTime()) && cur <= end) {
      while (cur <= end) {
        dates.push(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      return dates;
    }
  }
  const [yStr, mStr] = (monthStr || "").split("-");
  const y = parseInt(yStr || "2026", 10);
  const m = parseInt(mStr || "1", 10);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  for (let d = 1; d <= daysInMonth; d++) {
    dates.push(`${y}-${mm}-${String(d).padStart(2, "0")}`);
  }
  return dates;
}

/**
 * Resolves all Weekly Off dates (YYYY-MM-DD) for an employee in a payroll period
 * from explicit Swift Roster assignments first, falling back to the employee's assigned shift 7-day working schedule.
 */
export function getEmployeeWeekOffDates(
  emp: { id: string; name?: string; empCode?: string; shiftId?: string },
  company: Company | undefined,
  roster: any[] | undefined,
  monthStr: string,
  customRange?: { start?: string; end?: string }
): Set<string> {
  const periodDates = getPayrollPeriodDates(monthStr, customRange);
  const shifts = company?.shifts || [];
  const empShift = shifts.find((s) => s.id === emp?.shiftId) || shifts[0];
  const empRosterByDate = new Map<string, any>();

  (roster || []).forEach((r) => {
    if (!r || !r.date) return;
    const matches =
      r.employeeId === emp.id ||
      (emp.empCode && (r.empCode === emp.empCode || r.employeeId === emp.empCode)) ||
      (emp.name && r.employeeName === emp.name);
    if (!matches) return;
    const prev = empRosterByDate.get(r.date);
    if (!prev || (r.updatedAt && (!prev.updatedAt || r.updatedAt >= prev.updatedAt))) {
      empRosterByDate.set(r.date, r);
    }
  });

  const offDates = new Set<string>();
  for (const dateStr of periodDates) {
    const dow = new Date(dateStr + "T12:00:00Z").getUTCDay();
    const entry = empRosterByDate.get(dateStr);
    if (entry) {
      const isOff =
        entry.shiftId === "off" ||
        entry.shiftId === "OFF" ||
        entry.shiftId === "WEEKOFF" ||
        Boolean(entry.shiftName?.toLowerCase().includes("off"));
      if (isOff) {
        if (dow === 6 && isShiftWorkingDay(empShift, 6) && (!entry.shiftName || entry.shiftName === "Weekly Off")) {
          continue;
        }
        offDates.add(dateStr);
      }
    } else if (!isShiftWorkingDay(empShift, dow)) {
      offDates.add(dateStr);
    }
  }
  return offDates;
}

/**
 * Resolves all active Company/Branch Holidays (YYYY-MM-DD) applicable to an employee in a payroll period.
 */
export function getApplicableHolidayDates(
  emp: { branchId?: string; branchIds?: string[] } | undefined,
  holidays: any[] | undefined,
  monthStr: string,
  customRange?: { start?: string; end?: string }
): Set<string> {
  const periodSet = new Set(getPayrollPeriodDates(monthStr, customRange));
  const empBranches = new Set<string>();
  if (emp?.branchId) empBranches.add(emp.branchId);
  if (Array.isArray(emp?.branchIds)) emp.branchIds.forEach((b) => b && empBranches.add(b));

  const applicable = new Set<string>();
  (holidays || []).forEach((h) => {
    if (!h?.date || !periodSet.has(h.date)) return;
    if ((h as any).status === "inactive") return;
    const hBranches: string[] = Array.isArray(h.branchIds) ? h.branchIds : [];
    const branchApplies =
      hBranches.length === 0 ||
      hBranches.includes("all") ||
      (empBranches.size > 0 && hBranches.some((b) => empBranches.has(b)));
    if (branchApplies) {
      applicable.add(h.date);
    }
  });
  return applicable;
}

export interface PeriodPayDaysBreakdown {
  totalPeriodDays: number;
  rosterWeekOffDays: number;
  totalHolidayDays: number;
  nonOverlapHolidayDays: number;
  includeWeekOffSalary: boolean;
  includeHolidaySalary: boolean;
  weekOffDays: number;
  holidayDays: number;
  effectiveWeekOffCredit: number;
  effectiveHolidayCredit: number;
  baseDaysWorked: number;
  paidDays: number;
  defaultWorkingDays: number;
  expectedWorkingDays: number;
}

/**
 * Single source of truth for computing Paid Days, Week Off salary credits,
 * Holiday pay-day credits, and Expected Working Days denominator across
 * Monthly Payroll Register, Edit Payroll Modal, Payslips, and Excel Wage Register.
 */
export function computePeriodPayDaysBreakdown(opts: {
  emp: { id: string; name?: string; empCode?: string; shiftId?: string; branchId?: string; branchIds?: string[] };
  company: Company;
  roster?: any[];
  holidays?: any[];
  leaves?: any[];
  bridgedHolidayDates?: string[];
  bridgedPaidLeaveDays?: number;
  bridgedLopLeaveDays?: number;
  monthStr: string;
  customRange?: { start?: string; end?: string };
  rawPresentDays: number;
  daysLeave: number;
  hasApprovedPaidLeave: boolean;
  ov?: {
    daysWorked?: number;
    daysWorkedCustom?: boolean;
    weekOffDays?: number;
    includeWeekOffSalary?: boolean;
    includeSundaySalary?: boolean;
    sundayDays?: number;
    includeHolidaySalary?: boolean;
    holidayDays?: number;
  };
}): PeriodPayDaysBreakdown {
  const { emp, company, roster, holidays, leaves, monthStr, customRange, rawPresentDays, daysLeave, hasApprovedPaidLeave, ov = {} } = opts;
  const periodDates = getPayrollPeriodDates(monthStr, customRange);
  const periodSet = new Set(periodDates);
  const totalPeriodDays = Math.max(1, periodDates.length);

  const weekOffDateSet = getEmployeeWeekOffDates(emp, company, roster, monthStr, customRange);
  const holidayDateSet = getApplicableHolidayDates(emp, holidays, monthStr, customRange);

  let effectiveBridgedDates: string[] = Array.isArray(opts.bridgedHolidayDates) ? opts.bridgedHolidayDates : [];
  let effectiveBridgedPaid = opts.bridgedPaidLeaveDays ?? 0;
  let effectiveBridgedLop = opts.bridgedLopLeaveDays ?? 0;

  if (company?.sandwichHolidayLeaveEnabled) {
    if (effectiveBridgedDates.length === 0 && Array.isArray(leaves) && leaves.length > 0) {
      const bridgedEval = evaluateBridgedHolidayLeaves({
        company,
        emp: emp as any,
        leaves,
        holidays,
        roster,
        includePending: false,
      });
      const derivedDates: string[] = [];
      let derivedPaid = 0;
      let derivedLop = 0;
      bridgedEval.bridgedDates.forEach((info, d) => {
        if (!periodSet.has(d)) return;
        derivedDates.push(d);
        if (info.isLop) derivedLop += 1;
        else derivedPaid += 1;
      });
      effectiveBridgedDates = derivedDates;
      if (opts.bridgedPaidLeaveDays === undefined) effectiveBridgedPaid = derivedPaid;
      if (opts.bridgedLopLeaveDays === undefined) effectiveBridgedLop = derivedLop;
    }

    // Holidays counted as leave must NOT also receive free Holiday Pay credits
    effectiveBridgedDates.forEach((d) => {
      holidayDateSet.delete(d);
      if (company.sandwichIncludeWeekOffs) {
        weekOffDateSet.delete(d);
      }
    });
  }

  const rosterWeekOffDays = weekOffDateSet.size;
  const totalHolidayDays = holidayDateSet.size;

  const includeWeekOffSalary =
    ov.includeWeekOffSalary !== undefined
      ? Boolean(ov.includeWeekOffSalary)
      : ov.includeSundaySalary !== undefined
      ? Boolean(ov.includeSundaySalary)
      : Boolean(company.includeWeekOffSalary ?? company.includeSundaySalary);

  const includeHolidaySalary =
    ov.includeHolidaySalary !== undefined
      ? Boolean(ov.includeHolidaySalary)
      : Boolean(company.includeHolidaySalary);

  // Deduplicate holidays that fall on a Week Off when Week Offs are ALSO paid (prevents double-counting same date)
  const nonOverlapHolidayDays = includeWeekOffSalary
    ? Array.from(holidayDateSet).filter((d) => !weekOffDateSet.has(d)).length
    : totalHolidayDays;

  const weekOffDays =
    ov.weekOffDays !== undefined
      ? ov.weekOffDays
      : ov.sundayDays !== undefined
      ? ov.sundayDays
      : rosterWeekOffDays;

  const holidayDays =
    ov.holidayDays !== undefined
      ? ov.holidayDays
      : nonOverlapHolidayDays;

  const isWorkingOrOnLeave =
    rawPresentDays > 0 ||
    daysLeave > 0 ||
    (Boolean(ov.daysWorkedCustom) && (ov.daysWorked || 0) > 0);

  const effectiveWeekOffCredit = includeWeekOffSalary && isWorkingOrOnLeave ? weekOffDays : 0;
  const effectiveHolidayCredit = includeHolidaySalary && isWorkingOrOnLeave ? holidayDays : 0;

  const paidLeaveCredit = includeHolidaySalary
    ? daysLeave
    : Math.max(0, daysLeave - effectiveBridgedPaid);

  const baseDaysWorked =
    ov.daysWorkedCustom && ov.daysWorked !== undefined
      ? ov.daysWorked
      : Math.max(
          0,
          rawPresentDays +
            (hasApprovedPaidLeave ? paidLeaveCredit : 0) -
            (includeHolidaySalary ? 0 : effectiveBridgedLop)
        );

  const paidDays = baseDaysWorked + effectiveWeekOffCredit + effectiveHolidayCredit;

  const empShift = (company.shifts || []).find((s) => s.id === emp.shiftId);
  const scheduledWorkingDays = Math.max(1, totalPeriodDays - rosterWeekOffDays);
  const isCustomRange = Boolean(customRange?.start && customRange?.end);
  const defaultWorkingDays = isCustomRange
    ? scheduledWorkingDays
    : (empShift?.workingDaysPerMonth ?? company.workingDaysPerMonth ?? scheduledWorkingDays);

  const expectedWorkingDays = includeWeekOffSalary ? totalPeriodDays : defaultWorkingDays;

  return {
    totalPeriodDays,
    rosterWeekOffDays,
    totalHolidayDays,
    nonOverlapHolidayDays,
    includeWeekOffSalary,
    includeHolidaySalary,
    weekOffDays,
    holidayDays,
    effectiveWeekOffCredit,
    effectiveHolidayCredit,
    baseDaysWorked,
    paidDays,
    defaultWorkingDays,
    expectedWorkingDays,
  };
}
