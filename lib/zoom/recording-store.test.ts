import { describe, it, expect, beforeEach } from 'vitest';
import { recordStart, recordUpdate, getBySession, clearStore } from './recording-store';

beforeEach(() => clearStore());

describe('recording-store', () => {
  it('stores and retrieves the latest record per session', () => {
    recordStart({ sessionName: 's1', status: 'recording', startedAt: 1000 });
    expect(getBySession('s1')?.status).toBe('recording');
  });
  it('patches an existing record', () => {
    recordStart({ sessionName: 's1', status: 'recording', startedAt: 1000 });
    recordUpdate('s1', { status: 'completed', fileSize: 2048, completedAt: 2000 });
    const r = getBySession('s1')!;
    expect(r.status).toBe('completed');
    expect(r.fileSize).toBe(2048);
  });
  it('returns null for unknown session', () => {
    expect(getBySession('nope')).toBeNull();
  });
});
