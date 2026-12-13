import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi, Cpu, HardDrive, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { AsrModelPackId } from '@solyield/voice-core';

interface ModelManagerBarProps {
  asrPackId: AsrModelPackId;
  onChangePack: (packId: AsrModelPackId) => void;
  asrReady: boolean;
  ttsReady: boolean;
  asrBackend: 'webgpu' | 'wasm';
  ttsBackend: 'webgpu' | 'wasm';
  loadingStatus: string | null;
  asrColdStartMs: number | null;
  ttsColdStartMs: number | null;
  onPreloadAll: () => void;
}

export const ModelManagerBar: React.FC<ModelManagerBarProps> = ({
  asrPackId,
  onChangePack,
  asrReady,
  ttsReady,
  asrBackend,
  ttsBackend,
  loadingStatus,
  asrColdStartMs,
  ttsColdStartMs,
  onPreloadAll,
}) => {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [heapMb, setHeapMb] = useState<number | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const timer = window.setInterval(() => {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      if (mem?.usedJSHeapSize) {
        setHeapMb(Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10);
      }
    }, 1500);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(timer);
    };
  }, []);

  // Exact decimal MB sizes matching evaluation/benchmark.json targets (<150 MB preferred / <300 MB reference)
  const packSizeMb =
    asrPackId === 'whisper-tiny.en'
      ? 43.5
      : asrPackId === 'distil-small.en'
        ? 174.7
        : 79.0;
  const ttsSizeMb = 87.6; // Kokoro q8f16 (86.0 MB) + 3 voices (1.6 MB)
  const vadSizeMb = 0.6;
  const totalPackMb = Math.round((packSizeMb + ttsSizeMb + vadSizeMb) * 10) / 10;

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
              SolYield Offline AI Voice Interface
            </h1>
            <span className={`badge ${isOnline ? 'badge-amber' : 'badge-green'}`}>
              {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
              {isOnline
                ? 'Browser Online (Runtime Remote Models Disabled)'
                : 'Network Disconnected — 100% Local Inference Active'}
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            On-device Whisper ASR + Silero VAD + Kokoro-82M TTS (`q8f16`) + permissive CMUdict/G2P
            (Zero GPL / Zero Remote Calls)
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <label
              htmlFor="pack-select"
              style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}
            >
              ASR Model Pack (Switchable)
            </label>
            <select
              id="pack-select"
              className="select"
              style={{ width: 250, padding: '6px 10px', fontSize: 13 }}
              value={asrPackId}
              onChange={(e) => onChangePack(e.target.value as AsrModelPackId)}
            >
              <option value="whisper-base.en">
                Balanced: Whisper Base.en q8 (~75.4 MiB)
              </option>
              <option value="distil-small.en">
                High-Accuracy Accent: Distil-Small.en q8 (~166.7 MiB)
              </option>
              <option value="whisper-tiny.en">
                Lightweight (&lt;150MB total): Whisper Tiny.en q8 (~41.5 MiB)
              </option>
            </select>
          </div>
          <button
            className="btn btn-primary"
            onClick={onPreloadAll}
            disabled={Boolean(loadingStatus)}
            style={{ marginTop: 14 }}
          >
            <Cpu size={15} />
            {asrReady && ttsReady ? 'Engines Warmed' : 'Warm Up Offline Engines'}
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 12,
          paddingTop: 12,
          borderTop: '1px solid var(--border)',
          alignItems: 'center',
          fontSize: 12,
        }}
      >
        <span className={`badge ${asrReady ? 'badge-green' : 'badge-slate'}`}>
          {asrReady ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
          ASR ({asrPackId}): {asrReady ? `Ready [${asrBackend.toUpperCase()}] (cold ${asrColdStartMs ?? '—'} ms)` : 'On-demand'}
        </span>
        <span className={`badge ${ttsReady ? 'badge-green' : 'badge-slate'}`}>
          {ttsReady ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
          TTS (Kokoro-82M q8f16): {ttsReady ? `Ready [${ttsBackend.toUpperCase()}] (cold ${ttsColdStartMs ?? '—'} ms)` : 'On-demand'}
        </span>
        <span className={`badge ${totalPackMb <= 150 ? 'badge-green' : 'badge-slate'}`}>
          <HardDrive size={13} />
          Active Pack Footprint: {totalPackMb} MB (
          {totalPackMb <= 150 ? '<150 MB preferred' : '<300 MB reference'})
        </span>
        {heapMb !== null && (
          <span className="badge badge-slate">JS Heap Used: {heapMb} MB</span>
        )}
        {loadingStatus && (
          <span className="badge badge-amber">{loadingStatus}</span>
        )}
      </div>
    </div>
  );
};
