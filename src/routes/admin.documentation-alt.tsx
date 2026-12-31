import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import { useStore, getBackendUrl, getUpwardHierarchyChain, type Employee, type EmployeeDocument } from "@/lib/store";
import { VaultPage } from "./admin.vault";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import {
  useDigitalDocStore,
  PRESET_DOCUMENTS,
  DOCUMENT_CATEGORIES,
  DYNAMIC_FIELDS,
  resolveDocumentTags,
  type DigitalDocument,
  type DigitalDocumentStatus,
  type DocumentCategory,
  type ApprovalMode,
  type ApprovalStepItem,
  type ApprovalStepStatus,
  type DocCustomTable,
  type DocLetterheadConfig,
  type DocFooterConfig,
  type SignatorySlot,
  getSignatoryRank,
  getOrderedSignatories,
  ORG_SIGNATORY_TIERS,
} from "@/lib/digital-documents";
import { DocWordEditor } from "@/components/doc-word-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import {
  FileText,
  FolderLock,
  FileSignature,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  Eye,
  Send,
  Save,
  ArrowLeft,
  Trash2,
  Edit3,
  GitBranch,
  ShieldCheck,
  Building2,
  User,
  Users,
  Mail,
  Smartphone,
  Layers,
  ArrowUp,
  ArrowDown,
  Table as TableIcon,
  Image as ImageIcon,
  Sparkles,
  History,
  FileDown,
  Check,
  X,
  Forward,
  ChevronRight,
  Printer,
  Copy,
  PenTool,
  AlertTriangle,
  RotateCcw,
  Sliders,
  BellRing,
  Crown,
  UserCheck,
  Zap,
  Network,
  Info,
  GripVertical,
  UserPlus,
  Upload,
  Filter,
  CreditCard,
  GraduationCap,
  Briefcase,
  FileCheck2,
  BadgeCheck,
  Landmark,
  ZoomIn,
  ZoomOut,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export const Route = createFileRoute("/admin/documentation-alt")({
  head: () => ({ meta: [{ title: "Digital Document Composer · CreatonsHR" }] }),
  component: DigitalDocumentationPage,
});

type ViewMode = "list" | "composer" | "detail";

export type KycDocType = "aadhaar" | "bank" | "pan" | "education" | "experience" | "appointment" | "nda" | "other";
export type KycSubmissionStatus = "APPROVED" | "SUBMITTED" | "PENDING" | "NOT_SUBMITTED";

export interface KycDocumentRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  department: string;
  branchId?: string;
  branchName: string;
  employeeStatus: string;
  docType: KycDocType;
  docTypeName: string;
  docCategory: string;
  identifierNumber?: string;
  fileDataUrl?: string;
  fileName?: string;
  status: KycSubmissionStatus;
  uploadedAt?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  rejectionReason?: string;
}

