import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useMemo } from "react";
import { useStore, getSubordinateEmployeeIds, type PredefinedRole, type Employee } from "./store";
import { useAuth } from "./auth";

export type ModuleKey =
  | "dashboard"
  | "requests"
  | "ai"
  | "teamChat"
  | "notices"
  | "employees"
  | "pastEmployees"
  | "attendance"
  | "leaveCalendar"
  | "shiftRoster"
  | "payroll"
  | "documentation"
  | "approvalSettings"
  | "branches"
  | "org"
  | "vault"
  | "roles"
  | "whatsapp"
  | "settings";

export type ModulePermission = {
  enabledInSidebar: boolean;
  canRead: boolean;
  canWrite: boolean;
  canDelete: boolean;
};

export type DashboardViewType = "executive" | "hr" | "finance" | "manager";

export interface ModuleMetadata {
  key: ModuleKey;
  label: string;
  category: "Core" | "Workforce" | "Operations" | "Finance & Legal" | "System";
  description: string;
  path: string;
}

export const MODULE_REGISTRY: Record<ModuleKey, ModuleMetadata> = {
  dashboard: {
    key: "dashboard",
    label: "Dashboard",
    category: "Core",
    description: "Main analytical metrics and quick actions hub",
    path: "/admin",
  },
  requests: {
    key: "requests",
    label: "Requests & Approvals",
    category: "Operations",
    description: "Employee leave, attendance, loan and expense requests",
    path: "/admin/requests",
  },
  ai: {
    key: "ai",
    label: "SWIFT AI Copilot",
    category: "Core",
    description: "AI-assisted HR query engine, document drafting & analytics",
    path: "/admin/ai",
  },
  teamChat: {
    key: "teamChat",
    label: "Team Chat",
    category: "Workforce",
    description: "Company channels and direct employee communications",
    path: "/admin/team-chat",
  },
  notices: {
    key: "notices",
    label: "Notice Board",
    category: "Workforce",
    description: "Publish company announcements, circulars and policies",
    path: "/admin/notices",
  },
  employees: {
    key: "employees",
    label: "Employees Directory",
    category: "Workforce",
    description: "Active employee profiles, contracts, and onboarding records",
    path: "/admin/employees",
  },
  pastEmployees: {
    key: "pastEmployees",
    label: "Past Employees",
    category: "Workforce",
    description: "Resigned, retired, and terminated employee archives",
    path: "/admin/past-employees",
  },
  attendance: {
    key: "attendance",
    label: "Attendance & Regularization",
    category: "Operations",
    description: "Daily biometric punches, timesheets, and overtime tracking",
    path: "/admin/attendance",
  },
  leaveCalendar: {
    key: "leaveCalendar",
    label: "Leave Management",
    category: "Operations",
    description: "Holiday schedules, leave policies, and office availability",
    path: "/admin/leave-calendar",
  },
  shiftRoster: {
    key: "shiftRoster",
    label: "Shift Roster",
    category: "Operations",
    description: "Shift allocation, rotations, and night/morning rosters",
    path: "/admin/shift-roster",
  },
  payroll: {
    key: "payroll",
    label: "Payroll & Salary",
    category: "Finance & Legal",
    description: "Monthly salary computation, payslips, PF, ESI, and TDS",
    path: "/admin/payroll",
  },
  documentation: {
    key: "documentation",
    label: "Documentations & Letters",
    category: "Finance & Legal",
    description: "Issue offer, increment, warning, and experience letters",
    path: "/admin/documentation-alt",
  },
  approvalSettings: {
    key: "approvalSettings",
    label: "Approval Settings",
    category: "System",
    description: "Multi-level approval workflows and escalation hierarchies",
    path: "/admin/approval-settings",
  },
  branches: {
    key: "branches",
    label: "Branches & Geofencing",
    category: "System",
    description: "Office locations, biometric device assignments, and GPS fences",
    path: "/admin/branches",
  },
  org: {
    key: "org",
    label: "Organization Chart",
    category: "Workforce",
    description: "Reporting hierarchies, department trees, and designations",
    path: "/admin/org",
  },
  vault: {
    key: "vault",
    label: "Company Vault",
    category: "Finance & Legal",
    description: "Secure storage for business licenses, PAN, GST, and NDA documents",
    path: "/admin/vault",
  },
  roles: {
    key: "roles",
    label: "Roles & Responsibilities",
    category: "System",
    description: "Manage job positions, side-panel feature toggles, and CRUD access",
    path: "/admin/roles",
  },
  whatsapp: {
    key: "whatsapp",
    label: "Whatsapp Message",
    category: "Workforce",
    description: "Meta-approved WhatsApp utility notifications and test sender",
    path: "/admin/whatsapp",
  },
  settings: {
    key: "settings",
    label: "Company Settings",
    category: "System",
    description: "Organization branding, color palettes, and global configurations",
    path: "/admin/settings",
  },
};

