import { useState } from "react";
import { PeriodicLeavePolicy } from "@/lib/store";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  RotateCcw,
  Check,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { PolicyInfoTip } from "./PolicyInfoTip";

interface PeriodicLeavePolicyCardProps {
  leaveType: string;
  title: string;
  code?: string;
  isCustom?: boolean;
  paid?: boolean;
  description?: string;
  policy: PeriodicLeavePolicy;
  enabled?: boolean;
  onToggleEnabled?: (enabled: boolean) => void;
  onUpdate: (updated: PeriodicLeavePolicy) => void;
  onSave?: () => Promise<void>;
  onPreviewRun?: (type: string) => void;
  onDelete?: () => void;
}

export function PeriodicLeavePolicyCard({
  leaveType,
  title,
  code,
  isCustom,
  paid,
  policy,
  enabled,
  onToggleEnabled,
  onUpdate,
  onSave,
  onPreviewRun,
  onDelete,
}: PeriodicLeavePolicyCardProps) {
  const [saving, setSaving] = useState(false);
  const isEnabled = enabled !== undefined ? enabled : policy.enabled !== false;

  const handleCycleChange = (cycle: "monthly" | "quarterly" | "half_yearly" | "annual") => {
    let defaultQuota = policy.cycleQuota;
    if (cycle === "monthly") defaultQuota = 1;
    else if (cycle === "quarterly") defaultQuota = 3;
    else if (cycle === "half_yearly") defaultQuota = 6;
    else if (cycle === "annual") defaultQuota = 12;

    onUpdate({
      ...policy,
      renewalCycle: cycle,
      cycleQuota: defaultQuota,
    });
  };

  const handleSave = async () => {
    if (!onSave) return;
    try {
      setSaving(true);
      await onSave();
    } finally {
      setSaving(false);
    }
  };

  const cycleDates: Record<string, string> = {
    monthly: "1st of every month",
    quarterly: "Jan 1, Apr 1, Jul 1, Oct 1",
    half_yearly: "Jan 1 & Jul 1",
    annual: "Jan 1",
  };

  return (
    <div
      className={`rounded-2xl border p-6 space-y-5 shadow-2xs transition-opacity ${
        isEnabled ? "border-border/60 bg-muted/15" : "border-border/50 bg-muted/10 opacity-75"
      }`}
    >
      {/* Card Header matching Wireframe */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h3 className="text-base font-bold text-foreground tracking-tight">{title}</h3>
          {code && (
            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-background border border-border text-foreground">
              {code}
            </span>
          )}
          {isCustom && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
              Custom
            </span>
          )}
          {paid !== undefined && (
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                paid
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                  : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
              }`}
            >
              {paid ? "Paid" : "Unpaid"}
            </span>
          )}
          {onToggleEnabled && (
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                isEnabled
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                  : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30"
              }`}
            >
              {isEnabled ? "Enabled" : "Disabled"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onToggleEnabled && (
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl border border-border/70 bg-background/80">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {isEnabled ? "Active" : "Disabled"}
              </span>
              <Switch
                checked={isEnabled}
                onCheckedChange={(checked) => onToggleEnabled(checked)}
                aria-label={`Toggle ${title}`}
              />
            </div>
          )}

          {onPreviewRun && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!isEnabled}
              onClick={() => onPreviewRun(leaveType)}
              className="text-xs h-8 rounded-xl font-semibold gap-1.5 shrink-0 shadow-xs"
            >
              <RotateCcw className="h-3.5 w-3.5 text-primary" />
              <span>Preview / Run Renewal</span>
            </Button>
          )}

          {onSave && (
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={saving}
              className="text-xs h-8 rounded-xl font-semibold gap-1.5 bg-primary text-primary-foreground shadow-xs px-4"
            >
              {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              <span>{saving ? "Saving..." : "Save Policy"}</span>
            </Button>
          )}

          {onDelete && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onDelete}
              className="text-xs h-8 rounded-xl font-semibold gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive px-2.5"
              title="Delete custom policy"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </Button>
          )}
        </div>
      </div>

      {/* Disabled Policy Notice */}
      {!isEnabled && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300 font-medium">
          {title} ({leaveType}) is disabled. Employees cannot view or apply for this leave type, and automated renewals are paused.
        </div>
      )}

      {/* Row 1: Days Per Cycle & Allocation Frequency */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8 items-center pt-1 ${!isEnabled ? "pointer-events-none opacity-60" : ""}`}>
        {/* Left: [ Input ] Days Per Cycle */}
        <div className="flex items-center gap-3">
          <Input
            type="number"
            step="0.5"
            min="0.5"
            disabled={!isEnabled}
            value={policy.cycleQuota}
            onChange={(e) =>
              onUpdate({
                ...policy,
                cycleQuota: Math.max(0.5, +e.target.value || 1),
              })
            }
            className="w-32 h-10 text-sm bg-background border-border rounded-xl font-medium"
          />
          <span className="text-sm font-medium text-foreground">Days Per Cycle</span>
        </div>

        {/* Right: [ Select v ] Allocation Frequency (i) */}
        <div className="flex items-center gap-3">
          <Select
            disabled={!isEnabled}
            value={policy.renewalCycle}
            onValueChange={(val: "monthly" | "quarterly" | "half_yearly" | "annual") => handleCycleChange(val)}
          >
            <SelectTrigger className="w-44 h-10 text-sm bg-background border-border rounded-xl">
              <SelectValue placeholder="Select Frequency" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">Monthly</SelectItem>
              <SelectItem value="quarterly">Quarterly</SelectItem>
              <SelectItem value="half_yearly">Half-Yearly</SelectItem>
              <SelectItem value="annual">Annual</SelectItem>
            </SelectContent>
          </Select>
          <span className="text-sm font-medium text-foreground">Allocation Frequency</span>
          <PolicyInfoTip
            title={`${title} - Allocation Frequency`}
            description={
              <div className="space-y-1">
                <p>Determines how frequently new {leaveType} quotas are credited to employees.</p>
                <p>
                  <strong>Active schedule:</strong> {policy.cycleQuota} {leaveType} days credited on{" "}
                  <strong>{cycleDates[policy.renewalCycle]}</strong>.
                </p>
              </div>
            }
          />
        </div>
      </div>

      {/* Row 2: [ Toggle ] Rollover Policy (i) */}
      <div className={`flex items-center gap-3 pt-1 ${!isEnabled ? "pointer-events-none opacity-60" : ""}`}>
        <Switch
          disabled={!isEnabled}
          checked={policy.rolloverEnabled}
          onCheckedChange={(checked) =>
            onUpdate({
              ...policy,
              rolloverEnabled: checked,
            })
          }
        />
        <span className="text-sm font-medium text-foreground">Rollover Policy</span>
        <PolicyInfoTip
          title={`${title} - Rollover Policy`}
          description={
            policy.rolloverEnabled
              ? `Unused ${leaveType} balance transfers to the next cycle up to the cap (if set). Any excess expires.`
              : `Unused ${leaveType} balance expires at the end of each cycle and resets to the new quota (${policy.cycleQuota} days).`
          }
        />
      </div>

      {/* Row 3: [ Input ] Days Cap */}
      <div className={`flex items-center gap-3 ${!isEnabled ? "pointer-events-none opacity-60" : ""}`}>
        <Input
          type="number"
          min="0"
          placeholder="No Cap"
          disabled={!isEnabled || !policy.rolloverEnabled}
          value={policy.maxRolloverDays ?? ""}
          onChange={(e) =>
            onUpdate({
              ...policy,
              maxRolloverDays: e.target.value ? Math.max(0, +e.target.value) : undefined,
            })
          }
          className="w-32 h-10 text-sm bg-background border-border rounded-xl font-medium disabled:opacity-50"
        />
        <span className="text-sm font-medium text-foreground">Days Cap</span>
      </div>

      {/* Row 4: [ Toggle ] Mid-Cycle Joiner Proration (i) */}
      <div className={`flex items-center gap-3 pt-1 ${!isEnabled ? "pointer-events-none opacity-60" : ""}`}>
        <Switch
          disabled={!isEnabled}
          checked={policy.prorateNewJoiners !== false}
          onCheckedChange={(checked) =>
            onUpdate({
              ...policy,
              prorateNewJoiners: checked,
            })
          }
        />
        <span className="text-sm font-medium text-foreground">Mid-Cycle Joiner Proration</span>
        <PolicyInfoTip
          title={`${title} - Mid-Cycle Proration`}
          description={`Automatically prorates ${leaveType} quota for employees who join mid-quarter, half-year, or year so they receive a proportionate allocation.`}
        />
      </div>
    </div>
  );
}
