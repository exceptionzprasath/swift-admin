const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'loan-repayments.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleExports = {};
new Function('exports', compiled)(moduleExports);

const employee = { id: 'employee-1', empCode: 'EMP001', name: 'Asha' };
const requests = [
  { employeeId: employee.id, category: 'loan', type: 'Salary Advance (Monthly)', status: 'Approved', amountOrDays: '₹15,000', date: '2026-12-05' },
  { employeeId: employee.id, category: 'loan', type: 'Hand Loan', status: 'Disbursed', amount: 6000, metadata: { tenorMonths: 3, startMonth: '2026-12' } },
  { employeeId: employee.id, category: 'loan', type: 'Hand Loan', status: 'Pending', amount: 9000 },
];

assert.deepEqual(moduleExports.approvedRepaymentsForMonth(requests, employee, '2026-12'), { loan: 2000, advance: 15000 });
assert.deepEqual(moduleExports.approvedRepaymentsForMonth(requests, employee, '2027-01'), { loan: 2000, advance: 0 });
assert.deepEqual(moduleExports.approvedRepaymentsForMonth(requests, employee, '2027-03'), { loan: 0, advance: 0 });
console.log('Approved loan and advance deductions match their payroll months.');
