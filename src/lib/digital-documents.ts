import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getBackendUrl, type Company, type Employee } from "./store";
import { computePayroll } from "./payroll";
import { numberToWordsIndian } from "./pdf";

function getActiveTenantId(): string {
  if (typeof window !== "undefined") {
    return localStorage.getItem("swift-active-tenant") || "superadmin";
  }
  return "superadmin";
}

// ============================================================
// Types for Digital Document Composer & Lifecycle
// ============================================================

export type LetterheadStyle = "uploaded" | "modern" | "classic" | "executive" | "minimal" | "custom_banner";
export type FooterStyle = "uploaded" | "standard" | "verification" | "split" | "custom";

export interface DocLetterheadConfig {
  enabled: boolean;
  style: LetterheadStyle;
  showLogo?: boolean;
  customLogoUrl?: string;
  customBannerUrl?: string;
  companyName?: string;
  tagline?: string;
  address?: string;
  contactInfo?: string;
  email?: string;
  phone?: string;
  website?: string;
  cin?: string;
  gstin?: string;
  headerRightText?: string;
  accentColor?: string;
}

export interface DocFooterConfig {
  enabled: boolean;
  style: FooterStyle;
  customBannerUrl?: string;
  customText?: string;
  showPageNumbers?: boolean;
  showConfidentialNotice?: boolean;
  showDigitalStamp?: boolean;
  confidentialText?: string;
  registeredOfficeText?: string;
}

export type DocumentTypePreset = {
  id: string;
  name: string;
  category: DocumentCategory;
  defaultSubject: string;
  description: string;
  templateBody: string;
  defaultApprovalMode: ApprovalMode;
  defaultApprovers: string[];
  defaultLetterhead?: DocLetterheadConfig;
  defaultFooter?: DocFooterConfig;
};

export type ApprovalMode = "sequential" | "all_must_approve" | "any_one";

export type ApprovalStepStatus = "pending" | "approved" | "rejected" | "forwarded" | "skipped";

export type ApproverCategory = "role" | "employee";

export interface ApprovalStepItem {
  id: string;
  category?: ApproverCategory;
  roleType?: string;
  approverRoleOrName: string;
  approverEmployeeIds?: string[];
  employeeSelectionMode?: "single" | "multiple" | "all";
  approverEmployeeId?: string;
  order: number;
  status: ApprovalStepStatus;
  requireSignature?: boolean;
  signatureDataUrl?: string;
  automationAction?: "manual" | "auto_approve" | "auto_decline";
  actedBy?: string;
  actedAt?: string;
  comment?: string;
}

/**
 * Organizational Hierarchy Priority Levels for Signatory Layout
 * 1: Recipient / Employee (Leftmost)
 * 2: Team Leader / Supervisor / Reporting Manager
 * 3: Department Head / Branch Manager / Factory Manager / Finance Head
 * 4: Human Resources (HR Executive, HR Manager, HR Head) (Middle)
 * 5: Executive Leadership (Director, MD, CEO, Super Admin, Authorized Signatory) (Rightmost)
 */
export const ORG_SIGNATORY_TIERS: Record<string, number> = {
  employee: 1,
  recipient: 1,
  "team leader": 2,
  "team lead": 2,
  supervisor: 2,
  "reporting manager": 2,
  "project manager": 2,
  "department head": 3,
  hod: 3,
  "branch manager": 3,
  "factory manager": 3,
  "finance head": 3,
  "finance manager": 3,
  cfo: 3,
  "hr executive": 4,
  "talent acquisition lead": 4,
  "hr manager": 4,
  "hr head": 4,
  "priya kumar": 4,
  "human resources": 4,
  hr: 4,
  director: 5,
  "managing director": 5,
  md: 5,
  ceo: 5,
  "super admin": 5,
  admin: 5,
  "authorized signatory": 5,
  "authorised signatory": 5,
};

export function isRecipientEmployeeStep(step?: Partial<ApprovalStepItem> | null): boolean {
  const rawRole = (step?.approverRoleOrName || "").toLowerCase().trim();
  const roleType = (step?.roleType || "").toLowerCase().trim();
  if (
    rawRole === "employee" ||
    rawRole === "recipient" ||
    rawRole.startsWith("employee:") ||
    rawRole.includes("recipient") ||
    rawRole.includes("selected employee") ||
    rawRole.includes("all employees")
  ) {
    return true;
  }
  if (step?.category === "employee" && (roleType === "employee" || roleType === "recipient")) {
    return true;
  }
  return false;
}

export function getSignatoryRank(roleOrName: string, category?: string, roleType?: string): number {
  const combined = `${roleOrName || ""} ${roleType || ""}`.toLowerCase();
  if (
    combined.trim() === "employee" ||
    combined.includes("recipient") ||
    (roleOrName || "").toLowerCase().startsWith("employee:") ||
    (category === "employee" && (roleType || "").toLowerCase() === "employee")
  ) {
    return 1;
  }
  if (
    combined.includes("founder") ||
    combined.includes("ceo") ||
    combined.includes("md") ||
    combined.includes("director") ||
    combined.includes("signatory") ||
    combined.includes("admin") ||
    combined.includes("president")
  ) {
    return 5;
  }
  if (combined.includes("hr") || combined.includes("human resources") || combined.includes("priya")) return 4;
  if (
    combined.includes("department") ||
    combined.includes("branch") ||
    combined.includes("factory") ||
    combined.includes("finance") ||
    combined.includes("cfo") ||
    combined.includes("hod")
  ) {
    return 3;
  }
  if (combined.includes("lead") || combined.includes("supervisor") || combined.includes("manager")) return 2;
  return 3;
}

export interface SignatorySlot {
  key: string;
  label: string;
  roleTitle: string;
  signerName: string;
  rank: number;
  positionGroup: "left" | "middle" | "right";
  dataUrl?: string;
  isEmployee?: boolean;
}

export function getOrderedSignatories(
  approvers: ApprovalStepItem[] | undefined,
  employeeName: string,
  companyName: string,
  docAssets?: {
    authorisedSignatoryDataUrl?: string;
    hrSignatureDataUrl?: string;
    mdSignatureDataUrl?: string;
    branchManagerSignatureDataUrl?: string;
    factoryManagerSignatureDataUrl?: string;
    companySealDataUrl?: string;
    [key: string]: any;
  }
): SignatorySlot[] {
  const slots: SignatorySlot[] = [];

  const activeApprovers = (approvers || []).filter((s) => s.requireSignature !== false);

  activeApprovers.forEach((step) => {
    const rawRole = step.approverRoleOrName || step.roleType || "Signatory";
    const isEmp = isRecipientEmployeeStep(step);
    const rank = isEmp ? 1 : getSignatoryRank(rawRole, step.category, step.roleType);
    const positionGroup: "left" | "middle" | "right" =
      isEmp ? "left" : rank <= 4 ? "middle" : "right";

    let dataUrl: string | undefined = step.signatureDataUrl;
    if (!dataUrl && !isEmp) {
      const lower = `${rawRole} ${step.roleType || ""}`.toLowerCase();
      if (lower.includes("hr") || lower.includes("human resources") || lower.includes("priya")) {
        dataUrl = docAssets?.hrSignatureDataUrl;
      } else if (lower.includes("branch")) {
        dataUrl = docAssets?.branchManagerSignatureDataUrl;
      } else if (lower.includes("factory")) {
        dataUrl = docAssets?.factoryManagerSignatureDataUrl;
      } else if (lower.includes("md") || lower.includes("director")) {
        dataUrl = docAssets?.mdSignatureDataUrl || docAssets?.authorisedSignatoryDataUrl;
      } else if (
        lower.includes("ceo") ||
        lower.includes("super admin") ||
        lower.includes("signatory") ||
        lower.includes("admin") ||
        lower.includes("founder")
      ) {
        dataUrl = docAssets?.authorisedSignatoryDataUrl;
      }
    }

    let cleanSignerName = rawRole;
    let cleanRoleTitle = step.roleType || rawRole;
    if (isEmp) {
      if (rawRole.toLowerCase().startsWith("employee:")) {
        cleanSignerName = rawRole.replace(/^employee:\s*/i, "").trim() || employeeName || "Employee Signature";
      } else if (rawRole.toLowerCase().includes("selected") || rawRole.toLowerCase().includes("all employees")) {
        cleanSignerName = employeeName || rawRole;
      } else {
        cleanSignerName = rawRole || employeeName || "Employee Signature";
      }
      cleanRoleTitle = "Recipient Acknowledgment";
    } else {
      cleanSignerName = rawRole || "Authorized Signatory";
      cleanRoleTitle = step.roleType || rawRole;
    }

    slots.push({
      key: step.id,
      label: isEmp ? "Employee Acceptance" : `For ${companyName || "SWIFT Technologies"}`,
      roleTitle: cleanRoleTitle,
      signerName: cleanSignerName,
      rank: isEmp ? 1 : rank,
      positionGroup,
      dataUrl,
      isEmployee: isEmp,
    });
  });

  const sorted = slots.sort((a, b) => a.rank - b.rank);
  if (docAssets?.authorisedSignatoryDataUrl && sorted.length >= 2) {
    const usingFallback = sorted.filter((s) => !s.isEmployee && s.dataUrl === docAssets.authorisedSignatoryDataUrl);
    if (usingFallback.length > 1) {
      for (let i = 0; i < usingFallback.length - 1; i++) {
        usingFallback[i].dataUrl = docAssets?.hrSignatureDataUrl || undefined;
      }
    }
  }
  return sorted;
}

export interface EscalationRule {
  enabled: boolean;
  delayDays: number;
  escalateTo: string;
  secondEscalationEnabled?: boolean;
  secondDelayDays?: number;
  secondEscalateTo?: string;
}

export interface DeliveryMethodConfig {
  channel: "email" | "app" | "both";
  recipientEmail: string;
  subject: string;
  ccEmail?: string;
}

