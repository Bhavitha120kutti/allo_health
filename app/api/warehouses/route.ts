import { NextResponse } from 'next/server';
import { dbService } from '@/lib/dbService';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const warehouses = await dbService.getWarehouses();
    return NextResponse.json(warehouses);
  } catch (error: any) {
    console.error('Error fetching warehouses:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