export default function DigitalDocumentationPage() {
  const { activeTenantId } = useAuth();
  const { canViewPayroll, hierarchyRestricted, canViewEmployeeRecord, canAccessSubModule } = useActiveRolePermissions();
  const canShowDocsTab = canAccessSubModule("documentation.docs");
  const canShowVaultTab = canAccessSubModule("documentation.vault");
  const { company, employees: rawEmployees, currentUser, roles, docAssets, updateEmployee, demoMode } = useStore();
  const employees = useMemo(
    () => (rawEmployees || []).filter((e) => canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );
  const isRealTenant = !demoMode && !!activeTenantId && !activeTenantId.startsWith("demo-tenant-");

  const {
    documents,
    addDocument,
    updateDocument,
    deleteDocument,
    sendDocument,
    approveStep,
    rejectStep,
    forwardStep,
    acknowledgeDocument,
    createNewVersion,
    resetToDefaults,
    fetchFromBackend,
  } = useDigitalDocStore();

  // Initial cloud fetch from DynamoDB on mount
  useEffect(() => {
    const tId = (company as any)?.tenantId || localStorage.getItem("swift-active-tenant") || "superadmin";
    fetchFromBackend(tId);
  }, [(company as any)?.tenantId]);

  // Navigation State
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  // Tab State: Documentation Composer / Documents vs Company Document Vault
  const [activeSectionTab, setActiveSectionTab] = useState<"docs" | "vault">(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "vault" || t === "company-vault") return "vault";
    }
    return "docs";
  });

  useEffect(() => {
    if (activeSectionTab === "vault" && !canShowVaultTab && canShowDocsTab) {
      setActiveSectionTab("docs");
    } else if (activeSectionTab === "docs" && !canShowDocsTab && canShowVaultTab) {
      setActiveSectionTab("vault");
    }
  }, [activeSectionTab, canShowDocsTab, canShowVaultTab]);

  useEffect(() => {
    const handlePopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "vault" || t === "company-vault") {
        setActiveSectionTab("vault");
      } else {
        setActiveSectionTab("docs");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleSectionTabChange = (tab: "docs" | "vault") => {
    setActiveSectionTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "docs") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tab);
      }
      window.history.pushState({}, "", url.toString());
    }
  };

  // PayTime+ Style Document View & Filter States
  const [activeDocViewTab, setActiveDocViewTab] = useState<"kyc" | "digital">("kyc");
  const [filterEmpQuery, setFilterEmpQuery] = useState("");
  const [filterEmpStatus, setFilterEmpStatus] = useState("all");
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [filterDocType, setFilterDocType] = useState<string>("ALL");
  const [filterBranch, setFilterBranch] = useState("all");
  const [filterDepartment, setFilterDepartment] = useState("all");

  // KYC Proofs Actions & Modals State
  const [kycDocOverrides, setKycDocOverrides] = useState<Record<string, Partial<KycDocumentRecord>>>({});
  const [viewProofModalDoc, setViewProofModalDoc] = useState<KycDocumentRecord | null>(null);
  const [uploadModalDoc, setUploadModalDoc] = useState<KycDocumentRecord | null>(null);
  const [rejectionModalDoc, setRejectionModalDoc] = useState<KycDocumentRecord | null>(null);
  const [rejectionReasonText, setRejectionReasonText] = useState("");
  const [uploadIdentifierInput, setUploadIdentifierInput] = useState("");
  const [uploadFileName, setUploadFileName] = useState("");

  // List Filters & Search (Company Letters)
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  // Send Document to Single / Multiple Employees Modal State
  const [sendModalDoc, setSendModalDoc] = useState<DigitalDocument | null>(null);
  const [sendSelectionMode, setSendSelectionMode] = useState<"single" | "multiple">("multiple");
  const [sendSelectedEmpIds, setSendSelectedEmpIds] = useState<string[]>([]);
  const [sendEmpSearch, setSendEmpSearch] = useState("");
  const [sendDeptFilter, setSendDeptFilter] = useState("ALL");
  const [sendChannel, setSendChannel] = useState<"both" | "app" | "email">("both");
  const [sendCustomSubject, setSendCustomSubject] = useState("");
  const [sendCustomMessage, setSendCustomMessage] = useState("");
  const [isSendingToEmployees, setIsSendingToEmployees] = useState(false);

  // Composer Form State
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [composerCategory, setComposerCategory] = useState<string>("ALL");
  const [docTypePresetId, setDocTypePresetId] = useState<string>("appointment_letter");
  const [isCustomDocName, setIsCustomDocName] = useState(false);
  const [customDocName, setCustomDocName] = useState("");
  const [customCategoryName, setCustomCategoryName] = useState("");
  const [recipientEmployeeId, setRecipientEmployeeId] = useState<string>("");
  const [kycZoom, setKycZoom] = useState<number>(1);

  const selectedPreset = useMemo(
    () => PRESET_DOCUMENTS.find((p) => p.id === docTypePresetId) || null,
    [docTypePresetId]
  );

  const displayedCategories = useMemo(() => {
    if (composerCategory === "ALL") {
      return DOCUMENT_CATEGORIES;
    }
    return DOCUMENT_CATEGORIES.filter((c) => c === composerCategory);
  }, [composerCategory]);

  // Dynamic employee for WYSIWYG editor placeholder resolution & recipient assignment
  const selectedEmployee = useMemo(() => {
    if (recipientEmployeeId) {
      const found = employees.find((e) => e.id === recipientEmployeeId);
      if (found) return found;
    }
    return employees[0] || null;
  }, [recipientEmployeeId, employees]);

  // Content
  const [docContentHtml, setDocContentHtml] = useState<string>("");
  const [customTable, setCustomTable] = useState<DocCustomTable | null>(null);

  // Letterhead & Footer Configuration
  const [docLetterhead, setDocLetterhead] = useState<DocLetterheadConfig>({
    enabled: true,
    style: docAssets?.letterheadDataUrl ? "uploaded" : "modern",
    showLogo: true,
    companyName: company?.name || (isRealTenant ? "Company" : "CreatonsHR Technologies Pvt. Ltd."),
    tagline: isRealTenant ? "" : "Enterprise Workforce & People Operations",
    address: company?.address || (isRealTenant ? "" : "Tower B, Silicon Heights, OMR, Chennai - 600096"),
    email: company?.email || (isRealTenant ? "" : "hr@creatonshr.com"),
    phone: company?.phone || (isRealTenant ? "" : "+91 44 2876 5400"),
    website: company?.website || (isRealTenant ? "" : "www.creatonshr.com"),
    cin: isRealTenant ? "" : "U72200TN2026PTC109823",
  });

  const [docFooter, setDocFooter] = useState<DocFooterConfig>({
    enabled: true,
    style: docAssets?.footerDataUrl ? "uploaded" : "standard",
    showPageNumbers: true,
    showConfidentialNotice: true,
    confidentialText: "STRICTLY CONFIDENTIAL • FOR AUTHORIZED RECIPIENT ONLY",
    registeredOfficeText: `${company?.name || (isRealTenant ? "Company" : "CreatonsHR")} | Reg. Office: ${company?.address || (isRealTenant ? "" : "Tower B, Silicon Heights, OMR, Chennai")}`,
  });

  // Delivery
  const [deliveryChannel, setDeliveryChannel] = useState<"email" | "app" | "both">("both");
  const [deliverySubject, setDeliverySubject] = useState("");

  // Approval Matrix & Signatory Configuration
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [canBeDownloaded, setCanBeDownloaded] = useState(true);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>("sequential");
  const [approvers, setApprovers] = useState<ApprovalStepItem[]>([
    {
      id: "s-1",
      category: "role",
      roleType: "HR Manager",
      approverRoleOrName: "HR Manager",
      order: 1,
      status: "pending",
      requireSignature: true,
    },
    {
      id: "s-2",
      category: "role",
      roleType: "HR Head",
      approverRoleOrName: "HR Head",
      order: 2,
      status: "pending",
      requireSignature: true,
    },
    {
      id: "s-3",
      category: "role",
      roleType: "Authorized Signatory",
      approverRoleOrName: "Authorized Signatory",
      order: 3,
      status: "pending",
      requireSignature: true,
    },
  ]);
  const [includeCompanySeal, setIncludeCompanySeal] = useState(true);
  const [approverEmpSearchText, setApproverEmpSearchText] = useState<Record<string, string>>({});

  const APPROVER_POSITION_OPTIONS = useMemo(
    () => [
      { value: "Employee", label: "Employee (Single / Multi / All)" },
      { value: "Team Leader", label: "Team Leader / Supervisor" },
      { value: "HR Manager", label: "HR Manager" },
      { value: "HR Head", label: "HR Head (Priya Kumar)" },
      { value: "Admin", label: "Admin / Super Admin" },
      { value: "Authorized Signatory", label: "Authorized Signatory" },
      { value: "Director", label: "Managing Director / Board Signatory" },
      { value: "Department Head", label: "Department Head (HOD)" },
      { value: "Finance Head", label: "Finance / Accounts Head" },
      { value: "custom", label: "✨ Custom Position / Title..." },
    ],
    []
  );

  function handleAddApproverStep() {
    const defaultEmp = employees[0];
    const newStep: ApprovalStepItem = {
      id: `s-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      category: "employee",
      roleType: defaultEmp?.designation || "Employee",
      approverEmployeeId: defaultEmp?.id,
      employeeSelectionMode: "single",
      approverRoleOrName: defaultEmp ? `Employee: ${defaultEmp.name}` : "Employee",
      order: approvers.length + 1,
      status: "pending",
      requireSignature: true,
    };
    setApprovers([...approvers, newStep]);
    toast.success(`Added Approver Step ${approvers.length + 1}`);
  }

  function handlePositionChange(index: number, newPosition: string) {
    const updated = [...approvers];
    const step = { ...updated[index] };
    step.roleType = newPosition;

    if (newPosition === "Employee") {
      step.category = "employee";
      step.employeeSelectionMode = step.employeeSelectionMode || "single";
      if (!step.approverEmployeeId && employees.length > 0) {
        step.approverEmployeeId = employees[0].id;
        step.approverRoleOrName = `Employee: ${employees[0].name}`;
      } else if (step.approverEmployeeId) {
        const emp = employees.find((e) => e.id === step.approverEmployeeId);
        step.approverRoleOrName = `Employee: ${emp?.name || "Selected"}`;
      }
    } else if (newPosition === "custom") {
      step.category = "role";
      step.approverRoleOrName = "";
    } else {
      step.category = "role";
      step.approverRoleOrName = newPosition;
    }

    updated[index] = step;
    setApprovers(updated);
  }

  function handleEmployeeSelectionModeChange(index: number, mode: "single" | "multiple" | "all") {
    const updated = [...approvers];
    const step = { ...updated[index] };
    step.employeeSelectionMode = mode;

    if (mode === "all") {
      step.approverEmployeeIds = employees.map((e) => e.id);
      step.approverRoleOrName = `All Employees (${employees.length})`;
    } else if (mode === "multiple") {
      if (!step.approverEmployeeIds || step.approverEmployeeIds.length === 0) {
        step.approverEmployeeIds = employees.slice(0, 2).map((e) => e.id);
      }
      step.approverRoleOrName = `${step.approverEmployeeIds.length} Selected Employees`;
    } else {
      const empId = step.approverEmployeeId || employees[0]?.id || "";
      step.approverEmployeeId = empId;
      const emp = employees.find((e) => e.id === empId);
      step.approverRoleOrName = `Employee: ${emp?.name || "Selected"}`;
    }

    updated[index] = step;
    setApprovers(updated);
  }

  function handleSingleEmployeeChange(index: number, empId: string) {
    const updated = [...approvers];
    const step = { ...updated[index] };
    step.approverEmployeeId = empId;
    const emp = employees.find((e) => e.id === empId);
    step.approverRoleOrName = `Employee: ${emp?.name || "Selected"}`;
    updated[index] = step;
    setApprovers(updated);
  }

  function handleToggleMultiEmployee(index: number, empId: string) {
    const updated = [...approvers];
    const step = { ...updated[index] };
    const currentIds = step.approverEmployeeIds || [];
    let nextIds: string[];
    if (currentIds.includes(empId)) {
      nextIds = currentIds.filter((id) => id !== empId);
    } else {
      nextIds = [...currentIds, empId];
    }
    step.approverEmployeeIds = nextIds;
    step.approverRoleOrName = `${nextIds.length} Selected Employees`;
    updated[index] = step;
    setApprovers(updated);
  }

  function handleSelectAllMultiEmployees(index: number, selectAll: boolean) {
    const updated = [...approvers];
    const step = { ...updated[index] };
    const nextIds = selectAll ? employees.map((e) => e.id) : [];
    step.approverEmployeeIds = nextIds;
    step.approverRoleOrName = selectAll ? `All Employees (${employees.length})` : `0 Selected Employees`;
    updated[index] = step;
    setApprovers(updated);
  }

  function handleToggleSignatureNeeded(index: number, requireSig: boolean) {
    const updated = [...approvers];
    const targetStep = { ...updated[index], requireSignature: requireSig };
    updated[index] = targetStep;
    setApprovers(updated);

    const roleName = targetStep.approverRoleOrName || targetStep.roleType || "Approver";
    const rank = getSignatoryRank(roleName, targetStep.category);
    const positionLabel = rank <= 1 ? "Left" : rank <= 4 ? "Middle" : "Right";

    toast.success(
      requireSig
        ? `Added ${roleName} signature to document (${positionLabel} position per Org Hierarchy)`
        : `Removed ${roleName} signature requirement from document`
    );
  }

  function handleAutomationActionChange(
    index: number,
    action: "manual" | "auto_approve" | "auto_decline"
  ) {
    const updated = [...approvers];
    updated[index] = { ...updated[index], automationAction: action };
    setApprovers(updated);
    const actionLabel =
      action === "auto_approve"
        ? "⚡ Auto Approve"
        : action === "auto_decline"
        ? "⛔ Auto Decline"
        : "👤 Manual Approval";
    toast.success(`Set step ${index + 1} to ${actionLabel}`);
  }

  function handleMoveStep(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= approvers.length) return;
    const updated = [...approvers];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setApprovers(updated.map((s, i) => ({ ...s, order: i + 1 })));
  }

  function handleDeleteStep(index: number) {
    if (approvers.length <= 1) {
      toast.error("At least one approver step is required when approval is enabled");
      return;
    }
    const updated = approvers.filter((_, i) => i !== index).map((s, i) => ({ ...s, order: i + 1 }));
    setApprovers(updated);
    toast.success("Approver step removed");
  }

  // Escalation
  const [escalationEnabled, setEscalationEnabled] = useState(true);
  const [escalationDelay, setEscalationDelay] = useState(2);
  const [escalationTarget, setEscalationTarget] = useState("HR Head");
  const [secondEscalationEnabled, setSecondEscalationEnabled] = useState(false);
  const [secondEscalationDelay, setSecondEscalationDelay] = useState(2);
  const [secondEscalationTarget, setSecondEscalationTarget] = useState("Director");

  // Modals
  const [previewOpen, setPreviewOpen] = useState(false);
  const [autoHierarchyModalOpen, setAutoHierarchyModalOpen] = useState(false);
  const [selectedHierarchyTargetEmpId, setSelectedHierarchyTargetEmpId] = useState<string>("");
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [newTableRows, setNewTableRows] = useState(3);
  const [newTableCols, setNewTableCols] = useState(3);

  // Auto Hierarchy Target Employee & Computed Upward Tree Chain
  const hierarchyTargetEmployee = useMemo(() => {
    if (selectedHierarchyTargetEmpId) {
      return employees.find((e) => e.id === selectedHierarchyTargetEmpId) || employees[0] || null;
    }
    return employees.find((e) => !!e.managerId) || employees[0] || null;
  }, [employees, selectedHierarchyTargetEmpId]);

  const targetUpwardChain = useMemo(() => {
    if (!hierarchyTargetEmployee) return [];
    return getUpwardHierarchyChain(hierarchyTargetEmployee, employees, true);
  }, [hierarchyTargetEmployee, employees]);

  // Multi-Stage Approval Hierarchy Options: "auto" | "manual"
  const [approvalHierarchyType, setApprovalHierarchyType] = useState<"auto" | "manual">("manual");
  const [draggedStepIndex, setDraggedStepIndex] = useState<number | null>(null);
  const [dragOverStepIndex, setDragOverStepIndex] = useState<number | null>(null);
  const [draggedEmployeeId, setDraggedEmployeeId] = useState<string | null>(null);
  const [isBottomDropActive, setIsBottomDropActive] = useState(false);
  const [empPaletteSearch, setEmpPaletteSearch] = useState("");
  const [empPaletteDept, setEmpPaletteDept] = useState("ALL");

  const employeeDepartments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set);
  }, [employees]);

  const paletteFilteredEmployees = useMemo(() => {
    const q = empPaletteSearch.toLowerCase().trim();
    return employees.filter((e) => {
      const matchDept = empPaletteDept === "ALL" || e.department === empPaletteDept;
      const matchSearch =
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.empCode.toLowerCase().includes(q) ||
        (e.designation && e.designation.toLowerCase().includes(q)) ||
        (e.department && e.department.toLowerCase().includes(q));
      return matchDept && matchSearch;
    });
  }, [employees, empPaletteSearch, empPaletteDept]);

  function handleAddEmployeeAsStep(emp: Employee, targetIndex?: number) {
    const newStep: ApprovalStepItem = {
      id: `emp-step-${emp.id}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      category: "employee",
      roleType: emp.designation || "Employee Approver",
      approverEmployeeId: emp.id,
      employeeSelectionMode: "single",
      approverRoleOrName: `${emp.name} (${emp.designation || "Approver"})`,
      order: (targetIndex !== undefined ? targetIndex : approvers.length) + 1,
      status: "pending",
      requireSignature: true,
    };

    const updated = [...approvers];
    if (targetIndex !== undefined && targetIndex >= 0 && targetIndex <= updated.length) {
      updated.splice(targetIndex, 0, newStep);
    } else {
      updated.push(newStep);
    }
    setApprovers(updated.map((s, i) => ({ ...s, order: i + 1 })));
    toast.success(`🎯 Added ${emp.name} to approval hierarchy in real-time!`);
  }

  function handleReorderSteps(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= approvers.length) return;
    const updated = [...approvers];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setApprovers(updated.map((s, i) => ({ ...s, order: i + 1 })));
    toast.success(`Reordered approval step to Stage ${toIndex + 1}`);
  }

  // Preloaded Signatures from Settings / docAssets
  const PRELOADED_SIGNATURES = useMemo(
    () => [
      {
        key: "authorisedSignatoryDataUrl",
        label: "Authorised Signatory",
        roleName: "Authorized Signatory",
        description: "Official Legal & Company Signatory",
        dataUrl: docAssets?.authorisedSignatoryDataUrl,
      },
      {
        key: "hrSignatureDataUrl",
        label: "HR Head / Manager",
        roleName: "HR Head (Priya Kumar)",
        description: "Human Resources Department",
        dataUrl: docAssets?.hrSignatureDataUrl,
      },
      {
        key: "mdSignatureDataUrl",
        label: "MD / Director",
        roleName: "Managing Director / Director",
        description: "Executive Director & MD Signature",
        dataUrl: docAssets?.mdSignatureDataUrl,
      },
      {
        key: "branchManagerSignatureDataUrl",
        label: "Branch Manager",
        roleName: "Branch Manager",
        description: "Branch & Unit Operations Signatory",
        dataUrl: docAssets?.branchManagerSignatureDataUrl,
      },
      {
        key: "factoryManagerSignatureDataUrl",
        label: "Factory Manager",
        roleName: "Factory Manager",
        description: "Plant & Factory Head Signatory",
        dataUrl: docAssets?.factoryManagerSignatureDataUrl,
      },
    ],
    [docAssets]
  );

  // Signature Block Builder Dialog
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [sigSourceType, setSigSourceType] = useState<"preloaded" | "custom">("preloaded");
  const [selectedPreloadedKey, setSelectedPreloadedKey] = useState<string>("authorisedSignatoryDataUrl");
  const [sigLayout, setSigLayout] = useState<"both" | "company_only" | "employee_only" | "three_parties">("both");
  const [sigCompanySignerRole, setSigCompanySignerRole] = useState("Authorized Signatory");
  const [sigCompanySignerCustom, setSigCompanySignerCustom] = useState("");
  const [sigCompanyOrgLabel, setSigCompanyOrgLabel] = useState("For {{company_name}}");
  const [sigMiddleSignerRole, setSigMiddleSignerRole] = useState("Reporting Manager");
  const [sigMiddleSignerCustom, setSigMiddleSignerCustom] = useState("");
  const [sigRecipientLabel, setSigRecipientLabel] = useState("Employee Acceptance");
  const [sigRecipientName, setSigRecipientName] = useState("{{employee_name}}");
  const [sigIncludeDate, setSigIncludeDate] = useState(true);
  const [sigIncludeDigitalStamp, setSigIncludeDigitalStamp] = useState(false);
  const [sigIncludeCompanySeal, setSigIncludeCompanySeal] = useState(false);

  // Approval Action Dialog
  const [approvalActionModalOpen, setApprovalActionModalOpen] = useState(false);
  const [approvalActionType, setApprovalActionType] = useState<"approve" | "forward" | "reject">("approve");
  const [approvalComment, setApprovalComment] = useState("");
  const [forwardTargetRole, setForwardTargetRole] = useState("CEO / Super Admin");
  const [activeStepIdToAct, setActiveStepIdToAct] = useState<string>("");

  // Detail View Tab
  const [detailActiveTab, setDetailActiveTab] = useState<"preview" | "tracking" | "versions" | "audit">("preview");

  // Dynamically ordered signatories for live composer preview based on Org Hierarchy Priority
  const previewSignatories = useMemo(() => {
    return getOrderedSignatories(
      approvers,
      selectedEmployee?.name || "Employee Signature",
      docLetterhead.companyName || company?.name || "CreatonsHR",
      docAssets
    );
  }, [approvers, selectedEmployee?.name, docLetterhead.companyName, company?.name, docAssets]);

  // Company Letters scoped to active company tenant
  const companyDocuments = useMemo(() => {
    const hierarchyFiltered = hierarchyRestricted
      ? documents.filter((doc) =>
          canViewEmployeeRecord({
            employeeId: doc.employeeId,
            employeeCode: doc.employeeCode,
            employeeName: (doc as any).employeeName || (doc as any).recipientName,
          })
        )
      : documents;
    if (isRealTenant) {
      const empIds = new Set(employees.map((e) => e.id));
      const empCodes = new Set(employees.map((e) => e.empCode));
      return hierarchyFiltered.filter((doc) => {
        if (doc.tenantId) return doc.tenantId === activeTenantId;
        // If doc has no tenantId, only include if it belongs to an employee of this company
        return empIds.has(doc.employeeId) || empCodes.has(doc.employeeCode);
      });
    }
    return hierarchyFiltered;
  }, [documents, isRealTenant, activeTenantId, employees, hierarchyRestricted, canViewEmployeeRecord]);

  const activeDetailDoc = useMemo(() => {
    return companyDocuments.find((d) => d.id === selectedDocId) || companyDocuments[0] || null;
  }, [companyDocuments, selectedDocId]);

  // Branches & Departments for PayTime Filtering
  const availableBranches = useMemo(() => {
    if (company?.branches && company.branches.length > 0) {
      return company.branches;
    }
    if (isRealTenant) {
      return [{ id: "br-hq", name: `${company?.name || "Main"} Office (HQ)` }];
    }
    return [
      { id: "br-chennai", name: "Chennai Main Office (HQ)" },
      { id: "br-bangalore", name: "Bangalore Tech Park" },
      { id: "br-mumbai", name: "Mumbai Regional Office" },
    ];
  }, [company?.branches, company?.name, isRealTenant]);

  const availableDepartments = useMemo(() => {
    const depts = new Set<string>();
    (company?.departments || []).forEach((d) => depts.add(d));
    employees.forEach((e) => {
      if (e.department?.trim()) depts.add(e.department.trim());
    });
    if (!isRealTenant && depts.size === 0) {
      ["Sales", "Engineering", "Human Resources", "Finance", "Product Design", "Operations"].forEach((d) => depts.add(d));
    }
    return Array.from(depts);
  }, [company?.departments, employees, isRealTenant]);

  // Real company employees for active tenant (falling back to mock profiles ONLY in standalone demo mode)
  const allEmployeesList = useMemo(() => {
    if (isRealTenant || hierarchyRestricted || (rawEmployees || []).length > 0) {
      return employees;
    }
    const DEMO_EMPLOYEES: Partial<Employee>[] = [
      {
        id: "emp-1024",
        empCode: "EMP-1024",
        name: "Jawahar Kumar",
        designation: "Business Development Manager",
        department: "Sales",
        status: "active",
        branchId: "br-chennai",
        aadhaar: "4829 1048 7124",
        bankAcc: "5010049281720",
        bankIfsc: "HDFC0001024",
        bankName: "HDFC Bank",
        pan: "BNZPK4829E",
        ndaSigned: true,
      },
      {
        id: "emp-1018",
        empCode: "EMP-1018",
        name: "Arun Kumar",
        designation: "Senior Full Stack Engineer",
        department: "Engineering",
        status: "active",
        branchId: "br-bangalore",
        aadhaar: "7821 9012 9912",
        bankAcc: "002105009182",
        bankIfsc: "ICIC0000021",
        bankName: "ICICI Bank",
        pan: "AZUPK9102L",
        ndaSigned: false,
      },
      {
        id: "emp-1005",
        empCode: "EMP-1005",
        name: "Rahul Sundaram",
        designation: "Lead UI/UX Designer",
        department: "Product Design",
        status: "active",
        branchId: "br-chennai",
        aadhaar: "6120 4812 3419",
        bankAcc: "914020081726",
        bankIfsc: "UTIB0000140",
        bankName: "Axis Bank",
        pan: "CRKPR3190M",
        ndaSigned: true,
      },
      {
        id: "emp-1012",
        empCode: "EMP-1012",
        name: "Meera Nair",
        designation: "Talent Acquisition Lead",
        department: "Human Resources",
        status: "active",
        branchId: "br-chennai",
        aadhaar: "9102 3847 5521",
        bankAcc: "30918274610",
        bankIfsc: "SBIN0004018",
        bankName: "State Bank of India",
        pan: "MERNK9012P",
        ndaSigned: true,
      },
      {
        id: "emp-1015",
        empCode: "EMP-1015",
        name: "Priya Iyer",
        designation: "Operations Specialist",
        department: "Operations",
        status: "notice_period",
        branchId: "br-bangalore",
        aadhaar: "5520 1829 4018",
        bankAcc: "60182749102",
        bankIfsc: "BARB0BANGAL",
        bankName: "Bank of Baroda",
        pan: "PRIYP4018T",
        ndaSigned: true,
      },
    ];
    return DEMO_EMPLOYEES;
  }, [employees, rawEmployees, isRealTenant, hierarchyRestricted]);

  // Master KYC documents repository across all employees
  const allKycDocs = useMemo<KycDocumentRecord[]>(() => {
    const list: KycDocumentRecord[] = [];

    allEmployeesList.forEach((emp) => {
      const empId = emp.id || "emp-unk";
      const empName = emp.name || "Employee";
      const empCode = emp.empCode || "EMP-000";
      const designation = emp.designation || "Staff";
      const department = emp.department || "Operations";
      const branchId = emp.branchId || (company?.branches && company.branches[0]?.id) || "br-hq";
      const branchObj = availableBranches.find((b) => b.id === branchId);
      const branchName = branchObj ? branchObj.name : (company?.branches && company.branches[0]?.name) || "Head Office";
      const empStatus = emp.status || "active";

      const aadhaarRaw = emp.aadhaar || (emp as any).aadhaarNumber || "";
      const panRaw = emp.pan || (emp as any).panNumber || "";
      const bankRaw = emp.bankAcc || (emp as any).bankAccount || "";
      const aadhaarUpload = (emp.documentsUploaded || []).filter((doc) =>
        /aadhaar|aadhar/i.test(`${doc.type} ${doc.name}`)
      ).at(-1);
      const aadhaarFile = aadhaarUpload?.files?.[0] || aadhaarUpload?.dataUrl;

      // 1. Aadhaar Card
      const aadhaarId = `${empId}_aadhaar`;
      const baseAadhaarStatus: KycSubmissionStatus = isRealTenant
        ? (aadhaarRaw ? "APPROVED" : "NOT_SUBMITTED")
        : (emp.empCode === "EMP-1024" ? "SUBMITTED" : emp.aadhaar ? "APPROVED" : "NOT_SUBMITTED");
      const aadhaarRecord: KycDocumentRecord = {
        id: aadhaarId,
        employeeId: empId,
        employeeName: empName,
        employeeCode: empCode,
        designation,
        department,
        branchId,
        branchName,
        employeeStatus: empStatus,
        docType: "aadhaar",
        docTypeName: "Aadhaar Card (UIDAI)",
        docCategory: "Govt Identity Proof",
        identifierNumber: aadhaarRaw ? `XXXX-XXXX-${String(aadhaarRaw).replace(/\s+/g, "").slice(-4)}` : undefined,
        fileDataUrl: aadhaarFile,
        fileName: aadhaarUpload ? (aadhaarUpload.name || `Aadhaar_${empCode}`) : undefined,
        status: aadhaarUpload ? (aadhaarUpload.verified ? "APPROVED" : "SUBMITTED") : baseAadhaarStatus,
        uploadedAt: aadhaarUpload?.uploadedAt || (aadhaarRaw ? (emp as any).aadhaarUploadedAt : undefined),
        verifiedAt: aadhaarUpload?.verified ? "Verified" : (baseAadhaarStatus === "APPROVED" && !aadhaarUpload ? (emp as any).aadhaarVerifiedAt : undefined),
        verifiedBy: aadhaarUpload?.verified ? "HR Admin" : undefined,
      };
      list.push({ ...aadhaarRecord, ...(kycDocOverrides[aadhaarId] || {}) });

      // 2. Bank Account Details / Passbook (only shown when Payroll & Salary module is enabled)
      if (canViewPayroll) {
        const bankId = `${empId}_bank`;
        const baseBankStatus: KycSubmissionStatus = isRealTenant
          ? (bankRaw ? "APPROVED" : "NOT_SUBMITTED")
          : (emp.empCode === "EMP-1018" ? "SUBMITTED" : emp.bankAcc ? "APPROVED" : "NOT_SUBMITTED");
        const bankRecord: KycDocumentRecord = {
          id: bankId,
          employeeId: empId,
          employeeName: empName,
          employeeCode: empCode,
          designation,
          department,
          branchId,
          branchName,
          employeeStatus: empStatus,
          docType: "bank",
          docTypeName: "Bank Passbook / Cheque",
          docCategory: "Banking & Payroll",
          identifierNumber: bankRaw
            ? (emp.bankAcc
                ? `${emp.bankName || "Bank"} · A/C ...${emp.bankAcc.slice(-4)} (${emp.bankIfsc || "IFSC Verified"})`
                : String(bankRaw))
            : undefined,
          fileName: bankRaw ? `Bank_Proof_${empCode}.jpg` : undefined,
          status: baseBankStatus,
          uploadedAt: bankRaw ? "Verified on Record" : undefined,
          verifiedAt: baseBankStatus === "APPROVED" ? "Verified" : undefined,
          verifiedBy: baseBankStatus === "APPROVED" ? (currentUser?.name ? `${currentUser.name} (Finance / HR)` : "Finance Head") : undefined,
        };
        list.push({ ...bankRecord, ...(kycDocOverrides[bankId] || {}) });
      }

      // 3. PAN Card
      const panId = `${empId}_pan`;
      const basePanStatus: KycSubmissionStatus = isRealTenant
        ? (panRaw ? "APPROVED" : "NOT_SUBMITTED")
        : (emp.empCode === "EMP-1005" ? "SUBMITTED" : emp.pan ? "APPROVED" : "NOT_SUBMITTED");
      const panRecord: KycDocumentRecord = {
        id: panId,
        employeeId: empId,
        employeeName: empName,
        employeeCode: empCode,
        designation,
        department,
        branchId,
        branchName,
        employeeStatus: empStatus,
        docType: "pan",
        docTypeName: "PAN Card (Income Tax)",
        docCategory: "Tax & Statutory",
        identifierNumber: panRaw ? String(panRaw) : undefined,
        fileName: panRaw ? `PAN_Card_${empCode}.png` : undefined,
        status: basePanStatus,
        uploadedAt: panRaw ? "Verified on Record" : undefined,
        verifiedAt: basePanStatus === "APPROVED" ? "Verified" : undefined,
        verifiedBy: basePanStatus === "APPROVED" ? (currentUser?.name ? `${currentUser.name} (HR Admin)` : "HR Admin") : undefined,
      };
      list.push({ ...panRecord, ...(kycDocOverrides[panId] || {}) });

      // 4. Educational Degree Certificate
      const eduId = `${empId}_education`;
      const hasEdu = (emp.educationDocuments && emp.educationDocuments.length > 0) || !!(emp as any).qualification;
      const baseEduStatus: KycSubmissionStatus = isRealTenant
        ? (hasEdu ? "APPROVED" : "NOT_SUBMITTED")
        : (emp.empCode === "EMP-1018" ? "NOT_SUBMITTED" : emp.empCode === "EMP-1024" ? "PENDING" : "APPROVED");
      const eduRecord: KycDocumentRecord = {
        id: eduId,
        employeeId: empId,
        employeeName: empName,
        employeeCode: empCode,
        designation,
        department,
        branchId,
        branchName,
        employeeStatus: empStatus,
        docType: "education",
        docTypeName: "Degree Certificate",
        docCategory: "Academic Qualification",
        identifierNumber:
          baseEduStatus !== "NOT_SUBMITTED"
            ? (emp as any).qualification || "Degree Certificate on Record"
            : undefined,
        fileName: baseEduStatus !== "NOT_SUBMITTED" ? `Degree_Cert_${empCode}.pdf` : undefined,
        status: baseEduStatus,
        uploadedAt: baseEduStatus !== "NOT_SUBMITTED" ? "Submitted" : undefined,
        verifiedAt: baseEduStatus === "APPROVED" ? "Verified" : undefined,
        verifiedBy: baseEduStatus === "APPROVED" ? (currentUser?.name ? `${currentUser.name} (HR Admin)` : "HR Admin") : undefined,
      };
      list.push({ ...eduRecord, ...(kycDocOverrides[eduId] || {}) });

      // 5. Experience / Relieving Letter
      const expId = `${empId}_experience`;
      const hasExp = (emp.experience && emp.experience.length > 0) || !!(emp as any).previousCompany;
      const baseExpStatus: KycSubmissionStatus = isRealTenant
        ? (hasExp ? "APPROVED" : "NOT_SUBMITTED")
        : (emp.empCode === "EMP-1015" ? "SUBMITTED" : "APPROVED");
      const expRecord: KycDocumentRecord = {
        id: expId,
        employeeId: empId,
        employeeName: empName,
        employeeCode: empCode,
        designation,
        department,
        branchId,
        branchName,
        employeeStatus: empStatus,
        docType: "experience",
        docTypeName: "Experience / Relieving Letter",
        docCategory: "Employment History",
        identifierNumber:
          baseExpStatus !== "NOT_SUBMITTED"
            ? (emp as any).previousCompany ? `${(emp as any).previousCompany} Experience` : "Previous Employer Relieving Letter"
            : undefined,
        fileName: baseExpStatus !== "NOT_SUBMITTED" ? `Relieving_Letter_${empCode}.pdf` : undefined,
        status: baseExpStatus,
        uploadedAt: baseExpStatus !== "NOT_SUBMITTED" ? "Submitted" : undefined,
        verifiedAt: baseExpStatus === "APPROVED" ? "Verified" : undefined,
        verifiedBy: baseExpStatus === "APPROVED" ? (currentUser?.name ? `${currentUser.name} (HR Admin)` : "HR Admin") : undefined,
      };
      list.push({ ...expRecord, ...(kycDocOverrides[expId] || {}) });

      // 6. Signed Appointment Letter
      const apptId = `${empId}_appointment`;
      const hasAppt = !!(emp as any).appointmentLetterUrl || !!emp.doj || !!(emp as any).joiningDate;
      const baseApptStatus: KycSubmissionStatus = isRealTenant
        ? (hasAppt ? "APPROVED" : "NOT_SUBMITTED")
        : (emp.empCode === "EMP-1024" ? "PENDING" : "APPROVED");
      const apptRecord: KycDocumentRecord = {
        id: apptId,
        employeeId: empId,
        employeeName: empName,
        employeeCode: empCode,
        designation,
        department,
        branchId,
        branchName,
        employeeStatus: empStatus,
        docType: "appointment",
        docTypeName: "Appointment Letter",
        docCategory: "Company Issued Letter",
        identifierNumber:
          baseApptStatus !== "NOT_SUBMITTED"
            ? `${company?.name || "Company"}-APPT-${empCode}`
            : undefined,
        fileName: baseApptStatus !== "NOT_SUBMITTED" ? `Appointment_Letter_${empCode}.pdf` : undefined,
        status: baseApptStatus,
        uploadedAt: baseApptStatus !== "NOT_SUBMITTED" ? (emp.doj || (emp as any).joiningDate || "Issued on Joining") : undefined,
        verifiedAt: baseApptStatus === "APPROVED" ? "Executed" : undefined,
        verifiedBy: baseApptStatus === "APPROVED" ? "HR & Management" : undefined,
      };
      list.push({ ...apptRecord, ...(kycDocOverrides[apptId] || {}) });

      // 7. Non-Disclosure Agreement (NDA)
      const ndaId = `${empId}_nda`;
      const hasNda = !!(emp as any).ndaSigned;
      const baseNdaStatus: KycSubmissionStatus = isRealTenant
        ? (hasNda ? "APPROVED" : "NOT_SUBMITTED")
        : (emp.empCode === "EMP-1018" ? "SUBMITTED" : "APPROVED");
      const ndaRecord: KycDocumentRecord = {
        id: ndaId,
        employeeId: empId,
        employeeName: empName,
        employeeCode: empCode,
        designation,
        department,
        branchId,
        branchName,
        employeeStatus: empStatus,
        docType: "nda",
        docTypeName: "Non-Disclosure Agreement (NDA)",
        docCategory: "Legal & Confidentiality",
        identifierNumber:
          baseNdaStatus !== "NOT_SUBMITTED"
            ? `NDA-EXECUTED-${empCode}`
            : undefined,
        fileName: baseNdaStatus !== "NOT_SUBMITTED" ? `NDA_Signed_${empCode}.pdf` : undefined,
        status: baseNdaStatus,
        uploadedAt: baseNdaStatus !== "NOT_SUBMITTED" ? "Executed" : undefined,
        verifiedAt: baseNdaStatus === "APPROVED" ? "Verified" : undefined,
        verifiedBy: baseNdaStatus === "APPROVED" ? "Legal & HR Head" : undefined,
      };
      list.push({ ...ndaRecord, ...(kycDocOverrides[ndaId] || {}) });
    });

    return list;
  }, [allEmployeesList, availableBranches, kycDocOverrides, isRealTenant, company?.branches, company?.name, currentUser?.name, canViewPayroll]);

  // Filtered KYC Documents
  const filteredKycDocs = useMemo(() => {
    return allKycDocs.filter((doc) => {
      // 1. Employee Name / ID search
      const q = (filterEmpQuery || searchQuery).toLowerCase().trim();
      const matchesQuery =
        !q ||
        doc.employeeName.toLowerCase().includes(q) ||
        doc.employeeCode.toLowerCase().includes(q) ||
        doc.docTypeName.toLowerCase().includes(q) ||
        (doc.identifierNumber || "").toLowerCase().includes(q) ||
        doc.department.toLowerCase().includes(q) ||
        doc.branchName.toLowerCase().includes(q);

      // 2. Employee Status
      const matchesEmpStatus =
        filterEmpStatus === "all" ||
        doc.employeeStatus.toLowerCase() === filterEmpStatus.toLowerCase();

      // 3. Document Submission Status
      const matchesStatus =
        filterStatus === "ALL" ||
        doc.status === filterStatus;

      // 4. Document Type
      const matchesDocType =
        filterDocType === "ALL" ||
        doc.docType.toLowerCase() === filterDocType.toLowerCase();

      // 5. Branch
      const matchesBranch =
        filterBranch === "all" ||
        doc.branchId === filterBranch;

      // 6. Department
      const matchesDept =
        filterDepartment === "all" ||
        doc.department.toLowerCase() === filterDepartment.toLowerCase();

      return matchesQuery && matchesEmpStatus && matchesStatus && matchesDocType && matchesBranch && matchesDept;
    });
  }, [allKycDocs, filterEmpQuery, searchQuery, filterEmpStatus, filterStatus, filterDocType, filterBranch, filterDepartment]);

  // Quick stats for KYC Proofs
  const kycStats = useMemo(() => {
    const total = allKycDocs.length;
    const approved = allKycDocs.filter((d) => d.status === "APPROVED").length;
    const submitted = allKycDocs.filter((d) => d.status === "SUBMITTED").length;
    const pending = allKycDocs.filter((d) => d.status === "PENDING").length;
    const notSubmitted = allKycDocs.filter((d) => d.status === "NOT_SUBMITTED").length;
    return { total, approved, submitted, pending, notSubmitted };
  }, [allKycDocs]);

  // Filtered documents for Company Letters table
  const filteredDocuments = useMemo(() => {
    return companyDocuments.filter((doc) => {
      if (!canViewPayroll) {
        const lowerName = `${doc.name || ""} ${doc.documentType || ""}`.toLowerCase();
        if (
          lowerName.includes("salary certificate") ||
          lowerName.includes("increment letter") ||
          lowerName.includes("payslip") ||
          lowerName.includes("full & final") ||
          lowerName.includes("fnf")
        ) {
          return false;
        }
      }
      const q = (filterEmpQuery || searchQuery).toLowerCase().trim();
      const matchesQuery =
        !q ||
        doc.name.toLowerCase().includes(q) ||
        doc.employeeName.toLowerCase().includes(q) ||
        doc.employeeCode.toLowerCase().includes(q) ||
        doc.docNumber.toLowerCase().includes(q) ||
        doc.department.toLowerCase().includes(q) ||
        (doc.documentType || "").toLowerCase().includes(q);

      const matchesStatus =
        (statusFilter === "ALL" && filterStatus === "ALL") ||
        (statusFilter === "DRAFT" && doc.status === "DRAFT") ||
        (statusFilter === "DIRECT_DOWNLOAD" && !doc.approvalRequired && doc.canBeDownloaded !== false) ||
        ((statusFilter === "APPROVAL_REQUIRED" || statusFilter === "PENDING_APPROVAL" || filterStatus === "PENDING") && !!doc.approvalRequired) ||
        ((statusFilter === "COMPLETED" || filterStatus === "APPROVED") && doc.status !== "DRAFT") ||
        (statusFilter === "REJECTED" && doc.status === "REJECTED");

      const matchesDocType =
        filterDocType === "ALL" ||
        (doc.documentType || "").toLowerCase().includes(filterDocType.toLowerCase()) ||
        (doc.name || "").toLowerCase().includes(filterDocType.toLowerCase());

      const matchesDept =
        filterDepartment === "all" ||
        doc.department.toLowerCase() === filterDepartment.toLowerCase();

      return matchesQuery && matchesStatus && matchesDocType && matchesDept;
    });
  }, [companyDocuments, searchQuery, filterEmpQuery, statusFilter, filterStatus, filterDocType, filterDepartment, canViewPayroll]);

  // Quick stats for Company Letters
  const stats = useMemo(() => {
    const total = companyDocuments.length;
    const directDownload = companyDocuments.filter((d) => !d.approvalRequired && d.canBeDownloaded !== false).length;
    const approvalReq = companyDocuments.filter((d) => !!d.approvalRequired).length;
    const completed = companyDocuments.filter((d) => d.status !== "DRAFT").length;
    const drafts = companyDocuments.filter((d) => d.status === "DRAFT").length;
    return { total, directDownload, approvalReq, completed, drafts };
  }, [companyDocuments]);

  // KYC Actions
  function handleApproveKycDoc(doc: KycDocumentRecord) {
    const nowStr = new Date().toLocaleDateString("en-GB") + " · " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const actor = currentUser?.name || "HR Admin (Arunachalam)";

    setKycDocOverrides((prev) => ({
      ...prev,
      [doc.id]: {
        ...prev[doc.id],
        status: "APPROVED",
        verifiedAt: nowStr,
        verifiedBy: actor,
        rejectionReason: undefined,
      },
    }));

    // If real employee in store, update verification
    const realEmp = employees.find((e) => e.id === doc.employeeId || e.empCode === doc.employeeCode);
    if (realEmp && updateEmployee) {
      const existingDocs = realEmp.documentsUploaded || [];
      const updatedDocs = existingDocs.map((d) =>
        doc.docType === "aadhaar" && /aadhaar|aadhar/i.test(`${d.type} ${d.name}`) ? { ...d, verified: true } : d
      );
      updateEmployee(realEmp.id, { documentsUploaded: updatedDocs });
    }

    // Backend Cloud KYC Verification Sync
    try {
      const tId = (company as any)?.tenantId || localStorage.getItem("swift-active-tenant") || "superadmin";
      fetch(`${getBackendUrl()}/api/documents/kyc/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tId,
          employeeId: doc.employeeId,
          documentId: doc.docType === "aadhaar"
            ? realEmp?.documentsUploaded?.filter((d) => /aadhaar|aadhar/i.test(`${d.type} ${d.name}`)).at(-1)?.id || doc.id
            : doc.id,
          status: "VERIFIED",
          verifiedBy: actor,
        }),
      }).catch((err) => console.warn("[KYC Verify] API error:", err));
    } catch (_err) {}

    toast.success(`${doc.docTypeName} for ${doc.employeeName} approved & marked Verified!`);

    if (viewProofModalDoc?.id === doc.id) {
      setViewProofModalDoc((prev) =>
        prev ? { ...prev, status: "APPROVED", verifiedAt: nowStr, verifiedBy: actor, rejectionReason: undefined } : null
      );
    }
  }

  function handleConfirmRejectKycDoc() {
    if (!rejectionModalDoc) return;
    const reason = rejectionReasonText.trim() || "Document illegible or information mismatch. Please re-upload.";

    setKycDocOverrides((prev) => ({
      ...prev,
      [rejectionModalDoc.id]: {
        ...prev[rejectionModalDoc.id],
        status: "NOT_SUBMITTED",
        rejectionReason: reason,
        verifiedAt: undefined,
        verifiedBy: undefined,
      },
    }));

    // Backend Cloud KYC Rejection Sync
    try {
      const tId = (company as any)?.tenantId || localStorage.getItem("swift-active-tenant") || "superadmin";
      fetch(`${getBackendUrl()}/api/documents/kyc/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tId,
          employeeId: rejectionModalDoc.employeeId,
          documentId: rejectionModalDoc.id,
          status: "REJECTED",
          rejectionReason: reason,
          verifiedBy: "HR Admin",
        }),
      }).catch((err) => console.warn("[KYC Reject] API error:", err));
    } catch (_err) {}

    toast.error(`${rejectionModalDoc.docTypeName} rejected: ${reason}`);
    if (viewProofModalDoc?.id === rejectionModalDoc.id) {
      setViewProofModalDoc(null);
    }
    setRejectionModalDoc(null);
    setRejectionReasonText("");
  }

  function handleConfirmUploadProof() {
    if (!uploadModalDoc) return;
    const idVal = uploadIdentifierInput.trim() || uploadModalDoc.identifierNumber || "Uploaded Document";
    const fName = uploadFileName.trim() || `${uploadModalDoc.docType.toUpperCase()}_Proof_${uploadModalDoc.employeeCode}.pdf`;
    const nowStr = new Date().toLocaleDateString("en-GB") + " · " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    setKycDocOverrides((prev) => ({
      ...prev,
      [uploadModalDoc.id]: {
        ...prev[uploadModalDoc.id],
        status: "SUBMITTED",
        identifierNumber: idVal,
        fileName: fName,
        uploadedAt: nowStr,
        rejectionReason: undefined,
      },
    }));

    toast.success(`Proof for ${uploadModalDoc.docTypeName} uploaded successfully and marked Submitted!`);
    setUploadModalDoc(null);
    setUploadIdentifierInput("");
    setUploadFileName("");
  }

  function handleResetKycDoc(doc: KycDocumentRecord) {
    setKycDocOverrides((prev) => {
      const copy = { ...prev };
      delete copy[doc.id];
      return copy;
    });
    toast.info(`Reset ${doc.docTypeName} status to default`);
    if (viewProofModalDoc?.id === doc.id) {
      setViewProofModalDoc(null);
    }
  }

  function handleClearFilters() {
    setFilterEmpQuery("");
    setSearchQuery("");
    setFilterEmpStatus("all");
    setFilterStatus("ALL");
    setStatusFilter("ALL");
    setFilterDocType("ALL");
    setFilterBranch("all");
    setFilterDepartment("all");
    toast.info("All search & filter options cleared");
  }

  function downloadDocumentSubmissionReport() {
    const headers = [
      "Employee Code",
      "Employee Name",
      "Department",
      "Branch",
      "Employee Status",
      "Document Type",
      "Proof Identifier",
      "Submission Status",
      "Uploaded Date",
      "Verified Date",
      "Verified By",
    ];
    const rows = filteredKycDocs.map((item) => [
      `"${item.employeeCode}"`,
      `"${item.employeeName}"`,
      `"${item.department}"`,
      `"${item.branchName}"`,
      `"${item.employeeStatus}"`,
      `"${item.docTypeName}"`,
      `"${item.identifierNumber || "Not Provided"}"`,
      `"${item.status}"`,
      `"${item.uploadedAt || "-"}"`,
      `"${item.verifiedAt || "-"}"`,
      `"${item.verifiedBy || "-"}"`,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Document_Submission_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Document Submission Report (CSV) downloaded successfully!");
  }

  // Handle Category Filter Change in Composer
  function handleCategoryFilterChange(cat: string) {
    setComposerCategory(cat);
    if (cat === "Custom") {
      setIsCustomDocName(true);
      setDocTypePresetId("custom");
      return;
    }
    const matchingPresets = cat === "ALL" 
      ? PRESET_DOCUMENTS 
      : PRESET_DOCUMENTS.filter((p) => p.category === cat);
    
    if (matchingPresets.length > 0 && !matchingPresets.some((p) => p.id === docTypePresetId)) {
      handlePresetChange(matchingPresets[0].id);
    }
  }

  function handleOpenAutoHierarchyModal() {
    if (!selectedHierarchyTargetEmpId) {
      const firstWithMgr = employees.find((e) => !!e.managerId) || employees[0];
      if (firstWithMgr) setSelectedHierarchyTargetEmpId(firstWithMgr.id);
    }
    setAutoHierarchyModalOpen(true);
  }

  // Build approval flow directly from Organization > Tree Structure for a specific employee
  function handleApplyAutoHierarchy(targetEmp?: Employee | null) {
    const emp = targetEmp || hierarchyTargetEmployee;
    if (!emp) {
      toast.error("Please select an employee to build the hierarchy");
      return;
    }

    // Extract exact upward tree branch (e.g. Employee 5 -> Employee 2 -> Employee 1)
    const upwardChain = getUpwardHierarchyChain(emp, employees, true);
    let newSteps: ApprovalStepItem[] = [];

    if (upwardChain.length > 0) {
      newSteps = upwardChain.map((mgr, idx) => {
        const isDirect = idx === 0;
        const isTop = idx === upwardChain.length - 1;
        let rolePosition = isDirect
          ? "Direct Reporting Manager (L1)"
          : isTop
          ? "Top Level Authority / Executive Signatory"
          : `Reporting Manager (L${idx + 1})`;

        return {
          id: `auto-hier-${mgr.id}-${idx + 1}`,
          category: "employee" as const,
          roleType: mgr.designation || rolePosition,
          approverEmployeeId: mgr.id,
          employeeSelectionMode: "single" as const,
          approverRoleOrName: `${mgr.name} (${mgr.designation || rolePosition})`,
          order: idx + 1,
          status: "pending" as const,
          requireSignature: true,
        };
      });
    } else {
      // Top Level Employee / CEO (has no upward manager in tree)
      newSteps = [
        {
          id: `auto-hier-${emp.id}-top`,
          category: "employee" as const,
          roleType: emp.designation || "Executive / Authorized Signatory",
          approverEmployeeId: emp.id,
          employeeSelectionMode: "single" as const,
          approverRoleOrName: `${emp.name} (${emp.designation || "Managing Director / CEO"})`,
          order: 1,
          status: "pending" as const,
          requireSignature: true,
        },
      ];
    }

    setApprovalRequired(true);
    setApprovalMode("sequential");
    setApprovers(newSteps);
    setAutoHierarchyModalOpen(false);

    const stepSummary = newSteps.map((s) => s.approverRoleOrName).join(" → ");
    toast.success(`✨ Auto Hierarchy applied for ${emp.name}!`, {
      description: `Tree Flow: ${emp.name} → ${stepSummary}`,
    });
  }

  // Start new document flow
  function handleStartNewDoc(presetId = "appointment_letter") {
    const preset = PRESET_DOCUMENTS.find((p) => p.id === presetId) || PRESET_DOCUMENTS[0];

    setEditingDocId(null);
    setRecipientEmployeeId("");
    setDocTypePresetId(preset.id);
    setComposerCategory(preset.category || "I. Onboarding");
    setIsCustomDocName(false);
    setCustomDocName("");
    setCustomCategoryName("");
    setDocContentHtml(preset.templateBody);
    setDeliveryChannel("both");
    setDeliverySubject(preset.defaultSubject);
    setApprovalRequired(true);
    setCanBeDownloaded(true);
    setApprovalMode(preset.defaultApprovalMode);
    setApprovers(
      preset.defaultApprovers.map((name, i) => ({
        id: `s-${i + 1}`,
        category: "role" as const,
        roleType: name,
        approverRoleOrName: name,
        order: i + 1,
        status: "pending",
        requireSignature: true,
      }))
    );
    setIncludeCompanySeal(true);
    setEscalationEnabled(true);
    setEscalationDelay(2);
    setEscalationTarget("HR Head");
    setSecondEscalationEnabled(false);

    // Initial table if appointment letter
    if (preset.id === "appointment_letter") {
      setCustomTable({
        id: "tbl-salary",
        caption: "Compensation Breakdown",
        headers: ["Component", "Monthly (INR)", "Annual (INR)", "Tax Rule"],
        rows: [
          ["Basic Pay", "₹ 35,000", "₹ 4,20,000", "Taxable"],
          ["House Rent Allowance (HRA)", "₹ 17,500", "₹ 2,10,000", "Exemption per IT rules"],
          ["Special Allowance", "₹ 12,500", "₹ 1,50,000", "Taxable"],
          ["Total Gross CTC", "₹ 65,000", "₹ 7,80,000", "Gross Package"],
        ],
      });
    } else {
      setCustomTable(null);
    }

    setDocLetterhead(
      preset.defaultLetterhead || {
        enabled: true,
        style: docAssets?.letterheadDataUrl ? "uploaded" : "modern",
        showLogo: true,
        companyName: company?.name || "CreatonsHR Technologies Pvt. Ltd.",
        tagline: "Enterprise Workforce & People Operations",
        address: company?.address || "Tower B, Silicon Heights, OMR, Chennai - 600096",
        email: company?.email || "hr@creatonshr.com",
        phone: company?.phone || "+91 44 2876 5400",
        website: "www.creatonshr.com",
        cin: "U72200TN2026PTC109823",
      }
    );

    setDocFooter(
      preset.defaultFooter || {
        enabled: true,
        style: docAssets?.footerDataUrl ? "uploaded" : "standard",
        showPageNumbers: true,
        showConfidentialNotice: true,
        confidentialText: "STRICTLY CONFIDENTIAL • FOR AUTHORIZED RECIPIENT ONLY",
        registeredOfficeText: `${company?.name || "CreatonsHR"} | Reg. Office: ${company?.address || "Tower B, Silicon Heights, OMR, Chennai"}`,
      }
    );

    setViewMode("composer");
  }

  // Load existing document into composer (for Drafts or Rejected docs)
  function handleEditExistingDoc(doc: DigitalDocument) {
    setEditingDocId(doc.id);
    setRecipientEmployeeId(doc.employeeId || "");
    setIsCustomDocName(doc.isCustomName);
    setCustomDocName(doc.isCustomName ? doc.name : "");
    setCustomCategoryName(doc.isCustomName ? ((doc as any).category || "") : "");
    const matchedPreset = PRESET_DOCUMENTS.find((p) => p.name === doc.documentType || p.name === doc.name);
    setDocTypePresetId(matchedPreset ? matchedPreset.id : "custom");
    if (matchedPreset?.category) {
      setComposerCategory(matchedPreset.category);
    }

    setDocContentHtml(doc.contentHtml);
    setCustomTable(doc.tableData || null);
    if (doc.letterhead) {
      setDocLetterhead(doc.letterhead);
    }
    if (doc.footer) {
      setDocFooter(doc.footer);
    }
    setDeliveryChannel(doc.delivery.channel);
    setDeliverySubject(doc.delivery.subject);
    setApprovalRequired(doc.approvalRequired);
    setCanBeDownloaded(doc.canBeDownloaded !== false);
    setApprovalMode(doc.approvalMode);
    setApprovers(
      doc.approvers?.length > 0
        ? doc.approvers.map((a) => ({
            ...a,
            requireSignature: a.requireSignature ?? true,
          }))
        : [
            {
              id: "s-1",
              category: "role",
              roleType: "HR Manager",
              approverRoleOrName: "HR Manager",
              order: 1,
              status: "pending",
              requireSignature: true,
            },
          ]
    );
    setIncludeCompanySeal(doc.includeCompanySeal !== false);
    setEscalationEnabled(doc.escalation.enabled);
    setEscalationDelay(doc.escalation.delayDays);
    setEscalationTarget(doc.escalation.escalateTo);
    setSecondEscalationEnabled(!!doc.escalation.secondEscalationEnabled);
    setSecondEscalationDelay(doc.escalation.secondDelayDays || 2);
    setSecondEscalationTarget(doc.escalation.secondEscalateTo || "Director");

    setViewMode("composer");
  }

  // Handle Preset Change
  function handlePresetChange(presetId: string) {
    if (presetId === "custom") {
      setIsCustomDocName(true);
      setDocTypePresetId("custom");
      return;
    }
    const preset = PRESET_DOCUMENTS.find((p) => p.id === presetId);
    if (!preset) return;

    setIsCustomDocName(false);
    setDocTypePresetId(preset.id);
    if (preset.category) {
      setComposerCategory(preset.category);
    }
    setDocContentHtml(preset.templateBody);
    setDeliverySubject(preset.defaultSubject);
    setApprovalMode(preset.defaultApprovalMode);
    setApprovers(
      preset.defaultApprovers.map((name, i) => ({
        id: `s-${Date.now()}-${i}`,
        category: "role" as const,
        roleType: name,
        approverRoleOrName: name,
        order: i + 1,
        status: "pending",
        requireSignature: true,
      }))
    );
  }

  // Insert Dynamic Tag at cursor / append
  function insertDynamicTag(tag: string) {
    setDocContentHtml((prev) => `${prev} <strong>${tag}</strong> `);
    toast.success(`Inserted ${tag}`);
  }

  // Insert Table
  function handleInsertTable() {
    const headers = Array.from({ length: newTableCols }, (_, i) => `Column ${i + 1}`);
    const rows = Array.from({ length: newTableRows }, () =>
      Array.from({ length: newTableCols }, () => "—")
    );
    setCustomTable({
      id: `tbl-${Date.now()}`,
      caption: "Document Table Annexure",
      headers,
      rows,
    });
    setTableModalOpen(false);
    toast.success(`Inserted ${newTableRows}x${newTableCols} Table`);
  }

  // Insert Configured Signature Block
  function handleInsertSignatureBlock() {
    const selectedSigObj = PRELOADED_SIGNATURES.find((s) => s.key === selectedPreloadedKey);
    const activeSigImgUrl = sigSourceType === "preloaded" ? selectedSigObj?.dataUrl : undefined;

    const firstRole = sigSourceType === "preloaded"
      ? (selectedSigObj?.roleName || sigCompanySignerRole)
      : sigCompanySignerRole === "custom"
      ? (sigCompanySignerCustom.trim() || "Authorized Official")
      : sigCompanySignerRole;

    const middleRole = sigMiddleSignerRole === "custom" ? (sigMiddleSignerCustom.trim() || "Witness / Counterpart") : sigMiddleSignerRole;
    const dateLine = sigIncludeDate ? '<p style="color: #64748b; font-size: 11px; margin-top: 6px;">Date: ____________ &nbsp;&nbsp; Place: ____________</p>' : '';
    const digitalStamp = sigIncludeDigitalStamp ? '<div style="margin-top: 8px; display: inline-block; padding: 4px 8px; border: 1px dashed #6366f1; background: #eef2ff; color: #4338ca; border-radius: 4px; font-size: 10px; font-family: monospace;">✓ Digitally Signed via CreatonsHR</div>' : '';

    const sigImageBlock = activeSigImgUrl
      ? `<div style="margin-bottom: 6px;"><img src="${activeSigImgUrl}" alt="${firstRole}" style="max-height: 48px; max-width: 160px; object-fit: contain; display: block;" /></div>`
      : '';

    const sealBox = (sigIncludeCompanySeal && docAssets?.companySealDataUrl)
      ? `<div style="margin-top: 6px;"><img src="${docAssets.companySealDataUrl}" alt="Company Seal" style="max-height: 48px; max-width: 48px; object-fit: contain; display: block;" /></div>`
      : sigIncludeCompanySeal
      ? '<div style="margin-top: 6px; width: 70px; height: 32px; border: 1px dotted #cbd5e1; display: inline-flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 9px;">[ Seal ]</div>'
      : '';

    let blockHtml = "";

    if (sigLayout === "both") {
      blockHtml = `\n<div style="margin-top: 36px; display: flex; justify-content: space-between; align-items: flex-end; page-break-inside: avoid; gap: 24px;">
  <div style="min-width: 200px; flex: 1;">
    <p style="font-weight: bold; margin-bottom: 16px; color: #1e293b;">${sigCompanyOrgLabel}</p>
    ${sigImageBlock}
    <div style="border-top: 1px solid #94a3b8; width: 170px; margin-bottom: 4px;"></div>
    <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${firstRole}</p>
    <p style="color: #64748b; font-size: 11px; margin: 0;">{{company_name}}</p>
    ${sealBox}
    ${digitalStamp}
    ${dateLine}
  </div>
  <div style="min-width: 200px; flex: 1; text-align: right;">
    <p style="font-weight: bold; margin-bottom: 24px; color: #1e293b;">${sigRecipientLabel}</p>
    <div style="border-top: 1px solid #94a3b8; width: 170px; margin-left: auto; margin-bottom: 4px;"></div>
    <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${sigRecipientName}</p>
    <p style="color: #64748b; font-size: 11px; margin: 0;">Signature & Acknowledgment</p>
    ${dateLine}
  </div>
</div>\n`;
    } else if (sigLayout === "company_only") {
      blockHtml = `\n<div style="margin-top: 36px; max-width: 260px; page-break-inside: avoid;">
  <p style="font-weight: bold; margin-bottom: 16px; color: #1e293b;">${sigCompanyOrgLabel}</p>
  ${sigImageBlock}
  <div style="border-top: 1px solid #94a3b8; width: 180px; margin-bottom: 4px;"></div>
  <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${firstRole}</p>
  <p style="color: #64748b; font-size: 11px; margin: 0;">{{company_name}}</p>
  ${sealBox}
  ${digitalStamp}
  ${dateLine}
</div>\n`;
    } else if (sigLayout === "employee_only") {
      blockHtml = `\n<div style="margin-top: 36px; max-width: 260px; margin-left: auto; text-align: right; page-break-inside: avoid;">
  <p style="font-weight: bold; margin-bottom: 24px; color: #1e293b;">${sigRecipientLabel}</p>
  <div style="border-top: 1px solid #94a3b8; width: 180px; margin-left: auto; margin-bottom: 4px;"></div>
  <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${sigRecipientName}</p>
  <p style="color: #64748b; font-size: 11px; margin: 0;">Recipient Signature</p>
  ${dateLine}
</div>\n`;
    } else if (sigLayout === "three_parties") {
      blockHtml = `\n<div style="margin-top: 36px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; page-break-inside: avoid;">
  <div>
    <p style="font-weight: bold; margin-bottom: 16px; color: #1e293b;">${sigCompanyOrgLabel}</p>
    ${sigImageBlock}
    <div style="border-top: 1px solid #94a3b8; width: 130px; margin-bottom: 4px;"></div>
    <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${firstRole}</p>
    <p style="color: #64748b; font-size: 11px; margin: 0;">Authorized Official</p>
    ${sealBox}
    ${dateLine}
  </div>
  <div>
    <p style="font-weight: bold; margin-bottom: 24px; color: #1e293b;">Department / Witness</p>
    <div style="border-top: 1px solid #94a3b8; width: 130px; margin-bottom: 4px;"></div>
    <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${middleRole}</p>
    <p style="color: #64748b; font-size: 11px; margin: 0;">Countersignatory</p>
    ${dateLine}
  </div>
  <div style="text-align: right;">
    <p style="font-weight: bold; margin-bottom: 24px; color: #1e293b;">${sigRecipientLabel}</p>
    <div style="border-top: 1px solid #94a3b8; width: 130px; margin-left: auto; margin-bottom: 4px;"></div>
    <p style="font-weight: 600; margin: 0; font-size: 12px; color: #0f172a;">${sigRecipientName}</p>
    <p style="color: #64748b; font-size: 11px; margin: 0;">Recipient Signature</p>
    ${dateLine}
  </div>
</div>\n`;
    }

    setDocContentHtml((prev) => `${prev}${blockHtml}`);
    setSignatureModalOpen(false);
    toast.success("Configured signature block added to document!");
  }

  // Save Document Template / Draft or Issue & Dispatch
  function handleSaveDraft(targetStatus: DigitalDocumentStatus = "DRAFT") {
    const docName = isCustomDocName
      ? customDocName.trim() || "Custom HR Document"
      : PRESET_DOCUMENTS.find((p) => p.id === docTypePresetId)?.name || "HR Digital Document";

    const matchedPreset = PRESET_DOCUMENTS.find((p) => p.id === docTypePresetId);
    const matchedCategory = (isCustomDocName || composerCategory === "Custom")
      ? (customCategoryName.trim() || (composerCategory !== "ALL" && composerCategory !== "Custom" ? composerCategory : "Custom"))
      : matchedPreset?.category || composerCategory || "General";

    const targetEmp = recipientEmployeeId
      ? employees.find((e) => e.id === recipientEmployeeId) || employees[0]
      : employees[0];

    const isPublish = targetStatus !== "DRAFT";

    const finalStatus: DigitalDocumentStatus = isPublish ? "APPROVED" : "DRAFT";

    const payload = {
      name: docName,
      documentType: isCustomDocName ? "Custom" : docName,
      isCustomName: isCustomDocName,
      category: matchedCategory,
      tenantId: activeTenantId || undefined,
      employeeId: targetEmp?.id || "sample-emp",
      employeeName: targetEmp?.name || "Sample Employee",
      employeeCode: targetEmp?.empCode || "EMP-001",
      designation: targetEmp?.designation || "Staff Member",
      department: targetEmp?.department || "General",
      employeeEmail: targetEmp?.email || "employee@company.com",
      contentHtml: docContentHtml,
      tableData: customTable,
      letterhead: docLetterhead,
      footer: docFooter,
      delivery: {
        channel: deliveryChannel,
        recipientEmail: targetEmp?.email || "employee@company.com",
        subject: deliverySubject || `${docName} — ${targetEmp?.name || "Official"}`,
      },
      approvalRequired,
      canBeDownloaded,
      approvalMode,
      approvers: approvers.map((a) => ({
        ...a,
        status: "pending" as ApprovalStepStatus,
      })),
      includeCompanySeal,
      currentStepIndex: 0,
      escalation: {
        enabled: escalationEnabled,
        delayDays: escalationDelay,
        escalateTo: escalationTarget,
        secondEscalationEnabled,
        secondDelayDays: secondEscalationDelay,
        secondEscalateTo: secondEscalationTarget,
      },
      status: finalStatus,
    };

    if (editingDocId) {
      updateDocument(
        editingDocId,
        payload,
        isPublish ? "Saved document template & workflow settings" : "Saved updated document draft"
      );
      toast.success(isPublish ? "Document template & workflow saved successfully!" : "Document draft updated successfully");
    } else {
      const created = addDocument(payload);
      setEditingDocId(created.id);
      toast.success(isPublish ? "Document template & workflow saved successfully!" : "Document draft saved successfully");
    }

    if (isPublish) {
      setViewMode("list");
      setActiveDocViewTab("digital");
    }
  }

  function handleIssueAndDispatch() {
    if (!docContentHtml.trim()) {
      toast.error("Please add document body content before saving.");
      return;
    }
    handleSaveDraft("APPROVED");
  }

  // Open Approval Dialog for a step
  function openApprovalStepDialog(stepId: string, actionType: "approve" | "forward" | "reject") {
    setActiveStepIdToAct(stepId);
    setApprovalActionType(actionType);
    setApprovalComment("");
    setForwardTargetRole("CEO / Super Admin");
    setApprovalActionModalOpen(true);
  }

  function handleExecuteApprovalStep() {
    if (!activeDetailDoc || !activeStepIdToAct) return;

    const actorName = currentUser?.name || "HR Manager";

    if (approvalActionType === "approve") {
      approveStep(activeDetailDoc.id, activeStepIdToAct, actorName, approvalComment);
      toast.success("Approval step confirmed!");
    } else if (approvalActionType === "forward") {
      forwardStep(activeDetailDoc.id, activeStepIdToAct, forwardTargetRole, actorName, approvalComment);
      toast.success(`Approved and forwarded to ${forwardTargetRole}`);
    } else {
      if (!approvalComment.trim()) {
        toast.error("Please provide a reason for rejection");
        return;
      }
      rejectStep(activeDetailDoc.id, activeStepIdToAct, actorName, approvalComment);
      toast.error("Document rejected with remarks");
    }

    // Backend Cloud Approval Step Sync
    try {
      const tId = (company as any)?.tenantId || localStorage.getItem("swift-active-tenant") || "superadmin";
      fetch(`${getBackendUrl()}/api/documents/digital/${activeDetailDoc.id}/act-on-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tId,
          stepId: activeStepIdToAct,
          action: approvalActionType,
          comment: approvalComment,
          forwardTo: approvalActionType === "forward" ? { name: forwardTargetRole, role: forwardTargetRole } : undefined,
          actorName,
          actorRole: currentUser?.role || "HR Admin",
        }),
      }).catch((err) => console.warn("[ApprovalStep] Backend sync error:", err));
    } catch (_err) {}

    setApprovalActionModalOpen(false);
  }

  // Download Official Server-Rendered PDF
  async function handleDownloadPDF(doc: DigitalDocument) {
    try {
      toast.loading("Generating official server-rendered PDF...", { id: "download-pdf" });
      const tId = (company as any)?.tenantId || localStorage.getItem("swift-active-tenant") || "superadmin";
      const empId = doc.employeeId || employees[0]?.id || "";
      const url = `${getBackendUrl()}/api/documents/download-pdf?tenantId=${encodeURIComponent(tId)}&docId=${encodeURIComponent(doc.id)}&employeeId=${encodeURIComponent(empId)}`;

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      const docClean = (doc.name || "Document").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.download = `${doc.docNumber || "DOC"}_${docClean}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(downloadUrl);
      toast.success("Server-rendered official PDF downloaded successfully!", { id: "download-pdf" });
    } catch (err: any) {
      console.error("PDF download failed", err);
      toast.error("Failed to download server-rendered PDF: " + (err?.message || err), { id: "download-pdf" });
    }
  }

  // Open Modal to Send Document to Single or Multiple Employees via Email & Mobile App
  function handleOpenSendToEmployeesModal(doc: DigitalDocument) {
    setSendModalDoc(doc);
    setSendSelectionMode("multiple");
    const initialEmpId =
      doc.employeeId && employees.some((e) => e.id === doc.employeeId)
        ? [doc.employeeId]
        : employees[0]?.id
        ? [employees[0].id]
        : [];
    setSendSelectedEmpIds(initialEmpId);
    setSendEmpSearch("");
    setSendDeptFilter("ALL");
    setSendChannel(doc.delivery?.channel || "both");
    setSendCustomSubject(doc.delivery?.subject || `${doc.name} - ${company?.name || "HR Department"}`);
    setSendCustomMessage("");
  }

  // Filter employees inside the Send to Employees modal
  const uniqueDepartments = useMemo(() => {
    const depts = new Set<string>();
    employees.forEach((e) => {
      if (e.department && e.department.trim()) depts.add(e.department.trim());
    });
    return Array.from(depts);
  }, [employees]);

  const sendFilteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (!canViewEmployeeRecord(e)) return false;
      if (sendDeptFilter !== "ALL" && e.department !== sendDeptFilter) return false;
      if (!sendEmpSearch.trim()) return true;
      const q = sendEmpSearch.toLowerCase();
      return (
        e.name.toLowerCase().includes(q) ||
        (e.empCode && e.empCode.toLowerCase().includes(q)) ||
        (e.department && e.department.toLowerCase().includes(q)) ||
        (e.designation && e.designation.toLowerCase().includes(q)) ||
        (e.email && e.email.toLowerCase().includes(q))
      );
    });
  }, [employees, sendDeptFilter, sendEmpSearch, canViewEmployeeRecord]);

  function handleToggleSendEmployee(empId: string) {
    if (sendSelectionMode === "single") {
      setSendSelectedEmpIds([empId]);
      return;
    }
    setSendSelectedEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  }

  async function handleExecuteSendToEmployees() {
    if (!sendModalDoc) return;
    if (sendSelectedEmpIds.length === 0) {
      toast.error("Please select at least one employee to receive this document.");
      return;
    }

    setIsSendingToEmployees(true);
    const toastId = "send-doc-employees";
    const channelLabel =
      sendChannel === "both" ? "Email & Mobile App" : sendChannel === "email" ? "Email" : "Mobile App";
    toast.loading(
      `Generating personalized PDFs & sending "${sendModalDoc.name}" to ${sendSelectedEmpIds.length} employee(s) via ${channelLabel}...`,
      { id: toastId }
    );

    try {
      const tId = (company as any)?.tenantId || localStorage.getItem("swift-active-tenant") || "superadmin";
      const res = await fetch(`${getBackendUrl()}/api/documents/digital/send-to-employees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tId,
          docId: sendModalDoc.id,
          employeeIds: sendSelectedEmpIds,
          channel: sendChannel,
          customSubject: sendCustomSubject,
          customMessage: sendCustomMessage,
          actorName: currentUser?.name || "HR Admin",
          documentPayload: sendModalDoc,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Server returned HTTP ${res.status}`);
      }

      if (data.document) {
        updateDocument(sendModalDoc.id, data.document);
      }

      const summaryParts: string[] = [];
      if (sendChannel === "email" || sendChannel === "both") {
        summaryParts.push(`${data.emailSentCount || 0} email(s) sent`);
      }
      if (sendChannel === "app" || sendChannel === "both") {
        summaryParts.push(`${data.appSentCount || 0} mobile app delivery(s)`);
      }

      toast.success(
        `Sent "${sendModalDoc.name}" to ${sendSelectedEmpIds.length} employee(s) (${summaryParts.join(" · ")})!`,
        { id: toastId }
      );
      setSendModalDoc(null);
    } catch (err: any) {
      console.error("[SendToEmployees] Error:", err);
      toast.error("Failed to send document: " + (err?.message || err), { id: toastId });
    } finally {
      setIsSendingToEmployees(false);
    }
  }


  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Top Section Frosted Capsule Tab Bar (Left-aligned) */}
      {viewMode === "list" && (
        <div className="flex items-center justify-start gap-4 flex-wrap pb-1">
          <div className="inline-flex items-center gap-1 p-1 sm:gap-1.5 sm:p-1.5 rounded-full border border-primary/35 dark:border-primary/45 bg-card/75 dark:bg-card/50 backdrop-blur-xl shadow-xs shadow-primary/5">
            {canShowDocsTab && (
              <button
                type="button"
                onClick={() => handleSectionTabChange("docs")}
                className={cn(
                  "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeSectionTab === "docs"
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {activeSectionTab === "docs" && (
                  <motion.div
                    layoutId="documentationSectionActivePill"
                    className="absolute inset-0 bg-primary rounded-full shadow-sm"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span>Documentations</span>
                </span>
              </button>
            )}

            {canShowVaultTab && (
              <button
                type="button"
                onClick={() => handleSectionTabChange("vault")}
                className={cn(
                  "relative px-4 sm:px-5 py-2 text-xs sm:text-sm font-medium rounded-full transition-colors flex items-center gap-2 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeSectionTab === "vault"
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {activeSectionTab === "vault" && (
                  <motion.div
                    layoutId="documentationSectionActivePill"
                    className="absolute inset-0 bg-primary rounded-full shadow-sm"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <FolderLock className="h-4 w-4 shrink-0" />
                  <span>Vault</span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      <AnimatePresence mode="wait">
        {activeSectionTab === "vault" ? (
          <motion.div
            key="vault-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <VaultPage isEmbedded />
          </motion.div>
        ) : (
          <motion.div
            key="docs-tab"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="space-y-6"
          >
            {/* VIEW 1: HUB / LIST VIEW */}
      {viewMode === "list" && (
        <div className="space-y-5">
          {/* Top Header - Removed banner text per request */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border shadow-xs">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary text-primary-foreground shadow-sm">
                <FileCheck2 className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                  <span>View / Approve Documents</span>
                  <Badge variant="outline" className="text-[11px] font-semibold bg-primary/10 text-primary border-primary/20">
                    PayTime+ Console
                  </Badge>
                </h1>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Verify and approve employee identity proofs, banking records, compliance letters, and digital HR documents.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                onClick={resetToDefaults}
                className="text-xs text-muted-foreground hover:text-foreground h-9"
                title="Reset mock documents to default"
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1" /> Reset Demo
              </Button>
              <Button
                size="sm"
                onClick={() => handleStartNewDoc()}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs gap-1.5 rounded-xl h-9 px-4 text-xs"
              >
                <Plus className="h-4 w-4" />
                <span>+ Create Document</span>
              </Button>
            </div>
          </div>

          {/* PayTime+ Filter Card */}
          <div className="bg-card rounded-2xl border border-border p-5 shadow-xs space-y-4">
            {/* Row 1: Employee Name/ID, Employee Status, Status, Document Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Employee Name / ID */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Employee Name / ID</Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Enter Employee Name / ID"
                    className="pl-8 h-9 text-xs"
                    value={filterEmpQuery}
                    onChange={(e) => setFilterEmpQuery(e.target.value)}
                  />
                </div>
              </div>

              {/* Employee Status */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Employee Status</Label>
                <Select value={filterEmpStatus} onValueChange={setFilterEmpStatus}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="notice_period">Notice Period</SelectItem>
                    <SelectItem value="relieved">Relieved</SelectItem>
                    <SelectItem value="terminated">Terminated</SelectItem>
                    <SelectItem value="suspended">Suspended</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Status */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Status</Label>
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All</SelectItem>
                    <SelectItem value="APPROVED">Approved</SelectItem>
                    <SelectItem value="SUBMITTED">Submitted</SelectItem>
                    <SelectItem value="PENDING">Pending</SelectItem>
                    <SelectItem value="NOT_SUBMITTED">Not Submitted</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Document Type (Aadhaar, Bank, PAN, etc.) */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Document Type</Label>
                <Select value={filterDocType} onValueChange={setFilterDocType}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Documents</SelectItem>
                    <SelectItem value="aadhaar">Aadhaar Card</SelectItem>
                    <SelectItem value="bank">Bank Details / Passbook</SelectItem>
                    <SelectItem value="pan">PAN Card</SelectItem>
                    <SelectItem value="education">Degree / Educational Certificate</SelectItem>
                    <SelectItem value="experience">Experience / Relieving Letter</SelectItem>
                    <SelectItem value="appointment">Appointment Letter</SelectItem>
                    <SelectItem value="nda">Non-Disclosure Agreement (NDA)</SelectItem>
                    <SelectItem value="salary_certificate">Salary Certificate</SelectItem>
                    <SelectItem value="warning">Warning Letter</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Row 2: Branch, Department, Search, Clear */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Branch</Label>
                <Select value={filterBranch} onValueChange={setFilterBranch}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Branches</SelectItem>
                    {availableBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Department</Label>
                <Select value={filterDepartment} onValueChange={setFilterDepartment}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Departments</SelectItem>
                    {availableDepartments.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-2 lg:col-span-2 justify-end pt-2 sm:pt-0">
                <Button
                  type="button"
                  onClick={() => toast.success("Filters applied")}
                  className="h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs shadow-xs gap-1.5 rounded-lg"
                >
                  <Search className="h-3.5 w-3.5" /> Search
                </Button>

                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleClearFilters}
                  className="h-9 px-6 bg-rose-600 hover:bg-rose-700 text-white font-medium text-xs shadow-xs gap-1.5 rounded-lg"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Clear
                </Button>
              </div>
            </div>
          </div>

          {/* Quick Metrics Bar (Reflects current tab) */}
          {activeDocViewTab === "kyc" ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div
                onClick={() => setFilterStatus("ALL")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-primary/40 ${
                  filterStatus === "ALL" ? "ring-2 ring-primary border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-muted-foreground font-medium">All Documents</div>
                <div className="text-2xl font-bold mt-1 text-foreground">{kycStats.total}</div>
              </div>

              <div
                onClick={() => setFilterStatus("APPROVED")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-emerald-500/40 ${
                  filterStatus === "APPROVED" ? "ring-2 ring-emerald-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approved
                </div>
                <div className="text-2xl font-bold mt-1 text-emerald-700 dark:text-emerald-300">
                  {kycStats.approved}
                </div>
              </div>

              <div
                onClick={() => setFilterStatus("SUBMITTED")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-blue-500/40 ${
                  filterStatus === "SUBMITTED" ? "ring-2 ring-blue-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-blue-600 dark:text-blue-400 font-medium flex items-center gap-1">
                  <FileText className="h-3.5 w-3.5" /> Submitted
                </div>
                <div className="text-2xl font-bold mt-1 text-blue-700 dark:text-blue-300">
                  {kycStats.submitted}
                </div>
              </div>

              <div
                onClick={() => setFilterStatus("PENDING")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-amber-500/40 ${
                  filterStatus === "PENDING" ? "ring-2 ring-amber-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> Pending
                </div>
                <div className="text-2xl font-bold mt-1 text-amber-700 dark:text-amber-300">
                  {kycStats.pending}
                </div>
              </div>

              <div
                onClick={() => setFilterStatus("NOT_SUBMITTED")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-rose-500/40 ${
                  filterStatus === "NOT_SUBMITTED" ? "ring-2 ring-rose-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" /> Not Submitted
                </div>
                <div className="text-2xl font-bold mt-1 text-rose-700 dark:text-rose-300">
                  {kycStats.notSubmitted}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div
                onClick={() => setStatusFilter("ALL")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-primary/40 ${
                  statusFilter === "ALL" ? "ring-2 ring-primary border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-muted-foreground font-medium">All Documents</div>
                <div className="text-2xl font-bold mt-1 text-foreground">{stats.total}</div>
              </div>

              <div
                onClick={() => setStatusFilter("DIRECT_DOWNLOAD")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-blue-500/40 ${
                  statusFilter === "DIRECT_DOWNLOAD" ? "ring-2 ring-blue-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-blue-600 dark:text-blue-400 font-medium flex items-center gap-1">
                  <FileDown className="h-3.5 w-3.5" /> Direct Download
                </div>
                <div className="text-2xl font-bold mt-1 text-blue-700 dark:text-blue-300">
                  {stats.directDownload}
                </div>
              </div>

              <div
                onClick={() => setStatusFilter("APPROVAL_REQUIRED")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-amber-500/40 ${
                  statusFilter === "APPROVAL_REQUIRED" ? "ring-2 ring-amber-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1">
                  <GitBranch className="h-3.5 w-3.5" /> Approval Required
                </div>
                <div className="text-2xl font-bold mt-1 text-amber-700 dark:text-amber-300">
                  {stats.approvalReq}
                </div>
              </div>

              <div
                onClick={() => setStatusFilter("COMPLETED")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-emerald-500/40 ${
                  statusFilter === "COMPLETED" ? "ring-2 ring-emerald-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Saved / Active
                </div>
                <div className="text-2xl font-bold mt-1 text-emerald-700 dark:text-emerald-300">
                  {stats.completed}
                </div>
              </div>

              <div
                onClick={() => setStatusFilter("DRAFT")}
                className={`p-3.5 rounded-xl border bg-card cursor-pointer transition-all hover:border-slate-500/40 ${
                  statusFilter === "DRAFT" ? "ring-2 ring-slate-500 border-transparent shadow-sm" : ""
                }`}
              >
                <div className="text-xs text-muted-foreground font-medium flex items-center gap-1">
                  <Edit3 className="h-3.5 w-3.5" /> Drafts
                </div>
                <div className="text-2xl font-bold mt-1 text-foreground">{stats.drafts}</div>
              </div>
            </div>
          )}

          {/* Document Summary Header & Tab Navigation */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-bold text-foreground">Document Summary</h2>
              <div className="inline-flex items-center p-1 bg-muted rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setActiveDocViewTab("kyc")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    activeDocViewTab === "kyc"
                      ? "bg-card text-foreground font-semibold shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  View / Approve Documents (KYC)
                  <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] bg-primary/10 text-primary font-bold">
                    {filteredKycDocs.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveDocViewTab("digital")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    activeDocViewTab === "digital"
                      ? "bg-card text-foreground font-semibold shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Company Letters & Workflows
                  <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] bg-primary/10 text-primary font-bold">
                    {filteredDocuments.length}
                  </span>
                </button>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={downloadDocumentSubmissionReport}
              className="text-xs font-medium gap-1.5 text-primary border-primary/20 hover:bg-primary/10 h-8"
              title="Download Document Submission Status Report (Excel/CSV)"
            >
              <FileDown className="h-3.5 w-3.5" /> Document Submission Report
            </Button>
          </div>

          {/* TAB 1: KYC / VIEW & APPROVE DOCUMENTS (PayTime Reference View) */}
          {activeDocViewTab === "kyc" && (
            <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase font-semibold text-[11px] tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Document Type</th>
                      <th className="px-4 py-3">Proof / Identifier</th>
                      <th className="px-4 py-3">Submission Status</th>
                      <th className="px-4 py-3">Verified By / Date</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredKycDocs.map((item) => (
                      <tr key={item.id} className="hover:bg-muted/30 transition-colors">
                        {/* Employee Details */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="h-8 w-8 rounded-full bg-primary/15 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                              {item.employeeName[0]}
                            </div>
                            <div>
                              <div className="font-semibold text-foreground text-xs">{item.employeeName}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {item.employeeCode} · {item.designation}
                              </div>
                              <div className="text-[10px] text-muted-foreground font-mono">
                                {item.department} • {item.branchName}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Document Type (Requested column) */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-primary/10 text-primary shrink-0">
                              {item.docType === "aadhaar" && <CreditCard className="h-4 w-4" />}
                              {item.docType === "bank" && <Landmark className="h-4 w-4" />}
                              {item.docType === "pan" && <FileCheck2 className="h-4 w-4" />}
                              {item.docType === "education" && <GraduationCap className="h-4 w-4" />}
                              {item.docType === "experience" && <Briefcase className="h-4 w-4" />}
                              {item.docType === "appointment" && <FileText className="h-4 w-4" />}
                              {item.docType === "nda" && <ShieldCheck className="h-4 w-4" />}
                              {item.docType === "other" && <FileText className="h-4 w-4" />}
                            </div>
                            <div>
                              <div className="font-medium text-foreground text-xs">{item.docTypeName}</div>
                              <div className="text-[10px] text-muted-foreground">{item.docCategory}</div>
                            </div>
                          </div>
                        </td>

                        {/* Proof / Identifier */}
                        <td className="px-4 py-3.5">
                          {item.identifierNumber || item.fileDataUrl ? (
                            <div>
                              <span className="font-mono text-xs text-foreground font-medium">
                                {item.identifierNumber || "Uploaded proof"}
                              </span>
                              {item.fileName && (
                                <div className="text-[10px] text-primary flex items-center gap-1 mt-0.5">
                                  <FileText className="h-3 w-3" /> {item.fileName}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground italic">No document file attached</span>
                          )}
                        </td>

                        {/* Status (Submitted / Not Submitted / Approved / Pending) */}
                        <td className="px-4 py-3.5">
                          {item.status === "APPROVED" && (
                            <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-1 font-semibold text-[11px]">
                              <CheckCircle2 className="h-3 w-3" /> Approved
                            </Badge>
                          )}
                          {item.status === "SUBMITTED" && (
                            <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30 gap-1 font-semibold text-[11px]">
                              <FileText className="h-3 w-3" /> Submitted
                            </Badge>
                          )}
                          {item.status === "PENDING" && (
                            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 gap-1 font-semibold text-[11px]">
                              <Clock className="h-3 w-3" /> Pending Review
                            </Badge>
                          )}
                          {item.status === "NOT_SUBMITTED" && (
                            <Badge variant="outline" className="bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30 gap-1 font-semibold text-[11px]">
                              <AlertCircle className="h-3 w-3" /> Not Submitted
                            </Badge>
                          )}
                          {item.rejectionReason && (
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-1 max-w-[170px] truncate" title={item.rejectionReason}>
                              ⚠️ {item.rejectionReason}
                            </div>
                          )}
                        </td>

                        {/* Verified By / Date */}
                        <td className="px-4 py-3.5">
                          {item.status === "APPROVED" && (
                            <div>
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                                {item.verifiedBy || "HR Admin"}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                {item.verifiedAt || "Verified"}
                              </div>
                            </div>
                          )}
                          {item.status === "SUBMITTED" && (
                            <div>
                              <div className="text-[11px] text-blue-700 dark:text-blue-400 font-medium">
                                Awaiting HR Review
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                {item.uploadedAt || "Uploaded recently"}
                              </div>
                            </div>
                          )}
                          {item.status === "PENDING" && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              Verification In Progress
                            </div>
                          )}
                          {item.status === "NOT_SUBMITTED" && (
                            <span className="text-[11px] text-muted-foreground italic">
                              Pending Employee Upload
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* View Proof Button */}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setViewProofModalDoc(item)}
                              className="h-7 text-xs px-2.5 gap-1 text-primary hover:bg-primary/10 border-primary/20"
                              title="View Document Proof"
                            >
                              <Eye className="h-3.5 w-3.5" /> View
                            </Button>
                            {item.fileDataUrl && (
                              <a href={item.fileDataUrl} download={item.fileName || "Aadhaar"} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/20 px-2.5 text-xs text-primary hover:bg-primary/10">
                                <FileDown className="h-3.5 w-3.5" /> Download
                              </a>
                            )}

                            {/* Quick Approve Button if Submitted or Pending */}
                            {(item.status === "SUBMITTED" || item.status === "PENDING") && (
                              <Button
                                size="sm"
                                onClick={() => handleApproveKycDoc(item)}
                                className="h-7 text-xs px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white gap-1 shadow-xs"
                                title="Approve & Mark Verified"
                              >
                                <Check className="h-3.5 w-3.5" /> Approve
                              </Button>
                            )}

                            {/* Upload Proof Button if Not Submitted */}
                            {item.status === "NOT_SUBMITTED" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setUploadModalDoc(item);
                                  setUploadIdentifierInput("");
                                  setUploadFileName("");
                                }}
                                className="h-7 text-xs px-2.5 gap-1 text-foreground hover:bg-muted"
                                title="Upload Proof on behalf of employee"
                              >
                                <Upload className="h-3.5 w-3.5" /> Upload
                              </Button>
                            )}

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button size="sm" variant="ghost" className="h-7 w-7 p-0">
                                  •••
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="text-xs">
                                <DropdownMenuItem onClick={() => setViewProofModalDoc(item)}>
                                  <Eye className="h-3.5 w-3.5 mr-2 text-primary" /> Full Verification Inspector
                                </DropdownMenuItem>
                                {item.status !== "APPROVED" ? (
                                  <DropdownMenuItem onClick={() => handleApproveKycDoc(item)}>
                                    <CheckCircle2 className="h-3.5 w-3.5 mr-2 text-emerald-600" /> One-Click Approve
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem onClick={() => handleResetKycDoc(item)}>
                                    <RotateCcw className="h-3.5 w-3.5 mr-2 text-amber-600" /> Revoke Approval
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  onClick={() => {
                                    setUploadModalDoc(item);
                                    setUploadIdentifierInput(item.identifierNumber || "");
                                    setUploadFileName(item.fileName || "");
                                  }}
                                >
                                  <Upload className="h-3.5 w-3.5 mr-2 text-blue-600" /> Replace / Update Document
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => {
                                    setRejectionModalDoc(item);
                                    setRejectionReasonText("");
                                  }}
                                  className="text-rose-600 focus:text-rose-600"
                                >
                                  <XCircle className="h-3.5 w-3.5 mr-2" /> Reject & Request Resubmission
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredKycDocs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-muted-foreground text-sm">
                          <AlertCircle className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                          No employee KYC documents match the selected filters.
                          <div className="mt-2">
                            <Button size="sm" variant="outline" onClick={handleClearFilters} className="text-xs">
                              Clear Filters
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: COMPANY ISSUED DOCUMENTS & LETTERS TABLE (With added DOCUMENT TYPE column) */}
          {activeDocViewTab === "digital" && (
            <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase font-semibold text-[11px] tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Document</th>
                      {/* ADDED COLUMN: DOCUMENT TYPE */}
                      <th className="px-4 py-3">Document Type</th>
                      <th className="px-4 py-3">Approval Workflow</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Version</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredDocuments.map((doc) => {
                      return (
                        <tr key={doc.id} className="hover:bg-muted/30 transition-colors">
                          <td className="px-4 py-3.5">
                            <div className="flex items-start gap-2.5">
                              <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0 mt-0.5">
                                <FileText className="h-4 w-4" />
                              </div>
                              <div>
                                <div
                                  onClick={() => {
                                    setSelectedDocId(doc.id);
                                    setViewMode("detail");
                                  }}
                                  className="font-semibold text-sm text-foreground hover:text-primary cursor-pointer hover:underline"
                                >
                                  {doc.name}
                                </div>
                                <div className="text-[11px] text-muted-foreground font-mono">
                                  {doc.docNumber} · {new Date(doc.updatedAt).toLocaleDateString()}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* ADDED COLUMN: DOCUMENT TYPE BADGE */}
                          <td className="px-4 py-3.5">
                            <Badge
                              variant="outline"
                              className="text-[11px] font-semibold bg-primary/5 text-primary border-primary/20 whitespace-nowrap"
                            >
                              {doc.documentType || "Official Letter"}
                            </Badge>
                          </td>

                          <td className="px-4 py-3.5">
                            {!doc.approvalRequired ? (
                              <div className="space-y-0.5">
                                <span className="text-[11px] font-medium text-foreground block">Not Required (Direct)</span>
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium block">
                                  {doc.canBeDownloaded !== false ? "📥 App Direct Download" : "🔒 Download Disabled"}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1 font-medium capitalize text-[11px] text-foreground">
                                  <GitBranch className="h-3 w-3 text-primary" />
                                  <span>{doc.approvalMode.replace(/_/g, " ")} ({doc.approvers.length} Stage{doc.approvers.length === 1 ? "" : "s"})</span>
                                </div>
                                <div className="text-[10px] text-muted-foreground truncate max-w-[180px]">
                                  {doc.approvers.map((a) => a.approverRoleOrName).join(" → ")}
                                </div>
                                <div className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                                  {doc.canBeDownloaded !== false ? "📝 Request → Approve → Download" : "📝 Request & Approve Only"}
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5">
                            <StatusBadgeView status={doc.status} />
                          </td>

                          <td className="px-4 py-3.5">
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-muted border border-border">
                              v{doc.currentVersion}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                onClick={() => handleOpenSendToEmployeesModal(doc)}
                                className="h-7 text-xs px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs"
                                title="Send Document to Single or Multiple Employees via Email & Mobile App"
                              >
                                <Send className="h-3.5 w-3.5 mr-1" /> Send
                              </Button>

                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setSelectedDocId(doc.id);
                                  setViewMode("detail");
                                  setDetailActiveTab("tracking");
                                }}
                                className="h-7 text-xs px-2 text-primary hover:bg-primary/10"
                                title="Track progress timeline"
                              >
                                <Clock className="h-3.5 w-3.5 mr-1" /> Track
                              </Button>

                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setSelectedDocId(doc.id);
                                  setViewMode("detail");
                                  setDetailActiveTab("preview");
                                }}
                                className="h-7 text-xs px-2"
                                title="View Document"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>

                              {/* Edit allowed for any document */}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleEditExistingDoc(doc)}
                                className="h-7 text-xs px-2 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                                title="Edit Document"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>

                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0">
                                    •••
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="text-xs">
                                  <DropdownMenuItem onClick={() => handleOpenSendToEmployeesModal(doc)}>
                                    <Send className="h-3.5 w-3.5 mr-2 text-emerald-600" /> Send to Employees (Mail & App)
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => handleDownloadPDF(doc)}>
                                    <FileDown className="h-3.5 w-3.5 mr-2 text-primary" /> Download PDF
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => handleEditExistingDoc(doc)}>
                                    <Edit3 className="h-3.5 w-3.5 mr-2 text-amber-600" /> Edit Template
                                  </DropdownMenuItem>
                                  {doc.status === "PENDING_EMPLOYEE_ACTION" && (
                                    <DropdownMenuItem onClick={() => acknowledgeDocument(doc.id)}>
                                      <CheckCircle2 className="h-3.5 w-3.5 mr-2 text-emerald-600" /> Simulate Employee Ack
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => deleteDocument(doc.id)}
                                    className="text-red-600 focus:text-red-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete Document
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredDocuments.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-muted-foreground text-sm">
                          No company documents found matching the filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* VIEW / APPROVE KYC PROOF MODAL */}
          <Dialog
            open={!!viewProofModalDoc}
            onOpenChange={(open) => {
              if (!open) {
                setViewProofModalDoc(null);
                setKycZoom(1);
              }
            }}
          >
            <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
              <DialogHeader>
                <div className="flex items-center justify-between">
                  <DialogTitle className="text-base font-bold flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    <span>KYC Document Inspector & Verification</span>
                  </DialogTitle>
                  {viewProofModalDoc && (
                    <Badge
                      className={
                        viewProofModalDoc.status === "APPROVED"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                          : viewProofModalDoc.status === "SUBMITTED"
                          ? "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30"
                          : viewProofModalDoc.status === "PENDING"
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                          : "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                      }
                    >
                      {viewProofModalDoc.status}
                    </Badge>
                  )}
                </div>
                <DialogDescription className="text-xs">
                  Review submitted proof details and statutory credentials against official databases.
                </DialogDescription>
              </DialogHeader>

              {viewProofModalDoc && (
                <div className="space-y-4 pt-2">
                  {/* Employee Banner */}
                  <div className="p-3 bg-muted/50 rounded-xl border border-border flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="h-9 w-9 rounded-full bg-primary/15 text-primary font-bold flex items-center justify-center text-sm">
                        {viewProofModalDoc.employeeName[0]}
                      </div>
                      <div>
                        <div className="font-bold text-foreground text-sm">{viewProofModalDoc.employeeName}</div>
                        <div className="text-muted-foreground">
                          {viewProofModalDoc.employeeCode} · {viewProofModalDoc.designation} ({viewProofModalDoc.department})
                        </div>
                      </div>
                    </div>
                    <div className="text-right text-[11px] text-muted-foreground">
                      <div>Branch: {viewProofModalDoc.branchName}</div>
                      <div>Status: <span className="capitalize font-semibold text-foreground">{viewProofModalDoc.employeeStatus}</span></div>
                    </div>
                  </div>

                  {/* Proof Viewer Inspector Toolbar */}
                  <div className="flex items-center justify-between px-1 text-xs">
                    <div className="flex items-center gap-1.5 text-muted-foreground font-medium">
                      <Eye className="h-3.5 w-3.5 text-primary" />
                      <span>Document Proof Preview: <strong className="text-foreground">{viewProofModalDoc.docTypeName}</strong></span>
                    </div>
                    <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-lg border border-border">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => setKycZoom((z) => Math.max(0.7, z - 0.15))}
                        title="Zoom Out"
                      >
                        <ZoomOut className="h-3 w-3" />
                      </Button>
                      <span className="text-[10px] font-mono px-1.5 font-bold text-foreground">
                        {Math.round(kycZoom * 100)}%
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => setKycZoom((z) => Math.min(1.8, z + 0.15))}
                        title="Zoom In"
                      >
                        <ZoomIn className="h-3 w-3" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-foreground"
                        onClick={() => setKycZoom(1)}
                        title="Reset Zoom"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>

                  {/* Interactive Proof Viewport Canvas */}
                  <div className="rounded-2xl border border-border bg-slate-950/5 dark:bg-slate-900/50 p-4 overflow-hidden flex items-center justify-center min-h-[260px] relative">
                    {viewProofModalDoc.fileDataUrl ? (
                      /\.pdf(?:\?|$)|^data:application\/pdf/i.test(viewProofModalDoc.fileDataUrl) ? (
                        <iframe src={viewProofModalDoc.fileDataUrl} title={`${viewProofModalDoc.docTypeName} proof`} className="h-[440px] w-full rounded-lg bg-white" />
                      ) : (
                        <img src={viewProofModalDoc.fileDataUrl} alt={`${viewProofModalDoc.docTypeName} proof`} className="max-h-[440px] max-w-full object-contain" />
                      )
                    ) : (
                    <div
                      style={{
                        transform: `scale(${kycZoom})`,
                        transformOrigin: "center center",
                        transition: "transform 150ms ease-out",
                      }}
                      className="w-full max-w-lg"
                    >
                      {/* Document Type Specific Render */}
                      {viewProofModalDoc.docType === "aadhaar" && (
                        <div className="rounded-xl border border-amber-500/30 bg-card shadow-md overflow-hidden text-xs">
                          {/* Aadhaar Tricolor Header */}
                          <div className="h-2.5 bg-gradient-to-r from-amber-500 via-white to-emerald-600 border-b border-border" />
                          <div className="p-4 space-y-3">
                            <div className="flex items-center justify-between pb-2 border-b border-border/60">
                              <div>
                                <p className="font-bold text-[11px] text-foreground leading-tight">भारत सरकार / Government of India</p>
                                <p className="text-[9px] text-muted-foreground">Unique Identification Authority of India (UIDAI)</p>
                              </div>
                              <CreditCard className="h-6 w-6 text-amber-600 dark:text-amber-400" />
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="h-20 w-16 bg-muted/60 rounded border border-border flex flex-col items-center justify-center text-center p-1 shrink-0">
                                <User className="h-8 w-8 text-muted-foreground/60" />
                                <span className="text-[8px] font-mono text-muted-foreground mt-1">PHOTO ID</span>
                              </div>
                              <div className="space-y-1 flex-1">
                                <p className="font-bold text-sm text-foreground">{viewProofModalDoc.employeeName}</p>
                                <p className="text-[10px] text-muted-foreground font-mono">DOB: 15/07/1994 · Gender: Male</p>
                                <p className="text-[10px] text-muted-foreground">Address: {viewProofModalDoc.branchName}, Tamil Nadu, India</p>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-border/80 text-center">
                              <p className="font-mono text-base font-extrabold tracking-widest text-foreground">
                                {viewProofModalDoc.identifierNumber || "XXXX XXXX 4912"}
                              </p>
                              <p className="text-[9px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                                मेरा आधार, मेरी पहचान · Verified Electronic Identity
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {viewProofModalDoc.docType === "pan" && (
                        <div className="rounded-xl border border-blue-500/30 bg-gradient-to-br from-card to-blue-500/5 shadow-md overflow-hidden text-xs">
                          <div className="bg-blue-600 text-white p-2.5 flex items-center justify-between">
                            <div>
                              <p className="text-[9px] tracking-wider font-semibold">आयकर विभाग / INCOME TAX DEPARTMENT</p>
                              <p className="text-[8px] opacity-80">GOVERNMENT OF INDIA</p>
                            </div>
                            <FileCheck2 className="h-5 w-5 text-white" />
                          </div>
                          <div className="p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <div className="space-y-1">
                                <p className="text-[9px] text-muted-foreground uppercase">Permanent Account Number (PAN)</p>
                                <p className="font-mono text-lg font-black tracking-wider text-blue-700 dark:text-blue-300">
                                  {viewProofModalDoc.identifierNumber || "ABCDE1234F"}
                                </p>
                              </div>
                              <div className="h-16 w-14 bg-muted/60 rounded border border-border flex items-center justify-center">
                                <User className="h-6 w-6 text-muted-foreground" />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-[11px] pt-2 border-t border-border">
                              <div>
                                <span className="text-muted-foreground text-[9px] block">NAME</span>
                                <span className="font-bold text-foreground">{viewProofModalDoc.employeeName}</span>
                              </div>
                              <div>
                                <span className="text-muted-foreground text-[9px] block">DATE OF BIRTH</span>
                                <span className="font-bold text-foreground font-mono">15/07/1994</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {viewProofModalDoc.docType === "bank" && (
                        <div className="rounded-xl border border-emerald-500/30 bg-card shadow-md overflow-hidden text-xs p-4 space-y-3">
                          <div className="flex items-center justify-between pb-2 border-b border-border">
                            <div className="flex items-center gap-2">
                              <Landmark className="h-5 w-5 text-emerald-600" />
                              <div>
                                <p className="font-bold text-xs text-foreground">Verified Bank Account Mandate</p>
                                <p className="text-[9px] text-muted-foreground">National Banking Network · Direct Deposit Mandate</p>
                              </div>
                            </div>
                            <Badge variant="outline" className="text-[10px] text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                              Active CBS Account
                            </Badge>
                          </div>
                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <span className="text-muted-foreground text-[10px] block">Account Number</span>
                              <span className="font-mono font-bold text-sm text-foreground">
                                {viewProofModalDoc.identifierNumber || "50100482910321"}
                              </span>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-[10px] block">IFSC Code</span>
                              <span className="font-mono font-bold text-foreground">HDFC0001234</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-[10px] block">Account Beneficiary</span>
                              <span className="font-semibold text-foreground">{viewProofModalDoc.employeeName}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground text-[10px] block">Branch</span>
                              <span className="text-foreground">{viewProofModalDoc.branchName} Main Branch</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {viewProofModalDoc.docType !== "aadhaar" && viewProofModalDoc.docType !== "pan" && viewProofModalDoc.docType !== "bank" && (
                        <div className="rounded-xl border border-primary/20 bg-card shadow-md p-5 text-xs space-y-3">
                          <div className="flex items-center justify-between pb-2 border-b border-border">
                            <div className="flex items-center gap-2">
                              {viewProofModalDoc.docType === "education" ? (
                                <GraduationCap className="h-5 w-5 text-primary" />
                              ) : viewProofModalDoc.docType === "experience" ? (
                                <Briefcase className="h-5 w-5 text-primary" />
                              ) : (
                                <FileText className="h-5 w-5 text-primary" />
                              )}
                              <div>
                                <p className="font-bold text-foreground">{viewProofModalDoc.docTypeName}</p>
                                <p className="text-[10px] text-muted-foreground">{viewProofModalDoc.docCategory}</p>
                              </div>
                            </div>
                            <Badge variant="secondary" className="text-[10px]">
                              Official Document Copy
                            </Badge>
                          </div>
                          <div className="space-y-1.5 py-1">
                            <p className="text-muted-foreground text-xs">
                              This authenticates the credential submitted for <strong>{viewProofModalDoc.employeeName}</strong>.
                            </p>
                            <div className="p-2.5 rounded-lg bg-muted/40 font-mono text-xs flex items-center justify-between">
                              <span className="text-muted-foreground">Document Reference / Reg No:</span>
                              <span className="font-bold text-foreground">{viewProofModalDoc.identifierNumber || "DOC-CERT-2026-8819"}</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    )}

                    {/* Verified watermark badge */}
                    {viewProofModalDoc.status === "APPROVED" && (
                      <div className="absolute right-4 bottom-4 pointer-events-none flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-black text-2xl rotate-[-12deg] bg-emerald-500/10 px-3 py-1.5 rounded-xl border-2 border-emerald-500/30">
                        <BadgeCheck className="h-8 w-8" />
                        <span>✓ VERIFIED BY HR</span>
                      </div>
                    )}
                  </div>

                  {/* Submission & Audit Metadata Grid */}
                  <div className="p-4 rounded-xl bg-card border border-border grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Identifier / Reg No</span>
                      <span className="font-mono font-bold text-foreground truncate block">
                        {viewProofModalDoc.identifierNumber || "Not Provided"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Proof File Attached</span>
                      <span className="font-mono text-primary font-medium truncate block" title={viewProofModalDoc.fileName}>
                        {viewProofModalDoc.fileName || `${viewProofModalDoc.docType}_verified.pdf`}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Submitted Date</span>
                      <span className="text-foreground truncate block">
                        {viewProofModalDoc.uploadedAt || "Awaiting submission"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Verification Auditor</span>
                      <span className="text-foreground font-medium truncate block">
                        {viewProofModalDoc.verifiedBy
                          ? `${viewProofModalDoc.verifiedBy} (${viewProofModalDoc.verifiedAt})`
                          : "Pending Official Audit"}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-border mt-2">
                <Button variant="ghost" size="sm" onClick={() => setViewProofModalDoc(null)} className="text-xs">
                  Close
                </Button>

                {viewProofModalDoc && (
                  <div className="flex items-center gap-2">
                    {viewProofModalDoc.status !== "APPROVED" ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRejectionModalDoc(viewProofModalDoc);
                            setViewProofModalDoc(null);
                          }}
                          className="text-xs text-rose-600 border-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <XCircle className="h-3.5 w-3.5 mr-1" /> Reject Proof
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleApproveKycDoc(viewProofModalDoc)}
                          className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5 shadow-sm"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Mark Verified
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleResetKycDoc(viewProofModalDoc)}
                        className="text-xs text-amber-600 border-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                      >
                        <RotateCcw className="h-3.5 w-3.5 mr-1" /> Revoke Approval
                      </Button>
                    )}
                  </div>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* UPLOAD / UPDATE PROOF MODAL */}
          <Dialog open={!!uploadModalDoc} onOpenChange={(open) => !open && setUploadModalDoc(null)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold flex items-center gap-2">
                  <Upload className="h-5 w-5 text-primary" />
                  <span>Upload Document Proof</span>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Upload file or enter identifier credentials on behalf of {uploadModalDoc?.employeeName}.
                </DialogDescription>
              </DialogHeader>

              {uploadModalDoc && (
                <div className="space-y-3.5 py-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Document Identifier / Number</Label>
                    <Input
                      placeholder={
                        uploadModalDoc.docType === "aadhaar"
                          ? "e.g. 1234 5678 9012"
                          : uploadModalDoc.docType === "pan"
                          ? "e.g. ABCDE1234F"
                          : uploadModalDoc.docType === "bank"
                          ? "e.g. HDFC Bank · A/C 5010049281720"
                          : "Enter certificate or document number"
                      }
                      value={uploadIdentifierInput}
                      onChange={(e) => setUploadIdentifierInput(e.target.value)}
                      className="text-xs h-9"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Select File (PDF / Image)</Label>
                    <Input
                      type="file"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setUploadFileName(file.name);
                        }
                      }}
                      className="text-xs h-9 cursor-pointer"
                    />
                    {uploadFileName && (
                      <p className="text-[11px] text-muted-foreground font-mono">
                        Selected: {uploadFileName}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <DialogFooter className="gap-2">
                <Button variant="outline" size="sm" onClick={() => setUploadModalDoc(null)} className="text-xs">
                  Cancel
                </Button>
                <Button size="sm" onClick={handleConfirmUploadProof} className="text-xs bg-primary font-semibold">
                  Confirm & Mark Submitted
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* REJECT PROOF MODAL */}
          <Dialog open={!!rejectionModalDoc} onOpenChange={(open) => !open && setRejectionModalDoc(null)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold text-rose-600 flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-rose-600" />
                  <span>Reject KYC Document</span>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Specify reason for rejecting {rejectionModalDoc?.docTypeName} for {rejectionModalDoc?.employeeName}.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2 py-2">
                <Label className="text-xs font-semibold">Rejection Reason</Label>
                <Input
                  placeholder="e.g. Document image is blurry, or name does not match official records."
                  value={rejectionReasonText}
                  onChange={(e) => setRejectionReasonText(e.target.value)}
                  className="text-xs h-9"
                />
              </div>

              <DialogFooter className="gap-2">
                <Button variant="outline" size="sm" onClick={() => setRejectionModalDoc(null)} className="text-xs">
                  Cancel
                </Button>
                <Button size="sm" variant="destructive" onClick={handleConfirmRejectKycDoc} className="text-xs font-semibold">
                  Confirm Rejection
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* VIEW 2: DIGITAL DOCUMENT COMPOSER */}
      {viewMode === "composer" && (
        <div className="space-y-5">
          {/* Top Header */}
          <div className="bg-card border border-border p-4 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewMode("list")}
                className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" /> Back to Documents
              </Button>
              <div className="h-4 w-px bg-border hidden sm:block" />
              <div>
                <h2 className="text-base font-bold text-foreground font-display flex items-center gap-2">
                  {editingDocId ? "Edit Digital Document" : "Create Digital Document"}
                  <Badge variant="secondary" className="text-[10px] uppercase font-mono">
                    Composer
                  </Badge>
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPreviewOpen(true)}
                className="text-xs gap-1.5 h-9 bg-background hover:bg-muted"
              >
                <Eye className="h-3.5 w-3.5" /> Preview
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSaveDraft("DRAFT")}
                className="text-xs gap-1.5 h-9 bg-muted hover:bg-muted/80 text-foreground font-medium"
              >
                <Save className="h-3.5 w-3.5" /> Save as Draft
              </Button>
              <Button
                size="sm"
                onClick={handleIssueAndDispatch}
                className="text-xs gap-1.5 h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm px-4"
              >
                <Save className="h-3.5 w-3.5" /> Save Document
              </Button>
            </div>
          </div>

          {/* Section 2: Document Category, Name & Template Configuration (Reference: Approval Settings > Documents) */}
          <div className="bg-card p-5 rounded-2xl border border-border shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-primary/10 text-primary">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider font-display">
                    Document Category & Template Selection
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Select standard document category and predefined template, or compose a custom document.
                  </p>
                </div>
              </div>
              {selectedPreset && !isCustomDocName && (
                <Badge variant="secondary" className="text-[11px] font-semibold bg-primary/10 text-primary border-primary/20">
                  {selectedPreset.category}
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              {/* 1. Category Dropdown */}
              <div className="md:col-span-4 space-y-1.5">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Sliders className="h-3.5 w-3.5 text-primary" /> Document Category
                </Label>
                <Select value={composerCategory} onValueChange={handleCategoryFilterChange}>
                  <SelectTrigger className="text-xs h-9 font-medium bg-background">
                    <SelectValue placeholder="Filter by Category" />
                  </SelectTrigger>
                  <SelectContent className="text-xs max-h-72">
                    <SelectItem value="ALL" className="font-semibold">
                      📁 All Categories ({PRESET_DOCUMENTS.length})
                    </SelectItem>
                    <DropdownMenuSeparator />
                    {DOCUMENT_CATEGORIES.map((cat) => {
                      const count = PRESET_DOCUMENTS.filter((p) => p.category === cat).length;
                      return (
                        <SelectItem key={cat} value={cat}>
                          {cat} ({count})
                        </SelectItem>
                      );
                    })}
                    <DropdownMenuSeparator />
                    <SelectItem value="Custom" className="font-semibold text-primary">
                      ✨ Custom / Other Documents
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* 2. Document Name & Template Dropdown */}
              <div className="md:col-span-8 space-y-1.5">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-primary" /> Document Name & Template
                </Label>
                <Select
                  value={isCustomDocName ? "custom" : docTypePresetId}
                  onValueChange={handlePresetChange}
                >
                  <SelectTrigger className="text-xs h-9 font-medium bg-background">
                    <SelectValue placeholder="Select document template" />
                  </SelectTrigger>
                  <SelectContent className="text-xs max-h-80">
                    {displayedCategories.map((cat) => {
                      const items = PRESET_DOCUMENTS.filter((p) => {
                        if (p.category !== cat) return false;
                        if (!canViewPayroll) {
                          const lower = `${p.id} ${p.name}`.toLowerCase();
                          if (
                            lower.includes("salary") ||
                            lower.includes("increment") ||
                            lower.includes("payslip") ||
                            lower.includes("fnf") ||
                            lower.includes("full & final")
                          ) {
                            return false;
                          }
                        }
                        return true;
                      });
                      if (items.length === 0) return null;
                      return (
                        <div key={cat}>
                          <DropdownMenuLabel className="text-[10px] text-muted-foreground uppercase font-bold px-2 py-1 bg-muted/30">
                            {cat}
                          </DropdownMenuLabel>
                          {items.map((preset) => (
                            <SelectItem key={preset.id} value={preset.id}>
                              {preset.name}
                            </SelectItem>
                          ))}
                        </div>
                      );
                    })}
                    <DropdownMenuSeparator />
                    <SelectItem value="custom" className="font-semibold text-primary">
                      ✨ + Create Custom Document Name
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Custom Category & Custom Document Title Inputs */}
            {(isCustomDocName || composerCategory === "Custom") && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-primary/5 border border-primary/20 animate-in fade-in-50 duration-200">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5 text-primary" /> Custom Document Category
                  </Label>
                  <Input
                    placeholder="Enter custom category (e.g., Legal, HR Policy, Operations)..."
                    value={customCategoryName}
                    onChange={(e) => setCustomCategoryName(e.target.value)}
                    className="text-xs h-9 bg-background"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Specify the category or functional area for this custom document.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-primary" /> Custom Document Name / Title
                  </Label>
                  <Input
                    placeholder="Enter custom document title (e.g., Relocation Letter, Project Bonus)..."
                    value={customDocName}
                    onChange={(e) => setCustomDocName(e.target.value)}
                    className="text-xs h-9 bg-background"
                    autoFocus
                  />
                  <p className="text-[10px] text-muted-foreground">
                    This document title will appear in document headers, PDFs, and approval matrices.
                  </p>
                </div>
              </div>
            )}

            {/* Active Template Quick Info Description */}
            {!isCustomDocName && selectedPreset && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-muted/40 border border-border text-xs text-muted-foreground">
                <Info className="h-4 w-4 text-primary shrink-0" />
                <span className="truncate">{selectedPreset.description}</span>
              </div>
            )}
          </div>

          {/* Section 4 & 5: Primary MS Word WYSIWYG Document Editor */}
          <DocWordEditor
            value={docContentHtml}
            onChange={setDocContentHtml}
            selectedEmployee={selectedEmployee}
            company={company}
            docAssets={docAssets}
            letterhead={docLetterhead}
            onLetterheadChange={setDocLetterhead}
            footer={docFooter}
            onFooterChange={setDocFooter}
            customTable={customTable}
            onTableChange={setCustomTable}
            onOpenSignatureModal={() => setSignatureModalOpen(true)}
            onOpenTableModal={() => setTableModalOpen(true)}
            documentTitle={
              isCustomDocName
                ? customDocName.trim() || "Custom Document"
                : PRESET_DOCUMENTS.find((p) => p.id === docTypePresetId)?.name || "Document"
            }
            recipientInfoText={
              selectedEmployee
                ? `Resolving sample: ${selectedEmployee.name} (${selectedEmployee.empCode})`
                : undefined
            }
          />

          {/* Section 9: Approval & Escalation Configuration */}
          <div className="space-y-6">
            {/* Auto-Escalation Protocol */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between pb-2.5 border-b border-border">
                <div className="flex items-center gap-2">
                  <BellRing className="h-4 w-4 text-primary" />
                  <h3 className="font-bold text-xs text-foreground uppercase tracking-wider">
                    Auto-Escalation & SLA Protocol
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">Enabled</span>
                  <Switch checked={escalationEnabled} onCheckedChange={setEscalationEnabled} />
                </div>
              </div>

                {escalationEnabled ? (
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] text-muted-foreground font-semibold">Escalation Trigger</Label>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Escalate after</span>
                        <Input
                          type="number"
                          min={1}
                          max={30}
                          value={escalationDelay}
                          onChange={(e) => setEscalationDelay(Number(e.target.value))}
                          className="h-8 w-16 text-center text-xs"
                        />
                        <span className="text-muted-foreground">days without action</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-muted/20 border border-dashed text-center text-xs text-muted-foreground">
                    Escalation protocol is disabled. Unapproved documents will stay in current queue.
                  </div>
                )}
              </div>

            {/* Prominent Full-Width Approval Matrix & Signatory Workflow Designer */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-primary/10 text-primary">
                    <GitBranch className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-foreground uppercase tracking-wider font-display">
                      3. Multi-Stage Approval Matrix & Sign-off Hierarchy
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Configure custom approver sequence, assign specific employees or organizational roles, and enforce e-signatures.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5 rounded-xl border border-border">
                    <span className="text-xs font-semibold text-foreground">Approval Required</span>
                    <Switch checked={approvalRequired} onCheckedChange={setApprovalRequired} />
                  </div>

                  <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5 rounded-xl border border-border">
                    <span className="text-xs font-semibold text-foreground">Can be Download?</span>
                    <Switch checked={canBeDownloaded} onCheckedChange={setCanBeDownloaded} />
                  </div>

                  {approvalRequired && (
                    <div className="flex items-center gap-1.5 p-1 bg-muted/70 border border-border rounded-xl shadow-xs">
                      <Button
                        type="button"
                        size="sm"
                        variant={approvalHierarchyType === "auto" ? "default" : "ghost"}
                        onClick={() => {
                          setApprovalHierarchyType("auto");
                          handleApplyAutoHierarchy(hierarchyTargetEmployee);
                        }}
                        className={`text-xs font-bold rounded-lg h-8 gap-1.5 transition-all ${
                          approvalHierarchyType === "auto"
                            ? "bg-primary text-primary-foreground shadow-xs font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                        title="Automatically calculate approval hierarchy from Organization Tree Structure"
                      >
                        <Network className="h-3.5 w-3.5" /> Auto Hierarchy
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={approvalHierarchyType === "manual" ? "default" : "ghost"}
                        onClick={() => setApprovalHierarchyType("manual")}
                        className={`text-xs font-bold rounded-lg h-8 gap-1.5 transition-all ${
                          approvalHierarchyType === "manual"
                            ? "bg-primary text-primary-foreground shadow-xs font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                        title="Manually configure approvers with real-time drag and drop employees"
                      >
                        <GripVertical className="h-3.5 w-3.5" /> Manual Hierarchy
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              {approvalRequired ? (
                <div className="space-y-4">
                  {/* Option 1: Auto Hierarchy Active Dynamic Org Tree Banner */}
                  {approvalHierarchyType === "auto" && (
                    <div className="p-4 rounded-2xl bg-gradient-to-r from-primary/10 via-primary/5 to-background border border-primary/25 space-y-3 animate-in fade-in-50">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Badge className="bg-primary text-primary-foreground font-bold text-[11px] px-2.5 py-0.5 shadow-xs">
                            <Network className="h-3 w-3 mr-1" /> Auto Hierarchy Active
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            Approval pipeline is computed automatically in real-time from the company Organization Tree Structure.
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleOpenAutoHierarchyModal}
                          className="h-8 text-xs font-semibold rounded-xl border-primary/30 text-primary hover:bg-primary/10 gap-1.5 shadow-xs"
                        >
                          <Sparkles className="h-3.5 w-3.5" /> Tree Visualizer Modal
                        </Button>
                      </div>

                      {/* Target Employee Selector for Auto Hierarchy */}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2.5 border-t border-primary/15">
                        <div className="text-xs font-semibold text-foreground whitespace-nowrap">
                          Originating Member (Tree Origin):
                        </div>
                        <div className="w-full sm:w-80">
                          <Select
                            value={hierarchyTargetEmployee?.id || ""}
                            onValueChange={(val) => {
                              setSelectedHierarchyTargetEmpId(val);
                              const found = employees.find((e) => e.id === val);
                              if (found) {
                                handleApplyAutoHierarchy(found);
                              }
                            }}
                          >
                            <SelectTrigger className="h-8 text-xs bg-background">
                              <SelectValue placeholder="Choose employee..." />
                            </SelectTrigger>
                            <SelectContent className="max-h-60 text-xs">
                              {employees.map((e) => {
                                const mgr = employees.find((m) => m.id === e.managerId);
                                return (
                                  <SelectItem key={e.id} value={e.id}>
                                    <div className="flex items-center gap-2">
                                      <span className="font-semibold">{e.name}</span>
                                      <span className="text-[11px] text-muted-foreground">({e.empCode})</span>
                                      {mgr ? (
                                        <span className="text-[10px] text-primary/70">↳ {mgr.name}</span>
                                      ) : (
                                        <span className="text-[10px] text-emerald-600">★ Top Level</span>
                                      )}
                                    </div>
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                        </div>
                        {hierarchyTargetEmployee && (
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                            <span>Reporting chain:</span>
                            <span className="font-medium text-foreground">
                              {hierarchyTargetEmployee.name}
                              {targetUpwardChain.map((mgr) => ` → ${mgr.name}`).join("")}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Option 2: Manual Hierarchy Draggable Employee Tray */}
                  {approvalHierarchyType === "manual" && (
                    <div className="p-4 rounded-2xl bg-muted/30 border border-border space-y-3 animate-in fade-in-50">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-primary border-primary/30 bg-primary/5 font-bold text-[11px] px-2.5 py-0.5">
                            <GripVertical className="h-3 w-3 mr-1" /> Realtime Employee Drag & Drop
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            Drag any employee card below into the pipeline to insert at that stage, or reorder stages by dragging.
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="relative">
                            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                            <Input
                              placeholder="Search employees to drag..."
                              value={empPaletteSearch}
                              onChange={(e) => setEmpPaletteSearch(e.target.value)}
                              className="h-8 text-xs pl-8 w-52 bg-background"
                            />
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleAddApproverStep}
                            className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold rounded-xl h-8 gap-1.5 shadow-xs"
                          >
                            <Plus className="h-3.5 w-3.5" /> + Add Approver
                          </Button>
                        </div>
                      </div>

                      {/* Draggable Employee Cards Tray */}
                      <div className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-1 scrollbar-thin">
                        {paletteFilteredEmployees.slice(0, 20).map((emp) => (
                          <div
                            key={emp.id}
                            draggable={true}
                            onDragStart={(e) => {
                              e.dataTransfer.setData("application/json", JSON.stringify({ type: "employee", id: emp.id }));
                              e.dataTransfer.effectAllowed = "copy";
                              setDraggedEmployeeId(emp.id);
                            }}
                            onDragEnd={() => {
                              setDraggedEmployeeId(null);
                              setDragOverStepIndex(null);
                            }}
                            className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border bg-background hover:border-primary/60 hover:shadow-xs transition-all cursor-grab active:cursor-grabbing select-none shrink-0 group hover:scale-[1.02]"
                            title={`Drag ${emp.name} into approval pipeline`}
                          >
                            <GripVertical className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                            <div className="h-6 w-6 rounded-full bg-primary/10 text-primary font-bold text-[10px] flex items-center justify-center shrink-0">
                              {emp.name.charAt(0)}
                            </div>
                            <div className="text-left">
                              <div className="text-xs font-bold text-foreground leading-tight flex items-center gap-1">
                                <span>{emp.name}</span>
                                <span className="text-[10px] font-mono text-muted-foreground font-normal">({emp.empCode})</span>
                              </div>
                              <div className="text-[10px] text-muted-foreground leading-tight truncate max-w-[130px]">
                                {emp.designation || emp.department || "Staff Member"}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddEmployeeAsStep(emp)}
                              className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors opacity-60 group-hover:opacity-100"
                              title="Click to add to pipeline"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        {paletteFilteredEmployees.length === 0 && (
                          <div className="text-xs text-muted-foreground py-2 italic">
                            No employees match "{empPaletteSearch}"
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Approval Mode Selector */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-muted/30 border border-border">
                    <div>
                      <span className="text-xs font-bold text-foreground">Workflow Execution Strategy</span>
                      <p className="text-[11px] text-muted-foreground">
                        Control how document moves through multiple approvers
                      </p>
                    </div>

                    <div className="w-full sm:w-72">
                      <Select
                        value={approvalMode}
                        onValueChange={(v) => setApprovalMode(v as ApprovalMode)}
                      >
                        <SelectTrigger className="text-xs h-8 bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="text-xs">
                          <SelectItem value="sequential">
                            Sequential (Ordered Step-by-Step Flow)
                          </SelectItem>
                          <SelectItem value="all_must_approve">
                            Parallel (All Approvers Must Approve)
                          </SelectItem>
                          <SelectItem value="any_one">
                            Quorum (Any One Approver Can Approve)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Configured Approvers List */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-muted-foreground uppercase tracking-wider text-[11px]">
                        Approver Hierarchy Pipeline ({approvers.length} Steps Configured)
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Drag/order steps and mark required signatures
                      </span>
                    </div>

                    <div className="space-y-3">
                      {approvers.map((step, idx) => {
                        const isEmployeeCategory =
                          step.category === "employee" || step.roleType === "Employee";
                        const empSearch = approverEmpSearchText[step.id] || "";
                        const filteredEmps = employees.filter((e) => {
                          const q = empSearch.toLowerCase().trim();
                          return (
                            !q ||
                            e.name.toLowerCase().includes(q) ||
                            e.empCode.toLowerCase().includes(q) ||
                            e.department.toLowerCase().includes(q)
                          );
                        });

                        const roleName = step.approverRoleOrName || step.roleType || "";
                        const sigRank = getSignatoryRank(roleName, step.category);
                        const positionPlacement =
                          sigRank <= 1
                            ? "Left (Employee)"
                            : sigRank <= 4
                            ? "Middle (HR / Management)"
                            : "Right (CEO / MD / Signatory)";

                        const isExecRole =
                          step.category !== "employee" &&
                          (step.roleType === "Director" ||
                            step.roleType === "Admin" ||
                            (step.approverRoleOrName &&
                              (step.approverRoleOrName.toLowerCase().includes("md") ||
                                step.approverRoleOrName.toLowerCase().includes("director") ||
                                step.approverRoleOrName.toLowerCase().includes("ceo") ||
                                step.approverRoleOrName.toLowerCase().includes("super admin") ||
                                step.approverRoleOrName.toLowerCase().includes("managing director"))));

                        return (
                          <div
                            key={step.id}
                            draggable={approvalHierarchyType === "manual"}
                            onDragStart={(e) => {
                              if (approvalHierarchyType !== "manual") return;
                              e.dataTransfer.setData("application/json", JSON.stringify({ type: "step", index: idx }));
                              e.dataTransfer.effectAllowed = "move";
                              setDraggedStepIndex(idx);
                            }}
                            onDragEnd={() => {
                              setDraggedStepIndex(null);
                              setDragOverStepIndex(null);
                            }}
                            onDragOver={(e) => {
                              if (approvalHierarchyType !== "manual") return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                              if (dragOverStepIndex !== idx) {
                                setDragOverStepIndex(idx);
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverStepIndex === idx) setDragOverStepIndex(null);
                            }}
                            onDrop={(e) => {
                              if (approvalHierarchyType !== "manual") return;
                              e.preventDefault();
                              setDragOverStepIndex(null);
                              try {
                                const raw = e.dataTransfer.getData("application/json");
                                if (!raw) return;
                                const data = JSON.parse(raw);
                                if (data.type === "employee" && data.id) {
                                  const emp = employees.find((x) => x.id === data.id);
                                  if (emp) handleAddEmployeeAsStep(emp, idx);
                                } else if (data.type === "step" && typeof data.index === "number") {
                                  handleReorderSteps(data.index, idx);
                                }
                              } catch (err) {
                                console.error("Drop error", err);
                              }
                            }}
                            className={`space-y-2 transition-all ${
                              dragOverStepIndex === idx
                                ? "ring-2 ring-primary border-primary rounded-2xl p-1 bg-primary/5"
                                : ""
                            }`}
                          >
                            {/* Step Card */}
                            <div className="p-4 rounded-xl border border-border bg-background hover:border-primary/40 transition-all shadow-xs space-y-3">
                              {/* Step Card Header */}
                              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                                <div className="flex flex-wrap items-center gap-2">
                                  {approvalHierarchyType === "manual" && (
                                    <div
                                      className="cursor-grab active:cursor-grabbing p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-muted"
                                      title="Drag to reorder this approver step in real-time"
                                    >
                                      <GripVertical className="h-4 w-4" />
                                    </div>
                                  )}
                                  <Badge className="bg-primary/15 text-primary border-primary/30 text-[11px] font-bold px-2 py-0.5">
                                    Step {idx + 1}
                                  </Badge>
                                  <span className="text-xs font-bold text-foreground">
                                    {approvalMode === "sequential"
                                      ? `Stage ${idx + 1} Sign-off`
                                      : `Approver ${idx + 1}`}
                                  </span>
                                  {step.requireSignature && (
                                    <Badge
                                      variant="outline"
                                      className="text-indigo-600 border-indigo-400/40 bg-indigo-50 dark:bg-indigo-950/30 text-[10px] px-1.5 py-0 h-5 flex items-center gap-1"
                                    >
                                      <PenTool className="h-2.5 w-2.5" /> Signature · {positionPlacement}
                                    </Badge>
                                  )}
                                  {isExecRole && (
                                    <Badge
                                      variant="outline"
                                      className={`text-[10px] px-1.5 py-0 h-5 flex items-center gap-1 ${
                                        step.automationAction === "auto_approve"
                                          ? "text-emerald-700 dark:text-emerald-300 border-emerald-400/50 bg-emerald-50 dark:bg-emerald-950/30"
                                          : step.automationAction === "auto_decline"
                                          ? "text-rose-700 dark:text-rose-300 border-rose-400/50 bg-rose-50 dark:bg-rose-950/30"
                                          : "text-amber-700 dark:text-amber-300 border-amber-400/50 bg-amber-50 dark:bg-amber-950/30"
                                      }`}
                                    >
                                      {step.automationAction === "auto_approve" ? (
                                        <>
                                          <Zap className="h-2.5 w-2.5" /> Auto Approve
                                        </>
                                      ) : step.automationAction === "auto_decline" ? (
                                        <>
                                          <XCircle className="h-2.5 w-2.5" /> Auto Decline
                                        </>
                                      ) : (
                                        <>
                                          <UserCheck className="h-2.5 w-2.5" /> Manual Approval
                                        </>
                                      )}
                                    </Badge>
                                  )}
                                </div>

                                <div className="flex items-center gap-1">
                                  {/* Reorder Arrows */}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveStep(idx, idx - 1)}
                                    className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                    title="Move Step Up"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={idx === approvers.length - 1}
                                    onClick={() => handleMoveStep(idx, idx + 1)}
                                    className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                    title="Move Step Down"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </Button>
                                  <div className="h-4 w-px bg-border mx-1" />
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleDeleteStep(idx)}
                                    className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                                    title="Delete Step"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>

                              {/* Step Card Body: Grid */}
                              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                                {/* Employee Selector (Single / Multiple / All) */}
                                <div className="md:col-span-8 space-y-1.5">
                                  <div className="space-y-2 p-3 rounded-xl bg-muted/30 border border-border">
                                    <div className="flex items-center justify-between gap-1">
                                      <Label className="text-[11px] font-semibold text-foreground">
                                        Employee Selection Target
                                      </Label>
                                      {/* Selection Mode Pills */}
                                      <div className="inline-flex rounded-lg bg-background border border-border p-0.5 text-[10px]">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleEmployeeSelectionModeChange(idx, "single")
                                          }
                                          className={`px-2.5 py-0.5 rounded-md font-medium transition-all ${
                                            step.employeeSelectionMode !== "multiple" &&
                                            step.employeeSelectionMode !== "all"
                                              ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                                              : "text-muted-foreground hover:text-foreground"
                                          }`}
                                        >
                                          Single
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleEmployeeSelectionModeChange(idx, "multiple")
                                          }
                                          className={`px-2.5 py-0.5 rounded-md font-medium transition-all ${
                                            step.employeeSelectionMode === "multiple"
                                              ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                                              : "text-muted-foreground hover:text-foreground"
                                          }`}
                                        >
                                          Multiple
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleEmployeeSelectionModeChange(idx, "all")
                                          }
                                          className={`px-2.5 py-0.5 rounded-md font-medium transition-all ${
                                            step.employeeSelectionMode === "all"
                                              ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                                              : "text-muted-foreground hover:text-foreground"
                                          }`}
                                        >
                                          All
                                        </button>
                                      </div>
                                    </div>

                                    {/* Mode 1: Single Employee Select */}
                                    {step.employeeSelectionMode !== "multiple" &&
                                      step.employeeSelectionMode !== "all" && (
                                        <div className="space-y-1">
                                          <Select
                                            value={
                                              step.approverEmployeeId ||
                                              employees[0]?.id ||
                                              ""
                                            }
                                            onValueChange={(empId) =>
                                              handleSingleEmployeeChange(idx, empId)
                                            }
                                          >
                                            <SelectTrigger className="text-xs h-9 bg-background">
                                              <SelectValue placeholder="Select specific employee..." />
                                            </SelectTrigger>
                                            <SelectContent className="text-xs max-h-60">
                                              {employees.map((e) => (
                                                <SelectItem key={e.id} value={e.id}>
                                                  <span className="font-semibold">{e.name}</span>
                                                  <span className="text-muted-foreground ml-1.5 font-mono text-[10px]">
                                                    ({e.empCode} · {e.designation})
                                                  </span>
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        </div>
                                      )}

                                    {/* Mode 2: Multi-Employee Select Checkable Box */}
                                    {step.employeeSelectionMode === "multiple" && (
                                      <div className="space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="relative flex-1">
                                            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
                                            <Input
                                              placeholder="Search employees..."
                                              value={empSearch}
                                              onChange={(e) =>
                                                setApproverEmpSearchText({
                                                  ...approverEmpSearchText,
                                                  [step.id]: e.target.value,
                                                })
                                              }
                                              className="h-7 text-[11px] pl-7 bg-background"
                                            />
                                          </div>
                                          <div className="flex items-center gap-1 shrink-0 text-[10px]">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleSelectAllMultiEmployees(idx, true)
                                              }
                                              className="text-primary hover:underline font-semibold"
                                            >
                                              Select All
                                            </button>
                                            <span className="text-muted-foreground">/</span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleSelectAllMultiEmployees(idx, false)
                                              }
                                              className="text-muted-foreground hover:underline"
                                            >
                                              Clear
                                            </button>
                                          </div>
                                        </div>

                                        <div className="max-h-32 overflow-y-auto space-y-1 p-1 rounded-lg border border-border bg-background">
                                          {filteredEmps.map((emp) => {
                                            const isChecked = (
                                              step.approverEmployeeIds || []
                                            ).includes(emp.id);
                                            return (
                                              <label
                                                key={emp.id}
                                                className={`flex items-center gap-2 p-1.5 rounded text-[11px] cursor-pointer transition-colors ${
                                                  isChecked
                                                    ? "bg-primary/10 text-primary font-medium"
                                                    : "hover:bg-muted text-foreground"
                                                }`}
                                              >
                                                <Checkbox
                                                  checked={isChecked}
                                                  onCheckedChange={() =>
                                                    handleToggleMultiEmployee(idx, emp.id)
                                                  }
                                                  className="h-3.5 w-3.5"
                                                />
                                                <div className="truncate flex-1">
                                                  <span>{emp.name}</span>
                                                  <span className="text-[10px] text-muted-foreground ml-1 font-mono">
                                                    ({emp.empCode})
                                                  </span>
                                                </div>
                                              </label>
                                            );
                                          })}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground flex items-center justify-between">
                                          <span>
                                            {(step.approverEmployeeIds || []).length} of{" "}
                                            {employees.length} employees selected
                                          </span>
                                        </div>
                                      </div>
                                    )}

                                    {/* Mode 3: All Employees */}
                                    {step.employeeSelectionMode === "all" && (
                                      <div className="p-2.5 rounded-lg bg-primary/10 border border-primary/20 text-xs text-primary flex items-center gap-2">
                                        <Users className="h-4 w-4 shrink-0" />
                                        <div>
                                          <div className="font-bold text-[11px]">
                                            All {employees.length} Organisation Employees
                                          </div>
                                          <div className="text-[10px] opacity-80">
                                            All active employees must review/sign off in parallel.
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Column C: Signature Needed Checkbox & Toggle */}
                                <div className="md:col-span-4 space-y-1.5">
                                  <Label className="text-[11px] text-muted-foreground font-semibold">
                                    Verification Requirement
                                  </Label>

                                  <div
                                    onClick={() =>
                                      handleToggleSignatureNeeded(
                                        idx,
                                        !(step.requireSignature ?? true)
                                      )
                                    }
                                    className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between gap-1.5 ${
                                      step.requireSignature
                                        ? "border-primary bg-primary/10 text-primary shadow-xs ring-1 ring-primary/40"
                                        : "border-border hover:border-border/80 bg-muted/20 text-muted-foreground"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                                        <PenTool className="h-3.5 w-3.5 text-primary" />
                                        <span>Signature Needed</span>
                                      </div>
                                      <Checkbox
                                        checked={step.requireSignature ?? true}
                                        onCheckedChange={(c) =>
                                          handleToggleSignatureNeeded(idx, !!c)
                                        }
                                        className="h-4 w-4 pointer-events-none"
                                      />
                                    </div>
                                    <p className="text-[10px] text-muted-foreground leading-tight">
                                      {step.requireSignature
                                        ? `Assigned to ${positionPlacement} signatory block per Org Hierarchy.`
                                        : "Review & acknowledgment without digital signature."}
                                    </p>
                                  </div>
                                </div>
                              </div>

                              {/* Executive Protocol Section for MD / CEO */}
                              {isExecRole && (
                                <div className="mt-3 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-r from-indigo-50/70 via-indigo-50/30 to-background dark:from-indigo-950/40 dark:via-indigo-950/20 dark:to-background space-y-2.5 animate-in fade-in-50 duration-200">
                                  <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div className="flex items-center gap-2">
                                      <Crown className="h-4 w-4 text-amber-500 fill-amber-500/20" />
                                      <span className="text-xs font-bold text-foreground">
                                        Executive Decision Protocol ({roleName || "MD / CEO"})
                                      </span>
                                      <Badge
                                        variant="outline"
                                        className="text-[10px] px-1.5 py-0 h-4 border-indigo-300 text-indigo-700 dark:text-indigo-300 bg-indigo-100/50 dark:bg-indigo-900/40"
                                      >
                                        Tier 5 Leadership
                                      </Badge>
                                    </div>
                                    <span className="text-[10px] text-muted-foreground font-medium">
                                      Choose executive workflow policy
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
                                    {/* 1. Approve Manually */}
                                    <button
                                      type="button"
                                      onClick={() => handleAutomationActionChange(idx, "manual")}
                                      className={`p-2.5 rounded-lg border text-left transition-all flex flex-col justify-between gap-1.5 ${
                                        !step.automationAction || step.automationAction === "manual"
                                          ? "border-amber-500 bg-amber-500/10 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/40 shadow-xs font-semibold"
                                          : "border-border hover:border-border/80 bg-card text-muted-foreground hover:text-foreground"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5 text-xs">
                                          <UserCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                          <span>Approve Manually</span>
                                        </div>
                                        {(!step.automationAction || step.automationAction === "manual") && (
                                          <span className="h-2 w-2 rounded-full bg-amber-500" />
                                        )}
                                      </div>
                                      <p className="text-[10px] opacity-80 leading-tight font-normal">
                                        Requires explicit manual review and physical / digital sign-off by MD/CEO.
                                      </p>
                                    </button>

                                    {/* 2. Auto Approve */}
                                    <button
                                      type="button"
                                      onClick={() => handleAutomationActionChange(idx, "auto_approve")}
                                      className={`p-2.5 rounded-lg border text-left transition-all flex flex-col justify-between gap-1.5 ${
                                        step.automationAction === "auto_approve"
                                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 ring-1 ring-emerald-500/40 shadow-xs font-semibold"
                                          : "border-border hover:border-border/80 bg-card text-muted-foreground hover:text-foreground"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5 text-xs">
                                          <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                          <span>Auto Approve</span>
                                        </div>
                                        {step.automationAction === "auto_approve" && (
                                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                        )}
                                      </div>
                                      <p className="text-[10px] opacity-80 leading-tight font-normal">
                                        Automatically signs and completes approval as soon as previous stages pass.
                                      </p>
                                    </button>

                                    {/* 3. Auto Decline */}
                                    <button
                                      type="button"
                                      onClick={() => handleAutomationActionChange(idx, "auto_decline")}
                                      className={`p-2.5 rounded-lg border text-left transition-all flex flex-col justify-between gap-1.5 ${
                                        step.automationAction === "auto_decline"
                                          ? "border-rose-500 bg-rose-500/10 text-rose-900 dark:text-rose-200 ring-1 ring-rose-500/40 shadow-xs font-semibold"
                                          : "border-border hover:border-border/80 bg-card text-muted-foreground hover:text-foreground"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5 text-xs">
                                          <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                                          <span>Auto Decline</span>
                                        </div>
                                        {step.automationAction === "auto_decline" && (
                                          <span className="h-2 w-2 rounded-full bg-rose-500" />
                                        )}
                                      </div>
                                      <p className="text-[10px] opacity-80 leading-tight font-normal">
                                        Automatically declines/blocks requests that escalate to executive level.
                                      </p>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Sequential Connector Arrow */}
                            {approvalMode === "sequential" &&
                              idx < approvers.length - 1 && (
                                <div className="flex justify-center items-center py-0.5">
                                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground bg-muted/50 px-2.5 py-0.5 rounded-full border border-border">
                                    <span>↓ Passes forward to Step {idx + 2}</span>
                                  </div>
                                </div>
                              )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Add Approver / Realtime Drop Zone Container */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      setIsBottomDropActive(true);
                    }}
                    onDragLeave={() => setIsBottomDropActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsBottomDropActive(false);
                      try {
                        const raw = e.dataTransfer.getData("application/json");
                        if (!raw) return;
                        const data = JSON.parse(raw);
                        if (data.type === "employee" && data.id) {
                          const emp = employees.find((x) => x.id === data.id);
                          if (emp) handleAddEmployeeAsStep(emp);
                        } else if (data.type === "step" && typeof data.index === "number") {
                          handleReorderSteps(data.index, approvers.length - 1);
                        }
                      } catch (err) {
                        console.error("Drop error", err);
                      }
                    }}
                    className={`w-full py-3.5 px-4 rounded-xl border-2 border-dashed transition-all flex flex-col sm:flex-row items-center justify-center gap-3 text-xs ${
                      isBottomDropActive
                        ? "border-primary bg-primary/10 text-primary scale-[1.01]"
                        : "border-border hover:border-primary/50 bg-muted/20 text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      <GripVertical className="h-4 w-4 text-primary" />
                      <span>Drag & drop employees here to append to hierarchy in real-time</span>
                    </div>
                    <span className="hidden sm:inline text-border">·</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAddApproverStep}
                      className="h-8 text-xs font-semibold text-primary border-primary/30 hover:bg-primary/10 rounded-xl gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" /> + Add Approver Step
                    </Button>
                  </div>

                  {/* Company Seal Checkbox Card at bottom of Approval Matrix */}
                  <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-gradient-to-r from-indigo-50/60 via-purple-50/30 to-background dark:from-indigo-950/20 dark:via-purple-950/10 dark:to-card space-y-2 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <label className="flex items-start gap-3 cursor-pointer select-none">
                        <Checkbox
                          checked={includeCompanySeal}
                          onCheckedChange={(checked) => setIncludeCompanySeal(!!checked)}
                          className="mt-0.5 h-4 w-4"
                        />
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                            <span>Include Official Company Seal</span>
                            <Badge className="bg-indigo-600 text-white text-[9px] px-1.5 py-0 h-4">
                              Company Seal
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            When enabled, the official company round seal from Settings will be stamped on the document canvas, signature annexure, and exported PDF.
                          </p>
                        </div>
                      </label>

                      {/* Live Seal Preview / Status */}
                      <div className="flex items-center gap-2 shrink-0 bg-background/80 p-2 rounded-lg border border-border self-start sm:self-auto">
                        {docAssets?.companySealDataUrl ? (
                          <div className="flex items-center gap-2">
                            <img
                              src={docAssets.companySealDataUrl}
                              alt="Company Seal"
                              className="h-9 w-9 rounded-full object-contain border border-border p-0.5 bg-white"
                            />
                            <div className="text-[10px]">
                              <div className="font-semibold text-emerald-600 flex items-center gap-1">
                                ✓ Seal Loaded
                              </div>
                              <div className="text-muted-foreground">from Settings</div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                            <div className="h-8 w-8 rounded-full border border-dashed border-indigo-400/50 flex items-center justify-center font-bold text-[8px] text-indigo-600">
                              SEAL
                            </div>
                            <div>
                              <div className="font-medium text-foreground">Standard Seal</div>
                              <div className="opacity-75">Upload logo/seal in Settings</div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-8 rounded-2xl bg-muted/20 border border-dashed border-border text-center space-y-2">
                  <div className="h-10 w-10 mx-auto rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div className="font-bold text-xs text-foreground">
                    Direct Dispatch Mode Enabled (No Approval Workflow)
                  </div>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    This document will bypass internal hierarchical approvals and be dispatched immediately to the recipient upon confirmation.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setApprovalRequired(true)}
                    className="text-xs text-primary border-primary/30 hover:bg-primary/10 mt-2"
                  >
                    Enable Approval Matrix
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: DOCUMENT DETAIL & E-COMMERCE STYLE TRACKING */}
      {viewMode === "detail" && activeDetailDoc && (
        <div className="space-y-6">
          {/* Detail Top Header */}
          <div className="bg-card p-5 rounded-2xl border border-border shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewMode("list")}
                className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" /> All Documents
              </Button>
              <div className="h-4 w-px bg-border hidden sm:block" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-foreground font-display">
                    {activeDetailDoc.name}
                  </h2>
                  <StatusBadgeView status={activeDetailDoc.status} />
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-muted border border-border">
                    v{activeDetailDoc.currentVersion}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Recipient: <span className="font-medium text-foreground">{activeDetailDoc.employeeName}</span> ({activeDetailDoc.employeeCode}) · {activeDetailDoc.designation} · {activeDetailDoc.department}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                onClick={() => handleOpenSendToEmployeesModal(activeDetailDoc)}
                className="text-xs gap-1.5 h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                <Send className="h-3.5 w-3.5" /> Send to Employees (Mail & App)
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={() => handleDownloadPDF(activeDetailDoc)}
                className="text-xs gap-1.5 h-9"
              >
                <FileDown className="h-3.5 w-3.5" /> Download PDF
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={() => handleEditExistingDoc(activeDetailDoc)}
                className="text-xs gap-1.5 h-9 text-amber-600 border-amber-500/30 hover:bg-amber-500/10 font-semibold"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit Document
              </Button>
            </div>
          </div>

          {/* Navigation Sub-Tabs */}
          <div className="flex items-center gap-2 border-b border-border pb-2">
            <button
              onClick={() => setDetailActiveTab("tracking")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                detailActiveTab === "tracking"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Clock className="h-4 w-4" /> Live Status Tracking
            </button>
            <button
              onClick={() => setDetailActiveTab("preview")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                detailActiveTab === "preview"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Eye className="h-4 w-4" /> Document Preview
            </button>
            <button
              onClick={() => setDetailActiveTab("versions")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                detailActiveTab === "versions"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Layers className="h-4 w-4" /> Version History ({activeDetailDoc.versions?.length || 1})
            </button>
            <button
              onClick={() => setDetailActiveTab("audit")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                detailActiveTab === "audit"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <History className="h-4 w-4" /> Audit Trail ({activeDetailDoc.auditLogs?.length || 0})
            </button>
          </div>

          {/* TAB 1: E-COMMERCE VERTICAL TRACKING TIMELINE */}
          {detailActiveTab === "tracking" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Vertical E-Commerce Timeline Column */}
              <div className="lg:col-span-2 rounded-2xl border border-border bg-card p-6 shadow-xs space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-border">
                  <div>
                    <h3 className="text-base font-bold text-foreground font-display">
                      Document Journey Timeline
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Real-time delivery, multi-tier approvals, and acknowledgement milestone tracking.
                    </p>
                  </div>
                  <Badge variant="outline" className="text-xs font-mono">
                    Ref: {activeDetailDoc.docNumber}
                  </Badge>
                </div>

                {/* E-Commerce Vertical Flow */}
                <div className="relative pl-6 space-y-8 before:absolute before:left-3 before:top-2 before:bottom-2 before:w-0.5 before:bg-border">
                  {/* Step 1: Created */}
                  <div className="relative flex items-start gap-4">
                    <div className="absolute -left-6 top-0 h-6 w-6 rounded-full bg-emerald-500 text-white flex items-center justify-center text-xs ring-4 ring-card">
                      <Check className="h-3.5 w-3.5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-foreground">Document Created</span>
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(activeDetailDoc.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Authored by HR Admin for {activeDetailDoc.employeeName} ({activeDetailDoc.employeeCode}).
                      </p>
                    </div>
                  </div>

                  {/* Step 2: Sent */}
                  <div className="relative flex items-start gap-4">
                    <div
                      className={`absolute -left-6 top-0 h-6 w-6 rounded-full flex items-center justify-center text-xs ring-4 ring-card ${
                        activeDetailDoc.sentAt
                          ? "bg-emerald-500 text-white"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {activeDetailDoc.sentAt ? <Check className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-foreground">Dispatched / Sent</span>
                        {activeDetailDoc.sentAt && (
                          <span className="text-[11px] text-muted-foreground">
                            {new Date(activeDetailDoc.sentAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Sent via {activeDetailDoc.delivery.channel.toUpperCase()} to {activeDetailDoc.employeeEmail}.
                      </p>
                    </div>
                  </div>

                  {/* Step 3: Approval Stages */}
                  {activeDetailDoc.approvalRequired && (
                    <div className="relative flex items-start gap-4">
                      <div
                        className={`absolute -left-6 top-0 h-6 w-6 rounded-full flex items-center justify-center text-xs ring-4 ring-card ${
                          activeDetailDoc.status === "APPROVED" ||
                          activeDetailDoc.status === "PENDING_EMPLOYEE_ACTION" ||
                          activeDetailDoc.status === "COMPLETED"
                            ? "bg-emerald-500 text-white"
                            : activeDetailDoc.status === "REJECTED"
                            ? "bg-red-500 text-white"
                            : "bg-amber-500 text-white animate-pulse"
                        }`}
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                      </div>
                      <div className="space-y-3 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-foreground">
                            Approval Workflow ({activeDetailDoc.approvalMode.replace(/_/g, " ")})
                          </span>
                        </div>

                        <div className="space-y-2">
                          {activeDetailDoc.approvers.map((step, idx) => {
                            const isCurrentStep =
                              (activeDetailDoc.status === "PENDING_APPROVAL" || activeDetailDoc.status === "PARTIALLY_APPROVED") &&
                              idx === activeDetailDoc.currentStepIndex &&
                              step.status === "pending";

                            return (
                              <div
                                key={step.id}
                                className={`p-3 rounded-xl border text-xs transition-all ${
                                  step.status === "approved"
                                    ? "bg-emerald-500/10 border-emerald-500/30 text-foreground"
                                    : step.status === "rejected"
                                    ? "bg-red-500/10 border-red-500/30 text-foreground"
                                    : isCurrentStep
                                    ? "bg-amber-500/10 border-amber-500/40 text-foreground ring-1 ring-amber-500/30"
                                    : "bg-muted/30 border-border text-muted-foreground"
                                }`}
                              >
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold">
                                      {idx + 1}. {step.approverRoleOrName}
                                    </span>
                                    {step.status === "approved" && (
                                      <Badge className="bg-emerald-600 text-white text-[10px] h-5">
                                        ✓ Approved
                                      </Badge>
                                    )}
                                    {step.status === "rejected" && (
                                      <Badge className="bg-red-600 text-white text-[10px] h-5">
                                        ✗ Rejected
                                      </Badge>
                                    )}
                                    {step.status === "forwarded" && (
                                      <Badge className="bg-indigo-600 text-white text-[10px] h-5">
                                        → Forwarded
                                      </Badge>
                                    )}
                                    {isCurrentStep && (
                                      <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/40 bg-amber-500/10 font-bold animate-pulse">
                                        ● In Review
                                      </Badge>
                                    )}
                                  </div>

                                  {/* Action buttons on active step */}
                                  {isCurrentStep && (
                                    <div className="flex items-center gap-1.5">
                                      <Button
                                        size="sm"
                                        onClick={() => openApprovalStepDialog(step.id, "approve")}
                                        className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-2.5"
                                      >
                                        <Check className="h-3 w-3 mr-1" /> Approve
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => openApprovalStepDialog(step.id, "forward")}
                                        className="h-7 text-xs px-2 text-primary border-primary/30 hover:bg-primary/10"
                                      >
                                        <Forward className="h-3 w-3 mr-1" /> Forward
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => openApprovalStepDialog(step.id, "reject")}
                                        className="h-7 text-xs px-2 text-red-600 border-red-300 hover:bg-red-50 dark:hover:bg-red-950/20"
                                      >
                                        <X className="h-3 w-3 mr-1" /> Reject
                                      </Button>
                                    </div>
                                  )}
                                </div>

                                {step.actedAt && (
                                  <div className="text-[11px] text-muted-foreground mt-1">
                                    By {step.actedBy} on {step.actedAt}
                                    {step.comment && <div className="italic text-foreground mt-0.5">"{step.comment}"</div>}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Step 4: Employee Acknowledgement */}
                  <div className="relative flex items-start gap-4">
                    <div
                      className={`absolute -left-6 top-0 h-6 w-6 rounded-full flex items-center justify-center text-xs ring-4 ring-card ${
                        activeDetailDoc.employeeAcknowledgedAt
                          ? "bg-emerald-500 text-white"
                          : activeDetailDoc.status === "PENDING_EMPLOYEE_ACTION"
                          ? "bg-blue-500 text-white animate-pulse"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <User className="h-3.5 w-3.5" />
                    </div>
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-foreground">
                          Employee Digital Acknowledgement
                        </span>
                        {activeDetailDoc.status === "PENDING_EMPLOYEE_ACTION" && (
                          <Button
                            size="sm"
                            onClick={() => acknowledgeDocument(activeDetailDoc.id)}
                            className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Simulate Sign & Accept
                          </Button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {activeDetailDoc.employeeAcknowledgedAt
                          ? `Digitally acknowledged & accepted by ${activeDetailDoc.employeeName} on ${new Date(activeDetailDoc.employeeAcknowledgedAt).toLocaleString()}`
                          : "Awaiting digital acknowledgement from employee via CreatonsHR portal."}
                      </p>
                    </div>
                  </div>

                  {/* Step 5: Completed */}
                  <div className="relative flex items-start gap-4">
                    <div
                      className={`absolute -left-6 top-0 h-6 w-6 rounded-full flex items-center justify-center text-xs ring-4 ring-card ${
                        activeDetailDoc.status === "COMPLETED"
                          ? "bg-emerald-600 text-white shadow-md"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div className="space-y-1">
                      <span className="font-bold text-sm text-foreground">Completed & Archived</span>
                      <p className="text-xs text-muted-foreground">
                        {activeDetailDoc.completedAt
                          ? `Official document generated and permanently vaulted on ${new Date(activeDetailDoc.completedAt).toLocaleString()}`
                          : "Document will be marked completed once all required steps are satisfied."}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Summary & Configuration Panel */}
              <div className="space-y-4">
                {/* Configuration Summary Card */}
                <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
                  <h3 className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                    Document Configuration
                  </h3>

                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="text-muted-foreground text-[11px]">Delivery Channel</div>
                      <div className="font-semibold text-foreground capitalize mt-0.5">
                        {activeDetailDoc.delivery.channel} ({activeDetailDoc.delivery.recipientEmail})
                      </div>
                    </div>

                    <div>
                      <div className="text-muted-foreground text-[11px]">Approval Policy</div>
                      <div className="font-semibold text-foreground capitalize mt-0.5">
                        {activeDetailDoc.approvalRequired
                          ? `${activeDetailDoc.approvalMode.replace(/_/g, " ")} (${activeDetailDoc.approvers.length} Approvers)`
                          : "Direct Dispatch (No Approval)"}
                      </div>
                    </div>

                    <div>
                      <div className="text-muted-foreground text-[11px]">Download Permission</div>
                      <div className="font-semibold text-foreground capitalize mt-0.5">
                        {activeDetailDoc.canBeDownloaded !== false
                          ? "Allowed (Can be Downloaded)"
                          : "Restricted (No Download)"}
                      </div>
                    </div>

                    {activeDetailDoc.escalation.enabled && (
                      <div>
                        <div className="text-muted-foreground text-[11px]">Auto-Escalation</div>
                        <div className="font-semibold text-foreground mt-0.5">
                          After {activeDetailDoc.escalation.delayDays} days → {activeDetailDoc.escalation.escalateTo}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Recipient Quick Card */}
                <div className="rounded-2xl border border-border bg-card p-5 space-y-3 shadow-xs">
                  <h3 className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                    Recipient Profile
                  </h3>
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-primary/15 text-primary font-bold text-sm flex items-center justify-center">
                      {activeDetailDoc.employeeName[0]}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm text-foreground truncate">
                        {activeDetailDoc.employeeName}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {activeDetailDoc.employeeCode} · {activeDetailDoc.designation}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: REALISTIC DOCUMENT PREVIEW */}
          {detailActiveTab === "preview" && (
            <div className="bg-muted/40 p-6 rounded-2xl border border-border flex justify-center">
              <RealisticDocumentPaper doc={activeDetailDoc} company={company} employees={employees} docAssets={docAssets} />
            </div>
          )}

          {/* TAB 3: VERSION HISTORY */}
          {detailActiveTab === "versions" && (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <h3 className="font-bold text-sm text-foreground font-display">
                  Document Version History
                </h3>
                <span className="text-xs text-muted-foreground">
                  Current Active: <b>v{activeDetailDoc.currentVersion}</b>
                </span>
              </div>

              <div className="space-y-3">
                {activeDetailDoc.versions?.map((ver) => (
                  <div
                    key={ver.version}
                    className={`p-4 rounded-xl border text-xs space-y-2 ${
                      ver.version === activeDetailDoc.currentVersion
                        ? "bg-primary/5 border-primary/30"
                        : "bg-muted/30 border-border"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-foreground">
                          v{ver.version}
                        </span>
                        {ver.version === activeDetailDoc.currentVersion && (
                          <Badge variant="default" className="text-[10px]">
                            Current Version
                          </Badge>
                        )}
                        <span className="text-muted-foreground">· Created {ver.createdAt}</span>
                      </div>
                      <span className="text-muted-foreground font-medium">By {ver.createdBy}</span>
                    </div>

                    <p className="text-muted-foreground">{ver.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: AUDIT LOG */}
          {detailActiveTab === "audit" && (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <h3 className="font-bold text-sm text-foreground font-display">
                  Immutable Audit Trail
                </h3>
                <span className="text-xs text-muted-foreground">
                  Compliance and tamper-proof event records
                </span>
              </div>

              <div className="space-y-2 font-mono text-xs">
                {activeDetailDoc.auditLogs?.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-lg bg-muted/30 border border-border flex items-start justify-between gap-4"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground font-sans">{log.action}</span>
                        <span className="text-[11px] text-muted-foreground">by {log.actor} ({log.actorRole})</span>
                      </div>
                      <p className="text-muted-foreground text-[11px] font-sans">{log.details}</p>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0">{log.timestamp}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* REALISTIC DOCUMENT PREVIEW MODAL */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-4 sm:p-8 rounded-3xl border border-border shadow-2xl">
          <DialogHeader className="pb-3 border-b border-border">
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="text-lg font-bold font-display">
                  Document Preview (Print / PDF View)
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Review resolved dynamic fields and formatting before dispatching.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="py-4 flex flex-col items-center bg-muted/40 rounded-2xl gap-3">
            <div className="w-full max-w-[650px] p-2.5 rounded-lg bg-primary/10 border border-primary/20 text-primary text-xs flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium">
                <Sparkles className="h-3.5 w-3.5" />
                Live Template Preview with sample employee data ({selectedEmployee?.name || "Employee"}).
              </span>
              <Badge variant="secondary" className="text-[10px]">
                Template Mode
              </Badge>
            </div>
            <div className="w-full max-w-[650px] bg-white text-slate-900 shadow-xl border border-slate-200 p-8 sm:p-12 rounded-lg text-xs leading-relaxed space-y-5">
              {/* Header */}
              {docLetterhead.enabled && (
                <div className="border-b pb-4 border-slate-200">
                  {docLetterhead.style === "uploaded" && (docAssets?.letterheadDataUrl || docLetterhead.customBannerUrl) ? (
                    <img
                      src={docAssets?.letterheadDataUrl || docLetterhead.customBannerUrl}
                      alt="Official Letterhead"
                      className="w-full max-h-28 object-contain"
                    />
                  ) : docLetterhead.style === "classic" ? (
                    <div className="text-center space-y-1">
                      {docAssets?.logoDataUrl || company?.logoDataUrl ? (
                        <img
                          src={docAssets?.logoDataUrl || company?.logoDataUrl}
                          alt="Logo"
                          className="h-10 w-10 mx-auto rounded-lg object-contain bg-white p-0.5"
                        />
                      ) : (
                        <div className="h-8 w-8 mx-auto rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-xs">
                          {docLetterhead.companyName ? docLetterhead.companyName.charAt(0) : "S"}
                        </div>
                      )}
                      <h2 className="text-base font-bold uppercase tracking-wider text-slate-900">
                        {docLetterhead.companyName || company?.name || "CREATONSHR TECHNOLOGIES PVT. LTD."}
                      </h2>
                      <p className="text-[10px] text-slate-500">{docLetterhead.address || company?.address || "OMR, Chennai"}</p>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between">
                      <div>
                        <h2 className="text-base font-bold text-slate-900 tracking-tight">
                          {docLetterhead.companyName || company?.name || "CreatonsHR Technologies Pvt. Ltd."}
                        </h2>
                        <p className="text-[11px] text-slate-500">{docLetterhead.address || company?.address || "Tower B, Silicon Heights, OMR, Chennai"}</p>
                        <p className="text-[11px] text-slate-500">Email: {docLetterhead.email || company?.email || "hr@creatonshr.com"} | Web: {docLetterhead.website || "www.creatonshr.com"}</p>
                      </div>
                      {docAssets?.logoDataUrl || company?.logoDataUrl ? (
                        <img
                          src={docAssets?.logoDataUrl || company?.logoDataUrl}
                          alt="Logo"
                          className="h-10 w-10 rounded-lg object-contain bg-white p-0.5 border border-slate-200"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-sm">
                          {docLetterhead.companyName ? docLetterhead.companyName.charAt(0) : "S"}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Title */}
              <div className="text-center py-2">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                  {isCustomDocName
                    ? customDocName || "Custom HR Document"
                    : PRESET_DOCUMENTS.find((p) => p.id === docTypePresetId)?.name || "HR Digital Document"}
                </h3>
              </div>

              {/* Resolved Content */}
              <div
                className="space-y-3 text-slate-700 font-sans"
                dangerouslySetInnerHTML={{
                  __html: resolveDocumentTags(docContentHtml, selectedEmployee, company, undefined, docAssets),
                }}
              />

              {/* Table Annexure if table configured */}
              {customTable && (
                <div className="pt-2">
                  <p className="font-bold text-slate-800 mb-1">{customTable.caption || "Annexure"}</p>
                  <table className="w-full border-collapse border border-slate-300 text-[11px]">
                    <thead>
                      <tr className="bg-slate-100">
                        {customTable.headers.map((h, i) => (
                          <th key={i} className="border border-slate-300 p-2 font-bold text-left">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {customTable.rows.map((r, ri) => (
                        <tr key={ri} className={ri % 2 === 1 ? "bg-slate-50" : ""}>
                          {r.map((c, ci) => (
                            <td key={ci} className="border border-slate-300 p-2">
                              {c}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Dynamic Signatures: Distributed Left to Right by Organizational Priority */}
              {(previewSignatories.length > 0 || includeCompanySeal) && (
                <div className="pt-8 border-t border-slate-200">
                  <div className="flex flex-wrap items-end justify-between gap-6 text-[11px]">
                    {previewSignatories.length === 2 && includeCompanySeal ? (
                      <>
                        {/* Left: 1st Priority (e.g. Employee Acceptance) */}
                        <div className="flex flex-col text-left items-start min-w-[140px] flex-1">
                          <p className="font-bold text-slate-800">{previewSignatories[0].label}</p>
                          <div className="h-10 flex items-center">
                            {previewSignatories[0].dataUrl ? (
                              <img
                                src={previewSignatories[0].dataUrl}
                                alt={previewSignatories[0].roleTitle}
                                className="max-h-9 object-contain"
                              />
                            ) : previewSignatories[0].isEmployee ? (
                              <span className="text-[10px] text-slate-400 italic">Recipient Sign-off</span>
                            ) : (
                              <div className="h-8 border-b border-dashed border-slate-300 w-28" />
                            )}
                          </div>
                          <p className="text-slate-700 font-semibold">{previewSignatories[0].signerName}</p>
                          <p className="text-[10px] text-slate-500">{previewSignatories[0].roleTitle}</p>
                        </div>

                        {/* Center: Official Company Seal */}
                        <div className="flex flex-col items-center px-4 shrink-0">
                          {docAssets?.companySealDataUrl ? (
                            <img
                              src={docAssets.companySealDataUrl}
                              alt="Company Seal"
                              className="h-14 w-14 object-contain filter contrast-125 opacity-90"
                            />
                          ) : (
                            <div className="h-14 w-14 rounded-full border-2 border-dashed border-indigo-400/60 bg-indigo-50/50 flex flex-col items-center justify-center text-center p-1">
                              <span className="text-[8px] font-bold text-indigo-700 tracking-tighter uppercase leading-tight">
                                {company?.name || "CreatonsHR"}
                              </span>
                              <span className="text-[6px] text-indigo-500 font-mono">SEAL</span>
                            </div>
                          )}
                          <span className="text-[8px] text-slate-400 font-mono mt-0.5">Official Seal</span>
                        </div>

                        {/* Right: 2nd Priority (e.g. HR / CEO / Authorized Signatory) */}
                        <div className="flex flex-col text-right items-end min-w-[140px] flex-1">
                          <p className="font-bold text-slate-800">{previewSignatories[1].label}</p>
                          <div className="h-10 flex items-center justify-end">
                            {previewSignatories[1].dataUrl ? (
                              <img
                                src={previewSignatories[1].dataUrl}
                                alt={previewSignatories[1].roleTitle}
                                className="max-h-9 object-contain"
                              />
                            ) : (
                              <div className="h-8 border-b border-dashed border-slate-300 w-28" />
                            )}
                          </div>
                          <p className="text-slate-700 font-semibold">{previewSignatories[1].signerName}</p>
                          <p className="text-[10px] text-slate-500">{previewSignatories[1].roleTitle}</p>
                        </div>
                      </>
                    ) : (
                      <>
                        {previewSignatories.map((sig, sIdx) => {
                          const isFirst = sIdx === 0;
                          const isLast = sIdx === previewSignatories.length - 1;
                          const alignClass =
                            previewSignatories.length === 1
                              ? "text-left items-start"
                              : isFirst
                              ? "text-left items-start"
                              : isLast
                              ? "text-right items-end"
                              : "text-center items-center";

                          return (
                            <div
                              key={sig.key}
                              className={`flex flex-col ${alignClass} min-w-[130px] flex-1`}
                            >
                              <p className="font-bold text-slate-800">{sig.label}</p>
                              <div className="h-10 flex items-center justify-center">
                                {sig.dataUrl ? (
                                  <img
                                    src={sig.dataUrl}
                                    alt={sig.roleTitle}
                                    className="max-h-9 object-contain"
                                  />
                                ) : sig.isEmployee ? (
                                  <span className="text-[10px] text-slate-400 italic">
                                    Recipient Sign-off
                                  </span>
                                ) : (
                                  <div className="h-8 border-b border-dashed border-slate-300 w-24" />
                                )}
                              </div>
                              <p className="text-slate-700 font-semibold">{sig.signerName}</p>
                              <p className="text-[10px] text-slate-500">{sig.roleTitle}</p>
                            </div>
                          );
                        })}

                        {includeCompanySeal && previewSignatories.length !== 2 && (
                          <div className="flex flex-col items-center px-2 shrink-0">
                            {docAssets?.companySealDataUrl ? (
                              <img
                                src={docAssets.companySealDataUrl}
                                alt="Company Seal"
                                className="h-14 w-14 object-contain filter contrast-125 opacity-90"
                              />
                            ) : (
                              <div className="h-14 w-14 rounded-full border-2 border-dashed border-indigo-400/60 bg-indigo-50/50 flex flex-col items-center justify-center text-center p-1">
                                <span className="text-[8px] font-bold text-indigo-700 tracking-tighter uppercase leading-tight">
                                  {company?.name || "CreatonsHR"}
                                </span>
                                <span className="text-[6px] text-indigo-500 font-mono">SEAL</span>
                              </div>
                            )}
                            <span className="text-[8px] text-slate-400 font-mono mt-0.5">Official Seal</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Footer */}
              {docFooter.enabled && (
                <div className="pt-4 mt-auto border-t border-slate-100 text-[10px] text-slate-400">
                  {docFooter.style === "uploaded" && (docAssets?.footerDataUrl || docFooter.customBannerUrl) ? (
                    <img
                      src={docAssets?.footerDataUrl || docFooter.customBannerUrl}
                      alt="Official Footer"
                      className="w-full max-h-16 object-contain"
                    />
                  ) : (
                    <div className="flex items-center justify-between">
                      <span>{docFooter.confidentialText || "STRICTLY CONFIDENTIAL • FOR RECIPIENT USE ONLY"}</span>
                      {docFooter.showPageNumbers !== false && <span className="font-mono">Page 1 of 1</span>}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="flex-wrap gap-2 pt-2 border-t border-border">
            <Button variant="outline" size="sm" onClick={() => setPreviewOpen(false)}>
              Close Preview
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPreviewOpen(false);
                handleSaveDraft("DRAFT");
              }}
              className="bg-muted hover:bg-muted/80 text-foreground font-medium"
            >
              <Save className="h-3.5 w-3.5 mr-1" /> Save as Draft
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setPreviewOpen(false);
                handleIssueAndDispatch();
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
            >
              <Save className="h-3.5 w-3.5 mr-1" /> Save Document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* TABLE INSERTION CONFIGURATION MODAL */}
      <Dialog open={tableModalOpen} onOpenChange={setTableModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold font-display flex items-center gap-2">
              <TableIcon className="h-4 w-4 text-primary" /> Insert Custom Table
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure initial dimensions for your in-document table.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Rows</Label>
              <Input
                type="number"
                min={1}
                max={15}
                value={newTableRows}
                onChange={(e) => setNewTableRows(Number(e.target.value))}
                className="text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Columns</Label>
              <Input
                type="number"
                min={1}
                max={6}
                value={newTableCols}
                onChange={(e) => setNewTableCols(Number(e.target.value))}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setTableModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleInsertTable} className="bg-primary text-primary-foreground">
              Insert Table
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SIGNATURE CONFIGURATION & SIGNATORY CHOOSER MODAL */}
      <Dialog open={signatureModalOpen} onOpenChange={setSignatureModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold font-display flex items-center gap-2">
              <PenTool className="h-4 w-4 text-emerald-600" /> Configure & Insert Signature Block
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select signatories, roles, layout, and e-verification marks for this document.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* 1. Layout Mode Selection */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">1. Signatory Layout</Label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => setSigLayout("both")}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    sigLayout === "both"
                      ? "border-primary bg-primary/10 text-primary font-semibold ring-1 ring-primary"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="font-semibold text-xs text-foreground">🏢 + 👤 Dual Party</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Company + Employee</div>
                </button>

                <button
                  type="button"
                  onClick={() => setSigLayout("company_only")}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    sigLayout === "company_only"
                      ? "border-primary bg-primary/10 text-primary font-semibold ring-1 ring-primary"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="font-semibold text-xs text-foreground">🏢 Company Only</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Official Signatory</div>
                </button>

                <button
                  type="button"
                  onClick={() => setSigLayout("employee_only")}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    sigLayout === "employee_only"
                      ? "border-primary bg-primary/10 text-primary font-semibold ring-1 ring-primary"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="font-semibold text-xs text-foreground">👤 Recipient Only</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Employee Accept</div>
                </button>

                <button
                  type="button"
                  onClick={() => setSigLayout("three_parties")}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    sigLayout === "three_parties"
                      ? "border-primary bg-primary/10 text-primary font-semibold ring-1 ring-primary"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="font-semibold text-xs text-foreground">🏢+👥+👤 Tri-Party</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">+ Manager / Witness</div>
                </button>
              </div>
            </div>

            {/* 2. Signatory Configuration Fields */}
            <div className="p-3.5 rounded-xl bg-muted/40 border border-border space-y-3.5">
              <div className="text-xs font-semibold text-foreground flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-primary" />
                  <span>2. Select Signature & Designation</span>
                </div>
                {/* 2 Options: Preloaded Signature vs Custom Signature */}
                {sigLayout !== "employee_only" && (
                  <div className="inline-flex rounded-lg bg-background/80 border border-border p-0.5 text-xs shadow-xs self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setSigSourceType("preloaded");
                        const item = PRELOADED_SIGNATURES.find((s) => s.key === selectedPreloadedKey);
                        if (item) setSigCompanySignerRole(item.roleName);
                      }}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
                        sigSourceType === "preloaded"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Preloaded Signature
                    </button>
                    <button
                      type="button"
                      onClick={() => setSigSourceType("custom")}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
                        sigSourceType === "custom"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Custom Signature
                    </button>
                  </div>
                )}
              </div>

              {/* Option A: PRELOADED SIGNATURE (Uploaded in Settings) */}
              {sigLayout !== "employee_only" && sigSourceType === "preloaded" && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Choose from company signatures uploaded in <b>Settings</b>:</span>
                    <a
                      href="/admin/settings"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline font-semibold flex items-center gap-1 text-[11px]"
                    >
                      Settings → Doc Assets ↗
                    </a>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {PRELOADED_SIGNATURES.map((sig) => {
                      const isSelected = selectedPreloadedKey === sig.key;
                      const hasImg = Boolean(sig.dataUrl);

                      return (
                        <div
                          key={sig.key}
                          onClick={() => {
                            setSelectedPreloadedKey(sig.key);
                            setSigCompanySignerRole(sig.roleName);
                          }}
                          className={`p-2.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between gap-2 text-left relative ${
                            isSelected
                              ? "border-primary bg-primary/10 shadow-sm ring-1.5 ring-primary"
                              : "border-border hover:border-primary/50 bg-card hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <div>
                              <div className="font-semibold text-xs text-foreground flex items-center gap-1">
                                {sig.label}
                              </div>
                              <div className="text-[10px] text-muted-foreground line-clamp-1">{sig.description}</div>
                            </div>
                            {isSelected ? (
                              <Badge className="bg-primary text-primary-foreground text-[9px] px-1.5 py-0 h-4 shrink-0">
                                Selected
                              </Badge>
                            ) : hasImg ? (
                              <Badge variant="outline" className="text-emerald-600 border-emerald-500/30 bg-emerald-500/10 text-[9px] px-1.5 py-0 h-4 shrink-0">
                                Uploaded
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-amber-600 border-amber-500/30 bg-amber-500/10 text-[9px] px-1.5 py-0 h-4 shrink-0">
                                No Image
                              </Badge>
                            )}
                          </div>

                          {/* Signature preview container */}
                          <div className="h-14 w-full rounded-lg bg-white dark:bg-slate-900 border border-dashed border-border flex items-center justify-center p-1.5 overflow-hidden">
                            {hasImg ? (
                              <img
                                src={sig.dataUrl}
                                alt={sig.label}
                                className="max-h-full max-w-full object-contain filter contrast-125 dark:brightness-110"
                              />
                            ) : (
                              <div className="text-center text-[10px] text-muted-foreground flex flex-col items-center">
                                <span>✍️ No upload</span>
                                <span className="text-[9px] opacity-75">Upload in Settings</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-1">
                    <Label className="text-[10px] text-muted-foreground">Header Label</Label>
                    <Input
                      value={sigCompanyOrgLabel}
                      onChange={(e) => setSigCompanyOrgLabel(e.target.value)}
                      placeholder="For {{company_name}}"
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
              )}

              {/* Option B: CUSTOM SIGNATURE */}
              {sigLayout !== "employee_only" && sigSourceType === "custom" && (
                <div className="space-y-2 pt-1">
                  <Label className="text-[11px] text-muted-foreground font-semibold">Select or Type Designation / Role</Label>
                  <Select value={sigCompanySignerRole} onValueChange={setSigCompanySignerRole}>
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="text-xs max-h-60">
                      <SelectItem value="Authorized Signatory">Authorized Signatory</SelectItem>
                      <SelectItem value="Director / Board Signatory">Director / Board Signatory</SelectItem>
                      <SelectItem value="HR Head (Priya Kumar)">HR Head (Priya Kumar)</SelectItem>
                      <SelectItem value="HR Manager">HR Manager</SelectItem>
                      <SelectItem value="CEO / Super Admin">CEO / Super Admin</SelectItem>
                      <SelectItem value="Chief Financial Officer (CFO)">Chief Financial Officer (CFO)</SelectItem>
                      <SelectItem value="Talent Acquisition Lead">Talent Acquisition Lead</SelectItem>
                      <SelectItem value="Reporting Manager">Reporting Manager</SelectItem>
                      {roles?.map((r) => (
                        <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>
                      ))}
                      <DropdownMenuSeparator />
                      <SelectItem value="custom" className="text-primary font-semibold">✨ Custom Signatory...</SelectItem>
                    </SelectContent>
                  </Select>

                  {sigCompanySignerRole === "custom" && (
                    <Input
                      placeholder="Enter custom title / signatory designation..."
                      value={sigCompanySignerCustom}
                      onChange={(e) => setSigCompanySignerCustom(e.target.value)}
                      className="h-8 text-xs bg-background mt-1"
                    />
                  )}

                  <div className="pt-1">
                    <Label className="text-[10px] text-muted-foreground">Header Label</Label>
                    <Input
                      value={sigCompanyOrgLabel}
                      onChange={(e) => setSigCompanyOrgLabel(e.target.value)}
                      placeholder="For {{company_name}}"
                      className="h-7 text-xs bg-background"
                    />
                  </div>
                </div>
              )}

              {/* Middle Signer & Recipient Party Choice */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/50">
                {/* Middle Signer (for Tri-Party) */}
                {sigLayout === "three_parties" && (
                  <div className="space-y-2">
                    <Label className="text-[11px] text-muted-foreground font-semibold">Second / Middle Signatory</Label>
                    <Select value={sigMiddleSignerRole} onValueChange={setSigMiddleSignerRole}>
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="text-xs">
                        <SelectItem value="Reporting Manager">Reporting Manager ({"{{manager_name}}"}</SelectItem>
                        <SelectItem value="Department Head">Department Head ({"{{department}}"} Head)</SelectItem>
                        <SelectItem value="Official Witness 1">Official Witness 1</SelectItem>
                        <SelectItem value="Official Witness 2">Official Witness 2</SelectItem>
                        <SelectItem value="Legal Counsel / Notary">Legal Counsel / Notary</SelectItem>
                        <SelectItem value="Project Lead">Project Lead</SelectItem>
                        <DropdownMenuSeparator />
                        <SelectItem value="custom" className="text-primary font-semibold">✨ Custom Signatory...</SelectItem>
                      </SelectContent>
                    </Select>

                    {sigMiddleSignerRole === "custom" && (
                      <Input
                        placeholder="Enter custom title / name..."
                        value={sigMiddleSignerCustom}
                        onChange={(e) => setSigMiddleSignerCustom(e.target.value)}
                        className="h-8 text-xs bg-background mt-1"
                      />
                    )}
                  </div>
                )}

                {/* Recipient Party Choice (if both, employee_only, or three_parties) */}
                {sigLayout !== "company_only" && (
                  <div className="space-y-2">
                    <Label className="text-[11px] text-muted-foreground font-semibold">Recipient Signatory Title</Label>
                    <Select value={sigRecipientLabel} onValueChange={setSigRecipientLabel}>
                      <SelectTrigger className="h-8 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="text-xs">
                        <SelectItem value="Employee Acceptance">Employee Acceptance</SelectItem>
                        <SelectItem value="Candidate Acceptance">Candidate Acceptance</SelectItem>
                        <SelectItem value="Contractor / Consultant Acknowledgment">Contractor / Consultant Acknowledgment</SelectItem>
                        <SelectItem value="Intern Acceptance">Intern Acceptance</SelectItem>
                        <SelectItem value="Parent / Guardian Signature">Parent / Guardian Signature</SelectItem>
                        <SelectItem value="Acknowledged & Confirmed By">Acknowledged & Confirmed By</SelectItem>
                      </SelectContent>
                    </Select>

                    <div className="pt-1">
                      <Label className="text-[10px] text-muted-foreground">Signer Name / Placeholder</Label>
                      <Input
                        value={sigRecipientName}
                        onChange={(e) => setSigRecipientName(e.target.value)}
                        placeholder="{{employee_name}}"
                        className="h-7 text-xs bg-background font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Additional Elements & Stamps */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-foreground">3. Additional Signature Elements</Label>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-muted-foreground hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={sigIncludeDate}
                    onChange={(e) => setSigIncludeDate(e.target.checked)}
                    className="rounded text-primary"
                  />
                  <span>Date & Place Line</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-muted-foreground hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={sigIncludeDigitalStamp}
                    onChange={(e) => setSigIncludeDigitalStamp(e.target.checked)}
                    className="rounded text-primary"
                  />
                  <span>Digital e-Sign Stamp (CreatonsHR Verified)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-muted-foreground hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={sigIncludeCompanySeal}
                    onChange={(e) => setSigIncludeCompanySeal(e.target.checked)}
                    className="rounded text-primary"
                  />
                  <span>Company Seal</span>
                </label>
              </div>
            </div>

            {/* 4. Live Visual Preview */}
            <div className="space-y-1.5 pt-2 border-t border-border">
              <Label className="text-[11px] text-muted-foreground uppercase font-bold tracking-wider">
                Live Signature Preview
              </Label>
              <div className="p-5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 shadow-sm text-xs">
                <div
                  dangerouslySetInnerHTML={{
                    __html: (() => {
                      const selectedSigObj = PRELOADED_SIGNATURES.find((s) => s.key === selectedPreloadedKey);
                      const activeSigImgUrl = sigSourceType === "preloaded" ? selectedSigObj?.dataUrl : undefined;

                      const firstRole = sigSourceType === "preloaded"
                        ? (selectedSigObj?.roleName || sigCompanySignerRole)
                        : sigCompanySignerRole === "custom"
                        ? (sigCompanySignerCustom || "Authorized Official")
                        : sigCompanySignerRole;

                      const middleRole = sigMiddleSignerRole === "custom" ? (sigMiddleSignerCustom || "Witness / Counterpart") : sigMiddleSignerRole;
                      const dateLine = sigIncludeDate ? '<p style="color: #64748b; font-size: 10px; margin-top: 4px;">Date: ____________ &nbsp;&nbsp; Place: ____________</p>' : '';
                      const digitalStamp = sigIncludeDigitalStamp ? '<div style="margin-top: 6px; display: inline-block; padding: 3px 6px; border: 1px dashed #6366f1; background: #eef2ff; color: #4338ca; border-radius: 4px; font-size: 9px; font-family: monospace;">✓ Digitally Signed via CreatonsHR</div>' : '';

                      const previewSigImg = activeSigImgUrl
                        ? `<div style="margin-bottom: 4px;"><img src="${activeSigImgUrl}" alt="${firstRole}" style="max-height: 40px; max-width: 140px; object-fit: contain; display: block;" /></div>`
                        : '';

                      const sealBox = (sigIncludeCompanySeal && docAssets?.companySealDataUrl)
                        ? `<div style="margin-top: 4px;"><img src="${docAssets.companySealDataUrl}" alt="Company Seal" style="max-height: 36px; max-width: 36px; object-fit: contain; display: block;" /></div>`
                        : sigIncludeCompanySeal
                        ? '<div style="margin-top: 4px; width: 60px; height: 26px; border: 1px dotted #cbd5e1; display: inline-flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 8px;">[ Seal ]</div>'
                        : '';

                      if (sigLayout === "both") {
                        return `<div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 20px;">
                          <div>
                            <p style="font-weight: bold; margin-bottom: 12px;">${sigCompanyOrgLabel.replace("{{company_name}}", company?.name || "CreatonsHR Technologies")}</p>
                            ${previewSigImg}
                            <div style="border-top: 1px solid #94a3b8; width: 140px; margin-bottom: 3px;"></div>
                            <p style="font-weight: 600; margin: 0; font-size: 11px;">${firstRole}</p>
                            <p style="color: #64748b; font-size: 10px; margin: 0;">${company?.name || "CreatonsHR Technologies"}</p>
                            ${sealBox}
                            ${digitalStamp}
                            ${dateLine}
                          </div>
                          <div style="text-align: right;">
                            <p style="font-weight: bold; margin-bottom: 20px;">${sigRecipientLabel}</p>
                            <div style="border-top: 1px solid #94a3b8; width: 140px; margin-left: auto; margin-bottom: 3px;"></div>
                            <p style="font-weight: 600; margin: 0; font-size: 11px;">${sigRecipientName.replace("{{employee_name}}", selectedEmployee?.name || "Employee Name")}</p>
                            <p style="color: #64748b; font-size: 10px; margin: 0;">Signature & Date</p>
                            ${dateLine}
                          </div>
                        </div>`;
                      } else if (sigLayout === "company_only") {
                        return `<div>
                          <p style="font-weight: bold; margin-bottom: 12px;">${sigCompanyOrgLabel.replace("{{company_name}}", company?.name || "CreatonsHR Technologies")}</p>
                          ${previewSigImg}
                          <div style="border-top: 1px solid #94a3b8; width: 150px; margin-bottom: 3px;"></div>
                          <p style="font-weight: 600; margin: 0; font-size: 11px;">${firstRole}</p>
                          <p style="color: #64748b; font-size: 10px; margin: 0;">${company?.name || "CreatonsHR Technologies"}</p>
                          ${sealBox}
                          ${digitalStamp}
                          ${dateLine}
                        </div>`;
                      } else if (sigLayout === "employee_only") {
                        return `<div style="text-align: right;">
                          <p style="font-weight: bold; margin-bottom: 20px;">${sigRecipientLabel}</p>
                          <div style="border-top: 1px solid #94a3b8; width: 150px; margin-left: auto; margin-bottom: 3px;"></div>
                          <p style="font-weight: 600; margin: 0; font-size: 11px;">${sigRecipientName.replace("{{employee_name}}", selectedEmployee?.name || "Employee Name")}</p>
                          <p style="color: #64748b; font-size: 10px; margin: 0;">Recipient Signature</p>
                          ${dateLine}
                        </div>`;
                      } else {
                        return `<div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px;">
                          <div>
                            <p style="font-weight: bold; margin-bottom: 12px;">${sigCompanyOrgLabel.replace("{{company_name}}", company?.name || "CreatonsHR Technologies")}</p>
                            ${previewSigImg}
                            <div style="border-top: 1px solid #94a3b8; width: 110px; margin-bottom: 3px;"></div>
                            <p style="font-weight: 600; margin: 0; font-size: 11px;">${firstRole}</p>
                            ${sealBox}
                            ${dateLine}
                          </div>
                          <div>
                            <p style="font-weight: bold; margin-bottom: 20px;">Department / Witness</p>
                            <div style="border-top: 1px solid #94a3b8; width: 110px; margin-bottom: 3px;"></div>
                            <p style="font-weight: 600; margin: 0; font-size: 11px;">${middleRole}</p>
                            ${dateLine}
                          </div>
                          <div style="text-align: right;">
                            <p style="font-weight: bold; margin-bottom: 20px;">${sigRecipientLabel}</p>
                            <div style="border-top: 1px solid #94a3b8; width: 110px; margin-left: auto; margin-bottom: 3px;"></div>
                            <p style="font-weight: 600; margin: 0; font-size: 11px;">${sigRecipientName.replace("{{employee_name}}", selectedEmployee?.name || "Employee Name")}</p>
                            ${dateLine}
                          </div>
                        </div>`;
                      }
                    })(),
                  }}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setSignatureModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleInsertSignatureBlock} className="bg-primary text-primary-foreground font-semibold">
              <PenTool className="h-3.5 w-3.5 mr-1" /> Insert Signature Block
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AUTO HIERARCHY SELECTION & TREE FLOW MODAL */}
      <Dialog open={autoHierarchyModalOpen} onOpenChange={setAutoHierarchyModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-6 rounded-3xl border border-border shadow-2xl">
          <DialogHeader className="pb-3 border-b border-border">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-2xl bg-primary/10 text-primary">
                <Network className="h-6 w-6" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold font-display">
                  Auto Hierarchy from Organization Tree
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Select the employee for this document to dynamically calculate their upward reporting chain.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-3 text-xs">
            {/* 1. Target Employee Selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">
                Select Target Employee (Originating Member)
              </Label>
              <Select
                value={hierarchyTargetEmployee?.id || ""}
                onValueChange={(val) => setSelectedHierarchyTargetEmpId(val)}
              >
                <SelectTrigger className="h-10 text-xs bg-background">
                  <SelectValue placeholder="Choose employee..." />
                </SelectTrigger>
                <SelectContent className="max-h-64 text-xs">
                  {employees.map((e) => {
                    const mgr = employees.find((m) => m.id === e.managerId);
                    return (
                      <SelectItem key={e.id} value={e.id}>
                        <div className="flex items-center gap-2 py-0.5">
                          <span className="font-semibold text-foreground">{e.name}</span>
                          <span className="text-[11px] text-muted-foreground font-mono">({e.empCode})</span>
                          <span className="text-[11px] text-muted-foreground">· {e.designation}</span>
                          {mgr ? (
                            <span className="text-[10px] text-primary/80 font-medium">↳ reports to {mgr.name}</span>
                          ) : (
                            <span className="text-[10px] text-emerald-600 font-medium">★ Top Level</span>
                          )}
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {/* 2. Visual Upward Tree Flow Preview */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <GitBranch className="h-4 w-4 text-primary" /> Generated Approval Tree Pathway
                </Label>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {targetUpwardChain.length > 0 ? `${targetUpwardChain.length} Approval Level(s)` : "Top Executive / 1 Level"}
                </Badge>
              </div>

              <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-3">
                {/* Level 0: Requester / Subject Employee */}
                <div className="flex items-center gap-3 p-3 rounded-xl bg-card border border-primary/20 shadow-xs">
                  <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                    {hierarchyTargetEmployee?.name.slice(0, 2).toUpperCase() || "EM"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-foreground truncate">{hierarchyTargetEmployee?.name}</span>
                      <Badge variant="outline" className="text-[9.5px] px-1.5 py-0 font-mono text-muted-foreground">
                        {hierarchyTargetEmployee?.empCode}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {hierarchyTargetEmployee?.designation} · {hierarchyTargetEmployee?.department}
                    </div>
                  </div>
                  <Badge className="bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30 text-[10px] shrink-0 font-medium">
                    Document Subject
                  </Badge>
                </div>

                {/* Arrow up & Chain Steps */}
                {targetUpwardChain.length > 0 ? (
                  targetUpwardChain.map((mgr, idx) => {
                    const isDirect = idx === 0;
                    const isTop = idx === targetUpwardChain.length - 1;
                    return (
                      <div key={mgr.id} className="space-y-3">
                        <div className="flex items-center justify-center">
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-primary/80 bg-primary/5 px-2.5 py-0.5 rounded-full border border-primary/20">
                            <ArrowDown className="h-3 w-3 rotate-180" />
                            <span>Routes Upward to Level {idx + 1}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 p-3 rounded-xl bg-card border border-border shadow-xs hover:border-primary/40 transition-colors">
                          <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                            {mgr.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-foreground truncate">{mgr.name}</span>
                              <Badge variant="outline" className="text-[9.5px] px-1.5 py-0 font-mono text-muted-foreground">
                                {mgr.empCode}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {isDirect ? "Direct Reporting Manager" : isTop ? "Top Authority / Final Stage" : "Reporting Manager"} · {mgr.designation} ({mgr.department})
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <Badge className="bg-primary/15 text-primary border-primary/30 text-[10px] font-bold">
                              Stage {idx + 1} Approver
                            </Badge>
                            <div className="text-[10px] text-emerald-600 font-medium mt-0.5">✓ e-Signature Required</div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-3.5 rounded-xl border border-blue-500/20 bg-blue-500/5 text-center space-y-1">
                    <div className="text-xs font-bold text-foreground">Top-Level Executive / Direct Authority</div>
                    <div className="text-[11px] text-muted-foreground">
                      This employee is at the top of the Organization Tree with no higher reporting managers.
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 pt-3 border-t border-border">
            <Button variant="outline" size="sm" onClick={() => setAutoHierarchyModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => handleApplyAutoHierarchy(hierarchyTargetEmployee)}
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-4 gap-1.5"
            >
              <Network className="h-3.5 w-3.5" /> Apply Tree Flow to Matrix
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* APPROVAL ACTION MODAL (APPROVE / FORWARD / REJECT) */}
      <Dialog open={approvalActionModalOpen} onOpenChange={setApprovalActionModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold font-display">
              {approvalActionType === "approve"
                ? "Confirm Approval"
                : approvalActionType === "forward"
                ? "Approve & Forward to Role"
                : "Reject Document Step"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {activeDetailDoc?.name} for {activeDetailDoc?.employeeName}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            {approvalActionType === "forward" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Next Approver Role</Label>
                <Select value={forwardTargetRole} onValueChange={setForwardTargetRole}>
                  <SelectTrigger className="text-xs h-8">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="text-xs">
                    <SelectItem value="CEO / Super Admin">CEO / Super Admin</SelectItem>
                    <SelectItem value="Director">Director / Board Signatory</SelectItem>
                    <SelectItem value="General Manager">General Manager</SelectItem>
                    {roles?.map((r) => (
                      <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs">
                {approvalActionType === "reject" ? "Reason for Rejection (Required)" : "Remarks / Comments (Optional)"}
              </Label>
              <textarea
                value={approvalComment}
                onChange={(e) => setApprovalComment(e.target.value)}
                placeholder={approvalActionType === "reject" ? "Enter specific reason for rejection..." : "Add optional note..."}
                className="w-full h-20 p-2.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setApprovalActionModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteApprovalStep}
              className={
                approvalActionType === "reject"
                  ? "bg-red-600 hover:bg-red-700 text-white"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
              }
            >
              {approvalActionType === "reject" ? "Confirm Rejection" : "Confirm Step"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SEND DOCUMENT TO SINGLE OR MULTIPLE EMPLOYEES (EMAIL & MOBILE APP) MODAL */}
      <Dialog open={Boolean(sendModalDoc)} onOpenChange={(open) => !open && !isSendingToEmployees && setSendModalDoc(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-6 rounded-3xl border border-border shadow-2xl">
          <DialogHeader className="pb-3 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Send className="h-6 w-6" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold font-display">
                  Send Document to Employees (Email & Mobile App)
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Select a single employee or multiple employees to dispatch a personalized, server-rendered PDF of{" "}
                  <span className="font-semibold text-foreground">{sendModalDoc?.name}</span> ({sendModalDoc?.docNumber}).
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-3 text-xs">
            {/* 1. Delivery Channel Selector */}
            <div className="space-y-2">
              <Label className="text-xs font-bold text-foreground">1. Delivery Channel</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSendChannel("both")}
                  className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                    sendChannel === "both"
                      ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-600"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-600 shrink-0">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-bold text-xs text-foreground">Email + Mobile App</div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">
                      Email PDF attachment & push to employee mobile app
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSendChannel("app")}
                  className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                    sendChannel === "app"
                      ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="p-1.5 rounded-lg bg-primary/20 text-primary shrink-0">
                    <Smartphone className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-bold text-xs text-foreground">Mobile App Only</div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">
                      Show in employee app Documents tab with notification
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSendChannel("email")}
                  className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 ${
                    sendChannel === "email"
                      ? "border-blue-600 bg-blue-500/10 text-blue-600 ring-1 ring-blue-600"
                      : "border-border hover:bg-muted text-muted-foreground"
                  }`}
                >
                  <div className="p-1.5 rounded-lg bg-blue-500/20 text-blue-600 shrink-0">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-bold text-xs text-foreground">Email Only</div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">
                      Send personalized official PDF attachment via email
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* 2. Single vs Multiple Employee Selection Mode & Filters */}
            <div className="space-y-2.5 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Label className="text-xs font-bold text-foreground">2. Select Recipient Employee(s)</Label>
                  <Badge variant="outline" className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
                    {sendSelectedEmpIds.length} Selected
                  </Badge>
                </div>

                {/* Single vs Multiple Mode Toggle */}
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg bg-muted p-0.5 border border-border">
                    <button
                      type="button"
                      onClick={() => {
                        setSendSelectionMode("single");
                        if (sendSelectedEmpIds.length > 1) {
                          setSendSelectedEmpIds([sendSelectedEmpIds[0]]);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all flex items-center gap-1 ${
                        sendSelectionMode === "single"
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <User className="h-3 w-3" /> Single Employee
                    </button>
                    <button
                      type="button"
                      onClick={() => setSendSelectionMode("multiple")}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all flex items-center gap-1 ${
                        sendSelectionMode === "multiple"
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Users className="h-3 w-3" /> Multiple Employees
                    </button>
                  </div>

                  {sendSelectionMode === "multiple" && (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSendSelectedEmpIds(sendFilteredEmployees.map((e) => e.id))}
                        className="h-7 text-[11px] px-2"
                      >
                        Select All ({sendFilteredEmployees.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setSendSelectedEmpIds([])}
                        className="h-7 text-[11px] px-2 text-muted-foreground"
                      >
                        Clear
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              {/* Search & Department Filter */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2 relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                  <Input
                    value={sendEmpSearch}
                    onChange={(e) => setSendEmpSearch(e.target.value)}
                    placeholder="Search employee by name, ID, designation, email..."
                    className="h-8 pl-8 text-xs bg-background"
                  />
                </div>
                <Select value={sendDeptFilter} onValueChange={setSendDeptFilter}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="All Departments" />
                  </SelectTrigger>
                  <SelectContent className="text-xs">
                    <SelectItem value="ALL">All Departments</SelectItem>
                    {uniqueDepartments.map((dept) => (
                      <SelectItem key={dept} value={dept}>
                        {dept}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Employee List Box */}
              <div className="max-h-56 overflow-y-auto rounded-xl border border-border bg-muted/20 divide-y divide-border/60">
                {sendFilteredEmployees.map((emp) => {
                  const isChecked = sendSelectedEmpIds.includes(emp.id);
                  return (
                    <div
                      key={emp.id}
                      onClick={() => handleToggleSendEmployee(emp.id)}
                      className={`px-3 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isChecked ? "bg-emerald-500/10 hover:bg-emerald-500/15" : "hover:bg-muted/60"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type={sendSelectionMode === "single" ? "radio" : "checkbox"}
                          checked={isChecked}
                          onChange={() => {}}
                          className="h-4 w-4 rounded border-border text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <div className="h-8 w-8 rounded-full bg-primary/15 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                          {emp.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-xs text-foreground truncate">{emp.name}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border">
                              {emp.empCode}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {emp.designation} · {emp.department} {emp.email ? `· ${emp.email}` : "· (No email on profile)"}
                          </div>
                        </div>
                      </div>

                      {isChecked && (
                        <Badge className="bg-emerald-600 text-white text-[10px] h-5 shrink-0">
                          ✓ Selected
                        </Badge>
                      )}
                    </div>
                  );
                })}
                {sendFilteredEmployees.length === 0 && (
                  <div className="py-8 text-center text-muted-foreground text-xs">
                    No employees match your search filter.
                  </div>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                ✨ Each selected employee receives a personalized copy with their own name, employee ID, designation, department, and salary tags automatically resolved.
              </p>
            </div>

            {/* 3. Custom Subject & Optional Message */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Email / Document Subject</Label>
                <Input
                  value={sendCustomSubject}
                  onChange={(e) => setSendCustomSubject(e.target.value)}
                  placeholder="e.g., Official Appointment Letter - {{company_name}}"
                  className="h-8 text-xs bg-background"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">HR Note / Message to Employee (Optional)</Label>
                <textarea
                  value={sendCustomMessage}
                  onChange={(e) => setSendCustomMessage(e.target.value)}
                  placeholder="Add an optional note that will appear in the email and in the employee's mobile app..."
                  className="w-full h-16 p-2.5 text-xs rounded-xl border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 pt-3 border-t border-border">
            <Button
              variant="outline"
              size="sm"
              disabled={isSendingToEmployees}
              onClick={() => setSendModalDoc(null)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={isSendingToEmployees || sendSelectedEmpIds.length === 0}
              onClick={handleExecuteSendToEmployees}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 gap-1.5"
            >
              <Send className="h-3.5 w-3.5" />
              {isSendingToEmployees
                ? `Sending to ${sendSelectedEmpIds.length} Employee(s)...`
                : `Send Document to ${sendSelectedEmpIds.length} Employee${sendSelectedEmpIds.length === 1 ? "" : "s"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Realistic A4 Document Paper Component
function RealisticDocumentPaper({
  doc,
  company,
  employees,
  docAssets,
}: {
  doc: DigitalDocument;
  company: any;
  employees: Employee[];
  docAssets?: any;
}) {
  const emp = employees.find((e) => e.id === doc.employeeId) || {
    id: doc.employeeId,
    name: doc.employeeName,
    empCode: doc.employeeCode,
    designation: doc.designation,
    department: doc.department,
    email: doc.employeeEmail,
  };

  const resolvedHtml = resolveDocumentTags(doc.contentHtml, emp, company, undefined, docAssets);
  const lh = doc.letterhead;
  const ft = doc.footer;

  return (
    <div className="w-full max-w-[650px] bg-white text-slate-900 shadow-2xl border border-slate-200 p-8 sm:p-12 rounded-lg text-xs leading-relaxed space-y-6 flex flex-col">
      {/* 1. Letterhead */}
      {(!lh || lh.enabled !== false) && (
        <div className="border-b pb-4 border-slate-200">
          {lh?.style === "uploaded" && (docAssets?.letterheadDataUrl || lh?.customBannerUrl) ? (
            <img
              src={docAssets?.letterheadDataUrl || lh?.customBannerUrl}
              alt="Letterhead Banner"
              className="w-full max-h-32 object-contain"
            />
          ) : lh?.style === "classic" ? (
            <div className="text-center space-y-1">
              {docAssets?.logoDataUrl || company?.logoDataUrl ? (
                <img
                  src={docAssets?.logoDataUrl || company?.logoDataUrl}
                  alt="Company Logo"
                  className="h-10 w-10 mx-auto rounded-lg object-contain mb-1 bg-white p-0.5"
                />
              ) : (
                <div className="h-8 w-8 mx-auto rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-xs mb-1">
                  {lh?.companyName ? lh.companyName.charAt(0) : "S"}
                </div>
              )}
              <h2 className="text-base font-bold uppercase tracking-wider text-slate-900">
                {lh?.companyName || company?.name || "CREATONSHR TECHNOLOGIES PVT. LTD."}
              </h2>
              <p className="text-[10px] text-slate-500">
                {lh?.address || company?.address || "Tower B, Silicon Heights, OMR, Chennai - 600096"}
              </p>
              <p className="text-[10px] text-slate-400">
                Email: {lh?.email || company?.email || "hr@creatonshr.com"} | Web: {lh?.website || "www.creatonshr.com"}
              </p>
            </div>
          ) : lh?.style === "executive" ? (
            <div className="bg-slate-900 text-white p-4 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-3">
                {docAssets?.logoDataUrl || company?.logoDataUrl ? (
                  <img
                    src={docAssets?.logoDataUrl || company?.logoDataUrl}
                    alt="Company Logo"
                    className="h-8 w-8 rounded-lg object-contain bg-white p-0.5"
                  />
                ) : (
                  <div className="h-8 w-8 rounded-lg bg-white text-indigo-900 font-black flex items-center justify-center text-xs">
                    {lh?.companyName ? lh.companyName.charAt(0) : "C"}
                  </div>
                )}
                <div>
                  <h2 className="text-sm font-bold tracking-tight">{lh?.companyName || company?.name || "CreatonsHR"}</h2>
                  <p className="text-[10px] text-slate-300">{lh?.tagline || "Enterprise Workforce Operations"}</p>
                </div>
              </div>
              <div className="text-right text-[9px] text-slate-400 font-mono">
                <p>{lh?.email || company?.email || "hr@creatonshr.com"}</p>
                <p>Ref: {doc.docNumber}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 tracking-tight">
                  {lh?.companyName || company?.name || "CreatonsHR Technologies Pvt. Ltd."}
                </h2>
                <p className="text-[11px] text-slate-500">{lh?.address || company?.address || "Tower B, Silicon Heights, OMR, Chennai - 600096"}</p>
                <p className="text-[10px] text-slate-500">
                  Email: {lh?.email || company?.email || "hr@creatonshr.com"} | Phone: {lh?.phone || company?.phone || "+91 44 2876 5400"}
                  {lh?.cin ? ` | CIN: ${lh.cin}` : ""}
                </p>
              </div>
              {docAssets?.logoDataUrl || company?.logoDataUrl ? (
                <img
                  src={docAssets?.logoDataUrl || company?.logoDataUrl}
                  alt="Company Logo"
                  className="h-10 w-10 rounded-lg object-contain border border-slate-200 p-0.5 bg-white shrink-0"
                />
              ) : (
                <div className="h-10 w-10 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-sm shadow-xs shrink-0">
                  {lh?.companyName ? lh.companyName.charAt(0) : "C"}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. Title */}
      <div className="text-center py-1">
        <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
          {doc.name}
        </h3>
      </div>

      {/* 3. Body Content */}
      <div
        className="space-y-3 text-slate-700 font-sans"
        dangerouslySetInnerHTML={{ __html: resolvedHtml }}
      />

      {/* 4. Table Annexure if exists */}
      {doc.tableData && doc.tableData.rows.length > 0 && (
        <div className="pt-2">
          <p className="font-bold text-slate-800 mb-1.5">{doc.tableData.caption || "Annexure"}</p>
          <table className="w-full border-collapse border border-slate-300 text-[11px]">
            <thead>
              <tr className="bg-slate-100">
                {doc.tableData.headers.map((h, i) => (
                  <th key={i} className="border border-slate-300 p-2 font-bold text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {doc.tableData.rows.map((r, ri) => (
                <tr key={ri} className={ri % 2 === 1 ? "bg-slate-50" : ""}>
                  {r.map((c, ci) => (
                    <td key={ci} className="border border-slate-300 p-2">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 5. Signatures (Distributed Left to Right by Organizational Priority) */}
      {(() => {
        const docSignatories = getOrderedSignatories(
          doc.approvers,
          doc.employeeName || "Employee Signature",
          lh?.companyName || company?.name || "CreatonsHR",
          docAssets
        );

        if (docSignatories.length === 0 && doc.includeCompanySeal === false) {
          return null;
        }

        return (
          <div className="pt-10 border-t border-slate-200">
            <div className="flex flex-wrap items-end justify-between gap-6 text-[11px]">
              {docSignatories.length === 2 && doc.includeCompanySeal !== false ? (
                <>
                  {/* Left: 1st Priority (e.g. Employee Acceptance) */}
                  <div className="flex flex-col text-left items-start min-w-[140px] flex-1">
                    <p className="font-bold text-slate-800">{docSignatories[0].label}</p>
                    <div className="h-12 flex items-center">
                      {docSignatories[0].dataUrl ? (
                        <img
                          src={docSignatories[0].dataUrl}
                          alt={docSignatories[0].roleTitle}
                          className="max-h-10 object-contain"
                        />
                      ) : docSignatories[0].isEmployee ? (
                        <span className="text-[10px] text-slate-400 italic">Recipient Sign-off</span>
                      ) : (
                        <div className="h-8 border-b border-dashed border-slate-300 w-28" />
                      )}
                    </div>
                    <p className="text-slate-700 font-semibold">{docSignatories[0].signerName}</p>
                    <p className="text-[10px] text-slate-500">{docSignatories[0].roleTitle}</p>
                  </div>

                  {/* Center: Official Company Seal */}
                  <div className="flex flex-col items-center px-4 shrink-0">
                    {docAssets?.companySealDataUrl ? (
                      <img
                        src={docAssets.companySealDataUrl}
                        alt="Company Seal"
                        className="h-16 w-16 object-contain filter contrast-125 opacity-90"
                      />
                    ) : (
                      <div className="h-16 w-16 rounded-full border-2 border-dashed border-indigo-400/60 bg-indigo-50/50 flex flex-col items-center justify-center text-center p-1">
                        <span className="text-[9px] font-bold text-indigo-700 tracking-tighter uppercase leading-tight">
                          {company?.name || "CreatonsHR"}
                        </span>
                        <span className="text-[7px] text-indigo-500 font-mono mt-0.5">OFFICIAL SEAL</span>
                      </div>
                    )}
                    <span className="text-[9px] text-slate-400 font-mono mt-1">Official Seal</span>
                  </div>

                  {/* Right: 2nd Priority (e.g. HR / CEO / Authorized Signatory) */}
                  <div className="flex flex-col text-right items-end min-w-[140px] flex-1">
                    <p className="font-bold text-slate-800">{docSignatories[1].label}</p>
                    <div className="h-12 flex items-center justify-end">
                      {docSignatories[1].dataUrl ? (
                        <img
                          src={docSignatories[1].dataUrl}
                          alt={docSignatories[1].roleTitle}
                          className="max-h-10 object-contain"
                        />
                      ) : (
                        <div className="h-8 border-b border-dashed border-slate-300 w-28" />
                      )}
                    </div>
                    <p className="text-slate-700 font-semibold">{docSignatories[1].signerName}</p>
                    <p className="text-[10px] text-slate-500">{docSignatories[1].roleTitle}</p>
                  </div>
                </>
              ) : (
                <>
                  {docSignatories.map((sig, sIdx) => {
                    const isFirst = sIdx === 0;
                    const isLast = sIdx === docSignatories.length - 1;
                    const alignClass =
                      docSignatories.length === 1
                        ? "text-left items-start"
                        : isFirst
                        ? "text-left items-start"
                        : isLast
                        ? "text-right items-end"
                        : "text-center items-center";

                    return (
                      <div
                        key={sig.key}
                        className={`flex flex-col ${alignClass} min-w-[130px] flex-1`}
                      >
                        <p className="font-bold text-slate-800">{sig.label}</p>
                        <div className="h-12 flex items-center justify-center">
                          {sig.dataUrl ? (
                            <img
                              src={sig.dataUrl}
                              alt={sig.roleTitle}
                              className="max-h-10 object-contain"
                            />
                          ) : sig.isEmployee ? (
                            <span className="text-[10px] text-slate-400 italic">
                              Recipient Sign-off
                            </span>
                          ) : (
                            <div className="h-8 border-b border-dashed border-slate-300 w-24" />
                          )}
                        </div>
                        <p className="text-slate-700 font-semibold">{sig.signerName}</p>
                        <p className="text-[10px] text-slate-500">{sig.roleTitle}</p>
                      </div>
                    );
                  })}

                  {doc.includeCompanySeal !== false && docSignatories.length !== 2 && (
                    <div className="flex flex-col items-center px-2 shrink-0">
                      {docAssets?.companySealDataUrl ? (
                        <img
                          src={docAssets.companySealDataUrl}
                          alt="Company Seal"
                          className="h-16 w-16 object-contain filter contrast-125 opacity-90"
                        />
                      ) : (
                        <div className="h-16 w-16 rounded-full border-2 border-dashed border-indigo-400/60 bg-indigo-50/50 flex flex-col items-center justify-center text-center p-1">
                          <span className="text-[9px] font-bold text-indigo-700 tracking-tighter uppercase leading-tight">
                            {company?.name || "CreatonsHR"}
                          </span>
                          <span className="text-[7px] text-indigo-500 font-mono mt-0.5">OFFICIAL SEAL</span>
                        </div>
                      )}
                      <span className="text-[9px] text-slate-400 font-mono mt-1">Official Seal</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* 6. Footer */}
      {(!ft || ft.enabled !== false) && (
        <div className="pt-4 mt-auto border-t border-slate-100 text-[10px] text-slate-400">
          {ft?.style === "uploaded" && (docAssets?.footerDataUrl || ft?.customBannerUrl) ? (
            <img
              src={docAssets?.footerDataUrl || ft?.customBannerUrl}
              alt="Footer Graphic"
              className="w-full max-h-20 object-contain"
            />
          ) : (
            <div className="flex items-center justify-between">
              <span>{ft?.confidentialText || "STRICTLY CONFIDENTIAL • FOR RECIPIENT USE ONLY"}</span>
              {ft?.showPageNumbers !== false && <span className="font-mono">Page 1 of 1</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Human-friendly status badge mapping (Admin Panel displays saved templates as Active / Saved)
function StatusBadgeView({ status }: { status: DigitalDocumentStatus }) {
  const map: Record<DigitalDocumentStatus, { label: string; className: string }> = {
    DRAFT: { label: "Draft", className: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20" },
    SENT: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    PENDING_APPROVAL: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    PARTIALLY_APPROVED: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    APPROVED: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    REJECTED: { label: "Rejected", className: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30" },
    PENDING_EMPLOYEE_ACTION: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    ACKNOWLEDGED: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    COMPLETED: { label: "Saved / Active", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
    CANCELLED: { label: "Cancelled", className: "bg-muted text-muted-foreground border-border" },
    EXPIRED: { label: "Expired", className: "bg-red-500/10 text-red-700 border-red-300" },
    OVERDUE: { label: "Overdue", className: "bg-rose-500/15 text-rose-700 border-rose-500/30" },
  };

  const item = map[status] || { label: status, className: "bg-muted text-muted-foreground border-border" };

  return (
    <span className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${item.className} inline-flex items-center gap-1`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-75" />
      {item.label}
    </span>
  );
}