export type DigitalDocumentStatus =
  | "DRAFT"
  | "SENT"
  | "PENDING_APPROVAL"
  | "PARTIALLY_APPROVED"
  | "APPROVED"
  | "REJECTED"
  | "PENDING_EMPLOYEE_ACTION"
  | "ACKNOWLEDGED"
  | "COMPLETED"
  | "CANCELLED"
  | "EXPIRED"
  | "OVERDUE";

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: string;
  action: string;
  details: string;
  type?: "create" | "update" | "send" | "approval" | "rejection" | "escalation" | "ack" | "status";
}

export interface DocumentVersionSnapshot {
  version: number;
  createdAt: string;
  createdBy: string;
  summary: string;
  content: string;
  tableData?: DocCustomTable | null;
  letterhead?: DocLetterheadConfig;
  footer?: DocFooterConfig;
  delivery: DeliveryMethodConfig;
  approvalMode: ApprovalMode;
  approvers: ApprovalStepItem[];
  includeCompanySeal?: boolean;
}

export interface DocCustomTable {
  id: string;
  headers: string[];
  rows: string[][];
  caption?: string;
}

export interface DigitalDocument {
  id: string;
  tenantId?: string;
  docNumber: string; // e.g., "SWIFT-DOC-2026-001"
  name: string;
  documentType: string;
  isCustomName: boolean;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  department: string;
  employeeEmail: string;

  // Rich Content
  contentHtml: string;
  tableData?: DocCustomTable | null;
  attachedImages?: { id: string; url: string; caption?: string; width?: number }[];

  // Letterhead & Footer Configuration
  letterhead?: DocLetterheadConfig;
  footer?: DocFooterConfig;

  // Delivery Config
  delivery: DeliveryMethodConfig;

  // Approval Config
  approvalRequired: boolean;
  canBeDownloaded?: boolean;
  approvalMode: ApprovalMode;
  approvers: ApprovalStepItem[];
  currentStepIndex: number;

  // Security & Seal
  includeCompanySeal?: boolean;
  companySealDataUrl?: string;

  // Escalation Config
  escalation: EscalationRule;

  // Status & Versioning
  status: DigitalDocumentStatus;
  currentVersion: number;
  versions: DocumentVersionSnapshot[];

  // Timeline & Audit
  auditLogs: AuditLogItem[];
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  completedAt?: string;
  employeeAcknowledgedAt?: string;
}

// ============================================================
// Standard Document Presets
// ============================================================

export const DOCUMENT_CATEGORIES = [
  "I. Onboarding",
  "II. After Completion of Probation",
  "III. Movement",
  "IV. Discipline",
  "V. Exit",
  "VI. Verification",
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number] | "Custom";

