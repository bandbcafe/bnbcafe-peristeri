// ΜΟΝΟ server: χρησιμοποιεί admin SDK — δεν εισάγεται ποτέ από client component
import { adminDb } from "./firebase-admin";
export { VIVA_SECRET_FIELDS, stripVivaSecrets } from "./vivaSecretsStrip";

/**
 * Κλειδιά Viva Wallet — ΜΟΝΟ στον server (13/12/2026).
 *
 * Πριν, τα μυστικά (clientSecret, apiKey κ.λπ.) ζούσαν μέσα στο δημόσιο `website_settings/main`
 * και τα διάβαζε ο καθένας. Τώρα η πηγή είναι το ιδιωτικό `website_private/viva` (κανόνες: κανείς
 * client· μόνο admin SDK). ΜΕΤΑΒΑΤΙΚΑ: αν δεν υπάρχει ακόμη το ιδιωτικό, διαβάζονται από την παλιά
 * θέση — ΑΚΡΙΒΩΣ όπως πριν — ώστε κανένα site να μη σταματήσει να πληρώνει πριν τη μεταφορά.
 *
 * Τα `enabled` και `testMode` (διακόπτες) μένουν στο δημόσιο έγγραφο: τα ελέγχει το Ordio.
 */
export interface VivaConfig {
  enabled: boolean;
  testMode: boolean;
  clientId: string;
  clientSecret: string;
  merchantId: string;
  apiKey: string;
  sourceCode: string;
  /** Από πού ήρθαν τα κλειδιά — μόνο για διάγνωση (ποτέ οι τιμές στα logs) */
  source: "private" | "legacy" | "none";
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export async function getVivaConfig(): Promise<VivaConfig> {
  const [privSnap, pubSnap] = await Promise.all([
    adminDb.collection("website_private").doc("viva").get(),
    adminDb.collection("website_settings").doc("main").get(),
  ]);
  const pub = (pubSnap.exists ? pubSnap.data()?.paymentSettings?.vivaWallet : null) || {};
  const priv = privSnap.exists ? privSnap.data() || {} : null;
  // Ιδιωτικό μόνο αν έχει πραγματικά κλειδιά — αλλιώς η παλιά θέση (όπως πριν)
  const usePrivate = !!priv && !!str(priv.clientId) && !!str(priv.clientSecret);
  const src: any = usePrivate ? priv : pub;
  const hasLegacy = !!str(pub.clientId) && !!str(pub.clientSecret);
  return {
    enabled: pub.enabled === true,
    // testMode: πάντα ο δημόσιος διακόπτης (τον ελέγχει το Ordio) — ίδιο με πριν
    testMode: pub.testMode === true,
    clientId: str(src.clientId),
    clientSecret: str(src.clientSecret),
    merchantId: str(src.merchantId),
    apiKey: str(src.apiKey),
    sourceCode: str(src.sourceCode),
    source: usePrivate ? "private" : hasLegacy ? "legacy" : "none",
  };
}
