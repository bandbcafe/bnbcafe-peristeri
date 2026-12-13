import { NextRequest, NextResponse } from "next/server";
import { getVivaConfig } from "@/lib/vivaCredentials";
import { confirmVivaPayment, isValidVivaTransactionId } from "@/lib/vivaConfirm";

// POST: Webhook από Viva για Transaction Payment Created (1796) / Failed (1798)
/* ΠΡΙΝ (έως 13/12/2026): ό,τι έλεγε το σώμα του POST («F», ποσό) γινόταν πιστευτό — οποιοσδήποτε
   μπορούσε να στείλει ψεύτικο webhook και να σημειώσει παραγγελία «πληρωμένη».
   ΤΩΡΑ: το σώμα δίνει ΜΟΝΟ το TransactionId· η κατάσταση/ποσό/παραγγελία ελέγχονται με ερώτηση
   στη Viva από τον server (lib/vivaConfirm). Πάντα 200 στη Viva — αλλιώς ξαναστέλνει. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const eventTypeId = body.EventTypeId;
    const eventData = body.EventData;

    if (!eventData) {
      return NextResponse.json({ success: true });
    }

    const transactionId = eventData.TransactionId;
    const orderCode = eventData.OrderCode?.toString();

    console.log(
      `[Viva Webhook] Event ${eventTypeId}, Transaction: ${transactionId}, OrderCode: ${orderCode}`
    );

    // Μόνο για επιτυχή πληρωμή (1796 = Transaction Payment Created)
    if (eventTypeId === 1796 && isValidVivaTransactionId(transactionId)) {
      const result = await confirmVivaPayment({
        transactionId,
        expectedOrderCode: orderCode,
        via: "webhook",
      });
      console.log(
        `[Viva Webhook] ${transactionId}: ${result.state}${result.state === "review" ? ` (${result.reason})` : ""}`
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Viva Webhook] Error:", (error as Error)?.message);
    // Πάντα 200 στη Viva — αλλιώς θα ξανα-στείλει
    return NextResponse.json({ success: true });
  }
}

// GET: Viva Wallet webhook verification
export async function GET(_request: NextRequest) {
  try {
    // Κλειδιά Viva ΜΟΝΟ από τον server (ιδιωτική θέση, αλλιώς η παλιά — βλ. lib/vivaCredentials)
    const vivaConfig = await getVivaConfig();

    if (!vivaConfig.merchantId || !vivaConfig.apiKey) {
      return NextResponse.json({ Key: "" });
    }

    /* Κλειδί επαλήθευσης webhook — τεκμηρίωση Viva (setting-up-webhooks):
       https://www.vivapayments.com/api/messages/config/token (demo: demo.vivapayments.com).
       Πριν καλούσε το api.vivapayments.com, που ΔΕΝ είναι το σωστό host. */
    const baseUrl = vivaConfig.testMode
      ? "https://demo.vivapayments.com"
      : "https://www.vivapayments.com";

    const credentials = Buffer.from(
      `${vivaConfig.merchantId}:${vivaConfig.apiKey}`
    ).toString("base64");

    const response = await fetch(
      `${baseUrl}/api/messages/config/token`,
      {
        method: "GET",
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      }
    );

    if (response.ok) {
      const data = await response.json();
      return NextResponse.json({ Key: data.Key });
    }

    return NextResponse.json({ Key: "" });
  } catch (error) {
    console.error("[Viva Webhook] Verification error:", error);
    return NextResponse.json({ Key: "" });
  }
}
