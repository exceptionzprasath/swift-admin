import type { Employee, UnifiedRequest } from "./store";

function positiveNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function requestAmount(request: UnifiedRequest): number {
  const amount = positiveNumber(request.amount);
  if (amount) return amount;
  // Older admin requests stored only a formatted amountOrDays string.
  const firstNumber = String(request.amountOrDays || "").match(/[\d,]+(?:\.\d+)?/);
  return firstNumber ? positiveNumber(firstNumber[0].replace(/,/g, "")) : 0;
}

function tenorMonths(request: UnifiedRequest): number {
  const explicit = positiveNumber(request.metadata?.tenorMonths);
  if (explicit) return Math.max(1, Math.floor(explicit));
  const text = String(request.tenor || request.metadata?.tenor || request.amountOrDays || "");
  const match = text.match(/\b(\d+)\s*months?\b/i);
  return match ? Math.max(1, Number(match[1])) : 1;
}

export function approvedRepaymentsForMonth(
  requests: UnifiedRequest[],
  employee: Employee,
  month: string,
): { loan: number; advance: number } {
  let loan = 0;
  let advance = 0;
  const currentMonth = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

  for (const request of requests) {
    if (request.category !== "loan" && request.category !== "advance_loan") continue;
    if (!/^(approved|disbursed)$/i.test(String(request.status || ""))) continue;
    if (
      request.employeeId !== employee.id &&
      !(employee.empCode && request.empCode === employee.empCode) &&
      request.employeeName !== employee.name
    ) continue;

    const months = tenorMonths(request);
    const start = String(request.metadata?.startMonth || request.date || request.createdAt || "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(start)) {
      const startMonth = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7));
      if (currentMonth < startMonth || currentMonth >= startMonth + months) continue;
    }

    const emi = positiveNumber(request.metadata?.monthlyEmi) || Math.round(requestAmount(request) / months);
    const type = String(request.metadata?.loanType || request.type || "").toLowerCase();
    if (type.includes("advance")) advance += emi;
    else loan += emi;
  }

  return { loan, advance };
}
