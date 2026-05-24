import { NextResponse } from 'next/server';
import { dbService } from '@/lib/dbService';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const products = await dbService.getProducts();
    return NextResponse.json(products);
  } catch (error: any) {
    console.error('Error fetching products:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
