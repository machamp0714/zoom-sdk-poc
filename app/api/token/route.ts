import { NextResponse } from 'next/server';
import { buildVideoSdkJwt } from '@/lib/zoom/token';
import { ROLES, canRecord, type Role } from '@/lib/zoom/roles';
import { encodeIdentity } from '@/lib/zoom/identity';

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
  const role: Role = ROLES.includes(body.role) ? body.role : 'panelist';
  // 役割はサーバー署名の user_identity に埋め込む（ミラールーム: 他参加者が役割を判別する唯一のチャネル）
  const userIdentity = encodeIdentity(role, body.user_identity ?? `user-${Date.now()}`);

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
