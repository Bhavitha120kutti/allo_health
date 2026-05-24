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

    const result = await dbService.releaseReservation(id);

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error releasing reservation:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
