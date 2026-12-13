"use client";

/**
 * Ενημέρωση πελατών για αργίες / διακοπές / ειδικό ωράριο των επόμενων 30 ημερών.
 * Από το deliverySettings.specialDays (τα ορίζει το Ordio). Χωρίς ειδικές ημέρες δεν εμφανίζεται.
 */
import { useWebsiteSettings } from "@/contexts/WebsiteSettingsContext";
import { fmtDayMonth, upcomingSpecialDays } from "@/lib/storeHours";

export default function SpecialDaysNotice({ className = "" }: { className?: string }) {
  const { websiteSettings } = useWebsiteSettings();
  const list = upcomingSpecialDays((websiteSettings?.deliverySettings as any)?.specialDays);
  if (!list.length) return null;
  return (
    <div className={`rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 ${className}`}>
      <p className="font-semibold mb-1">Ειδικό ωράριο</p>
      <ul className="space-y-0.5">
        {list.map((d) => (
          <li key={d.from}>
            {fmtDayMonth(d.from)}
            {d.to !== d.from ? `–${fmtDayMonth(d.to)}` : ""}: {d.closed ? "Κλειστά" : `${d.start}–${d.end}`}
            {d.label ? ` · ${d.label}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
