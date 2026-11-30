import React from "react";
import { Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface PolicyInfoTipProps {
  title?: string;
  description: React.ReactNode;
}

export function PolicyInfoTip({ title, description }: PolicyInfoTipProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="View details"
          className="h-6 w-6 rounded-md inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors focus:outline-hidden"
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 p-3 text-xs space-y-1.5 shadow-lg bg-popover border border-border z-50"
        side="top"
        align="end"
      >
        {title && <p className="font-semibold text-foreground text-xs">{title}</p>}
        <div className="text-[11px] text-muted-foreground leading-relaxed">{description}</div>
      </PopoverContent>
    </Popover>
  );
}
