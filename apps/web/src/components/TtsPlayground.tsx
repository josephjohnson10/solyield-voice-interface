import React, { useMemo, useState } from 'react';
import { Volume2, Square, Download } from 'lucide-react';
import {
  normalizeTextForSpeech,
  phonemizeEnglishToKokoroIpa,
  type AudioResult,
  type DomainName,
} from '@solyield/voice-core';
import type { WebVoiceEngine } from '../engine/WebVoiceEngine.js';
import { encodeWavBlob } from '../engine/audioUtils.js';
import practiceTexts from '../../../../data/tts/practice_texts.json';
import normCases from '../../../../data/domain/normalization_cases.json';

interface TtsPlaygroundProps {
  engine: WebVoiceEngine;
}

export const TtsPlayground: React.FC<TtsPlaygroundProps> = ({ engine }) => {
  const [text, setText] = useState(
    'Inverter 3 reported alarm 039. The plant generated 125.4 kWh yesterday. Do not restart until a qualified technician clears the fault.',
  );
  const [domain, setDomain] = useState<DomainName>('solar');
  const [voice, setVoice] = useState('af_heart');
  const [speed, setSpeed] = useState(1.0);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<AudioResult | null>(null);
  const [firstAudioMs, setFirstAudioMs] = useState<number | null>(null);

  const liveNorm = useMemo(() => normalizeTextForSpeech(text, { domain }), [text, domain]);
  const liveIpa = useMemo(
    () => phonemizeEnglishToKokoroIpa(liveNorm.normalizedText, { british: voice.startsWith('b') }),
    [liveNorm.normalizedText, voice],
  );

  const handleSynthesize = async () => {
    setError(null);
    setIsSynthesizing(true);
    setFirstAudioMs(null);
    try {
      setIsPlaying(true);
      const res = await engine.speakStreaming(text, {
        voice,
        speed,
        domain,
        onChunk: (chunk) => {
          if (chunk.chunkIndex === 0) {
            setFirstAudioMs(chunk.elapsedMs);
          }
        },
        onPlaybackEnded: () => setIsPlaying(false),
      });
      setLastResult(res);
    } catch (err: any) {
      setIsPlaying(false);
      if (err?.message !== 'Synthesis cancelled') {
        setError(err?.message ?? 'TTS synthesis failed.');
      }
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleCancel = () => {
    engine.cancel();
    setIsSynthesizing(false);
    setIsPlaying(false);
  };

  const handleDownloadWav = () => {
    if (!lastResult) return;
    const blob = encodeWavBlob(lastResult.audio, lastResult.sampleRate);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solyield-tts-${voice}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Offline TTS & Technical Normalization</h2>
          <select
            className="select"
            style={{ width: 290, fontSize: 13 }}
            value=""
            onChange={(e) => {
              const val = e.target.value;
              const tItem = practiceTexts.find((t) => t.id === val);
              if (tItem) {
                setText(tItem.text);
                setDomain(tItem.domain as DomainName);
                return;
              }
              const nItem = normCases.find((n) => n.id === val);
              if (nItem) setText(nItem.input);
            }}
          >
            <option value="">Load practice text or normalization test...</option>
            <optgroup label="Practice Texts (T01–T12)">
              {practiceTexts.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} ({t.domain}): {t.text.slice(0, 42)}...
                </option>
              ))}
            </optgroup>
            <optgroup label="Normalization Cases (N01–N18)">
              {normCases.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.id}: {n.input}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <textarea
          className="textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Enter arbitrary unseen English text (numbers, units, IDs, Markdown, currency, negations)..."
        />

        <div className="grid-3" style={{ marginTop: 12, marginBottom: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Domain Context
            </label>
            <select
              className="select"
              value={domain}
              onChange={(e) => setDomain(e.target.value as DomainName)}
            >
              <option value="solar">solar</option>
              <option value="battery">battery</option>
              <option value="electrical">electrical</option>
              <option value="service">service</option>
              <option value="billing">billing</option>
              <option value="general">general</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Kokoro-82M Voice (Apache-2.0)
            </label>
            <select
              className="select"
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
            >
              <option value="af_heart">af_heart — US English Female</option>
              <option value="bf_emma">bf_emma — UK English Female</option>
              <option value="bm_george">bm_george — UK English Male</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Speaking Speed: {speed.toFixed(2)}x
            </label>
            <input
              type="range"
              min="0.75"
              max="1.4"
              step="0.05"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              style={{ width: '100%', marginTop: 8 }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            className="btn btn-primary"
            onClick={handleSynthesize}
            disabled={!text.trim() || isSynthesizing}
          >
            <Volume2 size={15} />
            {isSynthesizing ? 'Synthesizing...' : 'Synthesize & Speak Locally'}
          </button>

          <button
            className="btn btn-danger"
            onClick={handleCancel}
            disabled={!isSynthesizing && !isPlaying}
          >
            <Square size={15} />
            Stop / Cancel
          </button>

          <button
            className="btn"
            onClick={() => lastResult && engine.playBuffer(lastResult.audio, lastResult.sampleRate)}
            disabled={!lastResult || isSynthesizing}
          >
            <Volume2 size={15} />
            Replay Audio
          </button>

          <button className="btn" onClick={handleDownloadWav} disabled={!lastResult}>
            <Download size={15} />
            Export WAV (24 kHz)
          </button>
        </div>

        {error && (
          <div className="badge badge-red" style={{ marginTop: 10, borderRadius: 8, padding: '8px 12px' }}>
            {error}
          </div>
        )}
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Normalized Spoken Text Preview</h3>
          <div className="card-muted" style={{ fontSize: 14, minHeight: 68 }}>
            {liveNorm.normalizedText || '—'}
          </div>
          {liveNorm.appliedRules.length > 0 && (
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
              Rules: {Array.from(new Set(liveNorm.appliedRules)).join(', ')}
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>
            Permissive CMUdict + G2P IPA Phonemes (Zero GPL)
          </h3>
          <div className="card-muted mono" style={{ fontSize: 13, minHeight: 68 }}>
            {liveIpa || '—'}
          </div>
        </div>
      </div>

      {(firstAudioMs !== null || lastResult) && (
        <div className="grid-3">
          <div className="metric-box">
            <div className="metric-label">Time to First Audible Chunk</div>
            <div className="metric-value">{firstAudioMs ?? lastResult?.timeToFirstAudioMs ?? '—'} ms</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Total Synthesis Time</div>
            <div className="metric-value">{lastResult?.totalSynthesisMs ?? '—'} ms</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Generated Audio Duration</div>
            <div className="metric-value">
              {lastResult ? `${(lastResult.durationMs / 1000).toFixed(2)} s (${lastResult.chunksCount} ${lastResult.chunksCount === 1 ? 'chunk' : 'chunks'})` : '—'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
