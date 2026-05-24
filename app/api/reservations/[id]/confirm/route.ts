import { NextRequest, NextResponse } from 'next/server';
import { dbService } from '@/lib/dbService';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: 'Reservation ID is required' }, { status: 400 });
    }

    const idempotencyKey = req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key') || null;

    const result = await dbService.confirmReservation(id, idempotencyKey);

    return NextResponse.json(result);
  } catch (error: any) {
    if (error.code === 'GONE' || error.message.includes('expired')) {
      return NextResponse.json(
        { error: 'Reservation has expired and its stock has been returned to inventory' },
        { status: 410 }
      );
    }
    console.error('Error confirming reservation:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
