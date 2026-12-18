import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import { useStore, getBackendUrl } from "@/lib/store";
import { useActiveRolePermissions } from "@/lib/roles-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  MessageCircle,
  Send,
  CheckCircle2,
  XCircle,
  Copy,
  Clock,
  Sparkles,
  Phone,
  User,
  Code2,
  FileText,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  Check,
  CheckCheck,
  Info,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/admin/whatsapp")({
  head: () => ({ meta: [{ title: "WhatsApp Message Gateway · CreatonsHR" }] }),
  component: WhatsappPage,
});

interface WhatsAppTemplate {
  template_id: string;
  name: string;
  title: string;
  category: string;
  language: string;
  meta_status: string;
  body: string;
  params_json: string;
  params_count: number;
  sample_params: string[];
  description: string;
}

interface WhatsAppLog {
  id: string;
  timestamp: string;
  template_id: string;
  recipient_phone: string;
  recipient_name: string;
  params_json: string;
  status: "sent" | "failed";
  httpStatus?: number;
  response?: any;
}

const DEFAULT_TEMPLATES: WhatsAppTemplate[] = [
  {
    template_id: "66",
    name: "attendance_success_ut",
    title: "Attendance Marked Successfully",
    category: "Utility",
    language: "English (US)",
    meta_status: "Approved",
    body: "Dear {{1}}, Your attendance has been successfully recorded. Date: {{2}} Punch Time: {{3}} Status: {{4}} Thank you, HR Department",
    params_json: "[\"Employee Name\",\"03 Dec 2026\",\"09:15 AM\",\"Check-In (Present)\"]",
    params_count: 4,
    sample_params: ["Employee Name", "03 Dec 2026", "09:15 AM", "Check-In (Present)"],
    description: "Automatically notifies employees on WhatsApp whenever their attendance is registered in the database.",
  },
  {
    template_id: "65",
    name: "late_arrival_notification_ut",
    title: "Late Arrival Notification",
    category: "Utility",
    language: "English (US)",
    meta_status: "Approved",
    body: "Dear {{1}}, Your check-in time on {{2}} was {{3}}, which is later than your scheduled shift start time of {{4}}. Please check your attendance details in the HRMS App. Regards, HR Department",
    params_json: "[\"Employee Name\",\"03 Dec 2026\",\"09:42 AM\",\"09:00 AM\"]",
    params_count: 4,
    sample_params: ["Employee Name", "03 Dec 2026", "09:42 AM", "09:00 AM"],
    description: "Automatically notifies employees on WhatsApp when their check-in time is later than their scheduled shift start time.",
  },
  {
    template_id: "64",
    name: "missed_punch_ut",
    title: "Missed Punch Notification",
    category: "Utility",
    language: "English (US)",
    meta_status: "Approved",
    body: "Dear {{1}}, Our attendance system shows that your {{2}} punch is missing for {{3}}. Please submit a missed-punch regularization request through the HRMS Mobile App. Regards, HR Department",
    params_json: "[\"Employee Name\",\"Check-Out\",\"03 Dec 2026\"]",
    params_count: 3,
    sample_params: ["Employee Name", "Check-Out", "03 Dec 2026"],
    description: "Automatically notifies employees on WhatsApp when a Check-In or Check-Out punch is missing so they can submit a regularization request.",
  },
  {
    template_id: "45",
    name: "testing",
    title: "Testing Template",
    category: "Utility",
    language: "English (US)",
    meta_status: "Approved",
    body: "hi how are u..?",
    params_json: "[]",
    params_count: 0,
    sample_params: [],
    description: "Active test message template for WhatsApp verification.",
  },
  {
    template_id: "44",
    name: "atte",
    title: "Previous Test Template",
    category: "Utility",
    language: "English (US)",
    meta_status: "Approved",
    body: "this is test",
    params_json: "[]",
    params_count: 0,
    sample_params: [],
    description: "Previous test message template.",
  },
  {
    template_id: "attendance_report",
    name: "attendance_daily_summary",
    title: "Daily Attendance Report",
    category: "Utility",
    language: "English (US)",
    meta_status: "Planned / In Review",
    body: "Hi {{1}}, your attendance for {{2}} is marked as {{3}}. Punch In: {{4}}, Punch Out: {{5}}. Total Duration: {{6}} hrs.",
    params_json: "[\"Customer Name\",\"19-Nov-2026\",\"Present\",\"09:00 AM\",\"06:15 PM\",\"9.2\"]",
    params_count: 6,
    sample_params: ["Customer Name", "19-Nov-2026", "Present", "09:00 AM", "06:15 PM", "9.2"],
    description: "Automated daily attendance summary sent to employee WhatsApp after evening punch.",
  },
  {
    template_id: "leave_status",
    name: "leave_request_update",
    title: "Leave Status Update",
    category: "Utility",
    language: "English (US)",
    meta_status: "Planned / In Review",
    body: "Hello {{1}}, your leave application for {{2}} to {{3}} has been {{4}} by {{5}}.",
    params_json: "[\"Customer Name\",\"20-Nov-2026\",\"21-Nov-2026\",\"Approved\",\"HR Manager\"]",
    params_count: 5,
    sample_params: ["Customer Name", "20-Nov-2026", "21-Nov-2026", "Approved", "HR Manager"],
    description: "Instant alert dispatched when manager or HR acts on a leave / short permission request.",
  },
  {
    template_id: "monthly_salary_alert",
    name: "salary_payslip_issued",
    title: "Monthly Salary Slip Alert",
    category: "Utility",
    language: "English (US)",
    meta_status: "Planned / In Review",
    body: "Hi {{1}}, your salary payslip for {{2}} is ready. Net Salary: ₹{{3}}. Paid Days: {{4}}. Login to SwiftHR to view details.",
    params_json: "[\"Customer Name\",\"October 2026\",\"45,000\",\"26\"]",
    params_count: 4,
    sample_params: ["Customer Name", "October 2026", "45,000", "26"],
    description: "Direct notification once monthly payroll run is completed and approved.",
  },
];

