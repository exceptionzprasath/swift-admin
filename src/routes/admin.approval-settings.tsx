import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useStore, getBackendUrl, getUpwardHierarchyChain, type Employee, type PredefinedRole } from "@/lib/store";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import {
  CalendarCheck, MessageSquareHeart, Banknote, Coffee,
  Plus, Check, ChevronRight, ChevronDown, SlidersHorizontal, Trash2, ArrowDown,
  Sparkles, Save, UserCheck, ShieldCheck, Mail, Send, Eye, Download,
  RefreshCw, CheckCircle2, XCircle, Zap, Clock, Info, GripVertical,
  HelpCircle, UserPlus, FileSignature, AlertCircle, Search, Edit3,
  Users as UsersIcon, MoreVertical, Folder, Copy, FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from "@/components/ui/select";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger
} from "@/components/ui/tooltip";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/approval-settings")({
  head: () => ({ meta: [{ title: "Approval Matrix & Workflows · CreatonsHR" }] }),
  component: CentralizedApprovalSettingsPage,
});

export type MainCategoryTab = "attendance" | "grievance" | "loan" | "compoff" | "documents";

export type ApprovalTypeMode = "sequential" | "all" | "any";

export type FinalLevelAction = "approve_send" | "approve_only" | "auto_approve" | "auto_decline" | "reject";

export type ManualApprovalStep = {
  id: string;
  approverId?: string;
  name: string;
  role: string;
  department?: string;
  avatarUrl?: string;
  permission: "approve_edit" | "approve_only" | "can_edit" | "view_only" | "final_approve";
  embedSignature: boolean;
  isExternal?: boolean;
};

export type WorkflowTypeItem = {
  id: string;
  name: string;
  category: string;
  group?: string;
  description: string;
  active: boolean;
  approvalType: ApprovalTypeMode;
  escalationDays: number;
  escalationAction: string;
  workflowMode: "auto" | "manual";
  finalLevelAction: FinalLevelAction;
  emailDelivery: boolean;
  manualSteps: ManualApprovalStep[];
  emailSubjectTemplate?: string;
  emailBodyTemplate?: string;
  documentSubject?: string;
  documentTemplate?: string;
  signatoryName?: string;
  signatoryRole?: string;
  allowDownload?: boolean;
  allowEmployeeRequest?: boolean;
};

