"use client";

import { useState, useEffect } from "react";
import { FaClock, FaTimes } from "react-icons/fa";
import { useWebsiteSettings } from "@/contexts/WebsiteSettingsContext";
import { isOpenNowWithSpecial, nextOpenInfo, todayWithSpecial } from "@/lib/storeHours";



// Ώρα Ελλάδας + μετά τα μεσάνυχτα + αργίες/ειδικές ημέρες (lib/storeHours)
function isStoreCurrentlyOpen(weeklyHours: any, specialDays?: unknown): boolean {
  return isOpenNowWithSpecial(weeklyHours, specialDays);
}

export default function StoreClosedPopup() {
  const { websiteSettings, isLoaded } = useWebsiteSettings();
  const [dismissed, setDismissed] = useState(false);
  const [isOpen, setIsOpen] = useState(true);

  const weeklyHours = websiteSettings?.deliverySettings?.weeklyHours;
  const specialDays = (websiteSettings?.deliverySettings as any)?.specialDays;

  useEffect(() => {
    if (!isLoaded || (!weeklyHours && !specialDays)) return;
    setIsOpen(isStoreCurrentlyOpen(weeklyHours, specialDays));

    // Re-check every minute
    const interval = setInterval(() => {
      setIsOpen(isStoreCurrentlyOpen(weeklyHours, specialDays));
    }, 60000);

    return () => clearInterval(interval);
  }, [isLoaded, weeklyHours, specialDays]);

  if (!isLoaded || isOpen || dismissed) return null;

  // «Ανοίγουμε ξανά» με τις αργίες (ώρα Ελλάδας) + η σημερινή ειδική ημέρα
  const nextOpen = nextOpenInfo(weeklyHours, specialDays);
  const todaySpecial = todayWithSpecial(weeklyHours, specialDays).special;

  return (
    <div className="fixed inset-0 bg-black/50 z-[9999] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in duration-300">
        {/* Header */}
        <div className="bg-[#8B7355] p-6 text-white text-center relative">
          <button
            onClick={() => setDismissed(true)}
            className="absolute top-3 right-3 p-2 hover:bg-white/20 rounded-full transition-colors"
          >
            <FaTimes className="text-lg" />
          </button>
          <FaClock className="text-5xl mx-auto mb-3 opacity-90" />
          <h2 className="text-2xl font-bold">Αυτή τη στιγμή είμαστε κλειστά</h2>
          {todaySpecial?.label && <p className="mt-2 text-white/90">{todaySpecial.label}</p>}
        </div>

        {/* Body */}
        <div className="p-6 text-center">
          {nextOpen ? (
            <>
              <p className="text-gray-600 text-lg mb-2">Ανοίγουμε ξανά:</p>
              <p className="text-2xl font-bold text-gray-800">{nextOpen}</p>
            </>
          ) : (
            <p className="text-gray-600 text-lg">
              Δεν υπάρχει διαθέσιμο πρόγραμμα λειτουργίας αυτή τη στιγμή.
            </p>
          )}

          <p className="text-gray-500 text-sm mt-4">
            Μπορείτε να περιηγηθείτε στο μενού μας και να παραγγείλετε όταν
            ανοίξουμε.
          </p>

          <button
            onClick={() => setDismissed(true)}
            className="mt-6 px-8 py-3 bg-[#8B7355] hover:bg-[#6B5A45] text-white rounded-full font-semibold transition-colors shadow-md"
          >
            Κατάλαβα
          </button>
        </div>
      </div>
    </div>
  );
}
