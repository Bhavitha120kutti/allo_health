import { NextRequest, NextResponse } from 'next/server';
import { dbService } from '@/lib/dbService';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { productId, warehouseId, quantity } = body;

    if (!productId || !warehouseId) {
      return NextResponse.json({ error: 'productId and warehouseId are required' }, { status: 400 });
    }

    const qty = parseInt(quantity, 10);
    if (isNaN(qty) || qty <= 0) {
      return NextResponse.json({ error: 'quantity must be a positive integer' }, { status: 400 });
    }

    // Capture idempotency keys from standard and custom headers
    const idempotencyKey = req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key') || null;

    // Use a default reservation hold of 60 seconds (generous for checkout countdown demos)
    const result = await dbService.createReservation({
      productId,
      warehouseId,
      quantity: qty,
      idempotencyKey,
      durationSeconds: 60,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: any) {
    if (error.code === 'CONFLICT' || error.message.includes('Insufficient stock')) {
      return NextResponse.json(
        { error: 'Insufficient stock available to satisfy the requested reservation' },
        { status: 409 }
      );
    }
    console.error('Error creating reservation:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
