import { NextResponse } from 'next/server';
import { getBySession } from '@/lib/zoom/recording-store';

export async function GET(
  _req: Request, { params }: { params: Promise<{ sessionName: string }> },
) {
  const { sessionName } = await params;
  return NextResponse.json(getBySession(decodeURIComponent(sessionName)));
}
