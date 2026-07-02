'use client';
import { useState } from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = { stream: any };

// observer の受信専用音声（V1）。speakerOnly: true でマイクを接続せず join する。
// autoplay 制約があるためクリックジェスチャー起点のボタンにする（Safari は autoStartAudioInSafari が別途必要）。
export function ObserverAudio({ stream }: Props) {
  const [state, setState] = useState<'idle' | 'starting' | 'on' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setState('starting'); setError(null);
    try {
      await stream.startAudio({ speakerOnly: true });
      setState('on');
    } catch (e) { setError(String(e)); setState('error'); }
  }

  return (
    <div data-testid="observer-audio" style={{ fontSize: 13 }}>
      {state === 'on'
        ? <span data-testid="observer-audio-on">音声受信中（受信専用・マイク未接続）</span>
        : <button data-testid="btn-observer-audio" onClick={start} disabled={state === 'starting'}>
            {state === 'starting' ? '接続中…' : '音声を受信'}
          </button>}
      {error && <p style={{ color: 'red' }}>音声受信エラー: {error}</p>}
    </div>
  );
}