export const DEFAULT_FULL_MODULE_PERMISSION: ModulePermission = {
  enabledInSidebar: true,
  canRead: true,
  canWrite: true,
  canDelete: true,
};

export const DEFAULT_READONLY_MODULE_PERMISSION: ModulePermission = {
  enabledInSidebar: true,
  canRead: true,
  canWrite: false,
  canDelete: false,
};

export const DEFAULT_DISABLED_MODULE_PERMISSION: ModulePermission = {
  enabledInSidebar: false,
  canRead: false,
  canWrite: false,
  canDelete: false,
};

// Generates fallback granular permissions from legacy boolean flags
export function resolveModulePermissions(
  role: PredefinedRole | null | undefined
): Record<ModuleKey, ModulePermission> {
  const result: Record<ModuleKey, ModulePermission> = {} as any;
  const rawModules = (role as any)?.modules || {};

  const perm = role?.permissions;

  for (const key of Object.keys(MODULE_REGISTRY) as ModuleKey[]) {
    if (rawModules[key]) {
      result[key] = {
        enabledInSidebar: rawModules[key].enabledInSidebar ?? true,
        canRead: rawModules[key].canRead ?? true,
        canWrite: rawModules[key].canWrite ?? false,
        canDelete: rawModules[key].canDelete ?? false,
      };
      continue;
    }

    // Smart fallback if role has legacy permissions
    if (!perm) {
      result[key] = { ...DEFAULT_FULL_MODULE_PERMISSION };
      continue;
    }

    switch (key) {
      case "dashboard":
        result[key] = { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false };
        break;
      case "requests":
        result[key] = {
          enabledInSidebar: !!(perm.leaveApproval || perm.attendanceApproval || perm.expenseHandloanApproval),
          canRead: !!(perm.leaveApproval || perm.attendanceApproval || perm.expenseHandloanApproval),
          canWrite: true,
          canDelete: false,
        };
        break;
      case "ai":
      case "teamChat":
      case "whatsapp":
        result[key] = { enabledInSidebar: true, canRead: true, canWrite: true, canDelete: false };
        break;
      case "notices":
        result[key] = {
          enabledInSidebar: perm.noticesAnnouncements ?? true,
          canRead: true,
          canWrite: perm.noticesAnnouncements ?? false,
          canDelete: perm.noticesAnnouncements ?? false,
        };
        break;
      case "employees":
      case "pastEmployees":
        result[key] = {
          enabledInSidebar: perm.employeeManagement ?? false,
          canRead: perm.employeeManagement ?? false,
          canWrite: perm.employeeManagement ?? false,
          canDelete: false,
        };
        break;
      case "attendance":
      case "leaveCalendar":
      case "shiftRoster":
        result[key] = {
          enabledInSidebar: perm.attendanceApproval || perm.leaveApproval,
          canRead: true,
          canWrite: perm.attendanceApproval || perm.leaveApproval,
          canDelete: false,
        };
        break;
      case "payroll":
        result[key] = {
          enabledInSidebar: perm.payrollDashboard ?? false,
          canRead: perm.payrollDashboard ?? false,
          canWrite: perm.payrollDashboard ?? false,
          canDelete: false,
        };
        break;
      case "documentation":
        result[key] = {
          enabledInSidebar: perm.documentsApproval ?? false,
          canRead: perm.documentsApproval ?? false,
          canWrite: perm.documentsApproval ?? false,
          canDelete: false,
        };
        break;
      case "vault":
      case "approvalSettings":
      case "branches":
      case "org":
      case "roles":
      case "settings":
        result[key] = {
          enabledInSidebar: perm.employeeManagement ?? false,
          canRead: perm.employeeManagement ?? false,
          canWrite: perm.employeeManagement ?? false,
          canDelete: false,
        };
        break;
      default:
        (result as Record<string, ModulePermission>)[key] = { ...DEFAULT_READONLY_MODULE_PERMISSION };
    }
  }

  return result;
}

interface RolePreviewStore {
  previewRoleId: string | null;
  setPreviewRoleId: (id: string | null) => void;
}

