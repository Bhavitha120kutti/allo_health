import { NextResponse } from 'next/server';
import { dbService } from '@/lib/dbService';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const releasedCount = await dbService.cleanupExpired();
    return NextResponse.json({
      success: true,
      message: 'Active reservation cleanup executed successfully.',
      releasedCount,
    });
  } catch (error: any) {
    console.error('Error executing scheduled cron cleanup:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

// Support GET for simple monitoring service pings too
export async function GET() {
  try {
    const releasedCount = await dbService.cleanupExpired();
    return NextResponse.json({
      status: 'healthy',
      message: 'Monitoring cleanup ping executed.',
      releasedCount,
    });
  } catch (error: any) {
    console.error('Error on GET monitor cleanup:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
