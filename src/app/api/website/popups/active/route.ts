import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, orderBy } from 'firebase/firestore';
import { athensDateKey } from '@/lib/storeHours';

export async function GET() {
  try {
    // Ημερομηνία ΕΛΛΑΔΑΣ (πριν: UTC → τα popups άλλαζαν στις 02:00/03:00)
    const today = athensDateKey();
    
    const popupsRef = collection(db, 'website_popups');
    // Simplified query to avoid composite index - filter in memory instead
    const q = query(
      popupsRef,
      where('isActive', '==', true)
    );
    
    const querySnapshot = await getDocs(q);
    const activePopups = querySnapshot.docs
      .map(doc => ({
        id: doc.id,
        ...doc.data()
      }))
      .filter((popup: any) => {
        // Filter by date range in memory to avoid composite index
        return popup.startDate <= today && popup.endDate >= today;
      })
      .sort((a: any, b: any) => {
        // Sort by createdAt in memory
        const dateA = a.createdAt?.toDate?.() || new Date(a.createdAt);
        const dateB = b.createdAt?.toDate?.() || new Date(b.createdAt);
        return dateB.getTime() - dateA.getTime();
      });
    
    return NextResponse.json(activePopups);
  } catch (error) {
    console.error('Error fetching active popups:', error);
    return NextResponse.json(
      { error: 'Σφάλμα κατά την ανάκτηση popups' },
      { status: 500 }
    );
  }
}
