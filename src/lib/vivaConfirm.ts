// ΜΟΝΟ server: χρησιμοποιεί admin SDK — δεν εισάγεται ποτέ από client component
import admin from "firebase-admin";
import { adminDb } from "./firebase-admin";
import { getVivaConfig } from "./vivaCredentials";
import { VivaWalletService, type VivaTransaction } from "@/services/vivaWallet";

/**
 * Επιβεβαίωση πληρωμής Viva ΑΠΟ ΤΟΝ SERVER (13/12/2026).
 *
 * Πριν, το `paymentStatus: "paid"` το έγραφε ο browser (payment-return) ή όποιος έστελνε
 * ένα POST στο webhook / create-from-payment — χωρίς να ρωτηθεί η Viva. Το Ordio το εμπιστεύεται
 * και κόβει απόδειξη Web Banking. Τώρα «πληρωμένη» γίνεται μια παραγγελία ΜΟΝΟ όταν:
 *   1. η Viva (με τα δικά μας κλειδιά) λέει ότι η συναλλαγή είναι statusId "F" (ολοκληρωμένη)
 *   2. η συναλλαγή ανήκει σε Viva order που φτιάξαμε εμείς (`pending_orders/{orderCode}`)
 *   3. το ποσό που χρεώθηκε καλύπτει το σύνολο της παραγγελίας
 *   4. η παραγγελία δεν έχει ήδη πληρωθεί με ΑΛΛΗ συναλλαγή
 * Τα πεδία που γράφονται είναι ΤΑ ΙΔΙΑ με πριν (paymentStatus / vivaTransactionId / vivaOrderCode),
 * ώστε το Ordio να τα διαβάζει όπως σήμερα. Κάθε περίπτωση που δεν «κλείνει» γράφεται για έλεγχο
 * στο `viva_webhook_events` (η ίδια συλλογή που χρησιμοποιούσε ήδη το webhook) — ποτέ σιωπηλή απώλεια.
 */

export type ConfirmVia = "return" | "webhook" | "create-from-payment";

export type ConfirmResult =
  | { state: "paid"; orderId: string; already: boolean; transaction: VivaTransaction }
  | { state: "not_paid"; transaction: VivaTransaction }
  | { state: "review"; reason: string; orderId?: string; transaction?: VivaTransaction };

/** Ανοχή στρογγυλοποίησης (€) */
const AMOUNT_TOLERANCE = 0.01;
/** Τα transaction id της Viva είναι GUID — τίποτε άλλο δεν φτάνει στο URL της Viva */
const TX_ID_RE = /^[0-9a-fA-F-]{32,40}$/;

export function isValidVivaTransactionId(id: unknown): id is string {
  return typeof id === "string" && TX_ID_RE.test(id);
}

/** Ρωτά τη Viva για μια συναλλαγή, με τα κλειδιά του server. */
export async function fetchVivaTransaction(transactionId: string): Promise<VivaTransaction> {
  const cfg = await getVivaConfig();
  if (!cfg.clientId || !cfg.clientSecret) throw new Error("viva_not_configured");
  const service = new VivaWalletService({
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    merchantId: cfg.merchantId,
    apiKey: cfg.apiKey,
    sourceCode: cfg.sourceCode,
    testMode: cfg.testMode,
  });
  return service.verifyTransaction(transactionId);
}

