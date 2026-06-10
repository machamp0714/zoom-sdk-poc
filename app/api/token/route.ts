import { NextResponse } from 'next/server';
import { buildVideoSdkJwt } from '@/lib/zoom/token';
import { ROLES, canRecord, type Role } from '@/lib/zoom/roles';

export async function POST(request: Request) {
  const sdkKey = process.env.ZOOM_SDK_KEY;
  const sdkSecret = process.env.ZOOM_SDK_SECRET;
  if (!sdkKey || !sdkSecret) {
    return NextResponse.json(
      { error: 'Server config error: ZOOM_SDK_KEY/SECRET missing' },
      { status: 500 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const sessionName: string = body.session_name ?? 'interview-poc';
  const userIdentity: string = body.user_identity ?? `user-${Date.now()}`;
  const role: Role = ROLES.includes(body.role) ? body.role : 'panelist';

  const token = buildVideoSdkJwt({
    sdkKey,
    sdkSecret,
    sessionName,
    userIdentity,
    role,
    cloudRecording: canRecord(role), // host のみ録画可
  });

  return NextResponse.json(
    { token, sdk_key: sdkKey, session_name: sessionName, role },
    { status: 201 },
  );
}