export const PRESET_DOCUMENTS: DocumentTypePreset[] = [
  // I. Onboarding
  {
    id: "doc-joining",
    name: "Joining Form",
    category: "I. Onboarding" as any,
    defaultSubject: "Employee Joining & Candidate Registration Form — {{employee_name}}",
    description: "Employee initial candidate registration, emergency contacts, and onboarding details form.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Reporting Manager"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<p style="text-align: center; font-size: 16px;"><strong>EMPLOYEE ONBOARDING & JOINING REGISTRATION FORM</strong></p>
<br/>
<p><strong>1. Personal & Employment Details:</strong></p>
<p>Candidate Full Name: <strong>{{employee_name}}</strong><br/>
Assigned Employee Code: <strong>{{emp_code}}</strong><br/>
Designation: <strong>{{designation}}</strong><br/>
Department: <strong>{{department}}</strong><br/>
Date of Joining: <strong>{{date_of_joining}}</strong><br/>
Work Location: <strong>{{company_address}}</strong><br/>
Reporting Authority: <strong>{{manager_name}}</strong></p>
<br/>
<p><strong>2. Undertaking & Acknowledgment:</strong></p>
<p>I hereby confirm that all information, certificates, and credentials submitted during onboarding are authentic and true to the best of my knowledge.</p>`,
  },
  {
    id: "offer_letter",
    name: "Offer Letter",
    category: "I. Onboarding" as any,
    defaultSubject: "Job Offer from {{company_name}} — {{designation}}",
    description: "Pre-joining formal job offer outlining CTC, benefits, and joining timelines.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Reporting Manager", "Department Head", "Finance Manager", "Authorized Signatory"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<p>Ref: <strong>{{reference_no}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong>,</p>
<p>We are delighted to extend an offer of employment for the position of <strong>{{designation}}</strong> in the <strong>{{department}}</strong> Department at <strong>{{company_name}}</strong>.</p>
<br/>
<p>Your proposed date of joining will be <strong>{{date_of_joining}}</strong>. Your annual Cost to Company (CTC) will be <strong>{{salary}}</strong>.</p>
<br/>
<p>Please review the offer details and return a signed copy acknowledging your acceptance within five (5) business days.</p>
<br/>
<p>We look forward to welcoming you to our team.</p>`,
  },
  {
    id: "appointment_letter",
    name: "Appointment Letter",
    category: "I. Onboarding" as any,
    defaultSubject: "Formal Appointment Letter — {{employee_name}} ({{emp_code}})",
    description: "Official employment contract and appointment letter with compensation details, role overview, and terms.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Authorized Signatory"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<p>Ref: <strong>{{reference_no}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong>,</p>
<p>With reference to your application and subsequent interviews, we are pleased to appoint you as <strong>{{designation}}</strong> in the <strong>{{department}}</strong> department at <strong>{{company_name}}</strong> with effect from <strong>{{date_of_joining}}</strong>.</p>
<br/>
<p>Your Employee Identification Number is <strong>{{emp_code}}</strong>. You will be reporting directly to <strong>{{manager_name}}</strong>. Your annual Cost to Company (CTC) is structured as <strong>{{salary}}</strong>.</p>
<br/>
<h3>Key Terms and Conditions:</h3>
<ol>
  <li><strong>Probation Period:</strong> You will be on probation for a period of six (6) months from your joining date. Confirmation of services is subject to satisfactory performance.</li>
  <li><strong>Working Hours & Location:</strong> Your base location will be {{company_address}}. Operating hours are 9:00 AM to 6:00 PM (Monday through Friday).</li>
  <li><strong>Confidentiality:</strong> You shall maintain strict confidentiality regarding all proprietary information, client data, and company processes.</li>
</ol>
<br/>
<p>The detailed compensation structure is annexed in the table below.</p>`,
  },
  {
    id: "nda_agreement",
    name: "NDA",
    category: "I. Onboarding" as any,
    defaultSubject: "Non-Disclosure Agreement (NDA) — {{employee_name}}",
    description: "Non-disclosure agreement for intellectual property and confidentiality protection.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Authorized Signatory"],
    templateBody: `<p style="text-align: center;"><strong>NON-DISCLOSURE & CONFIDENTIALITY AGREEMENT</strong></p>
<br/>
<p>I, <strong>{{employee_name}}</strong> (Employee Code: <strong>{{emp_code}}</strong>), employed as <strong>{{designation}}</strong> at <strong>{{company_name}}</strong>, hereby covenant and agree to maintain absolute confidentiality regarding company data, trade secrets, software source code, client records, and proprietary know-how.</p>
<br/>
<ol>
  <li><strong>Confidentiality:</strong> All technical, financial, and operational information shall remain strictly confidential during and after employment tenure.</li>
  <li><strong>IP Assignment:</strong> All work products, code, and inventions created during employment belong solely to {{company_name}}.</li>
</ol>`,
  },
  {
    id: "doc-code-conduct",
    name: "Employee Code of Conduct & Workplace Ethics",
    category: "I. Onboarding" as any,
    defaultSubject: "Code of Conduct & Workplace Ethics Acknowledgment — {{employee_name}}",
    description: "Company policy compliance, ethical conduct, and workplace guidelines acknowledgment.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager"],
    templateBody: `<p style="text-align: center;"><strong>EMPLOYEE CODE OF CONDUCT & WORKPLACE ETHICS POLICY</strong></p>
<br/>
<p>This policy outlines the principles and standards of integrity expected of all employees at <strong>{{company_name}}</strong>.</p>
<br/>
<p>Employee: <strong>{{employee_name}}</strong> ({{emp_code}})<br/>
Designation: <strong>{{designation}}</strong> — {{department}}</p>
<br/>
<p>By signing this undertaking, you acknowledge adherence to anti-harassment, data security, professional conduct, conflict of interest, and equal opportunity standards.</p>`,
  },
  {
    id: "doc-asset-handover",
    name: "Asset Handover Forms",
    category: "I. Onboarding" as any,
    defaultSubject: "IT Asset & Hardware Handover Form — {{employee_name}}",
    description: "Asset and hardware handover acknowledgment form.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["IT / Admin Manager", "Reporting Manager"],
    templateBody: `<p style="text-align: center;"><strong>COMPANY ASSET & EQUIPMENT HANDOVER ACKNOWLEDGMENT</strong></p>
<br/>
<p>Date: <strong>{{current_date}}</strong></p>
<p>Employee: <strong>{{employee_name}}</strong> ({{emp_code}}) | Designation: <strong>{{designation}}</strong></p>
<br/>
<p>The following company assets have been provisioned in working condition for official use:</p>
<ul>
  <li>Laptop / Workstation (Serial / Tag: SW-LT-{{emp_code}})</li>
  <li>Security Access Keycard & Email Account Credentials</li>
  <li>Official Accessories & Peripherals</li>
</ul>`,
  },

  // II. After Completion of Probation
  {
    id: "doc-prob-confirm",
    name: "Probation Confirmation Letter",
    category: "II. After Completion of Probation" as any,
    defaultSubject: "Confirmation of Employment Services — {{employee_name}}",
    description: "Formal letter confirming successful completion of employee probation period.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["Reporting Manager", "HR Manager", "Authorized Signatory"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong> ({{emp_code}}),</p>
<p>Consequent to the review of your performance during your probation period, management is pleased to confirm your services as a permanent employee in the position of <strong>{{designation}}</strong> in the <strong>{{department}}</strong> Department at <strong>{{company_name}}</strong> with effect from <strong>{{current_date}}</strong>.</p>
<br/>
<p>All other terms and conditions of your employment as outlined in your original Appointment Letter continue to remain in effect.</p>
<br/>
<p>We appreciate your valuable contribution and look forward to your continued success with our organization.</p>`,
  },
  {
    id: "doc-prob-ext",
    name: "Probation Extension Letter",
    category: "II. After Completion of Probation" as any,
    defaultSubject: "Probation Period Extension Notice — {{employee_name}}",
    description: "Notice informing extension of probation period with specific performance milestones.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["Reporting Manager", "HR Manager"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong> ({{emp_code}}),</p>
<p>This is with reference to the evaluation of your performance during your probationary period with <strong>{{company_name}}</strong>.</p>
<br/>
<p>Following a review with your reporting authority, management has decided to extend your probation period by an additional three (3) months to enable further observation and achievement of assigned milestones.</p>`,
  },

  // III. Movement
  {
    id: "doc-transfer",
    name: "Transfer Letter",
    category: "III. Movement" as any,
    defaultSubject: "Official Transfer / Branch Relocation Letter — {{employee_name}}",
    description: "Official relocation or inter-department branch transfer letter.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["Department Head", "HR Manager"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong> ({{emp_code}}),</p>
<p>We wish to inform you that in accordance with operational requirements, you are being transferred from your current unit to the <strong>{{department}}</strong> department effective from <strong>{{effective_date}}</strong>.</p>
<br/>
<p>You are requested to report to <strong>{{manager_name}}</strong> on the effective date.</p>`,
  },
  {
    id: "promotion_letter",
    name: "Promotion Letter",
    category: "III. Movement" as any,
    defaultSubject: "Congratulations on Your Promotion — {{employee_name}}",
    description: "Role elevation, designation advancement, and revised responsibility letter.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["Department Head", "HR Manager", "Authorized Signatory"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong>,</p>
<p>In recognition of your exceptional performance, leadership, and contribution to <strong>{{company_name}}</strong>, we are delighted to promote you to the position of <strong>{{designation}}</strong> effective <strong>{{current_date}}</strong>.</p>
<br/>
<p>Your revised annual compensation package will be <strong>{{salary}}</strong>. Your dedication has been instrumental to the success of the <strong>{{department}}</strong> department.</p>
<br/>
<p>Please accept our heartiest congratulations on this well-deserved achievement.</p>`,
  },
  {
    id: "doc-increment",
    name: "Increment / Compensation Revision Letter",
    category: "III. Movement" as any,
    defaultSubject: "Annual Salary Revision & Appraisal Increment — {{employee_name}}",
    description: "Annual salary revision and appraisal increment confirmation letter.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Finance Manager", "Authorized Signatory"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong> ({{emp_code}}),</p>
<p>We take this opportunity to thank you for your contributions toward the success of <strong>{{company_name}}</strong> during the past financial year.</p>
<br/>
<p>In appreciation of your efforts, management is pleased to revise your annual Cost to Company (CTC) to <strong>{{salary}}</strong> effective from <strong>{{effective_date}}</strong>.</p>`,
  },

  // IV. Discipline
  {
    id: "doc-show-cause",
    name: "Show Cause Notice",
    category: "IV. Discipline" as any,
    defaultSubject: "Show Cause Notice — Request for Explanation — {{emp_code}}",
    description: "Formal notice demanding explanation for policy or attendance violations.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Compliance / Legal Head"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<p><strong>CONFIDENTIAL & URGENT</strong></p>
<br/>
<p>To: <strong>{{employee_name}}</strong> ({{emp_code}})<br/>
Designation: <strong>{{designation}}</strong> — {{department}}</p>
<br/>
<p>It has been brought to the notice of the management that you have failed to comply with company standard policies. You are hereby called upon to show cause in writing within forty-eight (48) hours of receipt of this notice as to why disciplinary action should not be initiated against you.</p>`,
  },
  {
    id: "warning_letter",
    name: "Warning Letter",
    category: "IV. Discipline" as any,
    defaultSubject: "Official Notice / Written Warning — {{emp_code}}",
    description: "Formal disciplinary notice regarding conduct, attendance, or policy violations.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["Reporting Manager", "HR Manager"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<p><strong>CONFIDENTIAL & STRICTLY PRIVATE</strong></p>
<br/>
<p>To: <strong>{{employee_name}}</strong> ({{emp_code}})<br/>
Designation: <strong>{{designation}}</strong> — {{department}}</p>
<br/>
<p>Dear {{employee_name}},</p>
<p>This letter serves as a formal written warning regarding recent concerns concerning adherence to workplace standards and attendance policies at <strong>{{company_name}}</strong>.</p>
<br/>
<p>You are advised to correct the deficiencies immediately. Failure to adhere to standards may lead to further disciplinary measures.</p>`,
  },

  // V. Exit
  {
    id: "doc-relieve",
    name: "Relieving Letter",
    category: "V. Exit" as any,
    defaultSubject: "Relieving Letter — {{employee_name}} ({{emp_code}})",
    description: "Exit relieving letter upon clearance of handovers and dues.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Department Head", "Authorized Signatory"],
    templateBody: `<p>Date: <strong>{{current_date}}</strong></p>
<br/>
<p>Dear <strong>{{employee_name}}</strong> ({{emp_code}}),</p>
<p>This has reference to your resignation letter. We would like to confirm that your resignation has been accepted and you are relieved from the services of <strong>{{company_name}}</strong> as of the close of business hours on <strong>{{current_date}}</strong>.</p>
<br/>
<p>All company dues and handovers have been cleared in full. We thank you for your contributions and wish you all the best for your future endeavors.</p>`,
  },
  {
    id: "experience_certificate",
    name: "Experience Letter / Certificate",
    category: "V. Exit" as any,
    defaultSubject: "Experience Certificate & Relieving Confirmation — {{employee_name}}",
    description: "Formal service experience certificate with designation and tenure.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager", "Authorized Signatory"],
    templateBody: `<p style="text-align: center;"><strong>EXPERIENCE & SERVICE CERTIFICATE</strong></p>
<p style="text-align: center;">Date: {{current_date}}</p>
<br/>
<p>This is to certify that <strong>{{employee_name}}</strong> was employed with <strong>{{company_name}}</strong> from <strong>{{date_of_joining}}</strong> to <strong>{{current_date}}</strong>.</p>
<br/>
<p>During their tenure, they held the position of <strong>{{designation}}</strong> in the <strong>{{department}}</strong> department. During their service, we found them to be dedicated, sincere, and professional.</p>
<br/>
<p>They have been relieved of all duties following proper clearance of company assets. We wish them success in their future endeavors.</p>`,
  },

  // VI. Verification
  {
    id: "doc-emp-verif",
    name: "Employment Verification Letter",
    category: "VI. Verification" as any,
    defaultSubject: "Employment Verification Certificate — {{employee_name}}",
    description: "Background verification request response letter.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Manager"],
    templateBody: `<p style="text-align: center;"><strong>TO WHOMSOEVER IT MAY CONCERN</strong></p>
<p style="text-align: center;">Date: {{current_date}}</p>
<br/>
<p>This is to certify that <strong>{{employee_name}}</strong> (Employee Code: <strong>{{emp_code}}</strong>) is currently employed with <strong>{{company_name}}</strong> as <strong>{{designation}}</strong> in the <strong>{{department}}</strong> Department since <strong>{{date_of_joining}}</strong>.</p>
<br/>
<p>This letter is issued upon the request of the employee for verification purposes.</p>`,
  },
  {
    id: "salary_certificate",
    name: "Salary Certificate / NOC",
    category: "VI. Verification" as any,
    defaultSubject: "Salary Certificate & NOC — {{employee_name}}",
    description: "Income verification certificate for banking or visa requests.",
    defaultApprovalMode: "sequential",
    defaultApprovers: ["HR Operations Manager", "Finance Lead"],
    templateBody: `<p style="text-align: center;"><strong>TO WHOMSOEVER IT MAY CONCERN</strong></p>
<p style="text-align: center;">Date: {{current_date}}</p>
<br/>
<p>This is to certify that <strong>{{employee_name}}</strong> (Employee ID: <strong>{{emp_code}}</strong>) is a permanent, full-time employee of <strong>{{company_name}}</strong>, currently designated as <strong>{{designation}}</strong> in the <strong>{{department}}</strong> department.</p>
<br/>
<p>They have been working with our organization since <strong>{{date_of_joining}}</strong>. Their current gross remuneration is <strong>{{salary}}</strong> per annum.</p>
<br/>
<p>This certificate is issued upon the specific request of the employee for verification purposes without any financial liability on the part of the issuing company.</p>`,
  },
];

// ============================================================
// Dynamic Variables List & Resolver
// ============================================================

export type DynamicFieldCategory =
  | "Employee Details"
  | "Employment Details"
  | "Company Details"
  | "Salary Details"
  | "Document Details"
  | "Exit Details"
  | "Signature Details"
  | "Additional Options"
  | "F&F Additions"
  | "F&F Deductions";

export interface DynamicFieldDef {
  tag: string;
  label: string;
  category: DynamicFieldCategory;
  sampleValue: string;
}

export const DYNAMIC_FIELD_CATEGORIES: DynamicFieldCategory[] = [
  "Employee Details",
  "Employment Details",
  "Company Details",
  "Salary Details",
  "Document Details",
  "Exit Details",
  "Signature Details",
  "Additional Options",
  "F&F Additions",
  "F&F Deductions",
];