async function recordForReview(
  transactionId: string,
  reason: string,
  extra: Record<string, unknown>,
): Promise<void> {
  try {
    // Ένα έγγραφο ανά συναλλαγή (επανάληψη webhook/επιστροφής = ίδιο έγγραφο, όχι διπλά)
    await adminDb
      .collection("viva_webhook_events")
      .doc(`review_${transactionId}`)
      .set(
        {
          transactionId,
          reason,
          ...extra,
          processed: false,
          receivedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  } catch (e) {
    console.error("[VivaConfirm] Αποτυχία καταγραφής για έλεγχο:", (e as Error)?.message);
  }
}

export async function confirmVivaPayment(opts: {
  transactionId: string;
  expectedOrderCode?: string | number | null;
  via: ConfirmVia;
}): Promise<ConfirmResult> {
  const { transactionId, via } = opts;
  if (!isValidVivaTransactionId(transactionId)) {
    return { state: "review", reason: "invalid_transaction_id" };
  }

  // 1. Η Viva είναι η μόνη πηγή αλήθειας
  const tx = await fetchVivaTransaction(transactionId);
  if (tx.statusId !== "F") {
    return { state: "not_paid", transaction: tx };
  }

  const orderCode = String(tx.orderCode ?? "");
  const amount = Number(tx.amount) || 0;
  const base = { orderCode, amount, statusId: tx.statusId, via };

  if (opts.expectedOrderCode != null && String(opts.expectedOrderCode) !== "" && String(opts.expectedOrderCode) !== orderCode) {
    await recordForReview(transactionId, "order_code_mismatch", { ...base, claimedOrderCode: String(opts.expectedOrderCode) });
    return { state: "review", reason: "order_code_mismatch", transaction: tx };
  }

  // 2. Viva order που φτιάξαμε εμείς → ποια παραγγελία
  const pendingRef = adminDb.collection("pending_orders").doc(orderCode);
  const pendingSnap = await pendingRef.get();
  if (!orderCode || !pendingSnap.exists) {
    await recordForReview(transactionId, "no_pending_order", base);
    return { state: "review", reason: "no_pending_order", transaction: tx };
  }
  const orderId = String(pendingSnap.data()?.existingOrderId || "");
  if (!orderId) {
    await recordForReview(transactionId, "pending_without_order", base);
    return { state: "review", reason: "pending_without_order", transaction: tx };
  }

  // 3–4. Ατομικά: έλεγχος ποσού / διπλής πληρωμής και εγγραφή
  const orderRef = adminDb.collection("orders").doc(orderId);
  const outcome = await adminDb.runTransaction(async (t) => {
    const snap = await t.get(orderRef);
    if (!snap.exists) return { kind: "review" as const, reason: "order_missing" };
    const o = snap.data() || {};
    if (o.paymentStatus === "paid") {
      return o.vivaTransactionId === transactionId
        ? { kind: "already" as const }
        : { kind: "review" as const, reason: "already_paid_other_transaction" };
    }
    const total = Math.round((Number(o.total) || 0) * 100) / 100;
    if (!(total > 0) || amount + AMOUNT_TOLERANCE < total) {
      return { kind: "review" as const, reason: "amount_short", total };
    }
    t.update(orderRef, {
      paymentStatus: "paid",
      vivaTransactionId: transactionId,
      vivaOrderCode: orderCode,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    t.set(
      pendingRef,
      {
        status: "completed",
        orderId,
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
        completedBy: via,
      },
      { merge: true },
    );
    return { kind: "paid" as const };
  });

  if (outcome.kind === "review") {
    await recordForReview(transactionId, outcome.reason, { ...base, orderId, ...("total" in outcome ? { orderTotal: outcome.total } : {}) });
    return { state: "review", reason: outcome.reason, orderId, transaction: tx };
  }

  if (outcome.kind === "already") {
    return { state: "paid", orderId, already: true, transaction: tx };
  }

  // Εγγραφή πληρωμής — ένα έγγραφο ανά συναλλαγή (όχι διπλά από webhook + επιστροφή)
  try {
    await adminDb.collection("payments").doc(transactionId).set(
      {
        transactionId,
        orderCode,
        orderId,
        amount,
        currency: "EUR",
        status: "completed",
        customerEmail: tx.email || "",
        customerName: tx.fullName || "",
        paymentMethod: "viva_wallet",
        cardNumber: tx.cardNumber || "",
        source: via,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  } catch (e) {
    console.error("[VivaConfirm] Αποτυχία εγγραφής payments:", (e as Error)?.message);
  }

  return { state: "paid", orderId, already: false, transaction: tx };
}
