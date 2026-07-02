'use client';
import { canBroadcast, canRecord, canManageParticipants, type Role } from '@/lib/zoom/roles';
import { VideoGrid } from './VideoGrid';
import { ParticipantList } from './ParticipantList';
import { ControlBar } from './ControlBar';
import { QualityPanel } from './QualityPanel';
import { RouteDiagnostics } from './RouteDiagnostics';
import { RecordingControls } from './RecordingControls';
import { ModeratorControls } from './ModeratorControls';
import { ObserverAudio } from './ObserverAudio';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { client: any; stream: any; role: Role; sessionName: string };

export function RoomBody({ client, stream, role, sessionName }: Props) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <VideoGrid client={client} stream={stream} role={role} />
      <ParticipantList client={client} role={role} />
      <QualityPanel client={client} />
      <RouteDiagnostics />
      {canRecord(role) && <RecordingControls client={client} sessionName={sessionName} />}
      {canManageParticipants(role) && <ModeratorControls client={client} />}
      {canBroadcast(role)
        ? <ControlBar client={client} stream={stream} />
        : (
          <div>
            <p data-testid="observer-note" style={{ fontSize: 12, color: '#666' }}>観覧モード（オブザーバー）：視聴のみ。</p>
            <ObserverAudio stream={stream} />
          </div>
        )}
    </div>
  );
}
