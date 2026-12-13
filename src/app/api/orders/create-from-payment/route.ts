import { NextRequest, NextResponse } from "next/server";
import { confirmVivaPayment, isValidVivaTransactionId } from "@/lib/vivaConfirm";

/**
 * Παλιό route (το καλούσε η σελίδα επιστροφής πριν τις 13/12/2026 — μένει για ανοιχτές καρτέλες).
 * Πριν: σημείωνε «πληρωμένη» ή ΕΦΤΙΑΧΝΕ νέα παραγγελία από δεδομένα του browser, χωρίς να ρωτήσει τη Viva.
 * Τώρα: ΜΟΝΟ η επιβεβαίωση του server (lib/vivaConfirm). Τα `pendingOrderData` του σώματος αγνοούνται.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { transactionId, orderCode } = body;

    if (!transactionId || !orderCode) {
      return NextResponse.json(
        { error: "Απαιτούνται transactionId και orderCode" },
        { status: 400 }
      );
    }
    if (!isValidVivaTransactionId(transactionId)) {
      return NextResponse.json({ error: "Μη έγκυρο transaction ID" }, { status: 400 });
    }

    const result = await confirmVivaPayment({
      transactionId,
      expectedOrderCode: orderCode,
      via: "create-from-payment",
    });

    if (result.state === "paid") {
      return NextResponse.json({
        success: true,
        orderId: result.orderId,
        alreadyCreated: result.already,
      });
    }

    return NextResponse.json(
      {
        error:
          result.state === "not_paid"
            ? "Η πληρωμή δεν έχει ολοκληρωθεί"
            : "Η πληρωμή καταγράφηκε για έλεγχο από το κατάστημα",
      },
      { status: 409 }
    );
  } catch (error: any) {
    console.error("Error confirming payment:", error?.message);
    return NextResponse.json(
      { error: "Failed to confirm payment" },
      { status: 500 }
    );
  }
}
