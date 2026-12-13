import { NextRequest, NextResponse } from 'next/server';
import { getVivaConfig } from '@/lib/vivaCredentials';
import { confirmVivaPayment, isValidVivaTransactionId } from '@/lib/vivaConfirm';

/**
 * Επιστροφή από τη Viva (?t=transactionId&s=orderCode).
 * Ο SERVER ρωτά τη Viva και — μόνο αν η πληρωμή ολοκληρώθηκε και ταιριάζει με την παραγγελία —
 * τη σημειώνει πληρωμένη (lib/vivaConfirm). Ο browser δεν γράφει πια τίποτα.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { transactionId, orderCode } = body;

    if (!transactionId) {
      return NextResponse.json(
        { error: 'Απαιτείται transaction ID' },
        { status: 400 }
      );
    }
    if (!isValidVivaTransactionId(transactionId)) {
      return NextResponse.json(
        { error: 'Μη έγκυρο transaction ID' },
        { status: 400 }
      );
    }

    // Κλειδιά Viva ΜΟΝΟ από τον server (ιδιωτική θέση, αλλιώς η παλιά — βλ. lib/vivaCredentials)
    const vivaConfig = await getVivaConfig();

    if (!vivaConfig.enabled) {
      return NextResponse.json(
        { error: 'Οι πληρωμές με κάρτα δεν είναι διαθέσιμες' },
        { status: 400 }
      );
    }

    const result = await confirmVivaPayment({
      transactionId,
      expectedOrderCode: orderCode,
      via: 'return',
    });

    const transaction = result.transaction;
    const isSuccessful = result.state === 'paid';
    // Πληρωμή που έγινε αλλά θέλει έλεγχο από το κατάστημα → «σε εκκρεμότητα», ποτέ «απέτυχε»
    const isPending =
      transaction?.statusId === 'A' || result.state === 'review';

    if (result.state === 'review') {
      console.warn(`[Verify] Πληρωμή προς έλεγχο: ${result.reason}`);
    }

    return NextResponse.json({
      success: true,
      orderId: result.state === 'paid' ? result.orderId : undefined,
      transaction: {
        id: transactionId,
        orderCode: transaction?.orderCode,
        status: transaction?.statusId,
        amount: transaction?.amount,
        currency: 'EUR',
        paymentDate: transaction?.insDate,
        isSuccessful,
        isPending,
        cardNumber: transaction?.cardNumber,
        paymentMethod: transaction?.cardNumber ? 'card' : 'other',
      },
    });

  } catch (error) {
    console.error('Error verifying Viva Wallet transaction:', (error as Error)?.message);
    return NextResponse.json(
      { 
        error: 'Σφάλμα κατά την επαλήθευση της πληρωμής',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

// GET endpoint για επαλήθευση με URL parameters (για redirects)
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const transactionId = searchParams.get('t');
    const orderCode = searchParams.get('s');

    if (!transactionId) {
      return NextResponse.json(
        { error: 'Δεν βρέθηκε transaction ID' },
        { status: 400 }
      );
    }

    // Χρησιμοποιούμε την ίδια λογική με το POST
    const postRequest = new NextRequest(request.url, {
      method: 'POST',
      body: JSON.stringify({ transactionId, orderCode }),
      headers: { 'Content-Type': 'application/json' },
    });

    return await POST(postRequest);

  } catch (error) {
    console.error('Error in GET verify endpoint:', error);
    return NextResponse.json(
      { error: 'Σφάλμα κατά την επαλήθευση' },
      { status: 500 }
    );
  }
}
