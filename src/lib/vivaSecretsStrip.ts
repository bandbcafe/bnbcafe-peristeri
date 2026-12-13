/**
 * Αφαίρεση των μυστικών Viva από ρυθμίσεις που φτάνουν σε browser (13/12/2026).
 * Χωριστό αρχείο ΧΩΡΙΣ admin SDK: το χρησιμοποιούν και routes που δουλεύουν με τον client SDK.
 */
/** Τα πεδία που είναι ΜΥΣΤΙΚΑ και δεν πρέπει ποτέ να φτάσουν σε browser. */
export const VIVA_SECRET_FIELDS = ["clientId", "clientSecret", "merchantId", "apiKey", "sourceCode"] as const;

/**
 * Αφαιρεί τα μυστικά από ρυθμίσεις που θα σταλούν σε browser. Κρατά μόνο ό,τι χρειάζεται
 * το checkout (`enabled`, `testMode`). Δεν πειράζει το αντικείμενο που δόθηκε.
 */
export function stripVivaSecrets<T extends Record<string, any>>(settings: T): T {
  if (!settings || typeof settings !== "object") return settings;
  const vw = settings?.paymentSettings?.vivaWallet;
  if (!vw || typeof vw !== "object") return settings;
  const safe: Record<string, any> = { ...vw };
  for (const k of VIVA_SECRET_FIELDS) delete safe[k];
  return {
    ...settings,
    paymentSettings: { ...settings.paymentSettings, vivaWallet: safe },
  };
}