// Initial default workflows for each category
const INITIAL_WORKFLOWS: Record<MainCategoryTab, WorkflowTypeItem[]> = {
  documents: [],
  grievance: [
    {
      id: "grv-missing-punch",
      name: "Missing Punch (Check-in / Check-out)",
      category: "Grievance",
      description: "Attendance correction ticket when clock-in or out punch was missed.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "grv-leave-not-approved",
      name: "Leave Not Approved",
      category: "Grievance",
      description: "Grievance ticket for delayed or disputed leave requests.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "grv-payroll-salary",
      name: "Payroll & Salary Issues",
      category: "Grievance",
      description: "Disputes or corrections in salary computation, deductions, or allowances.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "grv-workplace-behavior",
      name: "Workplace / Behavior",
      category: "Grievance",
      description: "Workplace environment, harassment prevention, or peer conduct issues.",
      active: true,
      approvalType: "all",
      escalationDays: 1,
      escalationAction: "Send to HR Manager",
      workflowMode: "manual",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [
        { id: "grv-w-1", name: "HR Manager", role: "HR Head", department: "Human Resources", permission: "approve_edit", embedSignature: false },
        { id: "grv-w-2", name: "Director / VP", role: "Director", department: "Executive", permission: "final_approve", embedSignature: false },
      ],
    },
    {
      id: "grv-policy-compliance",
      name: "Policy / Compliance",
      category: "Grievance",
      description: "Company policy inquiries, regulatory questions, or compliance appeals.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "grv-it-access",
      name: "IT / System Access",
      category: "Grievance",
      description: "System credentials, software licenses, or hardware access tickets.",
      active: true,
      approvalType: "any",
      escalationDays: 1,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "grv-others",
      name: "Others",
      category: "Grievance",
      description: "General employee grievances and feedback requests.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
  ],
  attendance: [
    {
      id: "att-regularization",
      name: "Regularization (Punch In/Out)",
      category: "Attendance",
      description: "Punch time adjustments and biometric exception requests.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "manual",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [
        { id: "att-1", name: "Reporting Manager (Level 1)", role: "Direct Manager", department: "Management", permission: "can_edit", embedSignature: false },
        { id: "att-2", name: "Reporting Manager (Level 2)", role: "Manager's Manager", department: "Department", permission: "can_edit", embedSignature: false },
        { id: "att-3", name: "HR Manager", role: "Human Resources", department: "HR", permission: "can_edit", embedSignature: false },
        { id: "att-4", name: "Department Head", role: "Head of Department", department: "Operations", permission: "can_edit", embedSignature: false },
        { id: "att-5", name: "MD / CEO (Final Level)", role: "Top Level Authority", department: "Executive", permission: "view_only", embedSignature: false },
      ],
    },
    {
      id: "att-weekoff-holiday",
      name: "Weekly Off / Holiday Work",
      category: "Attendance",
      description: "Permission to work on assigned weekly off days or company holidays for comp-off.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "att-overtime",
      name: "Overtime Approval",
      category: "Attendance",
      description: "Pre-approval or claim for extra shift hours worked beyond standard shift.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "att-early-leave",
      name: "Early Leave",
      category: "Attendance",
      description: "Permission to depart early from office for official or emergency reasons.",
      active: true,
      approvalType: "any",
      escalationDays: 1,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "att-late-coming",
      name: "Late Coming",
      category: "Attendance",
      description: "Intimation or waiver request for arriving after grace period.",
      active: true,
      approvalType: "any",
      escalationDays: 1,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "att-short-leave",
      name: "Short Leave / Half Day",
      category: "Attendance",
      description: "Standard permission (1-2 hours) or half-day afternoon check-in request.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "att-lop-leave",
      name: "Loss of Pay (LOP) Leave",
      category: "Attendance",
      description: "Unpaid absence / Loss of Pay leave application submitted when paid leave is exhausted or unpaid leave is requested.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
  ],
  loan: [
    {
      id: "loan-salary-adv",
      name: "Salary Advance (Monthly)",
      category: "Advance Loan Request",
      description: "Advance salary payout against upcoming month payroll.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "manual",
      finalLevelAction: "approve_send",
      emailDelivery: true,
      manualSteps: [
        { id: "loan-1", name: "Reporting Manager", role: "Direct Manager", department: "Management", permission: "approve_only", embedSignature: false },
        { id: "loan-2", name: "Finance Manager", role: "Finance Head", department: "Finance", permission: "approve_edit", embedSignature: true },
        { id: "loan-3", name: "MD / CEO", role: "Top Level Authority", department: "Executive", permission: "final_approve", embedSignature: true },
      ],
    },
    {
      id: "loan-medical",
      name: "Emergency Medical Loan",
      category: "Advance Loan Request",
      description: "Special medical assistance advance with custom repayment EMI installments.",
      active: true,
      approvalType: "all",
      escalationDays: 1,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_send",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "loan-festival",
      name: "Festival Advance Loan",
      category: "Advance Loan Request",
      description: "Company seasonal festival advance with standard zero-interest deduction.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_send",
      emailDelivery: true,
      manualSteps: [],
    },
  ],
  compoff: [
    {
      id: "compoff-weekend",
      name: "Weekend Duty Comp-Off",
      category: "Comp-Off Request",
      description: "Claim compensatory leave credit for working on scheduled weekly off days (Saturday/Sunday).",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "manual",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [
        { id: "co-1", name: "Reporting Manager", role: "Direct Manager", department: "Management", permission: "approve_only", embedSignature: false },
        { id: "co-2", name: "HR Manager", role: "HR Head", department: "Human Resources", permission: "final_approve", embedSignature: true },
      ],
    },
    {
      id: "compoff-holiday",
      name: "Gazetted Holiday Comp-Off",
      category: "Comp-Off Request",
      description: "Permission and leave balance crediting for emergency support during national / company public holidays.",
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
    {
      id: "compoff-urgent-overtime",
      name: "Urgent Project / Night Shift Comp-Off",
      category: "Comp-Off Request",
      description: "Compensatory time off awarded for critical production release duty or extended overnight shifts.",
      active: true,
      approvalType: "any",
      escalationDays: 1,
      escalationAction: "Move to next approver",
      workflowMode: "auto",
      finalLevelAction: "approve_only",
      emailDelivery: true,
      manualSteps: [],
    },
  ],
};

function normalizeWorkflowList(rawList: any, fallback: WorkflowTypeItem[]): WorkflowTypeItem[] {
  const source = Array.isArray(rawList) && rawList.length > 0 ? rawList : fallback;
  return (source || []).map((item: any) => ({
    ...item,
    manualSteps: Array.isArray(item?.manualSteps) ? item.manualSteps : [],
  }));
}

export function CentralizedApprovalSettingsPage({
  onlyCategory,
  isEmbedded = false,
}: {
  onlyCategory?: MainCategoryTab;
  isEmbedded?: boolean;
} = {}) {
  const { company, setCompany, employees: rawEmployees, roles } = useStore();
  const { canAccessSubModule, canViewEmployeeRecord } = useActiveRolePermissions();
  const employees = useMemo(
    () => (rawEmployees || []).filter((e) => canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );
  const canShowAttendanceTab = canAccessSubModule("approvalSettings.attendance");
  const canShowGrievanceTab = canAccessSubModule("approvalSettings.grievance");
  const canShowLoanTab = canAccessSubModule("approvalSettings.loan");
  const canShowCompOffTab = canAccessSubModule("approvalSettings.compoff");

  // Active top Category Tab
  const [activeTab, setActiveTab] = useState<MainCategoryTab>(() => {
    if (onlyCategory) return onlyCategory;
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const cat = (sp.get("tab") || sp.get("category")) as MainCategoryTab | null;
      if (cat && ["attendance", "grievance", "loan", "compoff"].includes(cat)) {
        return cat;
      }
    }
    return "attendance";
  });

  useEffect(() => {
    if (onlyCategory) return;
    const allowed: MainCategoryTab[] = [];
    if (canShowAttendanceTab) allowed.push("attendance");
    if (canShowGrievanceTab) allowed.push("grievance");
    if (canShowLoanTab) allowed.push("loan");
    if (canShowCompOffTab) allowed.push("compoff");
    if (allowed.length > 0 && !allowed.includes(activeTab)) {
      setActiveTab(allowed[0]);
    }
  }, [onlyCategory, activeTab, canShowAttendanceTab, canShowGrievanceTab, canShowLoanTab, canShowCompOffTab]);

  useEffect(() => {
    if (onlyCategory) return;
    const handlePopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const cat = (sp.get("tab") || sp.get("category")) as MainCategoryTab | null;
      if (cat && ["attendance", "grievance", "loan", "compoff"].includes(cat)) {
        setActiveTab(cat);
      } else {
        setActiveTab("attendance");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [onlyCategory]);

  // Workflows state by category
  const [workflows, setWorkflows] = useState<Record<MainCategoryTab, WorkflowTypeItem[]>>(() => {
    const stored = (company as any)?.approvalWorkflows;
    return {
      attendance: normalizeWorkflowList(stored?.attendance, INITIAL_WORKFLOWS.attendance),
      grievance: normalizeWorkflowList(stored?.grievance, INITIAL_WORKFLOWS.grievance),
      loan: normalizeWorkflowList(stored?.loan, INITIAL_WORKFLOWS.loan),
      compoff: normalizeWorkflowList(stored?.compoff, INITIAL_WORKFLOWS.compoff),
      documents: normalizeWorkflowList(stored?.documents, INITIAL_WORKFLOWS.documents || []),
    };
  });

  // Selected Type inside active Category
  const [selectedTypeId, setSelectedTypeId] = useState<string>(() => {
    const activeCat = onlyCategory || "attendance";
    const list = workflows[activeCat] || INITIAL_WORKFLOWS[activeCat];
    return list[0]?.id || "";
  });

  // Keep workflows in sync with company store and backfill missing categories
  useEffect(() => {
    setWorkflows((prev) => {
      let changed = false;
      const next = { ...prev };
      (Object.keys(INITIAL_WORKFLOWS) as MainCategoryTab[]).forEach((cat) => {
        if (!next[cat] || next[cat].length === 0) {
          const storedCat = (company as any)?.approvalWorkflows?.[cat];
          next[cat] = normalizeWorkflowList(storedCat, INITIAL_WORKFLOWS[cat]);
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [company]);

  // Ensure an item is always selected when changing tabs or loading items
  useEffect(() => {
    const list = (workflows[activeTab] && workflows[activeTab].length > 0) ? workflows[activeTab] : (INITIAL_WORKFLOWS[activeTab] || []);
    if (list.length > 0 && (!selectedTypeId || !list.some((item) => item.id === selectedTypeId))) {
      setSelectedTypeId(list[0].id);
    }
  }, [activeTab, workflows, selectedTypeId]);

  // Filter Search in Type list
  const [typeSearch, setTypeSearch] = useState("");

  // Search Approver in Right Panel (Manual flow)
  const [approverSearch, setApproverSearch] = useState("");

  // Accordion state for Documents groups
  // Modals state
  const [addTypeModalOpen, setAddTypeModalOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypeDesc, setNewTypeDesc] = useState("");
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [emailTemplateOpen, setEmailTemplateOpen] = useState(false);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");

  const [externalApproverModalOpen, setExternalApproverModalOpen] = useState(false);
  const [extName, setExtName] = useState("");
  const [extEmail, setExtEmail] = useState("");
  const [extRole, setExtRole] = useState("External Auditor / Consultant");

  // Get active items list for current tab
  const currentCategoryList = (workflows[activeTab] && workflows[activeTab].length > 0) ? workflows[activeTab] : (INITIAL_WORKFLOWS[activeTab] || []);

  // Active selected workflow item (always normalize manualSteps so legacy/partial backend items never crash)
  const activeItem = useMemo(() => {
    const found = currentCategoryList.find((w) => w.id === selectedTypeId);
    const target = found || currentCategoryList[0] || null;
    if (!target) return null;
    return {
      ...target,
      manualSteps: Array.isArray(target.manualSteps) ? target.manualSteps : [],
    };
  }, [currentCategoryList, selectedTypeId]);

  // Handler when switching main tab
  const handleTabChange = (tab: MainCategoryTab) => {
    setActiveTab(tab);
    const list = (workflows[tab] && workflows[tab].length > 0) ? workflows[tab] : (INITIAL_WORKFLOWS[tab] || []);
    if (list.length > 0) {
      setSelectedTypeId(list[0].id);
    }
    if (!onlyCategory && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "attendance") {
        url.searchParams.delete("tab");
        url.searchParams.delete("category");
      } else {
        url.searchParams.set("tab", tab);
        url.searchParams.delete("category");
      }
      window.history.pushState({}, "", url.toString());
    }
  };

  // Helper to update active item
  const updateActiveItem = (patch: Partial<WorkflowTypeItem>) => {
    if (!activeItem) return;
    setWorkflows((prev) => {
      const list = prev[activeTab].map((item) => {
        if (item.id === activeItem.id) {
          return { ...item, ...patch };
        }
        return item;
      });
      return { ...prev, [activeTab]: list };
    });
  };

  // Helper to directly toggle show/hide (active) on any item and auto-sync
  const toggleItemActive = (itemId: string, forceActive?: boolean) => {
    setWorkflows((prev) => {
      const list = prev[activeTab].map((item) => {
        if (item.id === itemId) {
          const nextActive = forceActive !== undefined ? forceActive : !item.active;
          return { ...item, active: nextActive };
        }
        return item;
      });

      const nextWorkflows = { ...prev, [activeTab]: list };
      setCompany({
        ...company,
        approvalWorkflows: nextWorkflows as any,
        grievanceTypes: nextWorkflows.grievance.map((g) => ({
          id: g.id,
          name: g.name,
          description: g.description,
          active: g.active,
        })),
        });

      return nextWorkflows;
    });

    const isNowActive = forceActive !== undefined ? forceActive : true;
    toast.success(
      isNowActive
        ? "Workflow set to Active (Visible in Employee App)!"
        : "Workflow set to Hidden (Hidden from Employee App)!"
    );
  };

  // Add new Type Modal action
  const handleCreateNewType = () => {
    if (!newTypeName.trim()) {
      return toast.error("Please enter a valid request type name.");
    }
    const newItem: WorkflowTypeItem = {
      id: `${activeTab}-${Date.now()}`,
      name: newTypeName.trim(),
      
      category: activeTab.toUpperCase(),
      description: newTypeDesc.trim() || `Custom ${activeTab} request type`,
      active: true,
      approvalType: "sequential",
      escalationDays: 2,
      escalationAction: "Move to next approver",
      workflowMode: "manual",
      finalLevelAction: "approve_send",
      emailDelivery: true,
      manualSteps: [
        { id: `step-${Date.now()}`, name: "Reporting Manager", role: "Direct Manager", department: "Management", permission: "approve_only", embedSignature: true },
        { id: `step-${Date.now() + 1}`, name: "MD / CEO", role: "Top Level Authority", department: "Executive", permission: "final_approve", embedSignature: true },
      ],
    };

    setWorkflows((prev) => ({
      ...prev,
      [activeTab]: [...prev[activeTab], newItem],
    }));
    setSelectedTypeId(newItem.id);
    setAddTypeModalOpen(false);
    setNewTypeName("");
    setNewTypeDesc("");
    toast.success(`New ${activeTab} type created successfully!`);
  };

  // Add an Approver from Right Panel to Manual Flow
  const handleAddApproverToFlow = (person: { name: string; role: string; department?: string; id?: string }) => {
    if (!activeItem) return;
    const currentSteps = Array.isArray(activeItem.manualSteps) ? activeItem.manualSteps : [];
    const newStep: ManualApprovalStep = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      approverId: person.id,
      name: person.name,
      role: person.role,
      department: person.department || "Operations",
      permission: "approve_only",
      embedSignature: true,
    };
    updateActiveItem({
      manualSteps: [...currentSteps, newStep],
    });
    toast.success(`Added ${person.name} (${person.role}) to approval flow.`);
  };

  // Add External Approver
  const handleAddExternalApprover = () => {
    if (!extName.trim() || !extEmail.trim()) {
      return toast.error("Name and Email are required for external approver.");
    }
    handleAddApproverToFlow({
      name: extName.trim(),
      role: `${extRole} (${extEmail.trim()})`,
      department: "External Reviewer",
    });
    setExtName("");
    setExtEmail("");
    setExternalApproverModalOpen(false);
  };

  // Remove Step from Manual Flow
  const handleRemoveStep = (stepId: string) => {
    if (!activeItem) return;
    const currentSteps = Array.isArray(activeItem.manualSteps) ? activeItem.manualSteps : [];
    updateActiveItem({
      manualSteps: currentSteps.filter((s) => s.id !== stepId),
    });
  };

  // Move Step Up
  const handleMoveStepUp = (index: number) => {
    if (!activeItem || index <= 0) return;
    const currentSteps = Array.isArray(activeItem.manualSteps) ? activeItem.manualSteps : [];
    if (index >= currentSteps.length) return;
    const steps = [...currentSteps];
    const temp = steps[index - 1];
    steps[index - 1] = steps[index];
    steps[index] = temp;
    updateActiveItem({ manualSteps: steps });
  };

  // Move Step Down
  const handleMoveStepDown = (index: number) => {
    const currentSteps = Array.isArray(activeItem?.manualSteps) ? activeItem!.manualSteps : [];
    if (!activeItem || index >= currentSteps.length - 1) return;
    const steps = [...currentSteps];
    const temp = steps[index + 1];
    steps[index + 1] = steps[index];
    steps[index] = temp;
    updateActiveItem({ manualSteps: steps });
  };

  // Clear Flow
  const handleClearFlow = () => {
    if (!activeItem) return;
    updateActiveItem({ manualSteps: [] });
    toast.info("Cleared manual flow steps.");
  };

  // Save Settings Globally to Company & DynamoDB
  const handleSaveAllSettings = async () => {
    const existingWorkflows = (company as any)?.approvalWorkflows || {};
    const mergedWorkflows = {
      ...existingWorkflows,
      ...workflows,
    };

    const updatedCompany = {
      ...company,
      approvalWorkflows: mergedWorkflows as any,
      grievanceTypes: workflows.grievance.map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        active: g.active,
      })),
      documentTypes: (company as any)?.documentTypes || [],
    };

    setCompany(updatedCompany);

    try {
      const tenantId = (company as any)?.tenantId || "superadmin";
      await fetch(`${getBackendUrl()}/api/companies/approval-settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId, workflows: mergedWorkflows }),
      });
    } catch (_err) {}

    toast.success("✨ Centralized Approval & Request Workflows saved successfully!");
  };

  // Selected sample employee for live hierarchy simulation in Auto Flow
  const [selectedHierarchyEmpId, setSelectedHierarchyEmpId] = useState<string>("");

  const sampleEmployee = useMemo(() => {
    if (selectedHierarchyEmpId) {
      return employees.find((e) => e.id === selectedHierarchyEmpId) || employees[0] || null;
    }
    // Prefer employee who has a manager to demonstrate real upward levels
    return employees.find((e) => !!e.managerId) || employees[0] || null;
  }, [employees, selectedHierarchyEmpId]);

  const upwardChain = useMemo(() => {
    if (!sampleEmployee) return [];
    return getUpwardHierarchyChain(sampleEmployee, employees);
  }, [sampleEmployee, employees]);

  // Filtered available employees & authorities for right panel - strictly from real company database
  const filteredApprovers = useMemo(() => {
    const q = approverSearch.toLowerCase().trim();

    // Pull from real registered employees
    const fromEmployees = (employees || []).map((e) => ({
      id: e.id,
      name: e.name,
      role: e.designation || "Employee",
      department: e.department || "General",
      empCode: e.empCode,
      photoDataUrl: e.photoDataUrl,
    }));

    if (!q) return fromEmployees;
    return fromEmployees.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.department.toLowerCase().includes(q) ||
        (a.empCode && a.empCode.toLowerCase().includes(q))
    );
  }, [employees, approverSearch]);

  const filteredTypeList = useMemo(() => {
    const q = typeSearch.toLowerCase().trim();
    if (!q) return currentCategoryList;
    return currentCategoryList.filter((item) => item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q));
  }, [currentCategoryList, typeSearch]);

  return (
    <div className="space-y-6 pb-20 max-w-[1520px] mx-auto w-full min-w-0">
      {/* Top Breadcrumb & Actions Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span className="hover:text-foreground cursor-pointer">
              {onlyCategory === "documents" ? "Document Approvals" : "Configuration Workflow"}
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            <span className="text-foreground capitalize">{activeTab === "loan" ? "Advance Loan Request" : activeTab === "documents" ? "Official Documents" : activeTab}</span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            {activeTab === "documents"
              ? "Configure multi-level approval workflows, escalation, dynamic templates, and signatories for official company documents."
              : `Configure approval workflow, escalation and final level action for ${activeTab === "grievance" ? "grievance requests" : activeTab === "attendance" ? "attendance related requests" : activeTab === "loan" ? "employee advance loan requests" : "compensatory off leave credit requests"}.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="h-9 px-3.5 rounded-xl text-xs font-semibold bg-card border-border hover:bg-muted"
            onClick={() => setHowItWorksOpen(true)}
          >
            <HelpCircle className="h-3.5 w-3.5 mr-1.5 text-primary" /> How it works
          </Button>
          <Button
            size="sm"
            className="h-9 px-4 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-soft"
            onClick={handleSaveAllSettings}
          >
            <Save className="h-3.5 w-3.5 mr-1.5" /> Save Settings
          </Button>
        </div>
      </div>

      {/* Top Primary Category Frosted Capsule Tab Bar (Left-aligned) */}
      {!onlyCategory && (
        <div className="flex items-center justify-start gap-4 flex-wrap pb-1">
          <div className="inline-flex items-center gap-1 p-1 sm:gap-1.5 sm:p-1.5 rounded-full border border-primary/35 dark:border-primary/45 bg-card/75 dark:bg-card/50 backdrop-blur-xl shadow-xs shadow-primary/5">
            {canShowAttendanceTab && (
              <button
                type="button"
                onClick={() => handleTabChange("attendance")}
                className={cn(
                  "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeTab === "attendance"
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {activeTab === "attendance" && (
                  <motion.div
                    layoutId="approvalSettingsCategoryActivePill"
                    className="absolute inset-0 bg-primary rounded-full shadow-sm"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <CalendarCheck className="h-4 w-4 shrink-0" />
                  <span>Attendance</span>
                </span>
              </button>
            )}

            {canShowGrievanceTab && (
              <button
                type="button"
                onClick={() => handleTabChange("grievance")}
                className={cn(
                  "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeTab === "grievance"
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {activeTab === "grievance" && (
                  <motion.div
                    layoutId="approvalSettingsCategoryActivePill"
                    className="absolute inset-0 bg-primary rounded-full shadow-sm"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <MessageSquareHeart className="h-4 w-4 shrink-0" />
                  <span>Grievance</span>
                </span>
              </button>
            )}

            {canShowLoanTab && (
              <button
                type="button"
                onClick={() => handleTabChange("loan")}
                className={cn(
                  "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeTab === "loan"
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {activeTab === "loan" && (
                  <motion.div
                    layoutId="approvalSettingsCategoryActivePill"
                    className="absolute inset-0 bg-primary rounded-full shadow-sm"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <Banknote className="h-4 w-4 shrink-0" />
                  <span>Advance Loan Request</span>
                </span>
              </button>
            )}

            {canShowCompOffTab && (
              <button
                type="button"
                onClick={() => handleTabChange("compoff")}
                className={cn(
                  "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeTab === "compoff"
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {activeTab === "compoff" && (
                  <motion.div
                    layoutId="approvalSettingsCategoryActivePill"
                    className="absolute inset-0 bg-primary rounded-full shadow-sm"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <Coffee className="h-4 w-4 shrink-0" />
                  <span>Comp-Off</span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main 2-Panel Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start w-full min-w-0">
        {/* Left Column: Type Selector (3 cols) */}
        <div className="lg:col-span-3 min-w-0 rounded-2xl border border-border bg-card p-4 space-y-4 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-foreground truncate">
              Select {activeTab === "grievance" ? "Grievance" : activeTab === "attendance" ? "Attendance" : activeTab === "loan" ? "Loan" : "Comp-Off"}
            </span>
            <Button
              size="sm"
              className="h-8 px-2.5 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl shadow-xs shrink-0"
              onClick={() => setAddTypeModalOpen(true)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Add Type
            </Button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={typeSearch}
              onChange={(e) => setTypeSearch(e.target.value)}
              placeholder="Search..."
              className="h-8 pl-8 text-xs bg-muted/30"
            />
          </div>

          
            <div className="space-y-1.5 max-h-[640px] overflow-y-auto pr-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground px-1 pb-1">
                <span className="truncate">All {activeTab === "grievance" ? "Grievances" : activeTab === "attendance" ? "Attendance" : activeTab === "compoff" ? "Comp-Off" : "Loans"}</span>
                <Badge variant="secondary" className="text-[10px] h-4 px-1.5 font-bold shrink-0">
                  {currentCategoryList.length}
                </Badge>
              </div>

              <TooltipProvider delayDuration={150}>
                {filteredTypeList.map((typeItem) => {
                  const isSelected = typeItem.id === activeItem?.id;
                  return (
                    <div
                      key={typeItem.id}
                      onClick={() => setSelectedTypeId(typeItem.id)}
                      className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-all border ${
                        isSelected
                          ? "bg-primary/10 border-primary/40 text-foreground font-semibold shadow-xs"
                          : "bg-card hover:bg-muted/50 border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <FileText className={`h-4 w-4 shrink-0 ${isSelected ? "text-primary" : "text-muted-foreground"}`} />
                            <span className="text-xs truncate">{typeItem.name}</span>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="start" className="bg-foreground text-background text-xs font-semibold px-2.5 py-1.5 shadow-xl max-w-xs break-words z-50">
                          {typeItem.name}
                        </TooltipContent>
                      </Tooltip>

                      <div className="flex items-center gap-1.5 shrink-0 ml-1.5" onClick={(e) => e.stopPropagation()}>
                        <span className={`text-[10px] font-bold ${typeItem.active !== false ? "text-primary" : "text-muted-foreground"}`}>
                          {typeItem.active !== false ? "Shown" : "Hidden"}
                        </span>
                        <Switch
                          checked={typeItem.active !== false}
                          onCheckedChange={(checked) => toggleItemActive(typeItem.id, checked)}
                          className="scale-75 origin-right data-[state=checked]:bg-primary"
                          title={typeItem.active !== false ? "Visible in Employee App (Click to hide)" : "Hidden in Employee App (Click to show)"}
                        />
                      </div>
                    </div>
                  );
                })}
              </TooltipProvider>
            </div>
        </div>

        {/* Right Area: Selected Type Configuration Studio (9 cols) */}
        {activeItem ? (
          <div className="lg:col-span-9 min-w-0 space-y-4">
            {/* Header of selected type */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4 min-w-0">
              {/* Row 1: Title, Visibility & Main Actions */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 min-w-0">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2 className="text-xl font-bold font-display text-foreground">{activeItem.name}</h2>
                    <div className="flex items-center gap-2 px-3 py-1 rounded-xl border border-border bg-muted/20 shadow-2xs shrink-0">
                      <span className={`text-xs font-bold ${activeItem.active !== false ? "text-primary" : "text-muted-foreground"}`}>
                        {activeItem.active !== false ? "👁️ Visible in App" : "🚫 Hidden from App"}
                      </span>
                      <Switch
                        checked={activeItem.active !== false}
                        onCheckedChange={(checked) => {
                          updateActiveItem({ active: checked });
                          toggleItemActive(activeItem.id, checked);
                        }}
                        className="data-[state=checked]:bg-primary"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Category: <span className="font-semibold text-foreground">{activeItem.name}</span> · {activeItem.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8.5 px-3.5 rounded-xl text-xs font-semibold bg-card border-border hover:bg-muted shadow-2xs"
                    onClick={() => {
                      setEmailSubject(activeItem.emailSubjectTemplate || `Notification: ${activeItem.name} Approved`);
                      setEmailBody(activeItem.emailBodyTemplate || `Hello {{employee_name}},\n\nYour request for "${activeItem.name}" has been officially approved and processed.\n\nBest regards,\nHR & Management Team`);
                      setEmailTemplateOpen(true);
                    }}
                  >
                    <Eye className="h-3.5 w-3.5 mr-1.5 text-primary" /> View / Edit Email Template
                  </Button>
                </div>
              </div>
            </div>

            {/* Top Settings Row: Approval Type & Escalation Settings */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 min-w-0">
              {/* Approval Type Radio Cards (7 cols) */}
              <div className="xl:col-span-7 min-w-0 rounded-2xl border border-border bg-card p-4 space-y-3 shadow-soft">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-foreground">Approval Type</div>
                  <div className="text-[11px] text-muted-foreground">Choose how approvals should be handled.</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  {/* Sequential */}
                  <div
                    onClick={() => updateActiveItem({ approvalType: "sequential" })}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                      activeItem.approvalType === "sequential"
                        ? "bg-primary/10 border-primary/40 text-foreground"
                        : "bg-muted/30 hover:bg-muted/60 border-border text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`h-4 w-4 shrink-0 aspect-square rounded-full border-2 flex items-center justify-center transition-all ${
                        activeItem.approvalType === "sequential"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-muted-foreground/50 bg-background/50"
                      }`}>
                        {activeItem.approvalType === "sequential" && <div className="h-1.5 w-1.5 rounded-full bg-primary-foreground shrink-0 aspect-square"></div>}
                      </div>
                      <span className="text-xs font-bold">Sequential</span>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground mt-2">One by one in order</span>
                  </div>

                  {/* All Must Approve */}
                  <div
                    onClick={() => updateActiveItem({ approvalType: "all" })}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                      activeItem.approvalType === "all"
                        ? "bg-primary/10 border-primary/40 text-foreground"
                        : "bg-muted/30 hover:bg-muted/60 border-border text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`h-4 w-4 shrink-0 aspect-square rounded-full border-2 flex items-center justify-center transition-all ${
                        activeItem.approvalType === "all"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-muted-foreground/50 bg-background/50"
                      }`}>
                        {activeItem.approvalType === "all" && <div className="h-1.5 w-1.5 rounded-full bg-primary-foreground shrink-0 aspect-square"></div>}
                      </div>
                      <span className="text-xs font-bold">All Must Approve</span>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground mt-2">All approvers must approve</span>
                  </div>

                  {/* Any One Approve */}
                  <div
                    onClick={() => updateActiveItem({ approvalType: "any" })}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                      activeItem.approvalType === "any"
                        ? "bg-primary/10 border-primary/40 text-foreground"
                        : "bg-muted/30 hover:bg-muted/60 border-border text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`h-4 w-4 shrink-0 aspect-square rounded-full border-2 flex items-center justify-center transition-all ${
                        activeItem.approvalType === "any"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-muted-foreground/50 bg-background/50"
                      }`}>
                        {activeItem.approvalType === "any" && <div className="h-1.5 w-1.5 rounded-full bg-primary-foreground shrink-0 aspect-square"></div>}
                      </div>
                      <span className="text-xs font-bold">Any One Approve</span>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground mt-2">Any one approver can approve</span>
                  </div>
                </div>
              </div>

              {/* Escalation Settings (5 cols) */}
              <div className="xl:col-span-5 min-w-0 rounded-2xl border border-border bg-card p-4 space-y-3 shadow-soft flex flex-col justify-between">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-foreground">Escalation Settings</div>
                  <div className="text-[11px] text-muted-foreground">If no action is taken within threshold.</div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground font-medium shrink-0">Threshold:</span>
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      value={activeItem.escalationDays}
                      onChange={(e) => updateActiveItem({ escalationDays: parseInt(e.target.value) || 2 })}
                      className="w-16 h-8.5 text-xs font-bold text-center bg-muted/30 shrink-0"
                    />
                    <Select defaultValue="days">
                      <SelectTrigger className="w-22 h-8.5 text-xs shrink-0"><SelectValue placeholder="Days" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="days">Days</SelectItem>
                        <SelectItem value="hours">Hours</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground font-medium shrink-0">Then:</span>
                    <Select
                      value={activeItem.escalationAction}
                      onValueChange={(val) => updateActiveItem({ escalationAction: val })}
                    >
                      <SelectTrigger className="w-full h-8.5 text-xs font-semibold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Move to next approver">Move to next approver</SelectItem>
                        <SelectItem value="Send to HR Manager">Send to HR Manager</SelectItem>
                        <SelectItem value="Auto Approve">Auto Approve</SelectItem>
                        <SelectItem value="Auto Decline">Auto Decline</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </div>

            {/* Workflow Mode Tabs (Auto Hierarchical vs Manual Drag & Drop) */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-5 min-w-0">
              <div className="flex items-center border-b border-border pb-3 gap-4 sm:gap-6 overflow-x-auto no-scrollbar w-full min-w-0">
                <button
                  onClick={() => updateActiveItem({ workflowMode: "auto" })}
                  className={`flex items-center gap-2 pb-2 text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 relative ${
                    activeItem.workflowMode === "auto"
                      ? "text-primary after:absolute after:bottom-[-13px] after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Auto Approval Flow (Hierarchical)</span>
                  <span className="hidden sm:inline text-[11px] font-normal text-muted-foreground">· Dynamic Reporting Hierarchy</span>
                </button>

                <button
                  onClick={() => updateActiveItem({ workflowMode: "manual" })}
                  className={`flex items-center gap-2 pb-2 text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 relative ${
                    activeItem.workflowMode === "manual"
                      ? "text-primary after:absolute after:bottom-[-13px] after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <UsersIcon className="h-4 w-4 shrink-0" />
                  <span>Manual Approval Flow</span>
                  <span className="hidden sm:inline text-[11px] font-normal text-muted-foreground">· Custom Multi-Stage Flow</span>
                </button>
              </div>

              {/* TAB 1 CONTENT: AUTO APPROVAL FLOW (HIERARCHICAL) */}
              {activeItem.workflowMode === "auto" && (
                <div className="space-y-4 pt-2 min-w-0">
                  {/* Live Simulation Top Employee Selector */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-muted/20 border border-border min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-8 w-8 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
                        <UsersIcon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-foreground">Live Organization Hierarchy Simulation</div>
                        <div className="text-[11px] text-muted-foreground truncate">Select any employee to view their real-time upward reporting hierarchy.</div>
                      </div>
                    </div>

                    <div className="w-full sm:w-80 shrink-0">
                      <Select
                        value={sampleEmployee?.id || ""}
                        onValueChange={(val) => setSelectedHierarchyEmpId(val)}
                      >
                        <SelectTrigger className="h-9 text-xs font-semibold bg-card border-border w-full">
                          <SelectValue placeholder="Select employee to preview chain..." />
                        </SelectTrigger>
                        <SelectContent className="max-h-72">
                          {employees.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              {e.name} ({e.empCode || "EMP"} · {e.designation})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start min-w-0">
                    {/* Left Flow Stack (7 cols) */}
                    <div className="xl:col-span-7 min-w-0 space-y-4">
                      {/* Requesting Employee Card */}
                      {sampleEmployee && (
                        <div className="p-3.5 rounded-2xl border border-border bg-card flex items-center justify-between shadow-2xs min-w-0">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-9 w-9 rounded-full bg-primary/10 text-primary grid place-items-center font-bold text-xs shrink-0 overflow-hidden">
                              {sampleEmployee.photoDataUrl ? (
                                <img src={sampleEmployee.photoDataUrl} className="h-full w-full object-cover" alt="" />
                              ) : (
                                sampleEmployee.name.slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-foreground flex items-center gap-2">
                                <span className="truncate">{sampleEmployee.name}</span>
                                <Badge variant="outline" className="text-[9.5px] px-1.5 py-0 font-mono text-muted-foreground shrink-0">
                                  {sampleEmployee.empCode}
                                </Badge>
                              </div>
                              <div className="text-[11px] text-muted-foreground truncate">
                                Requester / Applicant · {sampleEmployee.designation} ({sampleEmployee.department})
                              </div>
                            </div>
                          </div>
                          <Badge variant="secondary" className="text-[10px] font-bold shrink-0">
                            Applicant
                          </Badge>
                        </div>
                      )}

                      {/* Dynamic Upward Levels */}
                      {upwardChain.length > 0 ? (
                        <div className="space-y-3 min-w-0">
                          {upwardChain.map((mgr, idx) => {
                            const isDirect = idx === 0;
                            const isTop = idx === upwardChain.length - 1;
                            return (
                              <div key={mgr.id} className="space-y-3 min-w-0">
                                <div className="grid place-items-center text-muted-foreground py-0.5">
                                  <ArrowDown className="h-4 w-4 text-primary" />
                                </div>
                                <div className="p-3.5 rounded-2xl border border-primary/30 bg-primary/5 flex items-center justify-between shadow-2xs min-w-0">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="h-9 w-9 rounded-full bg-primary/20 text-primary grid place-items-center font-bold text-xs shrink-0 overflow-hidden">
                                      {mgr.photoDataUrl ? (
                                        <img src={mgr.photoDataUrl} className="h-full w-full object-cover" alt="" />
                                      ) : (
                                        mgr.name.slice(0, 2).toUpperCase()
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-foreground flex items-center gap-2">
                                        <span className="truncate">{mgr.name}</span>
                                        <Badge variant="outline" className="text-[9.5px] px-1.5 py-0 font-mono text-muted-foreground shrink-0">
                                          {mgr.empCode}
                                        </Badge>
                                      </div>
                                      <div className="text-[11px] text-muted-foreground truncate">
                                        {isDirect ? "Direct Reporting Manager (Level 1)" : isTop ? "Top Level Authority / Executive" : `Reporting Manager (Level ${idx + 1})`} · {mgr.designation} ({mgr.department})
                                      </div>
                                    </div>
                                  </div>
                                  <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold shrink-0">
                                    {isTop ? "Final Stage" : `Level ${idx + 1}`}
                                  </Badge>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-5 rounded-2xl border border-blue-500/30 bg-blue-500/5 text-center space-y-1.5">
                          <ShieldCheck className="h-7 w-7 text-blue-600 dark:text-blue-400 mx-auto" />
                          <div className="text-xs font-bold text-foreground">Direct Approval / Top Level Executive</div>
                          <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
                            {sampleEmployee ? sampleEmployee.name : "This member"} has no higher reporting manager assigned in Organization Structure. Requests submitted will route directly to final approval action.
                          </p>
                        </div>
                      )}

                      {/* Final Level Action Radio selector */}
                      <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3 min-w-0">
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-foreground">Final Level Action (MD / CEO)</div>
                          <div className="text-[11px] text-muted-foreground">Choose action at the final level.</div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {/* Approve Manually */}
                          <div
                            onClick={() => updateActiveItem({ finalLevelAction: "approve_send" })}
                            className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${
                              activeItem.finalLevelAction === "approve_send" || activeItem.finalLevelAction === "approve_only"
                                ? "bg-primary/15 border-primary text-foreground font-semibold"
                                : "bg-card hover:bg-muted/50 border-border text-muted-foreground"
                            }`}
                          >
                            <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground mx-auto grid place-items-center mb-1.5">
                              <Check className="h-3.5 w-3.5" />
                            </div>
                            <div className="text-xs font-bold">Approve Manually</div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">Authority will review & approve manually</div>
                          </div>

                          {/* Auto Approve */}
                          <div
                            onClick={() => updateActiveItem({ finalLevelAction: "auto_approve" })}
                            className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${
                              activeItem.finalLevelAction === "auto_approve"
                                ? "bg-blue-500/15 border-blue-500 text-foreground font-semibold"
                                : "bg-card hover:bg-muted/50 border-border text-muted-foreground"
                            }`}
                          >
                            <div className="h-6 w-6 rounded-full bg-blue-600 text-white mx-auto grid place-items-center mb-1.5">
                              <Zap className="h-3.5 w-3.5" />
                            </div>
                            <div className="text-xs font-bold">Auto Approve</div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">Automatically approves upon timeout</div>
                          </div>

                          {/* Auto Decline */}
                          <div
                            onClick={() => updateActiveItem({ finalLevelAction: "auto_decline" })}
                            className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${
                              activeItem.finalLevelAction === "auto_decline"
                                ? "bg-red-500/15 border-red-500 text-foreground font-semibold"
                                : "bg-card hover:bg-muted/50 border-border text-muted-foreground"
                            }`}
                          >
                            <div className="h-6 w-6 rounded-full bg-red-600 text-white mx-auto grid place-items-center mb-1.5">
                              <XCircle className="h-3.5 w-3.5" />
                            </div>
                            <div className="text-xs font-bold">Auto Decline</div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">Automatically declines upon timeout</div>
                          </div>
                        </div>

                        <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-3 flex items-start gap-2.5 text-[11px] text-blue-700 dark:text-blue-300">
                          <Info className="h-4 w-4 shrink-0 mt-0.5" />
                          <div>
                            <strong>How Real-Time Auto Flow Works?</strong> The request dynamically climbs the requesting employee's real upward manager chain configured in <strong>Organization Structure</strong>. When any manager approves & forwards, it moves to the next senior authority.
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right Preview & Email Delivery (5 cols) */}
                    <div className="xl:col-span-5 min-w-0 space-y-4">
                      {/* Live Preview Stepper */}
                      <div className="rounded-2xl border border-border bg-card p-4 space-y-3.5 shadow-soft min-w-0">
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-foreground">Real-Time Approval Flow Preview</div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {sampleEmployee ? `Active pipeline for ${sampleEmployee.name}` : "Organization upward route"}
                          </div>
                        </div>

                        <div className="space-y-3 pt-1 min-w-0">
                          {upwardChain.length > 0 ? (
                            upwardChain.map((mgr, idx) => {
                              const isTop = idx === upwardChain.length - 1;
                              return (
                                <div key={mgr.id} className="flex items-center justify-between p-2 rounded-xl bg-muted/20 border border-border/50 min-w-0">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="h-6 w-6 rounded-full bg-primary text-primary-foreground text-[11px] font-bold grid place-items-center shrink-0">
                                      {idx + 1}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold truncate text-foreground">{mgr.name}</div>
                                      <div className="text-[10.5px] text-muted-foreground truncate">{mgr.designation}</div>
                                    </div>
                                  </div>
                                  <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/20 font-bold shrink-0">
                                    {isTop ? "Final Level" : `Stage ${idx + 1}`}
                                  </Badge>
                                </div>
                              );
                            })
                          ) : (
                            <div className="p-3 text-center text-xs text-muted-foreground">
                              Direct Final Level Approval (No intermediate managers)
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-border flex items-center justify-between text-xs">
                          <span className="text-muted-foreground font-medium">Final Level Action:</span>
                          <span className="font-bold text-primary capitalize">
                            {activeItem.finalLevelAction === "approve_send" ? "Approve Manually" : activeItem.finalLevelAction === "auto_approve" ? "Auto Approve" : "Auto Decline"}
                          </span>
                        </div>
                      </div>

                      {/* Email Delivery Card */}
                      <div className="rounded-2xl border border-border bg-card p-4 flex items-center justify-between shadow-soft min-w-0">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-8 w-8 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0">
                            <Mail className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">Email Delivery</div>
                            <div className="text-[11px] text-muted-foreground truncate">Sent to employee mail after final approval.</div>
                          </div>
                        </div>
                        <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 font-bold text-[10px] shrink-0">
                          Active
                        </Badge>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2 CONTENT: MANUAL APPROVAL FLOW (STEP BUILDER) */}
              {activeItem.workflowMode === "manual" && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 pt-2 min-w-0">
                  {/* Left Canvas: Step List Builder (7 cols) */}
                  <div className="xl:col-span-7 min-w-0 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-foreground truncate">Configure Manual Approval Flow</h3>
                        <p className="text-[11px] text-muted-foreground truncate">Add and configure customized multi-level approval steps.</p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2.5 text-[11px] text-muted-foreground hover:text-red-600 hover:bg-red-500/10 rounded-lg shrink-0"
                        onClick={handleClearFlow}
                      >
                        <Trash2 className="h-3 w-3 mr-1" /> Clear Flow
                      </Button>
                    </div>

                    {/* Steps list */}
                    <div className="space-y-2.5 min-h-[220px] min-w-0">
                      {(activeItem.manualSteps || []).length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-border p-8 text-center bg-muted/10 space-y-2">
                          <UsersIcon className="h-8 w-8 mx-auto text-muted-foreground/60" />
                          <div className="text-xs font-semibold text-foreground">No Approval Steps Configured</div>
                          <p className="text-[11px] text-muted-foreground max-w-sm mx-auto">
                            Click the <strong>(+)</strong> icon next to any authority in the right panel or click "Add Another Step" below.
                          </p>
                        </div>
                      ) : (
                        (activeItem.manualSteps || []).map((step, idx, allSteps) => (
                          <div
                            key={step.id || `step-${idx}`}
                            className="rounded-xl border border-border bg-card shadow-xs hover:border-primary/40 transition-all min-w-0 overflow-hidden"
                          >
                            {/* Top / Approver Header Row */}
                            <div className="p-3 flex items-center justify-between gap-2.5 min-w-0">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <div className="flex flex-col gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveStepUp(idx)}
                                    className="text-muted-foreground hover:text-foreground disabled:opacity-20 text-[10px] leading-none p-0.5"
                                    title="Move Up"
                                  >
                                    ▲
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === allSteps.length - 1}
                                    onClick={() => handleMoveStepDown(idx)}
                                    className="text-muted-foreground hover:text-foreground disabled:opacity-20 text-[10px] leading-none p-0.5"
                                    title="Move Down"
                                  >
                                    ▼
                                  </button>
                                </div>

                                <span className="h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold grid place-items-center shrink-0">
                                  {idx + 1}
                                </span>

                                <div className="h-8 w-8 rounded-full bg-primary/10 text-primary grid place-items-center font-bold text-xs shrink-0 border border-primary/20">
                                  {(step.name || "A").split(" ").filter(Boolean).map((n) => n[0]).join("").slice(0, 2).toUpperCase() || "A"}
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold text-foreground truncate" title={step.name}>{step.name}</div>
                                  <div className="text-[10.5px] text-muted-foreground truncate" title={`${step.role} · ${step.department}`}>
                                    {step.role} · <span className="text-muted-foreground/80">{step.department}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Delete Step Button */}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-red-600 hover:bg-red-500/10 rounded-lg shrink-0"
                                onClick={() => handleRemoveStep(step.id)}
                                title="Remove Step"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>

                            {/* Controls Row: Permission Select & Signature Switch */}
                            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3 py-2 bg-muted/20 border-t border-border/60">
                              <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                                <span className="text-[10.5px] font-semibold text-muted-foreground whitespace-nowrap">Action:</span>
                                <Select
                                  value={step.permission}
                                  onValueChange={(val: any) => {
                                    const updated = (activeItem.manualSteps || []).map((s) => s.id === step.id ? { ...s, permission: val } : s);
                                    updateActiveItem({ manualSteps: updated });
                                  }}
                                >
                                  <SelectTrigger className="h-7.5 w-full sm:w-36 text-xs font-semibold bg-card border-border shadow-2xs">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="approve_edit">Approve + Edit</SelectItem>
                                    <SelectItem value="approve_only">Approve Only</SelectItem>
                                    <SelectItem value="can_edit">Can Edit</SelectItem>
                                    <SelectItem value="view_only">View Only</SelectItem>
                                    <SelectItem value="final_approve">Final Approve</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>

                              {/* Embed Signature Toggle */}
                              <div className="flex items-center gap-2 bg-card border border-border px-2.5 py-1 rounded-lg shadow-2xs shrink-0">
                                <span className="text-[10.5px] font-medium text-foreground whitespace-nowrap">Embed Signature</span>
                                <Switch
                                  checked={step.embedSignature}
                                  onCheckedChange={(checked) => {
                                    const updated = (activeItem.manualSteps || []).map((s) => s.id === step.id ? { ...s, embedSignature: checked } : s);
                                    updateActiveItem({ manualSteps: updated });
                                  }}
                                  className="data-[state=checked]:bg-primary scale-90"
                                  title="Embed digital signature upon approval"
                                />
                                <span className="text-xs">✍</span>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <Button
                      variant="outline"
                      className="w-full h-9 rounded-xl text-xs font-bold border-dashed border-border hover:border-primary hover:bg-primary/5 text-primary"
                      onClick={() => handleAddApproverToFlow({ name: "Department Manager", role: "Management Reviewer", department: "Operations" })}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Another Step
                    </Button>
                  </div>

                  {/* Right Panel: Add Approvers Directory & Final Level Action (5 cols) */}
                  <div className="xl:col-span-5 min-w-0 space-y-4">
                    {/* Approvers Directory */}
                    <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-soft min-w-0">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-foreground">Add Approvers</div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[10px] text-primary hover:bg-primary/10 rounded-md font-bold"
                          onClick={() => setExternalApproverModalOpen(true)}
                        >
                          <UserPlus className="h-3 w-3 mr-1" /> External
                        </Button>
                      </div>

                      <div className="relative">
                        <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={approverSearch}
                          onChange={(e) => setApproverSearch(e.target.value)}
                          placeholder="Search approvers..."
                          className="h-8 pl-8 text-xs bg-muted/30"
                        />
                      </div>

                      <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                        {filteredApprovers.map((person) => (
                          <div
                            key={person.id || person.name}
                            className="p-2 rounded-xl border border-border/60 bg-muted/15 flex items-center justify-between gap-2 hover:bg-muted/40 transition-all min-w-0"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="h-7 w-7 rounded-full bg-primary/10 text-primary font-bold text-[10px] grid place-items-center shrink-0">
                                {(person.name || "A").split(" ").filter(Boolean).map((n) => n[0]).join("").slice(0, 2).toUpperCase() || "A"}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate text-foreground">{person.name}</div>
                                <div className="text-[10px] text-muted-foreground truncate">{person.role}</div>
                              </div>
                            </div>

                            <Button
                              size="icon"
                              className="h-6 w-6 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground shrink-0 shadow-xs"
                              onClick={() => handleAddApproverToFlow(person)}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Final Level Action (MD / CEO) */}
                    <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-soft min-w-0">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-foreground">Final Level Action (MD / CEO)</div>
                        <div className="text-[11px] text-muted-foreground">Choose action at the final level.</div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {/* Approve & Send */}
                        <div
                          onClick={() => updateActiveItem({ finalLevelAction: "approve_send" })}
                          className={`p-2.5 rounded-xl border text-center cursor-pointer transition-all ${
                            activeItem.finalLevelAction === "approve_send"
                              ? "bg-primary/15 border-primary text-foreground font-semibold"
                              : "bg-muted/20 hover:bg-muted/40 border-border text-muted-foreground"
                          }`}
                        >
                          <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground mx-auto grid place-items-center mb-1">
                            <Check className="h-3.5 w-3.5" />
                          </div>
                          <div className="text-[11px] font-bold">Approve & Send</div>
                          <div className="text-[9.5px] text-muted-foreground mt-0.5">Approve, embed sign and send</div>
                        </div>

                        {/* Approve Only */}
                        <div
                          onClick={() => updateActiveItem({ finalLevelAction: "approve_only" })}
                          className={`p-2.5 rounded-xl border text-center cursor-pointer transition-all ${
                            activeItem.finalLevelAction === "approve_only"
                              ? "bg-blue-500/15 border-blue-500 text-foreground font-semibold"
                              : "bg-muted/20 hover:bg-muted/40 border-border text-muted-foreground"
                          }`}
                        >
                          <div className="h-6 w-6 rounded-full bg-blue-600 text-white mx-auto grid place-items-center mb-1">
                            <FileSignature className="h-3.5 w-3.5" />
                          </div>
                          <div className="text-[11px] font-bold">Approve Only</div>
                          <div className="text-[9.5px] text-muted-foreground mt-0.5">Approve & sign, do not send</div>
                        </div>

                        {/* Reject */}
                        <div
                          onClick={() => updateActiveItem({ finalLevelAction: "reject" })}
                          className={`p-2.5 rounded-xl border text-center cursor-pointer transition-all ${
                            activeItem.finalLevelAction === "reject"
                              ? "bg-red-500/15 border-red-500 text-foreground font-semibold"
                              : "bg-muted/20 hover:bg-muted/40 border-border text-muted-foreground"
                          }`}
                        >
                          <div className="h-6 w-6 rounded-full bg-red-600 text-white mx-auto grid place-items-center mb-1">
                            <XCircle className="h-3.5 w-3.5" />
                          </div>
                          <div className="text-[11px] font-bold">Reject</div>
                          <div className="text-[9.5px] text-muted-foreground mt-0.5">Reject the request</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Status Legend & Mandatory Sign Notice */}
            <div className="rounded-xl bg-muted/30 border border-border p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-muted-foreground">
              <div className="flex items-center gap-4 flex-wrap">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary"></span> Approved</span>
                <span className="flex items-center gap-1.5"><span className="text-primary font-bold">✍</span> Signature Embedded</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border border-muted-foreground"></span> Pending</span>
                <span className="flex items-center gap-1.5"><span className="text-muted-foreground">✍</span> Signature Not Embedded</span>
              </div>
            </div>

            <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-3 flex items-center gap-2.5 text-xs text-blue-700 dark:text-blue-300">
              <Info className="h-4 w-4 shrink-0" />
              <span>
                <strong>Note:</strong> Every Form & Letter is automatically dispatched to the employee's registered mail ID upon final approval. MD Sign, HOD Sign, and HR Sign are applied in accordance with the configured approval workflow.
              </span>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-9 rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground">
            No item selected. Please select a request type from the left list.
          </div>
        )}
      </div>

      {/* MODAL 1: ADD NEW TYPE */}
      <Dialog open={addTypeModalOpen} onOpenChange={setAddTypeModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add {activeTab === "grievance" ? "Grievance" : activeTab === "attendance" ? "Attendance" : activeTab === "loan" ? "Loan" : "Comp-Off"} Type</DialogTitle>
            <DialogDescription>
              Define a new request category to configure its dedicated multi-stage approval workflow.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            
            <div className="space-y-1.5">
              <Label className="text-xs">Document / Type Name *</Label>
              <Input
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                placeholder="e.g. Custom Request Type"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Input
                value={newTypeDesc}
                onChange={(e) => setNewTypeDesc(e.target.value)}
                placeholder="Brief summary of this request or letter workflow"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddTypeModalOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateNewType} className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold">
              Add Type
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: HOW IT WORKS */}
      <Dialog open={howItWorksOpen} onOpenChange={setHowItWorksOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Info className="h-5 w-5 text-primary" /> Centralized Approvals & Requests Engine
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <p>
              The <strong>Centralized Approval Settings</strong> module allows company administrators to configure standard multi-level workflows across 4 critical operational workflows: <strong>Attendance</strong>, <strong>Grievances</strong>, <strong>Advance Loan Requests</strong>, and <strong>Comp-Off Credits</strong>.
            </p>
            <div className="space-y-2 rounded-xl bg-muted/40 p-3">
              <div className="font-bold text-foreground">1. Auto Approval Flow (Hierarchical)</div>
              <p>Follows the dynamic upward reporting manager chain of the requesting employee (Level 1 → Level 2 → Level 3 → MD/CEO) automatically.</p>
              
              <div className="font-bold text-foreground mt-2">2. Manual Approval Flow</div>
              <p>Allows precise custom stage configurations by dragging & dropping specific approvers (HR, Finance, HOD, MD) and specifying custom permissions (Approve + Edit, Approve Only, Final Approve) with optional digital signature embedding.</p>

              <div className="font-bold text-foreground mt-2">3. Auto Escalation & Final Level Actions</div>
              <p>Defines automated rule escalation if an approver does not act within specified threshold days, and triggers automatic email delivery of the approved letters/forms to the employee's inbox.</p>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setHowItWorksOpen(false)} className="w-full bg-primary text-primary-foreground font-bold">
              Got It
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 3: VIEW / EDIT EMAIL TEMPLATE */}
      <Dialog open={emailTemplateOpen} onOpenChange={setEmailTemplateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary" /> Email Template: {activeItem?.name}
            </DialogTitle>
            <DialogDescription>
              Customize the automatic email notification sent to employees upon final approval.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Subject</Label>
              <Input
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Email subject..."
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Message Body</Label>
              <textarea
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="w-full h-36 p-2.5 text-xs rounded-xl border border-border bg-card font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <span className="text-[11px] text-muted-foreground">Available tags: <code>{"{{employee_name}}"}</code>, <code>{"{{emp_code}}"}</code>, <code>{"{{company_name}}"}</code></span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEmailTemplateOpen(false)}>Cancel</Button>
            <Button
              onClick={() => {
                updateActiveItem({ emailSubjectTemplate: emailSubject, emailBodyTemplate: emailBody });
                setEmailTemplateOpen(false);
                toast.success("Email template saved!");
              }}
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
            >
              Save Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 4: ADD EXTERNAL APPROVER */}
      <Dialog open={externalApproverModalOpen} onOpenChange={setExternalApproverModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add External Approver</DialogTitle>
            <DialogDescription>Include an external consultant, auditor, or legal reviewer in this workflow.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Full Name *</Label>
              <Input value={extName} onChange={(e) => setExtName(e.target.value)} placeholder="e.g. Advocate Rajesh Sharma" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Email Address *</Label>
              <Input type="email" value={extEmail} onChange={(e) => setExtEmail(e.target.value)} placeholder="rajesh@legalconsult.com" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Role / Designation</Label>
              <Input value={extRole} onChange={(e) => setExtRole(e.target.value)} placeholder="External Legal Consultant" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExternalApproverModalOpen(false)}>Cancel</Button>
            <Button onClick={handleAddExternalApprover} className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold">
              Add External Approver
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      
    </div>
  );
}
