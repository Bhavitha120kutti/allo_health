import { NextRequest, NextResponse } from 'next/server';
import { dbService } from '@/lib/dbService';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: 'Reservation ID is required' }, { status: 400 });
    }

    // Lazy cleanup of this specific reservation before returning it
    await dbService.cleanupExpired();

    const reservation = await dbService.getReservationById(id);

    if (!reservation) {
      return NextResponse.json({ error: 'Reservation not found' }, { status: 404 });
    }

    return NextResponse.json(reservation);
  } catch (error: any) {
    console.error('Error fetching reservation details:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
