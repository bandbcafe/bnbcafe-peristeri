import { NextRequest, NextResponse } from 'next/server';
import { VivaWalletService } from '@/services/vivaWallet';
import { adminDb } from '@/lib/firebase-admin';
import { getVivaConfig } from '@/lib/vivaCredentials';
import admin from 'firebase-admin';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      amount: clientAmount,
      customerInfo,
      orderDetails,
      cartItems,
      paymentMethod,
      subtotal,
      vat,
      deliveryFee,
      deliveryAddress,
      existingOrderId,
    } = body;

    /* Η πληρωμή γίνεται ΜΟΝΟ για παραγγελία που υπάρχει ήδη (ροή «αποδοχή → πληρωμή»).
       Το ποσό χρέωσης βγαίνει από την παραγγελία στη βάση — ΟΧΙ από τον browser (13/12/2026). */
    if (typeof existingOrderId !== 'string' || !existingOrderId || existingOrderId.includes('/')) {
      return NextResponse.json(
        { error: 'Η πληρωμή γίνεται μετά την αποδοχή της παραγγελίας από το κατάστημα' },
        { status: 400 }
      );
    }
    const orderSnap = await adminDb.collection('orders').doc(existingOrderId).get();
    if (!orderSnap.exists) {
      return NextResponse.json({ error: 'Δεν βρέθηκε η παραγγελία' }, { status: 404 });
    }
    const order = orderSnap.data() || {};
    if (order.paymentStatus === 'paid') {
      return NextResponse.json({ error: 'Η παραγγελία έχει ήδη πληρωθεί' }, { status: 409 });
    }
    if (order.status === 'cancelled') {
      return NextResponse.json({ error: 'Η παραγγελία έχει ακυρωθεί' }, { status: 409 });
    }
    const amount = Math.round((Number(order.total) || 0) * 100) / 100;
    if (Math.abs(amount - (Number(clientAmount) || 0)) > 0.01) {
      console.warn(`[Payment] Ποσό browser ≠ παραγγελίας (${existingOrderId}) — χρεώνεται της παραγγελίας`);
    }

    // Validation
    if (!amount || amount < 0.30) {
      return NextResponse.json(
        { error: 'Το ποσό πρέπει να είναι τουλάχιστον €0.30' },
        { status: 400 }
      );
    }

    if (!customerInfo?.email) {
      return NextResponse.json(
        { error: 'Απαιτούνται στοιχεία πελάτη (email)' },
        { status: 400 }
      );
    }

    // Κλειδιά Viva ΜΟΝΟ από τον server (ιδιωτική θέση, αλλιώς η παλιά — βλ. lib/vivaCredentials)
    const vivaConfig = await getVivaConfig();

    // Έλεγχος αν το Viva Wallet είναι ενεργοποιημένο
    if (!vivaConfig.enabled) {
      console.error('[Payment] Viva Wallet not enabled');
      return NextResponse.json(
        { error: 'Οι πληρωμές με κάρτα δεν είναι διαθέσιμες. Ενεργοποιήστε το Viva Wallet στις ρυθμίσεις και κάντε Sync.' },
        { status: 400 }
      );
    }

    // Ποτέ τιμές κλειδιών στα logs — μόνο λειτουργία και πηγή
    console.log(`[Payment] Viva config: mode=${vivaConfig.testMode ? 'DEMO' : 'PRODUCTION'}, source=${vivaConfig.source}`);

    // Έλεγχος ότι όλα τα απαραίτητα στοιχεία υπάρχουν
    if (!vivaConfig.clientId || !vivaConfig.clientSecret || !vivaConfig.sourceCode) {
      const missing = [];
      if (!vivaConfig.clientId) missing.push('clientId');
      if (!vivaConfig.clientSecret) missing.push('clientSecret');
      if (!vivaConfig.sourceCode) missing.push('sourceCode');
      console.error(`[Payment] Missing Viva config: ${missing.join(', ')}`);
      return NextResponse.json(
        { error: `Ελλιπής ρύθμιση Viva Wallet: λείπουν ${missing.join(', ')}` },
        { status: 500 }
      );
    }

    // Δημιουργία Viva Wallet service
    const vivaService = new VivaWalletService({
      clientId: vivaConfig.clientId,
      clientSecret: vivaConfig.clientSecret,
      merchantId: vivaConfig.merchantId,
      apiKey: vivaConfig.apiKey,
      sourceCode: vivaConfig.sourceCode,
      testMode: vivaConfig.testMode,
    });

    const fullName = customerInfo.fullName ||
      `${customerInfo.firstName || ''} ${customerInfo.lastName || ''}`.trim();

    // Δημιουργία περιγραφής παραγγελίας
    const customerDescription = cartItems && cartItems.length > 0
      ? `Παραγγελία: ${cartItems.map((item: any) => `${item.name} x${item.quantity}`).join(', ')}`
      : orderDetails?.description || 'Παραγγελία από το κατάστημα';

    /* merchantTrns = id παραγγελίας ΠΡΩΤΟ: δένει τη συναλλαγή Viva με ΜΙΑ παραγγελία
       (το Ordio το ελέγχει πριν κόψει απόδειξη). Έως 50 χαρακτήρες. */
    const merchantDescription = `${existingOrderId} - ${fullName}`.slice(0, 50);

    // Δημιουργία payment order
    const paymentOrder = await vivaService.createPaymentOrder({
      amount: Math.round(amount * 100), // Μετατροπή σε cents
      customerTrns: customerDescription,
      customer: {
        email: customerInfo.email,
        fullName: fullName,
        phone: customerInfo.phone,
        countryCode: customerInfo.countryCode || 'GR',
        requestLang: 'el-GR',
      },
      sourceCode: vivaConfig.sourceCode,
      merchantTrns: merchantDescription,
      paymentTimeout: 1800, // 30 λεπτά
      tags: [
        'online-order',
        'website',
        ...(orderDetails?.tags || [])
      ],
    });

    // Αποθήκευση pending order στο Firestore (backup αν χαθεί το localStorage)
    try {
      await adminDb.collection('pending_orders').doc(paymentOrder.orderCode).set({
        orderCode: paymentOrder.orderCode,
        customerInfo: {
          id: customerInfo.id || customerInfo.customerId || '',
          firstName: customerInfo.firstName || '',
          lastName: customerInfo.lastName || '',
          email: customerInfo.email || '',
          phone: customerInfo.phone || '',
        },
        cartItems: (cartItems || []).map((item: any) => ({
          id: item.id || item.product?.id || '',
          name: item.name || item.product?.name || '',
          price: Number(item.price || item.basePrice) || 0,
          quantity: Number(item.quantity) || 1,
          totalPrice: Number(item.totalPrice) || 0,
          vatRate: Number(item.vatRate) || 24,
          notes: item.notes || '',
          selectedOptions: (item.selectedOptions || []).map((opt: any) => ({
            groupName: opt.groupName || opt.name || '',
            name: opt.name || '',
            price: Number(opt.price) || 0,
          })),
        })),
        paymentMethod: paymentMethod || 'creditCard',
        subtotal: Number(subtotal) || 0,
        vat: Number(vat) || 0,
        deliveryFee: Number(deliveryFee) || 0,
        total: Number(amount) || 0,
        deliveryAddress: deliveryAddress || null,
        status: 'pending_payment',
        existingOrderId,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (pendingError) {
      console.error('Error saving pending order:', pendingError);
      // Δεν σταματάμε - η πληρωμή μπορεί να γίνει και χωρίς backup
    }

    // Δημιουργία checkout URL
    const checkoutUrl = vivaService.getCheckoutUrl(paymentOrder.orderCode);

    return NextResponse.json({
      success: true,
      orderCode: paymentOrder.orderCode,
      checkoutUrl,
      amount: amount,
      currency: 'EUR',
    });

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('[Payment] Error creating Viva payment order:', errorMessage);

    // Parse Viva-specific errors for better user feedback
    let userMessage = 'Σφάλμα δημιουργίας πληρωμής';
    if (errorMessage.includes('Viva auth failed')) {
      userMessage = 'Σφάλμα αυθεντικοποίησης Viva Wallet. Ελέγξτε τα Client ID/Secret στις ρυθμίσεις.';
    } else if (errorMessage.includes('Viva 400')) {
      userMessage = 'Η Viva απέρριψε το αίτημα. Ελέγξτε το Source Code και τις ρυθμίσεις στο Viva Dashboard.';
    } else if (errorMessage.includes('Viva 401') || errorMessage.includes('Viva 403')) {
      userMessage = 'Δεν έχετε πρόσβαση στο Viva API. Ελέγξτε τα credentials.';
    }

    return NextResponse.json(
      {
        error: userMessage,
        details: errorMessage,
      },
      { status: 500 }
    );
  }
}