function WhatsappPage() {
  const rawEmployees = useStore((s) => s.employees || []);
  const { canViewEmployeeRecord, canAccessSubModule, hierarchyRestricted } = useActiveRolePermissions();
  const canShowTestingTab = canAccessSubModule("whatsapp.testing");
  const canShowCatalogTab = canAccessSubModule("whatsapp.catalog");
  const canShowLogsTab = canAccessSubModule("whatsapp.logs");
  const employees = useMemo(
    () => rawEmployees.filter((e) => canViewEmployeeRecord(e)),
    [rawEmployees, canViewEmployeeRecord]
  );

  const [activeTab, setActiveTab] = useState("testing");
  useEffect(() => {
    const allowed: string[] = [];
    if (canShowTestingTab) allowed.push("testing");
    if (canShowCatalogTab) allowed.push("catalog");
    if (canShowLogsTab) allowed.push("logs");
    if (allowed.length > 0 && !allowed.includes(activeTab)) {
      setActiveTab(allowed[0]);
    }
  }, [activeTab, canShowTestingTab, canShowCatalogTab, canShowLogsTab]);
  const [selectedTemplate, setSelectedTemplate] = useState<WhatsAppTemplate>(DEFAULT_TEMPLATES[0]);

  // Form State for Sender
  const [templateId, setTemplateId] = useState("45");
  const [recipientPhone, setRecipientPhone] = useState("91");
  const [recipientName, setRecipientName] = useState("Customer Name");
  const [paramsJson, setParamsJson] = useState("[]");
  const [selectedEmpId, setSelectedEmpId] = useState<string>("");

  // Sending & status
  const [isSending, setIsSending] = useState(false);
  const [lastResponse, setLastResponse] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  // Logs (hierarchy-scoped when role has Org Hierarchy visibility enabled)
  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  const visibleLogs = useMemo(() => {
    if (!hierarchyRestricted) return logs;
    const normPhone = (v?: string) => String(v || "").replace(/\D/g, "").slice(-10);
    return logs.filter((log) => {
      const logPhone = normPhone(log.recipient_phone);
      const logName = (log.recipient_name || "").trim().toLowerCase();
      const matchedEmp = rawEmployees.find((e) => {
        const phones = [e.whatsappNumber, e.phone].map(normPhone).filter(Boolean);
        if (logPhone && phones.includes(logPhone)) return true;
        if (logName && e.name && e.name.trim().toLowerCase() === logName) return true;
        return false;
      });
      if (matchedEmp) {
        return canViewEmployeeRecord(matchedEmp);
      }
      return canViewEmployeeRecord({ employeeName: log.recipient_name });
    });
  }, [logs, hierarchyRestricted, rawEmployees, canViewEmployeeRecord]);

  useEffect(() => {
    fetchLogs();
  }, []);

  const fetchLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const res = await fetch(`${getBackendUrl()}/api/whatsapp/logs`);
      if (res.ok) {
        const data = await res.json();
        if (data.logs) setLogs(data.logs);
      }
    } catch (e) {
      // ignore
    } finally {
      setIsLoadingLogs(false);
    }
  };

  // When template selection changes
  const handleSelectTemplate = (tpl: WhatsAppTemplate) => {
    setSelectedTemplate(tpl);
    setTemplateId(tpl.template_id);
    setParamsJson(tpl.params_json || "[]");
  };

  // Quick Employee Selector to autofill recipient
  const handleSelectEmployee = (empId: string) => {
    setSelectedEmpId(empId);
    if (!empId) return;
    const emp = employees.find((e) => e.id === empId);
    if (emp) {
      setRecipientName(emp.name);
      let phone = emp.phone ? String(emp.phone).replace(/\D/g, "") : "";
      if (phone.length === 10) phone = "91" + phone;
      if (phone) setRecipientPhone(phone);
    }
  };

  // Send WhatsApp message
  const handleSendMessage = async () => {
    const cleanNumber = recipientPhone.replace(/\D/g, "");
    if (!cleanNumber || cleanNumber.length < 10) {
      toast.error("Please enter a valid recipient phone number with country code (e.g. 91XXXXXXXXXX)");
      return;
    }
    if (!templateId.trim()) {
      toast.error("Template ID is required");
      return;
    }

    setIsSending(true);
    setLastResponse(null);

    try {
      const numericId = !isNaN(Number(templateId)) ? Number(templateId) : templateId.trim();
      const payload: Record<string, any> = {
        template_id: numericId,
        recipient_phone: cleanNumber,
        recipient_name: recipientName.trim() || "Customer Name",
        params_json: paramsJson || "[]",
      };

      const res = await fetch(`${getBackendUrl()}/api/whatsapp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      setLastResponse(data);

      if (res.ok && data.success) {
        toast.success(`WhatsApp message sent successfully to ${cleanNumber}!`);
        fetchLogs();
      } else {
        toast.error(`WhatsApp Dispatch Error: ${data.error || "Failed to deliver message"}`);
        fetchLogs();
      }
    } catch (err: any) {
      toast.error(`Network / Server Error: ${err.message}`);
      setLastResponse({ error: err.message, status: "Network failure" });
    } finally {
      setIsSending(false);
    }
  };

  // Preview body with parameters replaced if any
  const renderedBodyPreview = useMemo(() => {
    let text = selectedTemplate.body;
    try {
      const parsedParams = JSON.parse(paramsJson || "[]");
      if (Array.isArray(parsedParams) && parsedParams.length > 0) {
        parsedParams.forEach((val, idx) => {
          const placeholder = `{{${idx + 1}}}`;
          text = text.replaceAll(placeholder, String(val));
        });
      }
    } catch (e) {}
    return text;
  }, [selectedTemplate.body, paramsJson]);

  const copyPayloadJson = () => {
    const numericId = !isNaN(Number(templateId)) ? Number(templateId) : templateId;
    const payload = JSON.stringify(
      {
        template_id: numericId,
        recipient_phone: recipientPhone || "91XXXXXXXXXX",
        recipient_name: recipientName || "Customer Name",
        params_json: paramsJson || "[]",
      },
      null,
      2
    );
    navigator.clipboard.writeText(payload);
    setCopied(true);
    toast.success("Payload JSON copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* ========================================================================= */}
      {/* PAGE HEADER                                                               */}
      {/* ========================================================================= */}
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/30">
          <MessageCircle className="h-6 w-6" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            WhatsApp Message
          </h1>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TABS NAVIGATION                                                           */}
      {/* ========================================================================= */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-muted/60 p-1 rounded-2xl border border-border/80 h-auto gap-1">
          {canShowTestingTab && (
            <TabsTrigger
              value="testing"
              className="rounded-xl px-4 py-2 text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs gap-2"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
              Testing Templates & Sender
            </TabsTrigger>
          )}
          {canShowCatalogTab && (
            <TabsTrigger
              value="catalog"
              className="rounded-xl px-4 py-2 text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs gap-2"
            >
              <FileText className="h-3.5 w-3.5 text-sky-600" />
              Meta Templates Catalog ({DEFAULT_TEMPLATES.length})
            </TabsTrigger>
          )}
          {canShowLogsTab && (
            <TabsTrigger
              value="logs"
              className="rounded-xl px-4 py-2 text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs gap-2"
            >
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              Dispatch Logs ({visibleLogs.length})
            </TabsTrigger>
          )}
        </TabsList>

        {/* ========================================================================= */}
        {/* TAB 1: TESTING TEMPLATES & LIVE SENDER                                    */}
        {/* ========================================================================= */}
        <TabsContent value="testing" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN: Sender Form & JSON Spec (7 Cols) */}
            <div className="lg:col-span-7 space-y-6">
              {/* Exact Specification Card requested by user */}
              <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-emerald-600" />
                    <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Testing Template Payload — {selectedTemplate.name}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={copyPayloadJson}
                    className="h-7 text-xs rounded-lg gap-1 border-border"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Copied" : "Copy JSON"}</span>
                  </Button>
                </div>

                {/* API JSON Code Block matching Screenshot */}
                <div className="rounded-xl bg-slate-950 p-4 font-mono text-xs text-emerald-400 overflow-x-auto shadow-inner border border-slate-800">
                  <pre>{`{
  "template_id": ${!isNaN(Number(templateId)) ? Number(templateId) : `"${templateId}"`},
  "recipient_phone": "${recipientPhone || "91XXXXXXXXXX"}",
  "recipient_name": "${recipientName || "Customer Name"}",
  "params_json": "${paramsJson}"
}`}</pre>
                </div>

                {/* Template Body Preview matching Screenshot */}
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Template Body Preview
                  </div>
                  <div className="p-3.5 rounded-xl bg-muted/40 border-l-4 border-emerald-500 font-sans text-xs text-foreground font-medium">
                    {renderedBodyPreview || "hi how are u..?"}
                  </div>
                </div>
              </div>

              {/* Interactive Dispatcher Controls */}
              <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-border/60 pb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-foreground">
                      Dispatch Test Message
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Send live test message to an employee or test phone number.
                    </p>
                  </div>
                </div>

                {/* Quick Autofill from Employee List */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center justify-between">
                    <span>Quick Select Employee (Optional)</span>
                    <span className="text-[11px] text-muted-foreground font-normal">
                      Auto-fills name & phone
                    </span>
                  </Label>
                  <select
                    value={selectedEmpId}
                    onChange={(e) => handleSelectEmployee(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-input bg-background text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value="">-- Choose an employee to auto-fill --</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.empCode}) — {emp.phone || "No phone"}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Recipient Phone */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold flex items-center gap-1">
                      <Phone className="h-3.5 w-3.5 text-primary" />
                      <span>Recipient Phone Number *</span>
                    </Label>
                    <Input
                      type="text"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      placeholder="919876543210"
                      className="h-9 text-xs font-mono"
                    />
                    <span className="text-[10px] text-muted-foreground">
                      Format: <code>91XXXXXXXXXX</code> (include country code)
                    </span>
                  </div>

                  {/* Recipient Name */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-primary" />
                      <span>Recipient Name</span>
                    </Label>
                    <Input
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="Customer Name / Employee Name"
                      className="h-9 text-xs"
                    />
                    <span className="text-[10px] text-muted-foreground">
                      e.g. Rajesh Kumar or Customer Name
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Template ID */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Template ID</Label>
                    <Input
                      type="text"
                      value={templateId}
                      onChange={(e) => setTemplateId(e.target.value)}
                      placeholder="45"
                      className="h-9 text-xs font-mono"
                    />
                  </div>

                  {/* Params JSON */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Params JSON</Label>
                    <Input
                      type="text"
                      value={paramsJson}
                      onChange={(e) => setParamsJson(e.target.value)}
                      placeholder="[]"
                      className="h-9 text-xs font-mono"
                    />
                    <span className="text-[10px] text-muted-foreground">
                      Array of variable values for <code>{"{{1}}, {{2}}"}</code>
                    </span>
                  </div>
                </div>

                {/* Send Button */}
                <div className="pt-2 flex items-center justify-between">
                  <Button
                    onClick={handleSendMessage}
                    disabled={isSending}
                    className="h-10 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-2 shadow-md shadow-emerald-600/25"
                  >
                    {isSending ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        <span>Sending WhatsApp Message...</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        <span>Send WhatsApp Test Message</span>
                      </>
                    )}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setTemplateId("45");
                      setParamsJson("[]");
                      setRecipientName("Customer Name");
                      setRecipientPhone("91");
                      setSelectedEmpId("");
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Reset Form
                  </Button>
                </div>

                {/* Response Inspector if sent */}
                {lastResponse && (
                  <div className="mt-4 p-3.5 rounded-xl border border-border bg-slate-950 text-slate-100 text-xs font-mono space-y-1">
                    <div className="text-[11px] font-bold text-slate-400 flex items-center justify-between">
                      <span>Server Response:</span>
                      <span className={lastResponse.success ? "text-emerald-400" : "text-rose-400"}>
                        {lastResponse.success ? "200 OK (Dispatched)" : "Failed"}
                      </span>
                    </div>
                    <pre className="text-[11px] overflow-x-auto text-slate-300">
                      {JSON.stringify(lastResponse, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: WhatsApp Phone Mockup Preview (5 Cols) */}
            <div className="lg:col-span-5 space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1 flex items-center justify-between">
                <span>Live WhatsApp Screen Preview</span>
                <span className="text-[10px] font-medium text-emerald-600">Real-time Simulation</span>
              </div>

              {/* Simulated Phone Frame */}
              <div className="rounded-[36px] p-3.5 bg-slate-900 border-4 border-slate-800 shadow-2xl max-w-sm mx-auto">
                {/* Speaker & Camera notch */}
                <div className="h-4 w-28 bg-slate-800 rounded-full mx-auto mb-2" />

                {/* Phone Screen Container */}
                <div className="rounded-[24px] bg-[#E5DDD5] dark:bg-[#0b141a] overflow-hidden border border-slate-700/40 min-h-[460px] flex flex-col justify-between shadow-inner">
                  {/* WhatsApp App Header Bar */}
                  <div className="bg-[#075E54] dark:bg-[#1f2c34] text-white px-3.5 py-3 flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="h-8 w-8 rounded-full bg-emerald-700 flex items-center justify-center font-bold text-xs text-white">
                        {recipientName ? recipientName.slice(0, 1).toUpperCase() : "C"}
                      </div>
                      <div>
                        <div className="text-xs font-bold leading-tight flex items-center gap-1">
                          <span>{recipientName || "Customer Name"}</span>
                          <CheckCircle2 className="h-3 w-3 text-emerald-400 fill-emerald-400/20" />
                        </div>
                        <div className="text-[10px] text-emerald-100/80 leading-none">
                          {recipientPhone || "+91 XXXXXXXXXX"}
                        </div>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[9px] text-white border-white/20 bg-white/10">
                      Utility
                    </Badge>
                  </div>

                  {/* Chat Area with WhatsApp Wallpaper Pattern */}
                  <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-end">
                    {/* Timestamp Bubble */}
                    <div className="mx-auto px-2.5 py-0.5 rounded-md bg-white/70 dark:bg-slate-800/80 text-[10px] text-slate-600 dark:text-slate-400 font-medium shadow-2xs">
                      Today · WhatsApp Business
                    </div>

                    {/* Meta WhatsApp Message Bubble */}
                    <div className="self-start max-w-[85%] rounded-2xl rounded-tl-xs p-3 bg-white dark:bg-[#1f2c34] text-slate-800 dark:text-slate-100 shadow-xs space-y-1.5 border border-black/5">
                      {/* Template Header / Title */}
                      <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                        {selectedTemplate.title}
                      </div>

                      {/* Message Content */}
                      <p className="text-xs font-medium leading-relaxed whitespace-pre-wrap">
                        {renderedBodyPreview || "this is test"}
                      </p>

                      {/* Footer & Read Receipt */}
                      <div className="flex items-center justify-end gap-1 pt-1 text-[9px] text-slate-400">
                        <span>{new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                        <CheckCheck className="h-3 w-3 text-sky-500" />
                      </div>
                    </div>
                  </div>

                  {/* Mock Input Footer */}
                  <div className="p-2.5 bg-[#F0F2F5] dark:bg-[#1f2c34] border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-muted-foreground">
                    <div className="flex-1 px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]">
                      Message via Meta Cloud API...
                    </div>
                    <div className="h-7 w-7 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                      <Send className="h-3 w-3" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 2: META TEMPLATES CATALOG                                             */}
        {/* ========================================================================= */}
        <TabsContent value="catalog" className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Meta-Approved WhatsApp Templates
              </h2>
              <p className="text-xs text-muted-foreground">
                All templates configured in code. Template IDs map directly to approved WhatsApp utility templates.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {DEFAULT_TEMPLATES.map((tpl) => {
              const isSelected = selectedTemplate.template_id === tpl.template_id;
              return (
                <div
                  key={tpl.template_id}
                  onClick={() => handleSelectTemplate(tpl)}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? "border-emerald-500 bg-emerald-500/5 shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500"
                      : "border-border bg-card hover:border-emerald-500/40 hover:bg-muted/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display font-bold text-sm text-foreground">
                          {tpl.title}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${
                            tpl.meta_status === "Approved"
                              ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                              : "bg-amber-500/10 text-amber-600 border-amber-500/30"
                          }`}
                        >
                          {tpl.meta_status}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5 font-mono">
                        ID: <strong className="text-foreground">{tpl.template_id}</strong> · Name: <code>{tpl.name}</code>
                      </div>
                    </div>
                    <Badge variant="secondary" className="text-[10px] font-mono">
                      {tpl.category}
                    </Badge>
                  </div>

                  <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
                    {tpl.description}
                  </p>

                  {/* Body Preview */}
                  <div className="p-3 rounded-xl bg-muted/50 border border-border/60 text-xs font-mono text-foreground mb-3 whitespace-pre-wrap">
                    {tpl.body}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t border-border/50">
                    <span>Variables: <strong>{tpl.params_count} parameters</strong></span>
                    <Button
                      size="sm"
                      variant={isSelected ? "default" : "outline"}
                      className={`h-7 text-xs rounded-lg ${isSelected ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectTemplate(tpl);
                        setActiveTab("testing");
                      }}
                    >
                      {isSelected ? "Current Selected" : "Use in Test Sender"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 3: DISPATCH LOGS & DELIVERY HISTORY                                   */}
        {/* ========================================================================= */}
        <TabsContent value="logs" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Recent WhatsApp Deliveries
              </h2>
              <p className="text-xs text-muted-foreground">
                Audit trail of dispatched WhatsApp notifications.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchLogs}
              disabled={isLoadingLogs}
              className="h-8 text-xs gap-1.5 rounded-xl border-border"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLogs ? "animate-spin" : ""}`} />
              <span>Refresh Logs</span>
            </Button>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
            {visibleLogs.length === 0 ? (
              <div className="text-center py-16 text-muted-foreground space-y-2">
                <MessageCircle className="h-10 w-10 text-muted-foreground/40 mx-auto" />
                <p className="text-sm font-semibold">No message logs yet</p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Send your first test message using Template 44 to verify the connection and log delivery details.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs divide-y divide-border/60">
                  <thead className="bg-muted/40 font-semibold text-muted-foreground uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="p-3.5">Timestamp</th>
                      <th className="p-3.5">Recipient</th>
                      <th className="p-3.5">Phone Number</th>
                      <th className="p-3.5">Template ID</th>
                      <th className="p-3.5">Params</th>
                      <th className="p-3.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {visibleLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-muted/20">
                        <td className="p-3.5 whitespace-nowrap text-muted-foreground font-mono">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="p-3.5 font-medium text-foreground">
                          {log.recipient_name}
                        </td>
                        <td className="p-3.5 font-mono text-foreground">
                          {log.recipient_phone}
                        </td>
                        <td className="p-3.5">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {log.template_id}
                          </Badge>
                        </td>
                        <td className="p-3.5 font-mono text-muted-foreground text-[11px] truncate max-w-[150px]">
                          {log.params_json}
                        </td>
                        <td className="p-3.5">
                          <Badge
                            className={`text-[10px] gap-1 ${
                              log.status === "sent"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                : "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                            }`}
                          >
                            {log.status === "sent" ? (
                              <>
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                <span>Sent</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="h-3 w-3 text-rose-600" />
                                <span>Failed</span>
                              </>
                            )}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

