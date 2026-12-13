import React, { useRef, useState } from 'react';
import { Mic, Square, Upload, VolumeX, Play, Check, AlertCircle, Download } from 'lucide-react';
import {
  computeWer,
  evaluateCriticalTokens,
  type AsrModelPackId,
  type DomainContext,
  type DomainName,
  type TranscriptResult,
} from '@solyield/voice-core';
import type { WebVoiceEngine } from '../engine/WebVoiceEngine.js';
import { decodeAudioFileToMono16k, encodeWavBlob, MicrophoneRecorder } from '../engine/audioUtils.js';
import practiceScripts from '../../../../data/asr/practice_scripts.json';

interface AsrPlaygroundProps {
  engine: WebVoiceEngine;
  asrPackId: AsrModelPackId;
  onSendToMockAgent?: (editedTranscript: string, domain: DomainName) => void;
}

export const AsrPlayground: React.FC<AsrPlaygroundProps> = ({
  engine,
  asrPackId,
  onSendToMockAgent,
}) => {
  const [domain, setDomain] = useState<DomainName>('solar');
  const [protectedTermsInput, setProtectedTermsInput] = useState('PV, MPPT, kWh, kW, DC, AC, BESS, SOC');
  const [customHintsInput, setCustomHintsInput] = useState('m p p t=MPPT\nb e s s=BESS');
  const [enableNoiseFilter, setEnableNoiseFilter] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [audioBuffer, setAudioBuffer] = useState<Float32Array | null>(null);
  const [audioSourceLabel, setAudioSourceLabel] = useState<string>('None');
  const [baselineResult, setBaselineResult] = useState<TranscriptResult | null>(null);
  const [customResult, setCustomResult] = useState<TranscriptResult | null>(null);
  const [manualCorrected, setManualCorrected] = useState('');
  const [selectedScriptId, setSelectedScriptId] = useState<string>('');
  const [speakerPseudonym, setSpeakerPseudonym] = useState('speaker_01');
  const [selfDescribedAccent, setSelfDescribedAccent] = useState('');
  const [noiseCondition, setNoiseCondition] = useState('quiet');
  const [consentToUse, setConsentToUse] = useState(true);

  const recorderRef = useRef<MicrophoneRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const buildContext = (): DomainContext => {
    const protectedTerms = protectedTermsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const customAbbreviations: Record<string, string> = {};
    for (const line of customHintsInput.split('\n')) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k && v) customAbbreviations[k] = v;
      }
    }
    return { domain, protectedTerms, customAbbreviations };
  };

  const runBothOnAudio = async (samples: Float32Array, sampleRate: number) => {
    setIsBusy(true);
    setError(null);
    try {
      const ctx = buildContext();
      // 1) Baseline (unmodified Whisper, no domain prompt or noise filter)
      const base = await engine.transcribe(samples, sampleRate, {
        asrPackId,
        applyDomainAdaptation: false,
        enableNoiseFilter: false,
      });
      // 2) Customized (80Hz high-pass + noise gate + prompt conditioning + context-gated domain processor)
      const cust = await engine.transcribe(samples, sampleRate, {
        asrPackId,
        context: ctx,
        applyDomainAdaptation: true,
        enableNoiseFilter,
      });
      setBaselineResult(base);
      setCustomResult(cust);
      // Display raw automatic output separately; seed manual edit field only as starting draft
      setManualCorrected(cust.customText);
    } catch (err: any) {
      setError(err?.message ?? 'ASR transcription failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleMic = async () => {
    setError(null);
    if (!isRecording) {
      try {
        const rec = new MicrophoneRecorder();
        recorderRef.current = rec;
        await rec.start((rms) => setMicLevel(Math.min(1, rms * 8)));
        setIsRecording(true);
      } catch (err: any) {
        setError(err?.message ?? 'Could not access microphone.');
      }
    } else {
      setIsRecording(false);
      setMicLevel(0);
      try {
        const { samples, sampleRate, durationMs } = await recorderRef.current!.stop();
        setAudioBuffer(samples);
        setAudioSourceLabel(`Microphone capture (${(durationMs / 1000).toFixed(2)} s)`);
        await runBothOnAudio(samples, sampleRate);
      } catch (err: any) {
        setError(err?.message ?? 'Failed to process recorded audio.');
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const { samples, sampleRate, durationMs } = await decodeAudioFileToMono16k(file);
      setAudioBuffer(samples);
      setAudioSourceLabel(`File: ${file.name} (${(durationMs / 1000).toFixed(2)} s)`);
      await runBothOnAudio(samples, sampleRate);
    } catch (err: any) {
      setError(`Could not decode audio file "${file.name}": ${err?.message ?? String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleTestSilence = async () => {
    const silence = new Float32Array(16000 * 2);
    setAudioBuffer(silence);
    setAudioSourceLabel('Synthetic 2.0s digital silence test');
    await runBothOnAudio(silence, 16000);
  };

  const handleTestInvalid = async () => {
    const corrupt = new Float32Array([0.1, Number.NaN, -0.1]);
    setAudioBuffer(corrupt);
    setAudioSourceLabel('Invalid NaN audio guard test');
    await runBothOnAudio(corrupt, 16000);
  };

  const handleMixFieldNoise = async () => {
    if (!audioBuffer || audioBuffer.length === 0) return;
    const noisy = new Float32Array(audioBuffer.length);
    for (let i = 0; i < audioBuffer.length; i++) {
      // 60 Hz inverter hum + wind/broadband ambient noise
      const hum = 0.04 * Math.sin((2 * Math.PI * 60 * i) / 16000);
      const wind = 0.015 * Math.sin((2 * Math.PI * 37 * i) / 16000);
      const hiss = (Math.random() - 0.5) * 0.012;
      noisy[i] = Math.max(-1, Math.min(1, audioBuffer[i] + hum + wind + hiss));
    }
    setAudioBuffer(noisy);
    setNoiseCondition('simulated_60hz_hum_wind');
    setAudioSourceLabel(`${audioSourceLabel} + Simulated 60Hz Inverter Hum & Wind Noise`);
    await runBothOnAudio(noisy, 16000);
  };

  const handleExportRecordingAndManifest = () => {
    if (!audioBuffer || audioBuffer.length === 0) return;
    const clipId = `${selectedScriptId || 'clip'}_${Date.now()}`;
    const wavBlob = encodeWavBlob(audioBuffer, 16000);
    const wavUrl = URL.createObjectURL(wavBlob);
    const aWav = document.createElement('a');
    aWav.href = wavUrl;
    aWav.download = `${clipId}.wav`;
    aWav.click();
    URL.revokeObjectURL(wavUrl);

    const csvEscape = (v: string | number | boolean) => `"${String(v).replace(/"/g, '""')}"`;
    const durationSec = (audioBuffer.length / 16000).toFixed(2);
    const refTranscript = manualCorrected.trim() || selectedScript?.reference_transcript || customResult?.rawText || '';
    const header =
      'clip_id,file_path,script_id,speaker_pseudonym,self_described_accent_optional,consent_to_use,sample_rate_hz,duration_seconds,noise_condition,actual_reference_transcript';
    const row = [
      clipId,
      `recordings/${clipId}.wav`,
      selectedScriptId || 'unseen',
      speakerPseudonym || 'anonymous',
      selfDescribedAccent,
      consentToUse ? 'yes' : 'no',
      16000,
      durationSec,
      noiseCondition,
      refTranscript,
    ]
      .map(csvEscape)
      .join(',');

    const csvBlob = new Blob([`${header}\n${row}\n`], { type: 'text/csv;charset=utf-8' });
    const csvUrl = URL.createObjectURL(csvBlob);
    const aCsv = document.createElement('a');
    aCsv.href = csvUrl;
    aCsv.download = `${clipId}_manifest.csv`;
    aCsv.click();
    URL.revokeObjectURL(csvUrl);
  };

  const selectedScript = practiceScripts.find((s) => s.id === selectedScriptId);
  const baseWer =
    selectedScript && baselineResult && !baselineResult.isSilence
      ? computeWer(selectedScript.reference_transcript, baselineResult.rawText)
      : null;
  const custWer =
    selectedScript && customResult && !customResult.isSilence
      ? computeWer(selectedScript.reference_transcript, customResult.customText)
      : null;
  const baseCrit =
    selectedScript && baselineResult
      ? evaluateCriticalTokens(selectedScript.critical_information, baselineResult.rawText)
      : null;
  const custCrit =
    selectedScript && customResult
      ? evaluateCriticalTokens(selectedScript.critical_information, customResult.customText)
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>1. Audio Capture & Domain Context</h2>

        <div className="grid-3" style={{ marginBottom: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Active Context Domain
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
              <option value="general">general (non-technical guard)</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Protected Terms (comma-separated)
            </label>
            <input
              className="input"
              value={protectedTermsInput}
              onChange={(e) => setProtectedTermsInput(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Optional Reference Script (Evaluation Only)
            </label>
            <select
              className="select"
              value={selectedScriptId}
              onChange={(e) => setSelectedScriptId(e.target.value)}
            >
              <option value="">None (unseen speech)</option>
              {practiceScripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} ({s.domain}) — {s.scenario}
                </option>
              ))}
            </select>
          </div>
        </div>

        <details style={{ marginBottom: 14 }}>
          <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}>
            Edit Custom Glossary Biasing Rules (key=value per line)
          </summary>
          <textarea
            className="textarea mono"
            style={{ marginTop: 8, minHeight: 68, fontSize: 12 }}
            value={customHintsInput}
            onChange={(e) => setCustomHintsInput(e.target.value)}
          />
        </details>

        {selectedScript && (
          <div className="card-muted" style={{ marginBottom: 14, fontSize: 13 }}>
            <strong>Read-Aloud Reference ({selectedScript.id}):</strong> "{selectedScript.read_aloud_text}"
            <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
              <strong>Critical Checks:</strong> {selectedScript.critical_information.join(' • ')} —{' '}
              <em>{selectedScript.meaning_check}</em>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button
            className={`btn ${isRecording ? 'btn-recording' : 'btn-primary'}`}
            onClick={handleToggleMic}
            disabled={isBusy}
          >
            {isRecording ? <Square size={15} /> : <Mic size={15} />}
            {isRecording ? 'Stop & Transcribe' : 'Record Microphone'}
          </button>

          <button
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRecording || isBusy}
          >
            <Upload size={15} />
            Upload Audio (WAV / MP3 / M4A)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />

          <button
            className="btn"
            onClick={() => audioBuffer && runBothOnAudio(audioBuffer, 16000)}
            disabled={!audioBuffer || isRecording || isBusy}
          >
            <Play size={15} />
            Re-run Baseline vs Custom
          </button>

          <button className="btn" onClick={handleTestSilence} disabled={isRecording || isBusy}>
            <VolumeX size={15} />
            Test Silence Guard
          </button>
          <button className="btn" onClick={handleTestInvalid} disabled={isRecording || isBusy}>
            <AlertCircle size={15} />
            Test Invalid Audio
          </button>

          <button
            className="btn"
            onClick={handleMixFieldNoise}
            disabled={!audioBuffer || isRecording || isBusy}
          >
            Simulate Inverter/Wind Noise
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={enableNoiseFilter}
              onChange={(e) => setEnableNoiseFilter(e.target.checked)}
            />
            80 Hz Noise Filter
          </label>

          <button
            className="btn"
            onClick={handleExportRecordingAndManifest}
            disabled={!audioBuffer || audioBuffer.length === 0}
          >
            <Download size={15} />
            Export WAV &amp; Manifest CSV
          </button>
        </div>

        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
            Speaker Consent &amp; Manifest Metadata (for recording_manifest_template.csv)
          </summary>
          <div className="grid-3" style={{ marginTop: 8 }}>
            <input
              className="input"
              placeholder="Speaker pseudonym (e.g. speaker_01)"
              value={speakerPseudonym}
              onChange={(e) => setSpeakerPseudonym(e.target.value)}
            />
            <input
              className="input"
              placeholder="Self-described accent (optional)"
              value={selfDescribedAccent}
              onChange={(e) => setSelfDescribedAccent(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <select
                className="select"
                value={noiseCondition}
                onChange={(e) => setNoiseCondition(e.target.value)}
              >
                <option value="quiet">quiet</option>
                <option value="safe_background_noise">safe_background_noise</option>
                <option value="simulated_60hz_hum_wind">simulated_60hz_hum_wind</option>
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={consentToUse}
                  onChange={(e) => setConsentToUse(e.target.checked)}
                />
                Consent
              </label>
            </div>
          </div>
        </details>

        {isRecording && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Recording live 16 kHz mono audio...
            </div>
            <div style={{ height: 8, background: '#e2e8f0', borderRadius: 99, overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${Math.round(micLevel * 100)}%`,
                  background: '#dc2626',
                  transition: 'width 60ms linear',
                }}
              />
            </div>
          </div>
        )}

        <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          Active Audio Source: <strong>{audioSourceLabel}</strong>
          {isBusy && ' — Running local offline ASR inference...'}
        </div>

        {error && (
          <div className="badge badge-red" style={{ marginTop: 10, borderRadius: 8, padding: '8px 12px' }}>
            {error}
          </div>
        )}
      </div>

      {(baselineResult || customResult) && (
        <div className="grid-2">
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Baseline ASR (Unmodified)</h3>
              {baselineResult && (
                <span className="badge badge-slate">
                  {baselineResult.latencyMs} ms • RTF {baselineResult.realTimeFactor}
                </span>
              )}
            </div>
            <div className="card-muted mono" style={{ minHeight: 74, fontSize: 13 }}>
              {baselineResult?.isSilence ? (
                <span style={{ color: 'var(--amber)' }}>
                  [No speech detected — silence/invalid guard prevented hallucination]
                </span>
              ) : (
                baselineResult?.rawText || '—'
              )}
            </div>
            {baseWer && (
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                WER: <strong>{baseWer.werPercent}%</strong> (S:{baseWer.substitutions} D:{baseWer.deletions} I:{baseWer.insertions}) • Critical Tokens:{' '}
                <strong>{baseCrit?.scorePercent}%</strong>
              </div>
            )}
          </div>

          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Customized ASR (Prompt + Domain Context)</h3>
              {customResult && (
                <span className="badge badge-green">
                  {customResult.latencyMs} ms • RTF {customResult.realTimeFactor}
                </span>
              )}
            </div>
            <div className="card-muted mono" style={{ minHeight: 74, fontSize: 13 }}>
              {customResult?.isSilence ? (
                <span style={{ color: 'var(--amber)' }}>
                  [No speech detected: {customResult.uncertaintyFlags.join(', ')}]
                </span>
              ) : (
                customResult?.customText || '—'
              )}
            </div>
            {customResult && customResult.appliedCorrections.length > 0 && (
              <div style={{ marginTop: 8, fontSize: 12 }}>
                <strong>Applied Adaptations:</strong>{' '}
                {customResult.appliedCorrections.map((c, idx) => (
                  <span key={idx} className="badge badge-green" style={{ marginRight: 6 }}>
                    {c.from} → {c.to}
                  </span>
                ))}
              </div>
            )}
            {custWer && (
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                WER: <strong>{custWer.werPercent}%</strong> • Critical Tokens:{' '}
                <strong>{custCrit?.scorePercent}%</strong>
                {custCrit?.missed.length ? ` (Missed: ${custCrit.missed.join(', ')})` : ''}
              </div>
            )}
          </div>
        </div>
      )}

      {customResult && (
        <div className="card">
          <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>
            Manual Review & Editable Transcript (Kept Separate from Automatic ASR Metrics)
          </h3>
          <textarea
            className="textarea"
            value={manualCorrected}
            onChange={(e) => setManualCorrected(e.target.value)}
            placeholder="Review or edit the automatic transcript before sending to the agent..."
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              VAD Speech Ratio: {customResult.vadSpeechRatio} | Duration: {customResult.audioDurationMs} ms
              {customResult.uncertaintyFlags.length > 0 &&
                ` | Flags: ${customResult.uncertaintyFlags.join(', ')}`}
            </span>
            {onSendToMockAgent && (
              <button
                className="btn btn-primary"
                disabled={!manualCorrected.trim()}
                onClick={() => onSendToMockAgent(manualCorrected, domain)}
              >
                <Check size={15} />
                Send Confirmed Transcript to Mock Agent
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