export const useRolePreview = create<RolePreviewStore>()(
  persist(
    (set) => ({
      previewRoleId: null,
      setPreviewRoleId: (previewRoleId) => set({ previewRoleId }),
    }),
    { name: "swift-role-preview-state" }
  )
);

/**
 * Linked Cross-Module Cascade Descriptions:
 * Shows the admin in Roles & Responsibilities which interlinked elements across other modules
 * will automatically be hidden when a module is disabled.
 */
export const MODULE_LINKED_CASCADES: Record<ModuleKey, string[]> = {
  dashboard: [
    "Main Analytics Overview (/admin)",
    "Hero Highlights & Quick Shortcuts Bar",
  ],
  payroll: [
    "Dashboard: Current Payroll KPI card, Monthly Payroll Trend chart & Run Payroll shortcut",
    "Employees Directory: Basic Salary & Monthly CTC table columns",
    "Employee Profile & Onboarding Wizard: Salary & Compensation inputs, CTC breakdown, Statutory Bank account details, and Excel Bulk Upload salary column",
    "Requests & Approvals: Salary Advance, Handloan & Expense claim tickets",
    "Documentations: Dynamic {{salary}} / {{ctc}} fields, Compensation Breakdown tables, Payslips, Increment Letters & Salary Certificates",
    "SWIFT AI Copilot: Redacts employee salary & payroll figures from AI responses",
  ],
  employees: [
    "Dashboard: Workforce Onboarding Journey & KYC Verification Ratio cards, Headcount & KYC charts, Add Employee shortcut",
    "Global Command Search (Ctrl+K): Employees directory search list",
    "Past Employees: Active Employees navigation link",
  ],
  pastEmployees: [
    "Employees Directory: Archiving to Past Employees & Freezed Employees vault links",
  ],
  attendance: [
    "Dashboard: Workforce Attendance Trends chart, Today's Absentees KPI card, Attendance Status & Turnout Target gauges, Biometric check-in activity stream",
    "Employees Profile: Attendance Shift, Grace Time, Geofence & Biometric Device mapping tab",
    "Requests & Approvals: Attendance Regularization & Missed Punch tickets",
    "Side Panel: Attendance Kiosk (/admin/common-attendance)",
  ],
  leaveCalendar: [
    "Dashboard: On-Leave badges & Leave approval requests",
    "Requests & Approvals: Leave & Permission application tickets",
    "Employees Profile: Mobile App Leave Apply Eligibility toggle",
  ],
  shiftRoster: [
    "Dashboard: Shift Roster quick shortcut & Hero Carousel CTA",
    "Requests & Approvals: Comp-Off & Shift Swap requests",
  ],
  requests: [
    "Dashboard: Total Pendings KPI card, Approval Requests widget & Pending notifications count",
  ],
  documentation: [
    "Dashboard: Documentation quick shortcut & Document requests feed",
    "Employees Directory: Documents & Signatures modal, Download Appointment PDF & Send Appointment Mail actions",
    "Onboarding Checklist: Official Appointment Letter preview & dispatch card",
    "Requests & Approvals: Official Letter & Certificate approval tickets",
  ],
  notices: [
    "Dashboard: Broadcast Notice quick shortcut & Recent Notices activity stream",
  ],
  ai: [
    "Dashboard: Swift AI Hub quick shortcut",
    "Global Floating Widget: CREATONS AI Digital Teammate floating assistant",
  ],
  teamChat: [
    "Global Floating Widget: Internal Team Chat drawer",
    "Requests & Approvals: Team Group creation approval tickets",
  ],
  whatsapp: [
    "Side Panel & Notifications: Meta WhatsApp utility message dispatcher",
  ],
  approvalSettings: [
    "Dashboard & Hero Banner: Centralized Approval Settings shortcut",
    "Organization Chart: Approvals configuration buttons on employee nodes",
  ],
  branches: [
    "Top Profile Menu: Branches quick link",
    "Employees Directory: Branch assignment & geofence configuration",
  ],
  org: [
    "Dashboard Hero Banner & Top Profile Menu: Organization Chart links",
  ],
  vault: [
    "Top Profile Menu: Company Vault quick link",
  ],
  roles: [
    "Employees Profile: Assigned Predefined Role selector",
  ],
  settings: [
    "Top Profile Menu: Company Settings quick link",
  ],
};

/**
 * Checks whether a specific module is enabled (readable) for the given resolved module permissions map.
 * When `permissions` is null (e.g., workspace owner not in Role Preview), all modules are enabled.
 */