export const DYNAMIC_FIELDS: DynamicFieldDef[] = [
  // 1. Employee Details
  { tag: "{{employee_name}}", label: "Employee Name", category: "Employee Details", sampleValue: "Jawahar Kumar" },
  { tag: "{{emp_code}}", label: "Employee ID", category: "Employee Details", sampleValue: "EMP-1024" },
  { tag: "{{father_name}}", label: "Father's Name", category: "Employee Details", sampleValue: "Rajendran K." },
  { tag: "{{date_of_birth}}", label: "Date of Birth", category: "Employee Details", sampleValue: "15 May 1996" },
  { tag: "{{gender}}", label: "Gender", category: "Employee Details", sampleValue: "Male" },
  { tag: "{{employee_phone}}", label: "Mobile Number", category: "Employee Details", sampleValue: "+91 98765 43210" },
  { tag: "{{employee_email}}", label: "Email ID", category: "Employee Details", sampleValue: "jawahar.k@swift.io" },
  { tag: "{{employee_address}}", label: "Employee Address", category: "Employee Details", sampleValue: "Flat 402, Green Meadows, Chennai" },

  // 2. Employment Details
  { tag: "{{department}}", label: "Department", category: "Employment Details", sampleValue: "Sales & Marketing" },
  { tag: "{{designation}}", label: "Designation", category: "Employment Details", sampleValue: "Business Development Manager" },
  { tag: "{{employee_type}}", label: "Employee Type", category: "Employment Details", sampleValue: "Full-Time Regular" },
  { tag: "{{date_of_joining}}", label: "Date of Joining", category: "Employment Details", sampleValue: "01 Oct 2024" },
  { tag: "{{confirmation_date}}", label: "Confirmation Date", category: "Employment Details", sampleValue: "01 Apr 2025" },
  { tag: "{{probation_period}}", label: "Probation Period", category: "Employment Details", sampleValue: "6 Months" },
  { tag: "{{manager_name}}", label: "Reporting Manager", category: "Employment Details", sampleValue: "Arunachalam S." },
  { tag: "{{branch_name}}", label: "Branch Name", category: "Employment Details", sampleValue: "Head Office" },

  // 3. Company Details
  { tag: "{{company_name}}", label: "Company Name", category: "Company Details", sampleValue: "SWIFT Technologies Pvt. Ltd." },
  { tag: "{{company_address}}", label: "Company Address", category: "Company Details", sampleValue: "Block 4, Tech Park, Chennai 600096" },
  { tag: "{{company_logo}}", label: "Company Logo", category: "Company Details", sampleValue: "[Company Logo]" },
  { tag: "{{company_email}}", label: "Company Email", category: "Company Details", sampleValue: "hr@swift-technologies.com" },
  { tag: "{{company_phone}}", label: "Company Phone", category: "Company Details", sampleValue: "+91 44 2876 5400" },

  // 4. Salary Details
  { tag: "{{basic_salary}}", label: "Basic Salary", category: "Salary Details", sampleValue: "₹ 25,000" },
  { tag: "{{hra}}", label: "HRA", category: "Salary Details", sampleValue: "₹ 12,500" },
  { tag: "{{da}}", label: "DA", category: "Salary Details", sampleValue: "₹ 5,000" },
  { tag: "{{other_allowances}}", label: "Other Allowances", category: "Salary Details", sampleValue: "₹ 20,000" },
  { tag: "{{gross_salary}}", label: "Gross Salary", category: "Salary Details", sampleValue: "₹ 62,500" },
  { tag: "{{salary}}", label: "CTC (Annual Salary / CTC)", category: "Salary Details", sampleValue: "₹ 7,50,000" },
  { tag: "{{net_salary}}", label: "Net Salary", category: "Salary Details", sampleValue: "₹ 58,400" },
  { tag: "{{salary_in_words}}", label: "Salary in Words", category: "Salary Details", sampleValue: "Rupees Seven Lakh Fifty Thousand Only" },
  { tag: "{{increment_amount}}", label: "Increment Amount", category: "Salary Details", sampleValue: "₹ 5,000" },
  { tag: "{{revised_salary}}", label: "Revised Salary", category: "Salary Details", sampleValue: "₹ 67,500" },

  // 5. Document Details
  { tag: "{{document_date}}", label: "Document Date", category: "Document Details", sampleValue: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" }) },
  { tag: "{{reference_no}}", label: "Document Number", category: "Document Details", sampleValue: "SWIFT/HR/2026/DOC-482" },
  { tag: "{{effective_date}}", label: "Effective Date", category: "Document Details", sampleValue: "01 October 2026" },

  // 6. Exit Details
  { tag: "{{last_working_date}}", label: "Last Working Date", category: "Exit Details", sampleValue: "31 December 2026" },
  { tag: "{{relieving_date}}", label: "Relieving Date", category: "Exit Details", sampleValue: "31 December 2026" },
  { tag: "{{notice_period}}", label: "Notice Period", category: "Exit Details", sampleValue: "30 Days" },

  // 7. Signature Details
  { tag: "{{hr_name}}", label: "HR Name", category: "Signature Details", sampleValue: "Priya Darshini" },
  { tag: "{{hr_designation}}", label: "HR Designation", category: "Signature Details", sampleValue: "Head of Human Resources" },
  { tag: "{{manager_name}}", label: "Manager Name", category: "Signature Details", sampleValue: "Arunachalam S." },
  { tag: "{{authorized_signature}}", label: "Authorized Signature", category: "Signature Details", sampleValue: "Director — Human Resources" },
  { tag: "{{company_seal}}", label: "Company Seal", category: "Signature Details", sampleValue: "[Official Company Seal]" },

  // 8. Additional Options
  { tag: "{{current_date}}", label: "Current Date", category: "Additional Options", sampleValue: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" }) },
  { tag: "{{current_month}}", label: "Current Month", category: "Additional Options", sampleValue: new Date().toLocaleDateString("en-IN", { month: "long" }) },
  { tag: "{{current_year}}", label: "Current Year", category: "Additional Options", sampleValue: String(new Date().getFullYear()) },
  { tag: "{{employee_photo}}", label: "Employee Photo", category: "Additional Options", sampleValue: "[Employee Photo]" },
  { tag: "{{work_location}}", label: "Work Location", category: "Additional Options", sampleValue: "Chennai, Tamil Nadu" },
  { tag: "{{shift_name}}", label: "Shift Name", category: "Additional Options", sampleValue: "General Shift (09:00 - 18:00)" },
  { tag: "{{weekly_off}}", label: "Weekly Off", category: "Additional Options", sampleValue: "Sunday" },
  { tag: "{{leave_balance}}", label: "Leave Balance", category: "Additional Options", sampleValue: "CL: 10 | SL: 8 | EL: 15" },
  { tag: "{{total_working_days}}", label: "Total Working Days", category: "Additional Options", sampleValue: "26" },
  { tag: "{{bank_details}}", label: "Bank Details", category: "Additional Options", sampleValue: "HDFC Bank · A/C XXXX1234 · IFSC HDFC0000123" },
  { tag: "{{aadhaar_number}}", label: "Aadhaar Number", category: "Additional Options", sampleValue: "XXXX XXXX 9012" },

  // 9. Full & Final Settlement — Additions
  { tag: "{{fnf_leave_encashment_amount}}", label: "1. Leave Encashment Amount", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_pending_incentives}}", label: "2. Pending Incentives", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_bonus_amount}}", label: "3. Bonus Amount", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_overtime_amount}}", label: "4. Overtime Amount", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_arrears_amount}}", label: "5. Arrears Amount", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_comp_off_encashment}}", label: "6. Compensatory Off Encashment", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_gratuity_amount}}", label: "7. Gratuity Amount", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_reimbursement_amount}}", label: "8. Reimbursement Amount", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_pending_commission}}", label: "9. Pending Commission", category: "F&F Additions", sampleValue: "₹ 0" },
  { tag: "{{fnf_other_payable_amount}}", label: "10. Other Payable Amount", category: "F&F Additions", sampleValue: "₹ 0" },

  // 10. Full & Final Settlement — Deductions
  { tag: "{{fnf_notice_period_recovery}}", label: "1. Notice Period Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_salary_advance_recovery}}", label: "2. Salary Advance Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_loan_recovery}}", label: "3. Loan Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_loss_of_pay_deduction}}", label: "4. Loss of Pay Deduction", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_unserved_notice_period_deduction}}", label: "5. Unserved Notice Period Deduction", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_excess_leave_taken_recovery}}", label: "6. Excess Leave Taken Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_asset_damage_recovery}}", label: "7. Asset Damage Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_property_non_return_recovery}}", label: "8. Company Property Non-Return Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_pending_expense_recovery}}", label: "9. Pending Expense Recovery", category: "F&F Deductions", sampleValue: "₹ 0" },
  { tag: "{{fnf_other_deductions}}", label: "10. Other Deductions", category: "F&F Deductions", sampleValue: "₹ 0" },
];

