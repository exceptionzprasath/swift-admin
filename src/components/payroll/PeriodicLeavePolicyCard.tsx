import { useState } from "react";
import { PeriodicLeavePolicy } from "@/lib/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CalendarDays,
  RotateCcw,
  Check,
  RefreshCw,
  Tag,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PolicyInfoTip } from "./PolicyInfoTip";

interface PeriodicLeavePolicyCardProps {
  leaveType: "CL" | "SL";
  title: string;
  description: string;
  policy: PeriodicLeavePolicy;
  onUpdate: (updated: PeriodicLeavePolicy) => void;
  onSave?: () => Promise<void>;
  onPreviewRun?: (type: "CL" | "SL") => void;
}

export function PeriodicLeavePolicyCard({
  leaveType,
  title,
  policy,
  onUpdate,
  onSave,
  onPreviewRun,
}: PeriodicLeavePolicyCardProps) {
  const [saving, setSaving] = useState(false);

  const isCL = leaveType === "CL";
  const icon = isCL ? (
    <Tag className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
  ) : (
    <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
  );

  const themeBorder = isCL ? "border-emerald-500/25" : "border-sky-500/25";
  const themeGradient = isCL
    ? "from-card via-card to-emerald-500/5"
    : "from-card via-card to-sky-500/5";
  const themeBadge = isCL
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
    : "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30";

  const handleCycleChange = (cycle: "quarterly" | "half_yearly" | "annual") => {
    let defaultQuota = policy.cycleQuota;
    if (cycle === "quarterly") defaultQuota = 3;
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

  const cycleDates = {
    quarterly: "Jan 1, Apr 1, Jul 1, Oct 1",
    half_yearly: "Jan 1 & Jul 1",
    annual: "Jan 1",
  };

  const cycleList: { key: "quarterly" | "half_yearly" | "annual"; label: string; sub: string }[] = [
    { key: "quarterly", label: "Quarterly", sub: "Every 3 months" },
    { key: "half_yearly", label: "Half-Yearly", sub: "Every 6 months" },
    { key: "annual", label: "Annual", sub: "Once a year" },
  ];

  return (
    <Card className={`rounded-2xl ${themeBorder} bg-gradient-to-br ${themeGradient} shadow-xs`}>
      <CardHeader className="pb-3 border-b border-border/60">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`h-8 w-8 rounded-lg flex items-center justify-center font-bold shadow-xs ${
                isCL
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "bg-sky-500/10 text-sky-600 dark:text-sky-400"
              }`}
            >
              {icon}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-sm font-bold">{title}</CardTitle>
                <Badge variant="outline" className={`text-[9px] font-semibold ${themeBadge}`}>
                  Periodic Policy
                </Badge>
              </div>
            </div>
          </div>

          {onPreviewRun && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onPreviewRun(leaveType)}
              className="text-xs h-7 rounded-lg font-semibold gap-1.5 shrink-0 shadow-xs"
            >
              <RotateCcw className="h-3 w-3 text-primary" />
              <span>Preview / Run Renewal</span>
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-5 space-y-4">
        {/* BOX 1: Allocation & Renewal Frequency */}
        <div className="p-3.5 rounded-xl border border-border bg-card/60 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-primary" />
              <Label className="text-xs font-bold text-foreground">Allocation Frequency</Label>
            </div>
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

          <div className="grid grid-cols-3 gap-2">
            {cycleList.map((c) => (
              <div
                key={c.key}
                onClick={() => handleCycleChange(c.key)}
                className={`p-2 rounded-lg border cursor-pointer transition-all text-center ${
                  policy.renewalCycle === c.key
                    ? "border-primary bg-primary/10 ring-1 ring-primary/40 shadow-xs"
                    : "border-border bg-card/60 hover:bg-muted/40"
                }`}
              >
                <span className="font-semibold text-xs text-foreground block">{c.label}</span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">{c.sub}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-border/60">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Quota Credited Per Cycle</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={policy.cycleQuota}
                  onChange={(e) =>
                    onUpdate({
                      ...policy,
                      cycleQuota: Math.max(0.5, +e.target.value || 1),
                    })
                  }
                  className="text-xs h-8 w-28 font-semibold"
                />
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  Days / {policy.renewalCycle.replace("_", "-")}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* BOX 2: Leave Rollover Policy */}
        <div className="p-3.5 rounded-xl border border-border bg-card/60 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-amber-600" />
              <Label className="text-xs font-bold text-foreground">Rollover Policy</Label>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {policy.rolloverEnabled ? "Enabled" : "Disabled"}
              </span>
              <Switch
                checked={policy.rolloverEnabled}
                onCheckedChange={(checked) =>
                  onUpdate({
                    ...policy,
                    rolloverEnabled: checked,
                  })
                }
              />
              <PolicyInfoTip
                title={`${title} - Rollover Policy`}
                description={
                  policy.rolloverEnabled
                    ? `Unused ${leaveType} balance transfers to the next cycle up to the cap (if set). Any excess expires. E.g., unused days + new cycle quota will combine in the employee's balance.`
                    : `Unused ${leaveType} balance expires at the end of each cycle and resets strictly to the new cycle quota (${policy.cycleQuota} days).`
                }
              />
            </div>
          </div>

          {policy.rolloverEnabled && (
            <div className="pt-2 border-t border-border/60">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Maximum Rollover Cap</Label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min="0"
                    placeholder="No Cap (100% Transfers)"
                    value={policy.maxRolloverDays ?? ""}
                    onChange={(e) =>
                      onUpdate({
                        ...policy,
                        maxRolloverDays: e.target.value ? Math.max(0, +e.target.value) : undefined,
                      })
                    }
                    className="text-xs h-8 w-44 font-medium"
                  />
                  <span className="text-xs text-muted-foreground whitespace-nowrap">Days Cap</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* BOX 3: Mid-Cycle Joiner Proration */}
        <div className="p-3.5 rounded-xl border border-border bg-card/60">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-600" />
              <Label className="text-xs font-bold text-foreground">Mid-Cycle Joiner Proration</Label>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {policy.prorateNewJoiners !== false ? "Enabled" : "Disabled"}
              </span>
              <Switch
                checked={policy.prorateNewJoiners !== false}
                onCheckedChange={(checked) =>
                  onUpdate({
                    ...policy,
                    prorateNewJoiners: checked,
                  })
                }
              />
              <PolicyInfoTip
                title={`${title} - Mid-Cycle Proration`}
                description={`Automatically prorates ${leaveType} quota for employees who join mid-quarter, mid-half-year, or mid-year so they receive a proportionate allocation.`}
              />
            </div>
          </div>
        </div>

        {/* Save Policy Button */}
        {onSave && (
          <div className="flex items-center justify-end pt-2 border-t border-border/60">
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="gap-2 bg-primary text-primary-foreground font-semibold px-5 h-8 rounded-xl shadow-xs text-xs"
            >
              {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              <span>{saving ? `Saving ${leaveType}...` : `Save ${leaveType} Policy`}</span>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
