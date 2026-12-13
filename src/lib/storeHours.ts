/**
 * Ωράριο καταστήματος — ΜΙΑ λογική για όλο το site (13/12/2026).
 * - Πάντα σε ώρα Ελλάδας (όχι του επισκέπτη).
 * - Ωράριο που περνά τα μεσάνυχτα (π.χ. 18:00–02:00) και «24:00»/«00:00» ως τέλος ημέρας.
 * - Σταθερή σειρά Δευτέρα → Κυριακή· μέρα που λείπει = κλειστή (όχι σφάλμα).
 */
export const DAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type DayKey = (typeof DAY_ORDER)[number];
const JS_DAYS: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export interface DayHours {
  isOpen?: boolean;
  start?: string;
  end?: string;
}

const toMin = (hhmm: string | undefined, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
};

/** Ημέρα και λεπτά της ημέρας σε ώρα Ελλάδας */
export function athensClock(now = new Date()): { dayKey: DayKey; minutes: number; dateKey: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Athens",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    dayKey: JS_DAYS[wd < 0 ? now.getDay() : wd],
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

/** Ημερομηνία YYYY-MM-DD σε ώρα Ελλάδας (για συγκρίσεις ημερομηνιών, π.χ. popups) */
export const athensDateKey = (now = new Date()) => athensClock(now).dateKey;

/** Μέρες σε σειρά Δευ→Κυρ, μόνο όσες υπάρχουν */
export function orderedHours(weekly: Record<string, DayHours> | undefined | null): [DayKey, DayHours][] {
  if (!weekly) return [];
  return DAY_ORDER.filter((d) => weekly[d]).map((d) => [d, weekly[d]]);
}

/** Ανοιχτό τώρα; Χωρίς ωράριο = ανοιχτό (όπως πριν). */
export function isStoreOpenNow(weekly: Record<string, DayHours> | undefined | null, now = new Date()): boolean {
  if (!weekly) return true;
  const { dayKey, minutes } = athensClock(now);
  const today = weekly[dayKey];
  if (today?.isOpen) {
    const s = toMin(today.start, 0);
    let e = toMin(today.end, 24 * 60);
    if (e === 0) e = 24 * 60;
    if (e > s ? minutes >= s && minutes < e : minutes >= s) return true;
  }
  // Συνέχεια ωραρίου της προηγούμενης μέρας μετά τα μεσάνυχτα
  const prev = weekly[DAY_ORDER[(DAY_ORDER.indexOf(dayKey) + 6) % 7]];
  if (prev?.isOpen) {
    const s = toMin(prev.start, 0);
    const e = toMin(prev.end, 24 * 60);
    if (e > 0 && e < s && minutes < e) return true;
  }
  return false;
}

/** Το ωράριο της σημερινής μέρας (ώρα Ελλάδας) */
export function todayHours(weekly: Record<string, DayHours> | undefined | null, now = new Date()): DayHours | undefined {
  return weekly ? weekly[athensClock(now).dayKey] : undefined;
}

// ── Ειδικές ημέρες: αργίες, γιορτές, διακοπές, ειδικό ωράριο (13/12/2026) ─────────────────────
// Τις ορίζει το Ordio (σελίδα Website → Ωράριο & παράδοση) στο deliverySettings.specialDays.
// Υπερισχύουν του εβδομαδιαίου ωραρίου. Ό,τι δεν είναι έγκυρο αγνοείται.

export interface SpecialDay {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  closed: boolean;
  start?: string;
  end?: string;
  label?: string;
  /** Κάθε χρόνο (συγκρίνεται μόνο μήνας-μέρα) */
  yearly?: boolean;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeSpecialDays(raw: unknown): SpecialDay[] {
  if (!Array.isArray(raw)) return [];
  const out: SpecialDay[] = [];
  for (const r of raw.slice(0, 200) as any[]) {
    if (!r || !YMD.test(String(r.from)) || !YMD.test(String(r.to))) continue;
    const closed = r.closed !== false;
    if (!closed && (!HM.test(String(r.start)) || !HM.test(String(r.end)))) continue;
    const yearly = r.yearly === true;
    if (!yearly && String(r.to) < String(r.from)) continue;
    out.push({
      from: String(r.from),
      to: String(r.to),
      closed,
      ...(closed ? {} : { start: String(r.start), end: String(r.end) }),
      label: typeof r.label === "string" ? r.label.trim().slice(0, 60) : "",
      yearly,
    });
  }
  return out;
}

const matches = (d: SpecialDay, key: string) => {
  if (!d.yearly) return d.from <= key && key <= d.to;
  const md = key.slice(5);
  const a = d.from.slice(5);
  const b = d.to.slice(5);
  return a <= b ? a <= md && md <= b : md >= a || md <= b; // π.χ. 24/12–02/01
};

/** Η ειδική ημέρα που ισχύει μια ημερομηνία (το «κλειστά» υπερισχύει) */
export function specialDayFor(list: SpecialDay[] | undefined, key: string): SpecialDay | undefined {
  const hits = (list || []).filter((d) => matches(d, key));
  return hits.find((d) => d.closed) || hits[0];
}

export const addDaysKey = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayKeyOf = (key: string): DayKey => JS_DAYS[new Date(`${key}T12:00:00Z`).getUTCDay()];

/** Ωράριο μιας ημερομηνίας: ειδική ημέρα ή εβδομαδιαίο */
export function hoursForDate(weekly: Record<string, DayHours> | undefined | null, special: SpecialDay[] | undefined, key: string): DayHours | undefined {
  const sp = specialDayFor(special, key);
  if (sp) return sp.closed ? { isOpen: false } : { isOpen: true, start: sp.start, end: sp.end };
  return weekly ? weekly[dayKeyOf(key)] : undefined;
}

/** Ανοιχτό τώρα, με τις ειδικές ημέρες (ώρα Ελλάδας). Χωρίς κανένα ωράριο = ανοιχτό (όπως πριν). */
export function isOpenNowWithSpecial(weekly: Record<string, DayHours> | undefined | null, special: unknown, now = new Date()): boolean {
  const sp = normalizeSpecialDays(special);
  if (!weekly && !sp.length) return true;
  const { dateKey, minutes } = athensClock(now);
  const today = hoursForDate(weekly, sp, dateKey);
  if (!weekly && !specialDayFor(sp, dateKey) && !specialDayFor(sp, addDaysKey(dateKey, -1))) return true;
  if (today?.isOpen) {
    const s = toMin(today.start, 0);
    let e = toMin(today.end, 24 * 60);
    if (e === 0) e = 24 * 60;
    if (e > s ? minutes >= s && minutes < e : minutes >= s) return true;
  }
  const prev = hoursForDate(weekly, sp, addDaysKey(dateKey, -1));
  if (prev?.isOpen) {
    const s = toMin(prev.start, 0);
    const e = toMin(prev.end, 24 * 60);
    if (e > 0 && e < s && minutes < e) return true;
  }
  return false;
}

/** Σημερινό ωράριο (με ειδικές ημέρες) + η ειδική ημέρα αν υπάρχει */
export function todayWithSpecial(weekly: Record<string, DayHours> | undefined | null, special: unknown, now = new Date()) {
  const sp = normalizeSpecialDays(special);
  const { dateKey } = athensClock(now);
  return { hours: hoursForDate(weekly, sp, dateKey), special: specialDayFor(sp, dateKey) };
}

const DAY_NAMES_EL: Record<DayKey, string> = {
  monday: "Δευτέρα",
  tuesday: "Τρίτη",
  wednesday: "Τετάρτη",
  thursday: "Πέμπτη",
  friday: "Παρασκευή",
  saturday: "Σάββατο",
  sunday: "Κυριακή",
};
export const fmtDayMonth = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

/** «Ανοίγουμε ξανά»: πρώτη ώρα ανοίγματος τις επόμενες 30 ημέρες (ώρα Ελλάδας), ή null */
export function nextOpenInfo(weekly: Record<string, DayHours> | undefined | null, special: unknown, now = new Date()): string | null {
  const sp = normalizeSpecialDays(special);
  const { dateKey, minutes } = athensClock(now);
  for (let i = 0; i <= 30; i++) {
    const key = addDaysKey(dateKey, i);
    const h = hoursForDate(weekly, sp, key);
    if (!h?.isOpen) continue;
    if (i === 0 && toMin(h.start, 0) <= minutes) continue;
    const when = i === 0 ? "Σήμερα" : i === 1 ? "Αύριο" : `${DAY_NAMES_EL[dayKeyOf(key)]} ${fmtDayMonth(key)}`;
    return `${when} στις ${h.start}`;
  }
  return null;
}

/** Ειδικές ημέρες που πέφτουν στις επόμενες `days` ημέρες (για ενημέρωση πελατών) */
export function upcomingSpecialDays(special: unknown, now = new Date(), days = 30): { from: string; to: string; closed: boolean; start?: string; end?: string; label?: string }[] {
  const sp = normalizeSpecialDays(special);
  const { dateKey } = athensClock(now);
  const out: { from: string; to: string; closed: boolean; start?: string; end?: string; label?: string }[] = [];
  let cur: (typeof out)[number] | null = null;
  let curSrc: SpecialDay | undefined;
  for (let i = 0; i <= days; i++) {
    const key = addDaysKey(dateKey, i);
    const d = specialDayFor(sp, key);
    if (d && d === curSrc && cur) {
      cur.to = key;
      continue;
    }
    if (cur) out.push(cur);
    cur = d ? { from: key, to: key, closed: d.closed, start: d.start, end: d.end, label: d.label } : null;
    curSrc = d;
  }
  if (cur) out.push(cur);
  return out;
}
