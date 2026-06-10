import { KJUR } from 'jsrsasign';
import { roleTypeFor, type Role } from './roles';

export interface BuildTokenOptions {
  sdkKey: string;
  sdkSecret: string;
  sessionName: string; // JWT 'tpc'
  role: Role;
  userIdentity: string; // JWT 'user_identity'
  sessionKey?: string; // JWT 'session_key'
  cloudRecording?: boolean; // JWT 'cloud_recording_option'
  ttlSec?: number; // 最小 1800s（Zoom 仕様）
}

export function buildVideoSdkJwt(
  opts: BuildTokenOptions,
  now: number = Math.floor(Date.now() / 1000),
): string {
  const ttl = Math.max(1800, opts.ttlSec ?? 7200);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: Record<string, unknown> = {
    app_key: opts.sdkKey,
    tpc: opts.sessionName,
    role_type: roleTypeFor(opts.role),
    user_identity: opts.userIdentity,
    version: 1,
    iat: now,
    exp: now + ttl,
  };
  if (opts.sessionKey) payload.session_key = opts.sessionKey;
  if (opts.cloudRecording) payload.cloud_recording_option = 1;

  return KJUR.jws.JWS.sign(
    'HS256',
    JSON.stringify(header),
    JSON.stringify(payload),
    opts.sdkSecret,
  );
}
