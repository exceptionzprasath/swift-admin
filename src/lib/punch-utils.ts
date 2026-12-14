export type RawPunchEntry = string | { time: string; type?: string; source?: string };

export function parsePunchTimeMinutes(raw?: string): number {
  if (!raw) return -1;
  let cleaned = String(raw).trim().replace(/[\u202F\u00A0]/g, " ").toLowerCase();
  if (!cleaned || cleaned === "--:--" || cleaned === "-") return -1;

  if (cleaned.includes("t")) {
    const part = cleaned.split("t")[1];
    if (part) cleaned = part.split(".")[0].replace("z", "").trim();
  } else if (cleaned.includes(" ") && cleaned.includes("-")) {
    const parts = cleaned.split(" ");
    cleaned = parts.slice(1).join(" ").trim();
  }

  const m = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
  if (!m) return -1;
  let h = parseInt(m[1], 10);
  const mins = parseInt(m[2], 10);
  if (h < 0 || h > 23 || mins < 0 || mins > 59) return -1;
  const mer = m[3]?.toLowerCase();
  if (mer === "pm" && h < 12) h += 12;
  if (mer === "am" && h === 12) h = 0;
  return h * 60 + mins;
}

export function isSyntheticAutoCloseOut(rec: any, outStr?: string): boolean {
  if (!rec) return false;
  const val = outStr ?? rec.checkOut ?? rec.clockOut ?? rec.outTime;
  return val === "22:00" && Boolean(rec.isAutoClosed || rec.isMissedCheckout);
}

/**
 * Extracts all unique non-synthetic punch timestamps from one or more attendance records
 * for the same employee and date, sorted chronologically (First Punch -> Last Punch).
 */
export function extractSortedPunchTimes(records: any | any[]): string[] {
  const list = Array.isArray(records) ? records : records ? [records] : [];
  const byMinute = new Map<number, string>();

  const pushTime = (t?: string) => {
    if (!t) return;
    const trimmed = String(t).trim();
    const mins = parsePunchTimeMinutes(trimmed);
    if (mins < 0) return;
    if (!byMinute.has(mins)) {
      byMinute.set(mins, trimmed);
    }
  };

  for (const rec of list) {
    if (!rec) continue;
    if (Array.isArray(rec.punches)) {
      for (const p of rec.punches) {
        const pTime = typeof p === "string" ? p : p?.time;
        if (pTime && !isSyntheticAutoCloseOut(rec, pTime)) {
          pushTime(pTime);
        }
      }
    }
    pushTime(rec.checkIn || rec.clockIn || rec.inTime);
    const outCandidate = rec.checkOut || rec.clockOut || rec.outTime;
    if (outCandidate && !isSyntheticAutoCloseOut(rec, outCandidate)) {
      pushTime(outCandidate);
    }
  }

  return Array.from(byMinute.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, timeStr]) => timeStr);
}

export interface ResolvedRecordPunches {
  inTime?: string;
  outTime?: string;
  punches: string[];
  ignoredIntermediateCount: number;
  usedFirstInLastOut: boolean;
}

/**
 * Resolves effective IN and OUT times for an attendance record (optionally merging multiple
 * biometric/geofence records on the same day).
 *
 * When `company.firstInLastOutEnabled` is true and > 2 punches are recorded,
 * ONLY the earliest punch (First IN) and latest punch (Last OUT) are returned,
 * and all intermediate punches are ignored.
 */
export function resolveEffectiveRecordPunches(
  rec: any,
  company?: { firstInLastOutEnabled?: boolean } | null,
  allSameDayRecords?: any[]
): ResolvedRecordPunches {
  if (!rec && (!allSameDayRecords || allSameDayRecords.length === 0)) {
    return { punches: [], ignoredIntermediateCount: 0, usedFirstInLastOut: false };
  }

  const combinedRecords =
    allSameDayRecords && allSameDayRecords.length > 0
      ? allSameDayRecords
      : rec
      ? [rec]
      : [];

  const punches = extractSortedPunchTimes(combinedRecords);

  if (company?.firstInLastOutEnabled) {
    if (punches.length === 0) {
      return { punches: [], ignoredIntermediateCount: 0, usedFirstInLastOut: false };
    }
    if (punches.length === 1) {
      return {
        inTime: punches[0],
        outTime: undefined,
        punches,
        ignoredIntermediateCount: 0,
        usedFirstInLastOut: false,
      };
    }
    const ignoredIntermediateCount = Math.max(0, punches.length - 2);
    return {
      inTime: punches[0],
      outTime: punches[punches.length - 1],
      punches,
      ignoredIntermediateCount,
      usedFirstInLastOut: ignoredIntermediateCount > 0,
    };
  }

  // Standard behavior when First-IN/Last-OUT rule is disabled
  const base = rec || combinedRecords[0];
  const inTime = base?.checkIn || base?.clockIn || base?.inTime || undefined;
  const rawOut = base?.checkOut || base?.clockOut || base?.outTime || undefined;
  const outTime = rawOut && !isSyntheticAutoCloseOut(base, rawOut) ? rawOut : undefined;
  return {
    inTime,
    outTime,
    punches,
    ignoredIntermediateCount: 0,
    usedFirstInLastOut: false,
  };
}

/**
 * Safely calculates duration in hours and overtime from IN / OUT timestamps.
 * Prevents same-minute or tiny clock-drift negative differences (0 to -60 min)
 * from wrapping around +24h unless the shift itself is explicitly overnight.
 */
export function computeSafePunchDurationAndOt(
  inTime?: string,
  outTime?: string,
  standardHours: number = 8,
  isOvernightShift: boolean = false
): { hoursWorked: number; otHours: number } {
  if (!inTime || !outTime) return { hoursWorked: 0, otHours: 0 };
  const inMins = parsePunchTimeMinutes(inTime);
  const outMins = parsePunchTimeMinutes(outTime);
  if (inMins < 0 || outMins < 0) return { hoursWorked: 0, otHours: 0 };

  let diffMins = outMins - inMins;
  if (diffMins < 0) {
    if (isOvernightShift || diffMins < -60) {
      diffMins += 24 * 60;
    } else {
      return { hoursWorked: 0, otHours: 0 };
    }
  }
  if (diffMins <= 0) return { hoursWorked: 0, otHours: 0 };

  const hoursWorked = Math.round((diffMins / 60) * 10) / 10;
  const stdH = Number(standardHours) > 0 ? Number(standardHours) : 8;
  const otHours = hoursWorked > stdH ? Math.round((hoursWorked - stdH) * 10) / 10 : 0;
  return { hoursWorked, otHours };
}