export function isModuleEnabled(
  permissions: Record<ModuleKey, ModulePermission> | null | undefined,
  key: ModuleKey
): boolean {
  if (!permissions) return true;
  const perm = permissions[key];
  if (!perm) return false;
  return Boolean(perm.canRead && perm.enabledInSidebar !== false);
}

/**
 * Checks whether a specific module is readable (even if hidden from sidebar) or strictly enabled.
 * For cross-module data hiding (e.g., hiding salary across Dashboard, Employees, Docs when Payroll is disabled),
 * if the admin turns off EITHER "Side Panel Visible" OR "Read" on a module, all interlinked features across other modules are hidden.
 */
export function useActiveRolePermissions() {
  const { user, isSuperAdmin, memberships } = useAuth();
  const roles = useStore((s) => s.roles || []);
  const employees = useStore((s) => s.employees || []);
  const { previewRoleId, setPreviewRoleId } = useRolePreview();

  const isSuperAdminOrOwner =
    (isSuperAdmin || memberships[0]?.role === "owner") && !user?.isEmployeeLogin;

  const previewRole = useMemo(
    () => (previewRoleId ? roles.find((r) => r.id === previewRoleId) || null : null),
    [previewRoleId, roles]
  );

  const currentEmp = useMemo(
    () =>
      employees.find(
        (e) =>
          (e.email && user?.email && e.email.toLowerCase() === user.email.toLowerCase()) ||
          (user?.id && e.id === user.id) ||
          (user?.empCode && e.empCode && e.empCode.toLowerCase() === user.empCode.toLowerCase())
      ) || null,
    [employees, user]
  );

  const employeeRole = useMemo(
    () =>
      (user?.roleId ? roles.find((r) => r.id === user.roleId) : null) ||
      (currentEmp?.roleId ? roles.find((r) => r.id === currentEmp.roleId) : null) ||
      (user?.roleName
        ? roles.find((r) => r.name.toLowerCase() === user.roleName?.toLowerCase())
        : null) ||
      (currentEmp?.roleName
        ? roles.find((r) => r.name.toLowerCase() === currentEmp.roleName?.toLowerCase())
        : null) ||
      null,
    [user, currentEmp, roles]
  );

  const activeRole = previewRole || employeeRole || (isSuperAdminOrOwner ? null : roles[0] || null);

  // Enforce downward Organization Structure data visibility for non-owner logins (and during role preview)
  const isRoleScoped = !isSuperAdminOrOwner || Boolean(previewRole);
  const hierarchyRestricted = isRoleScoped && activeRole?.restrictToSubordinates !== false;
  const includeSelfInHierarchy = Boolean(activeRole?.includeSelfInHierarchy);

  const hierarchyRootEmployee: Employee | null = useMemo(() => {
    if (!hierarchyRestricted) return null;
    if (previewRole) {
      if (currentEmp) return currentEmp;
      return (
        employees.find(
          (e) =>
            e.roleId === previewRole.id ||
            (e.roleName && e.roleName.toLowerCase() === previewRole.name.toLowerCase()) ||
            (previewRole.isSystemDefault && e.designation?.toLowerCase() === previewRole.name.toLowerCase())
        ) || null
      );
    }
    return currentEmp;
  }, [hierarchyRestricted, previewRole, currentEmp, employees]);

  const { visibleEmployeeIds, visibleEmployeeCodes, visibleEmployeeNames } = useMemo(() => {
    if (!hierarchyRestricted) {
      return {
        visibleEmployeeIds: null as Set<string> | null,
        visibleEmployeeCodes: null as Set<string> | null,
        visibleEmployeeNames: null as Set<string> | null,
      };
    }
    const ids = getSubordinateEmployeeIds(hierarchyRootEmployee, employees, includeSelfInHierarchy);
    const codes = new Set<string>();
    const names = new Set<string>();
    for (const e of employees) {
      if (ids.has(e.id)) {
        if (e.empCode) codes.add(e.empCode.trim().toLowerCase());
        if (e.name) names.add(e.name.trim().toLowerCase());
      }
    }
    return {
      visibleEmployeeIds: ids,
      visibleEmployeeCodes: codes,
      visibleEmployeeNames: names,
    };
  }, [hierarchyRestricted, hierarchyRootEmployee, employees, includeSelfInHierarchy]);

  const canViewEmployeeRecord = useMemo(() => {
    return (
      target:
        | string
        | {
            id?: string;
            employeeId?: string;
            empId?: string;
            empCode?: string;
            employeeCode?: string;
            name?: string;
            employeeName?: string;
          }
        | null
        | undefined
    ): boolean => {
      if (!hierarchyRestricted || !visibleEmployeeIds) return true;
      if (!target) return false;
      if (typeof target === "string") {
        const norm = target.trim().toLowerCase();
        return (
          visibleEmployeeIds.has(target) ||
          Boolean(visibleEmployeeCodes?.has(norm)) ||
          Boolean(visibleEmployeeNames?.has(norm))
        );
      }
      const isLinkedRecord =
        "employeeId" in target ||
        "empId" in target ||
        "employeeCode" in target ||
        "employeeName" in target;
      const empId = isLinkedRecord ? target.employeeId || target.empId : target.id;
      if (empId) {
        if (visibleEmployeeIds.has(empId) || visibleEmployeeCodes?.has(empId.trim().toLowerCase())) {
          return true;
        }
      }
      const empCode = target.employeeCode || target.empCode;
      if (empCode && visibleEmployeeCodes?.has(empCode.trim().toLowerCase())) return true;
      if (!empId && !empCode) {
        const empName = isLinkedRecord ? target.employeeName : target.name;
        if (empName && visibleEmployeeNames?.has(empName.trim().toLowerCase())) return true;
      }
      return false;
    };
  }, [hierarchyRestricted, visibleEmployeeIds, visibleEmployeeCodes, visibleEmployeeNames]);

  const activePermissions = useMemo(() => {
    if (isSuperAdminOrOwner && !previewRole) {
      return null; // Full unrestricted access for workspace owners unless previewing a role
    }
    return resolveModulePermissions(activeRole);
  }, [isSuperAdminOrOwner, previewRole, activeRole]);

  const canAccessModule = (key: ModuleKey): boolean => {
    if (!activePermissions) return true;
    const perm = activePermissions[key];
    return Boolean(perm && perm.canRead && perm.enabledInSidebar);
  };

  const canWriteModule = (key: ModuleKey): boolean => {
    if (!activePermissions) return true;
    const perm = activePermissions[key];
    return Boolean(perm && perm.canRead && perm.enabledInSidebar && perm.canWrite);
  };

  const canDeleteModule = (key: ModuleKey): boolean => {
    if (!activePermissions) return true;
    const perm = activePermissions[key];
    return Boolean(perm && perm.canRead && perm.enabledInSidebar && perm.canDelete);
  };

  // Convenience cross-module flags
  const canViewPayroll = canAccessModule("payroll");
  const canEditPayroll = canWriteModule("payroll");
  const canViewEmployees = canAccessModule("employees");
  const canEditEmployees = canWriteModule("employees");
  const canDeleteEmployees = canDeleteModule("employees");
  const canViewAttendance = canAccessModule("attendance");
  const canViewLeaves = canAccessModule("leaveCalendar");
  const canViewShiftRoster = canAccessModule("shiftRoster");
  const canViewRequests = canAccessModule("requests");
  const canViewDocumentation = canAccessModule("documentation");
  const canViewNotices = canAccessModule("notices");
  const canViewAi = canAccessModule("ai");
  const canViewTeamChat = canAccessModule("teamChat");
  const canViewApprovalSettings = canAccessModule("approvalSettings");
  const canViewBranches = canAccessModule("branches");
  const canViewOrg = canAccessModule("org");
  const canViewVault = canAccessModule("vault");
  const canViewRoles = canAccessModule("roles");
  const canViewSettings = canAccessModule("settings");

  return {
    activeRole,
    previewRole,
    previewRoleId,
    setPreviewRoleId,
    isSuperAdminOrOwner,
    activePermissions,
    canAccessModule,
    canWriteModule,
    canDeleteModule,
    canViewPayroll,
    canEditPayroll,
    canViewEmployees,
    canEditEmployees,
    canDeleteEmployees,
    canViewAttendance,
    canViewLeaves,
    canViewShiftRoster,
    canViewRequests,
    canViewDocumentation,
    canViewNotices,
    canViewAi,
    canViewTeamChat,
    canViewApprovalSettings,
    canViewBranches,
    canViewOrg,
    canViewVault,
    canViewRoles,
    canViewSettings,
    hierarchyRestricted,
    includeSelfInHierarchy,
    hierarchyRootEmployee,
    visibleEmployeeIds,
    canViewEmployeeRecord,
  };
}