export function resolveDocumentTags(
  template: string,
  employee?: Partial<Employee> | null,
  company?: Partial<Company> | null,
  extraVars?: Record<string, string>,
  docAssets?: any
): string {
  if (!template) return "";

  const now = new Date();
  const nowStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
  const currentMonth = now.toLocaleDateString("en-IN", { month: "long" });
  const currentYear = String(now.getFullYear());

  // Salary calculation
  const baseSalary = Number((employee as any)?.fixedSalary ?? (employee as any)?.basic ?? (employee as any)?.salary ?? 0);
  let basicAmt = Math.round(baseSalary * 0.4);
  let hraAmt = Math.round(baseSalary * 0.25);
  let daAmt = Math.round(baseSalary * 0.1);
  let otherAllowAmt = Math.max(0, baseSalary - basicAmt - hraAmt - daAmt);
  let grossAmt = baseSalary;
  let netAmt = baseSalary;
  let annualCTCAmt = baseSalary * 12;

  if (employee && company) {
    try {
      const p = computePayroll({
        company: company as Company,
        employee: employee as Employee,
        daysWorked: company.workingDaysPerMonth || 26,
        otHours: 0,
        incentive: 0,
        shiftDays: 0,
        loan: 0,
        advance: 0,
        bonus: 0,
      });
      const findEarning = (id: string) => p.earningsList?.find((e) => e.id === id)?.amount;
      basicAmt = findEarning("basic") ?? basicAmt;
      hraAmt = findEarning("hra") ?? hraAmt;
      daAmt = findEarning("da") ?? daAmt;
      const knownSum = basicAmt + hraAmt + daAmt;
      otherAllowAmt = Math.max(0, (p.gross || baseSalary) - knownSum);
      grossAmt = p.gross || baseSalary;
      netAmt = p.net || baseSalary;
      annualCTCAmt = p.annualCTC || grossAmt * 12;
    } catch {
      // Fallback to proportional breakdown above
    }
  } else if (baseSalary <= 0) {
    basicAmt = 25000;
    hraAmt = 12500;
    daAmt = 5000;
    otherAllowAmt = 20000;
    grossAmt = 62500;
    netAmt = 58400;
    annualCTCAmt = 750000;
  }

  const fmtInr = (amt: number) => `₹ ${Math.round(amt).toLocaleString("en-IN")}`;

  // Branch & location resolution
  const branches = Array.isArray(company?.branches) ? company.branches : [];
  const matchedBranch =
    branches.find((b) => b.id === employee?.branchId) ||
    branches.find((b) => b.isHead) ||
    branches[0];
  const branchName = matchedBranch?.name || (employee as any)?.branch || "Head Office";
  const workLocation =
    matchedBranch?.city && matchedBranch?.state
      ? `${matchedBranch.city}, ${matchedBranch.state}`
      : matchedBranch?.address || branchName;

  // Shift & weekly off resolution
  const shifts = Array.isArray(company?.shifts) ? company.shifts : [];
  const matchedShift = shifts.find((s) => s.id === employee?.shiftId || s.name === employee?.shiftId);
  const shiftName =
    (employee as any)?.shift ||
    (matchedShift ? `${matchedShift.name} (${matchedShift.start} - ${matchedShift.end})` : "General Shift (09:00 - 18:00)");
  const weeklyOff =
    Array.isArray(matchedBranch?.weeklyOff) && matchedBranch.weeklyOff.length > 0
      ? matchedBranch.weeklyOff.join(", ")
      : "Sunday";

  // Leave balance & bank resolution
  const lb = (employee as any)?.leaveBalances || {};
  const leaveBalance = `CL: ${lb.CL ?? 10} | SL: ${lb.SL ?? 8} | EL: ${lb.EL ?? 15}`;
  const bankDetails = [
    (employee as any)?.bankName,
    (employee as any)?.bankAcc ? `A/C ${(employee as any).bankAcc}` : "",
    (employee as any)?.bankIfsc ? `IFSC ${(employee as any).bankIfsc}` : "",
  ]
    .filter(Boolean)
    .join(" · ") || "-";

  // Images (Logo, Photo, Signature, Seal)
  const logoSrc = docAssets?.logoDataUrl || (company as any)?.logoDataUrl || "";
  const companyLogoHtml = logoSrc
    ? `<img src="${logoSrc}" alt="Company Logo" style="max-height:56px;max-width:160px;object-fit:contain;vertical-align:middle;" />`
    : `[${company?.name || "Company"} Logo]`;

  const photoSrc = (employee as any)?.photoDataUrl || "";
  const employeePhotoHtml = photoSrc
    ? `<img src="${photoSrc}" alt="Employee Photo" style="height:72px;width:72px;border-radius:8px;object-fit:cover;border:1px solid #cbd5e1;" />`
    : "[Employee Photo]";

  const authSigSrc = docAssets?.hrSignatureDataUrl || docAssets?.ceoSignatureDataUrl || "";
  const authSigLabel = (company as any)?.authorizedSignatory || "Director — Human Resources";
  const authorizedSignatureHtml = authSigSrc
    ? `<img src="${authSigSrc}" alt="Authorized Signature" style="max-height:48px;max-width:160px;object-fit:contain;" />`
    : authSigLabel;

  const sealSrc = docAssets?.sealDataUrl || "";
  const companySealHtml = sealSrc
    ? `<img src="${sealSrc}" alt="Company Seal" style="max-height:68px;max-width:68px;object-fit:contain;" />`
    : `[${company?.name || "Company"} Seal]`;

  const refNo = extraVars?.reference_no || `SWIFT/HR/${currentYear}/DOC-0${Math.floor(100 + Math.random() * 899)}`;
  const rawFnf = (employee as any)?.fnf || {};

  const replacements: Record<string, string> = {
    // Employee Details
    "{{employee_name}}": employee?.name || "Jawahar Kumar",
    "{{name}}": employee?.name || "Jawahar Kumar",
    "{{emp_code}}": employee?.empCode || "EMP-1024",
    "{{empCode}}": employee?.empCode || "EMP-1024",
    "{{employee_code}}": employee?.empCode || "EMP-1024",
    "{{father_name}}": (employee as any)?.fatherName || "-",
    "{{date_of_birth}}": (employee as any)?.dob || "-",
    "{{gender}}": (employee as any)?.gender ? String((employee as any).gender).replace(/^\w/, (c) => c.toUpperCase()) : "-",
    "{{employee_phone}}": employee?.phone || "+91 98765 43210",
    "{{mobile_number}}": employee?.phone || "+91 98765 43210",
    "{{employee_email}}": employee?.email || "jawahar.k@swift.io",
    "{{employee_address}}": (employee as any)?.address || (employee as any)?.currentAddress || (employee as any)?.addressLine1 || "-",

    // Employment Details
    "{{department}}": employee?.department || "Sales",
    "{{designation}}": employee?.designation || "Business Development Manager",
    "{{employee_type}}": (employee as any)?.employmentType
      ? String((employee as any).employmentType).replace(/^\w/, (c) => c.toUpperCase())
      : "Full-Time Regular",
    "{{date_of_joining}}": employee?.doj || (employee as any)?.joiningDate || "01 Oct 2024",
    "{{doj}}": employee?.doj || (employee as any)?.joiningDate || "01 Oct 2024",
    "{{confirmation_date}}": (employee as any)?.eligibleDate || "-",
    "{{probation_period}}": (employee as any)?.probationDate || "6 Months",
    "{{manager_name}}": (employee as any)?.reportingManager || "Arunachalam S.",
    "{{branch_name}}": branchName,

    // Company Details
    "{{company_name}}": company?.legalName || company?.name || "SWIFT Technologies Pvt. Ltd.",
    "{{company}}": company?.name || "SWIFT Technologies Pvt. Ltd.",
    "{{company_address}}": company?.address || "Tower B, Silicon Heights, OMR, Chennai - 600096",
    "{{company_logo}}": companyLogoHtml,
    "{{company_email}}": company?.email || "hr@swift-technologies.com",
    "{{company_phone}}": company?.phone || "+91 44 2876 5400",

    // Salary Details
    "{{basic_salary}}": fmtInr(basicAmt),
    "{{hra}}": fmtInr(hraAmt),
    "{{da}}": fmtInr(daAmt),
    "{{other_allowances}}": fmtInr(otherAllowAmt),
    "{{gross_salary}}": fmtInr(grossAmt),
    "{{gross}}": fmtInr(grossAmt),
    "{{salary}}": fmtInr(annualCTCAmt),
    "{{ctc}}": fmtInr(annualCTCAmt),
    "{{annualCTC}}": fmtInr(annualCTCAmt),
    "{{net_salary}}": fmtInr(netAmt),
    "{{salary_in_words}}": numberToWordsIndian(annualCTCAmt),
    "{{increment_amount}}": fmtInr(Math.round(grossAmt * 0.1)),
    "{{revised_salary}}": fmtInr(Math.round(grossAmt * 1.1)),

    // Document Details
    "{{document_date}}": extraVars?.document_date || nowStr,
    "{{document_number}}": refNo,
    "{{reference_no}}": refNo,
    "{{effective_date}}": extraVars?.effective_date || nowStr,

    // Exit Details
    "{{last_working_date}}": (employee as any)?.lastWorkingDate || (employee as any)?.statusDate || nowStr,
    "{{relieving_date}}": (employee as any)?.statusDate || (employee as any)?.lastWorkingDate || nowStr,
    "{{notice_period}}": (company as any)?.noticePeriodDays ? `${(company as any).noticePeriodDays} Days` : "30 Days",

    // Signature Details
    "{{hr_name}}": (company as any)?.hrName || "Human Resources Manager",
    "{{hr_designation}}": (company as any)?.hrDesignation || "Head of Human Resources",
    "{{authorized_signature}}": authorizedSignatureHtml,
    "{{authorized_signatory}}": authSigLabel,
    "{{company_seal}}": companySealHtml,

    // Additional Options
    "{{current_date}}": nowStr,
    "{{today}}": nowStr,
    "{{current_month}}": currentMonth,
    "{{current_year}}": currentYear,
    "{{employee_photo}}": employeePhotoHtml,
    "{{work_location}}": workLocation,
    "{{shift_name}}": shiftName,
    "{{weekly_off}}": weeklyOff,
    "{{leave_balance}}": leaveBalance,
    "{{total_working_days}}": String(company?.workingDaysPerMonth || 26),
    "{{bank_details}}": bankDetails,
    "{{aadhaar_number}}": (employee as any)?.aadhaar || "-",

    // F&F Settlement Additions
    "{{fnf_leave_encashment_amount}}": fmtInr(Number(rawFnf.leaveEncashmentAmount || 0)),
    "{{fnf_pending_incentives}}": fmtInr(Number(rawFnf.pendingIncentives || 0)),
    "{{fnf_bonus_amount}}": fmtInr(Number(rawFnf.bonusAmount || 0)),
    "{{fnf_overtime_amount}}": fmtInr(Number(rawFnf.overtimeAmount || 0)),
    "{{fnf_arrears_amount}}": fmtInr(Number(rawFnf.arrearsAmount || 0)),
    "{{fnf_comp_off_encashment}}": fmtInr(Number(rawFnf.compOffEncashment || 0)),
    "{{fnf_gratuity_amount}}": fmtInr(Number(rawFnf.gratuityAmount || 0)),
    "{{fnf_reimbursement_amount}}": fmtInr(Number(rawFnf.reimbursementAmount || 0)),
    "{{fnf_pending_commission}}": fmtInr(Number(rawFnf.pendingCommission || 0)),
    "{{fnf_other_payable_amount}}": fmtInr(Number(rawFnf.otherPayableAmount || 0)),

    // F&F Settlement Deductions
    "{{fnf_notice_period_recovery}}": fmtInr(Number(rawFnf.noticePeriodRecovery || 0)),
    "{{fnf_salary_advance_recovery}}": fmtInr(Number(rawFnf.salaryAdvanceRecovery || 0)),
    "{{fnf_loan_recovery}}": fmtInr(Number(rawFnf.loanRecovery || 0)),
    "{{fnf_loss_of_pay_deduction}}": fmtInr(Number(rawFnf.lossOfPayDeduction || 0)),
    "{{fnf_unserved_notice_period_deduction}}": fmtInr(Number(rawFnf.unservedNoticePeriodDeduction || 0)),
    "{{fnf_excess_leave_taken_recovery}}": fmtInr(Number(rawFnf.excessLeaveTakenRecovery || 0)),
    "{{fnf_asset_damage_recovery}}": fmtInr(Number(rawFnf.assetDamageRecovery || 0)),
    "{{fnf_property_non_return_recovery}}": fmtInr(Number(rawFnf.propertyNonReturnRecovery || 0)),
    "{{fnf_pending_expense_recovery}}": fmtInr(Number(rawFnf.pendingExpenseRecovery || 0)),
    "{{fnf_other_deductions}}": fmtInr(Number(rawFnf.otherDeductions || 0)),

    ...extraVars,
  };

  // Normalize extraVars so callers can pass either "key" or "{{key}}"
  const normalizedExtraVars: Record<string, string> = {};
  if (extraVars) {
    for (const [k, v] of Object.entries(extraVars)) {
      const wrapped = k.startsWith("{{") ? k : `{{${k}}}`;
      normalizedExtraVars[wrapped] = v;
    }
  }

  let resolved = template;
  const mergedReplacements = { ...replacements, ...normalizedExtraVars };
  for (const [key, val] of Object.entries(mergedReplacements)) {
    const escaped = key.replace(/[{()}]/g, "\\$&");
    resolved = resolved.replace(new RegExp(escaped, "g"), val);
  }
  // Strip editor-only delete button for clean official documents and PDF exports
  resolved = resolved.replace(/<button[^>]*class=["'][^"']*delete-payslip-btn[^"']*["'][^>]*>[\s\S]*?<\/button>/gi, "");
  return resolved;
}

// ============================================================
// Seed / Initial Documents
// ============================================================

export const INITIAL_DIGITAL_DOCS: DigitalDocument[] = [
  {
    id: "doc-101",
    docNumber: "CHR-DOC-2026-001",
    name: "Appointment Letter",
    documentType: "Appointment Letter",
    isCustomName: false,
    employeeId: "emp-001",
    employeeName: "Jawahar Kumar",
    employeeCode: "EMP-1024",
    designation: "Business Development Manager",
    department: "Sales",
    employeeEmail: "jawahar.k@swift.io",
    contentHtml: `<p>Date: <strong>10 September 2026</strong></p>
<p>Ref: <strong>CHR/HR/2026/DOC-1024</strong></p>
<br/>
<p>Dear <strong>Jawahar Kumar</strong>,</p>
<p>With reference to your acceptance of our offer, we are pleased to appoint you as <strong>Business Development Manager</strong> in the <strong>Sales</strong> department at <strong>CreatonsHR Technologies Pvt. Ltd.</strong> with effect from <strong>01 October 2026</strong>.</p>
<br/>
<p>Your Employee Code is <strong>EMP-1024</strong>. Your consolidated CTC is <strong>₹ 8,40,000</strong> per annum. The detailed salary components and allowances are structured below.</p>
<br/>
<p>You shall be governed by the organization's policies, code of conduct, and confidentiality agreements. We look forward to a rewarding and long-term association.</p>`,
    tableData: {
      id: "tbl-1",
      caption: "Compensation & Benefits Annexure",
      headers: ["Salary Component", "Monthly (INR)", "Annual (INR)", "Remarks"],
      rows: [
        ["Basic Pay", "₹ 35,000", "₹ 4,20,000", "40% of CTC"],
        ["House Rent Allowance (HRA)", "₹ 17,500", "₹ 2,10,000", "Tax exempt per rules"],
        ["Special Allowance", "₹ 12,500", "₹ 1,50,000", "Monthly taxable"],
        ["Statutory Bonus / Benefits", "₹ 5,000", "₹ 60,000", "Annual payment"],
        ["Total Gross CTC", "₹ 70,000", "₹ 8,40,000", "Pre-tax total"],
      ],
    },
    delivery: {
      channel: "both",
      recipientEmail: "jawahar.k@swift.io",
      subject: "Appointment Letter — Jawahar Kumar (EMP-1024)",
    },
    approvalRequired: true,
    approvalMode: "sequential",
    approvers: [
      {
        id: "step-1",
        approverRoleOrName: "HR Manager",
        order: 1,
        status: "approved",
        actedBy: "Arunachalam (HR Admin)",
        actedAt: "10 Sep 2026, 2:35 PM",
        comment: "Verified offer acceptance and CTC structure. Approved.",
      },
      {
        id: "step-2",
        approverRoleOrName: "HR Head",
        order: 2,
        status: "pending",
      },
      {
        id: "step-3",
        approverRoleOrName: "Authorized Signatory",
        order: 3,
        status: "pending",
      },
    ],
    currentStepIndex: 1,
    escalation: {
      enabled: true,
      delayDays: 2,
      escalateTo: "HR Head",
      secondEscalationEnabled: true,
      secondDelayDays: 2,
      secondEscalateTo: "Director",
    },
    status: "PENDING_APPROVAL",
    currentVersion: 1,
    versions: [
      {
        version: 1,
        createdAt: "10 Sep 2026, 2:30 PM",
        createdBy: "HR Admin (Arunachalam)",
        summary: "Initial draft submitted for sequential approval",
        content: "Initial appointment letter created.",
        delivery: { channel: "both", recipientEmail: "jawahar.k@swift.io", subject: "Appointment Letter" },
        approvalMode: "sequential",
        approvers: [],
      },
    ],
    auditLogs: [
      {
        id: "log-1",
        timestamp: "10 Sep 2026, 2:30 PM",
        actor: "Arunachalam",
        actorRole: "HR Admin",
        action: "Document Created",
        details: "Created Appointment Letter draft for Jawahar Kumar (EMP-1024)",
        type: "create",
      },
      {
        id: "log-2",
        timestamp: "10 Sep 2026, 2:31 PM",
        actor: "System",
        actorRole: "CreatonsHR Engine",
        action: "Sent for Approval",
        details: "Initiated sequential approval workflow (Step 1: HR Manager)",
        type: "send",
      },
      {
        id: "log-3",
        timestamp: "10 Sep 2026, 2:35 PM",
        actor: "Arunachalam",
        actorRole: "HR Manager",
        action: "Step 1 Approved",
        details: "Approved Step 1 with remark: 'Verified offer acceptance and CTC structure.'",
        type: "approval",
      },
      {
        id: "log-4",
        timestamp: "10 Sep 2026, 2:35 PM",
        actor: "System",
        actorRole: "Notification Service",
        action: "Approval Notification Dispatched",
        details: "Notified Step 2 approver: HR Head (Priya Kumar)",
        type: "status",
      },
    ],
    createdAt: "2026-09-10T14:30:00.000Z",
    updatedAt: "2026-09-10T14:35:00.000Z",
    sentAt: "2026-09-10T14:31:00.000Z",
  },
  {
    id: "doc-102",
    docNumber: "CHR-DOC-2026-002",
    name: "Non-Disclosure & Confidentiality Agreement",
    documentType: "Non-Disclosure Agreement (NDA)",
    isCustomName: false,
    employeeId: "emp-002",
    employeeName: "Arun Kumar",
    employeeCode: "EMP-1018",
    designation: "Senior Full Stack Engineer",
    department: "Engineering",
    employeeEmail: "arun.k@swift.io",
    contentHtml: `<p style="text-align: center;"><strong>NON-DISCLOSURE & CONFIDENTIALITY UNDERTAKING</strong></p>
<p>Date: <strong>08 September 2026</strong></p>
<br/>
<p>I, <strong>Arun Kumar</strong> (Employee Code: <strong>EMP-1018</strong>), engaged as <strong>Senior Full Stack Engineer</strong> with <strong>CreatonsHR Technologies Pvt. Ltd.</strong>, hereby confirm that I have reviewed, understood, and agreed to abide by the company's data security covenants, trade secret confidentiality, and intellectual property assignment guidelines.</p>
<br/>
<p>I acknowledge that unauthorized duplication, distribution, or disclosure of CreatonsHR codebase, client databases, or authentication secrets constitutes a material breach and grounds for immediate legal remedy.</p>`,
    delivery: {
      channel: "app",
      recipientEmail: "arun.k@swift.io",
      subject: "NDA Agreement — Action Required",
    },
    approvalRequired: true,
    approvalMode: "all_must_approve",
    approvers: [
      { id: "s1", approverRoleOrName: "Engineering VP", order: 1, status: "approved", actedBy: "Karthik R.", actedAt: "08 Sep 2026, 11:00 AM", comment: "Verified NDA terms" },
      { id: "s2", approverRoleOrName: "Legal Counsel", order: 2, status: "approved", actedBy: "Adv. Meenakshi", actedAt: "08 Sep 2026, 3:30 PM", comment: "IP clause compliant" },
    ],
    currentStepIndex: 2,
    escalation: { enabled: false, delayDays: 2, escalateTo: "HR Head" },
    status: "PENDING_EMPLOYEE_ACTION",
    currentVersion: 1,
    versions: [],
    auditLogs: [
      { id: "al-1", timestamp: "08 Sep 2026, 10:00 AM", actor: "HR Admin", actorRole: "Admin", action: "Created", details: "Generated NDA", type: "create" },
      { id: "al-2", timestamp: "08 Sep 2026, 3:30 PM", actor: "Legal Counsel", actorRole: "Approver", action: "All Approvals Completed", details: "Dispatched to employee Arun Kumar for digital acknowledgement", type: "approval" },
    ],
    createdAt: "2026-09-08T10:00:00.000Z",
    updatedAt: "2026-09-08T15:30:00.000Z",
    sentAt: "2026-09-08T15:35:00.000Z",
  },
  {
    id: "doc-103",
    docNumber: "CHR-DOC-2026-003",
    name: "Salary Certificate",
    documentType: "Salary Certificate",
    isCustomName: false,
    employeeId: "emp-003",
    employeeName: "Rahul Sundaram",
    employeeCode: "EMP-1005",
    designation: "Lead UI/UX Designer",
    department: "Product Design",
    employeeEmail: "rahul.s@swift.io",
    contentHtml: `<p style="text-align: center;"><strong>TO WHOMSOEVER IT MAY CONCERN</strong></p>
<p style="text-align: center;">Date: <strong>05 September 2026</strong></p>
<br/>
<p>This is to certify that <strong>Rahul Sundaram</strong> (Employee ID: <strong>EMP-1005</strong>) is a confirmed, full-time employee of <strong>CreatonsHR Technologies Pvt. Ltd.</strong>, designated as <strong>Lead UI/UX Designer</strong>.</p>
<br/>
<p>He has been with our organization since <strong>15 March 2023</strong>. His current gross remuneration is <strong>₹ 14,40,000</strong> per annum. This certificate is issued on the employee's request for bank processing.</p>`,
    delivery: {
      channel: "email",
      recipientEmail: "rahul.s@swift.io",
      subject: "Salary Certificate — Rahul Sundaram",
    },
    approvalRequired: false,
    approvalMode: "any_one",
    approvers: [],
    currentStepIndex: 0,
    escalation: { enabled: false, delayDays: 2, escalateTo: "HR Head" },
    status: "COMPLETED",
    currentVersion: 1,
    versions: [],
    auditLogs: [
      { id: "l1", timestamp: "05 Sep 2026, 4:00 PM", actor: "Arunachalam", actorRole: "HR Admin", action: "Issued & Completed", details: "Generated and emailed to rahul.s@swift.io", type: "create" },
    ],
    createdAt: "2026-09-05T16:00:00.000Z",
    updatedAt: "2026-09-05T16:05:00.000Z",
    sentAt: "2026-09-05T16:02:00.000Z",
    completedAt: "2026-09-05T16:05:00.000Z",
  },
  {
    id: "doc-104",
    docNumber: "CHR-DOC-2026-004",
    name: "Warning Letter — Unauthorized Absence",
    documentType: "Warning Letter",
    isCustomName: true,
    employeeId: "emp-004",
    employeeName: "Siddharth Verma",
    employeeCode: "EMP-1033",
    designation: "Associate Analyst",
    department: "Operations",
    employeeEmail: "siddharth.v@swift.io",
    contentHtml: `<p>Date: <strong>02 September 2026</strong></p>
<p><strong>OFFICIAL WRITTEN REPRIMAND</strong></p>
<br/>
<p>Dear <strong>Siddharth Verma</strong>,</p>
<p>This written memo is issued in relation to repeated unauthorized absences recorded on 28 Aug, 29 Aug, and 01 Sep without prior shift notification.</p>
<br/>
<p>You are instructed to meet with your reporting manager within 24 hours.</p>`,
    delivery: {
      channel: "both",
      recipientEmail: "siddharth.v@swift.io",
      subject: "Warning Letter — Action Required",
    },
    approvalRequired: true,
    approvalMode: "sequential",
    approvers: [
      { id: "s1", approverRoleOrName: "Operations Manager", order: 1, status: "rejected", actedBy: "Vikram S.", actedAt: "03 Sep 2026, 10:15 AM", comment: "Employee submitted medical certificate for 2 days. Revise days to 1 day only." },
    ],
    currentStepIndex: 0,
    escalation: { enabled: false, delayDays: 2, escalateTo: "HR Head" },
    status: "REJECTED",
    currentVersion: 1,
    versions: [],
    auditLogs: [
      { id: "l1", timestamp: "02 Sep 2026, 5:00 PM", actor: "HR Admin", actorRole: "Admin", action: "Draft Created", details: "Created disciplinary memo", type: "create" },
      { id: "l2", timestamp: "03 Sep 2026, 10:15 AM", actor: "Vikram S.", actorRole: "Operations Manager", action: "Rejected Step 1", details: "Medical certificate provided. Edit needed.", type: "rejection" },
    ],
    createdAt: "2026-09-02T17:00:00.000Z",
    updatedAt: "2026-09-03T10:15:00.000Z",
  },
];

// ============================================================
// Zustand Store for Digital Documents
// ============================================================

interface DigitalDocStoreState {
  documents: DigitalDocument[];
  addDocument: (doc: Omit<DigitalDocument, "id" | "docNumber" | "createdAt" | "updatedAt" | "currentVersion" | "versions" | "auditLogs">) => DigitalDocument;
  updateDocument: (id: string, updates: Partial<DigitalDocument>, changeSummary?: string, author?: string) => void;
  deleteDocument: (id: string) => void;
  sendDocument: (id: string, actorName?: string) => void;
  approveStep: (id: string, stepId: string, actorName: string, comment?: string) => void;
  rejectStep: (id: string, stepId: string, actorName: string, reason: string) => void;
  forwardStep: (id: string, stepId: string, forwardTo: string, actorName: string, comment?: string) => void;
  acknowledgeDocument: (id: string, employeeName?: string) => void;
  createNewVersion: (
    id: string,
    updatedContent: string,
    tableData?: DocCustomTable | null,
    summary?: string,
    author?: string,
    letterhead?: DocLetterheadConfig,
    footer?: DocFooterConfig,
    includeCompanySeal?: boolean
  ) => void;
  fetchFromBackend: (tenantId?: string) => Promise<void>;
  resetToDefaults: () => void;
}

export const useDigitalDocStore = create<DigitalDocStoreState>()(
  persist(
    (set, get) => ({
      documents: INITIAL_DIGITAL_DOCS,

      addDocument: (docData) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        const id = `doc-${Date.now()}`;
        const count = get().documents.length + 1;
        const docNumber = `CHR-DOC-2026-${String(count).padStart(3, "0")}`;

        const initialLog: AuditLogItem = {
          id: `log-${Date.now()}`,
          timestamp: nowFormatted,
          actor: "HR Admin",
          actorRole: "Admin",
          action: "Document Created",
          details: `Created ${docData.name} for ${docData.employeeName} (${docData.employeeCode})`,
          type: "create",
        };

        const initialVersion: DocumentVersionSnapshot = {
          version: 1,
          createdAt: nowFormatted,
          createdBy: "HR Admin",
          summary: "Initial Document Creation",
          content: docData.contentHtml,
          tableData: docData.tableData,
          letterhead: docData.letterhead,
          footer: docData.footer,
          delivery: docData.delivery,
          approvalMode: docData.approvalMode,
          approvers: docData.approvers,
          includeCompanySeal: docData.includeCompanySeal,
        };

        const newDoc: DigitalDocument = {
          ...docData,
          id,
          docNumber,
          createdAt: now,
          updatedAt: now,
          currentVersion: 1,
          versions: [initialVersion],
          auditLogs: [initialLog],
        };

        set((state) => ({
          documents: [newDoc, ...state.documents],
        }));

        // Cloud persistence sync to DynamoDB
        try {
          const tId = getActiveTenantId();
          fetch(`${getBackendUrl()}/api/documents/digital`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tenantId: tId, document: newDoc }),
          }).catch((err) => console.warn("[DigitalDocs] Cloud save error:", err));
        } catch (_err) {}

        return newDoc;
      },

      updateDocument: (id, updates, changeSummary, author) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        let updatedItem: DigitalDocument | null = null;

        set((state) => {
          const nextDocs = state.documents.map((d) => {
            if (d.id !== id) return d;
            const newLogs = [...d.auditLogs];
            if (changeSummary) {
              newLogs.push({
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: author || "HR Admin",
                actorRole: "HR Admin",
                action: "Document Updated",
                details: changeSummary,
                type: "update",
              });
            }
            const updated = {
              ...d,
              ...updates,
              updatedAt: now,
              auditLogs: newLogs,
            };
            updatedItem = updated;
            return updated;
          });
          return { documents: nextDocs };
        });

        // Cloud update sync to DynamoDB
        if (updatedItem) {
          try {
            const tId = getActiveTenantId();
            fetch(`${getBackendUrl()}/api/documents/digital/${id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ tenantId: tId, updates: updatedItem }),
            }).catch((err) => console.warn("[DigitalDocs] Cloud update error:", err));
          } catch (_err) {}
        }
      },

      deleteDocument: (id) => {
        set((state) => ({
          documents: state.documents.filter((d) => d.id !== id),
        }));

        // Cloud delete sync
        try {
          const tId = getActiveTenantId();
          fetch(`${getBackendUrl()}/api/documents/digital/${id}?tenantId=${tId}`, {
            method: "DELETE",
          }).catch((err) => console.warn("[DigitalDocs] Cloud delete error:", err));
        } catch (_err) {}
      },

      sendDocument: (id, actorName = "HR Admin") => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        set((state) => ({
          documents: state.documents.map((d) => {
            if (d.id !== id) return d;

            let newStatus: DigitalDocumentStatus = d.status;
            if (!d.approvalRequired || d.approvers.length === 0) {
              newStatus = "PENDING_EMPLOYEE_ACTION";
            } else {
              newStatus = "PENDING_APPROVAL";
            }

            const newLogs: AuditLogItem[] = [
              ...d.auditLogs,
              {
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: actorName,
                actorRole: "Sender",
                action: "Document Dispatched",
                details: d.approvalRequired
                  ? `Initiated ${d.approvalMode} approval workflow with ${d.approvers.length} approver(s)`
                  : `Dispatched directly to ${d.employeeName} (${d.employeeEmail})`,
                type: "send",
              },
            ];

            return {
              ...d,
              status: newStatus,
              sentAt: now,
              updatedAt: now,
              auditLogs: newLogs,
            };
          }),
        }));
      },

      approveStep: (id, stepId, actorName, comment) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        set((state) => ({
          documents: state.documents.map((d) => {
            if (d.id !== id) return d;

            const updatedApprovers = d.approvers.map((s) => {
              if (s.id === stepId) {
                return {
                  ...s,
                  status: "approved" as ApprovalStepStatus,
                  actedBy: actorName,
                  actedAt: nowFormatted,
                  comment: comment || "Approved without comments",
                };
              }
              return s;
            });

            let newStatus: DigitalDocumentStatus = d.status;
            let nextStepIndex = d.currentStepIndex;

            if (d.approvalMode === "any_one") {
              newStatus = "PENDING_EMPLOYEE_ACTION";
            } else if (d.approvalMode === "sequential") {
              const nextIndex = d.approvers.findIndex((a, idx) => idx > d.currentStepIndex && a.status === "pending");
              if (nextIndex === -1) {
                newStatus = "PENDING_EMPLOYEE_ACTION";
              } else {
                nextStepIndex = nextIndex;
                newStatus = "PARTIALLY_APPROVED";
              }
            } else if (d.approvalMode === "all_must_approve") {
              const allDone = updatedApprovers.every((a) => a.status === "approved" || a.status === "skipped");
              if (allDone) {
                newStatus = "PENDING_EMPLOYEE_ACTION";
              } else {
                newStatus = "PARTIALLY_APPROVED";
              }
            }

            const stepObj = d.approvers.find((s) => s.id === stepId);
            const newLogs: AuditLogItem[] = [
              ...d.auditLogs,
              {
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: actorName,
                actorRole: stepObj?.approverRoleOrName || "Approver",
                action: `${stepObj?.approverRoleOrName || "Step"} Approved`,
                details: `Confirmed approval. Comment: "${comment || "Approved"}"`,
                type: "approval",
              },
            ];

            if (newStatus === "PENDING_EMPLOYEE_ACTION") {
              newLogs.push({
                id: `log-ack-${Date.now()}`,
                timestamp: nowFormatted,
                actor: "CreatonsHR Delivery Engine",
                actorRole: "System",
                action: "Awaiting Employee Acknowledgement",
                details: `All required approvals completed. Notification dispatched to ${d.employeeName} (${d.employeeEmail})`,
                type: "status",
              });
            }

            return {
              ...d,
              approvers: updatedApprovers,
              currentStepIndex: nextStepIndex,
              status: newStatus,
              updatedAt: now,
              auditLogs: newLogs,
            };
          }),
        }));
      },

      rejectStep: (id, stepId, actorName, reason) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        set((state) => ({
          documents: state.documents.map((d) => {
            if (d.id !== id) return d;

            const updatedApprovers = d.approvers.map((s) => {
              if (s.id === stepId) {
                return {
                  ...s,
                  status: "rejected" as ApprovalStepStatus,
                  actedBy: actorName,
                  actedAt: nowFormatted,
                  comment: reason,
                };
              }
              return s;
            });

            const stepObj = d.approvers.find((s) => s.id === stepId);
            const newLogs: AuditLogItem[] = [
              ...d.auditLogs,
              {
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: actorName,
                actorRole: stepObj?.approverRoleOrName || "Approver",
                action: `${stepObj?.approverRoleOrName || "Step"} Rejected`,
                details: `Reason: ${reason}`,
                type: "rejection",
              },
            ];

            return {
              ...d,
              approvers: updatedApprovers,
              status: "REJECTED",
              updatedAt: now,
              auditLogs: newLogs,
            };
          }),
        }));
      },

      forwardStep: (id, stepId, forwardTo, actorName, comment) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        set((state) => ({
          documents: state.documents.map((d) => {
            if (d.id !== id) return d;

            const updatedApprovers = d.approvers.map((s) => {
              if (s.id === stepId) {
                return {
                  ...s,
                  status: "forwarded" as ApprovalStepStatus,
                  actedBy: actorName,
                  actedAt: nowFormatted,
                  comment: `Approved and forwarded to ${forwardTo}${comment ? ` (${comment})` : ""}`,
                };
              }
              return s;
            });

            const currentStepIdx = d.approvers.findIndex((a) => a.id === stepId);
            const newStep: ApprovalStepItem = {
              id: `step-${Date.now()}`,
              approverRoleOrName: forwardTo,
              order: (d.approvers[currentStepIdx]?.order || 1) + 1,
              status: "pending",
            };

            const newApproversList = [...updatedApprovers];
            newApproversList.splice(currentStepIdx + 1, 0, newStep);

            const newLogs: AuditLogItem[] = [
              ...d.auditLogs,
              {
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: actorName,
                actorRole: "Approver",
                action: "Approved & Forwarded",
                details: `Forwarded to ${forwardTo}. Note: "${comment || "Standard review"}"`,
                type: "approval",
              },
            ];

            return {
              ...d,
              approvers: newApproversList,
              currentStepIndex: currentStepIdx + 1,
              status: "PARTIALLY_APPROVED",
              updatedAt: now,
              auditLogs: newLogs,
            };
          }),
        }));
      },

      acknowledgeDocument: (id, employeeName) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        set((state) => ({
          documents: state.documents.map((d) => {
            if (d.id !== id) return d;

            const newLogs: AuditLogItem[] = [
              ...d.auditLogs,
              {
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: employeeName || d.employeeName,
                actorRole: "Employee",
                action: "Document Digitally Acknowledged",
                details: `Signed & acknowledged via SWIFT portal / app.`,
                type: "ack",
              },
              {
                id: `log-done-${Date.now()}`,
                timestamp: nowFormatted,
                actor: "CreatonsHR Engine",
                actorRole: "System",
                action: "Workflow Completed",
                details: `Document status transitioned to COMPLETED. Stored in employee vault.`,
                type: "status",
              },
            ];

            return {
              ...d,
              status: "COMPLETED",
              employeeAcknowledgedAt: now,
              completedAt: now,
              updatedAt: now,
              auditLogs: newLogs,
            };
          }),
        }));
      },

      createNewVersion: (id, updatedContent, tableData, summary, author, letterhead, footer, includeCompanySeal) => {
        const now = new Date().toISOString();
        const nowFormatted = new Date().toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });

        set((state) => ({
          documents: state.documents.map((d) => {
            if (d.id !== id) return d;

            const nextVer = d.currentVersion + 1;
            const newVersionSnapshot: DocumentVersionSnapshot = {
              version: nextVer,
              createdAt: nowFormatted,
              createdBy: author || "HR Admin",
              summary: summary || `Version ${nextVer} revisions saved`,
              content: updatedContent,
              tableData: tableData ?? d.tableData,
              letterhead: letterhead ?? d.letterhead,
              footer: footer ?? d.footer,
              delivery: d.delivery,
              approvalMode: d.approvalMode,
              approvers: d.approvers,
              includeCompanySeal: includeCompanySeal ?? d.includeCompanySeal,
            };

            const resetApprovers = d.approvers.map((a) => ({
              ...a,
              status: "pending" as ApprovalStepStatus,
              actedBy: undefined,
              actedAt: undefined,
              comment: undefined,
            }));

            const newLogs: AuditLogItem[] = [
              ...d.auditLogs,
              {
                id: `log-${Date.now()}`,
                timestamp: nowFormatted,
                actor: author || "HR Admin",
                actorRole: "HR Admin",
                action: `Created Version v${nextVer}`,
                details: summary || `Updated document content and re-initiated workflow`,
                type: "update",
              },
            ];

            return {
              ...d,
              contentHtml: updatedContent,
              tableData: tableData ?? d.tableData,
              letterhead: letterhead ?? d.letterhead,
              footer: footer ?? d.footer,
              includeCompanySeal: includeCompanySeal ?? d.includeCompanySeal,
              currentVersion: nextVer,
              versions: [newVersionSnapshot, ...d.versions],
              approvers: resetApprovers,
              currentStepIndex: 0,
              status: "PENDING_APPROVAL",
              updatedAt: now,
              auditLogs: newLogs,
            };
          }),
        }));
      },

      fetchFromBackend: async (tenantId) => {
        try {
          const tId = tenantId || getActiveTenantId();
          const res = await fetch(`${getBackendUrl()}/api/documents/digital?tenantId=${tId}`);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.documents) && data.documents.length > 0) {
              set((state) => {
                const cloudIds = new Set(data.documents.map((d: any) => d.id));
                const localDrafts = state.documents.filter((d) => !cloudIds.has(d.id));
                return { documents: [...data.documents, ...localDrafts] };
              });
            }
          }
        } catch (err) {
          console.warn("[DigitalDocs] Fetch from backend failed:", err);
        }
      },

      resetToDefaults: () => {
        set({ documents: INITIAL_DIGITAL_DOCS });
      },
    }),
    {
      name: "swift_digital_documents_store_v1",
    }
  )
);
