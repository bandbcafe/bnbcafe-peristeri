// ΜΟΝΟ server: ο καλών είναι συνδεδεμένος διαχειριστής/υπεύθυνος του site (Firebase ID token)
import { NextRequest } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

/**
 * Έλεγχος για routes του /admin που εκθέτουν δεδομένα πελατών (13/12/2026).
 * `Authorization: Bearer <Firebase ID token>` + `users/{uid}` με ρόλο admin/manager και ενεργό.
 * Η σύνδεση μόνο με PIN δεν έχει token που να ελέγχεται στον server → δεν περνά.
 */
export async function requireSiteStaff(req: NextRequest): Promise<{ uid: string } | null> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  try {
    const { uid } = await adminAuth.verifyIdToken(token);
    const u = (await adminDb.collection("users").doc(uid).get()).data();
    if (!u || u.isActive === false || !["admin", "manager"].includes(String(u.role))) return null;
    return { uid };
  } catch {
    return null;
  }
}
