import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { adminDb } from "@/lib/firebase-admin";

/**
 * Κλειδιά Viva από το Ordio → ιδιωτικό `website_private/viva` (13/12/2026).
 *
 * Το Ordio στέλνει τα κλειδιά ΜΟΝΟ εδώ (όχι πια στο δημόσιο έγγραφο ρυθμίσεων). Δεκτό μόνο αίτημα
 * υπογεγραμμένο με το κλειδί συγχρονισμού του `website_private/sync` (το γράφει μόνο το σενάριο
 * εγκατάστασης με admin δικαιώματα — ΔΕΝ υπάρχει «πρώτη εγγραφή» χωρίς αυτό):
 *   x-ordio-ts:  χρονοσφραγίδα ms (δεκτή ±5′)
 *   x-ordio-sig: hex HMAC-SHA256(κλειδί, `${ts}.${σώμα}`)
 * Ποτέ δεν επιστρέφει κλειδιά.
 */
const MAX_SKEW_MS = 5 * 60 * 1000;
const FIELDS = ["clientId", "clientSecret", "merchantId", "apiKey", "sourceCode"] as const;

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    const ts = Number(request.headers.get("x-ordio-ts") || 0);
    const sig = String(request.headers.get("x-ordio-sig") || "");
    if (!ts || !sig || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const syncSnap = await adminDb.collection("website_private").doc("sync").get();
    const key = syncSnap.exists ? String(syncSnap.data()?.key || "") : "";
    if (!key) {
      return NextResponse.json({ error: "not_provisioned" }, { status: 503 });
    }

    const expected = crypto.createHmac("sha256", key).update(`${ts}.${raw}`).digest("hex");
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(sig, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const body = JSON.parse(raw || "{}");
    const update: Record<string, unknown> = {};
    for (const f of FIELDS) {
      if (typeof body[f] === "string") update[f] = body[f].trim();
    }
    if (!Object.keys(update).length) {
      return NextResponse.json({ error: "empty" }, { status: 400 });
    }

    await adminDb
      .collection("website_private")
      .doc("viva")
      .set({ ...update, updatedAt: new Date().toISOString(), updatedBy: "ordio" }, { merge: true });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PaymentCredentials] Σφάλμα:", (error as Error)?.message);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
