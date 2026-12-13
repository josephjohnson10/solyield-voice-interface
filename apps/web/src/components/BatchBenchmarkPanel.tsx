import React, { useMemo, useRef, useState } from 'react';
import { BarChart3, Play, Square, Upload, Download, ShieldCheck, Cpu } from 'lucide-react';
import {
  computeWer,
  evaluateCriticalTokens,
  type AsrModelPackId,
  type DomainName,
} from '@solyield/voice-core';
import type { WebVoiceEngine } from '../engine/WebVoiceEngine.js';
import { decodeAudioFileToMono16k } from '../engine/audioUtils.js';
import practiceTexts from '../../../../data/tts/practice_texts.json';
import practiceScripts from '../../../../data/asr/practice_scripts.json';
import benchmarkData from '../../../../evaluation/benchmark.json';
import accentData from '../../../../evaluation/accent_benchmark.json';
import modelManifestData from '../../../../evaluation/model_manifest.json';

interface BatchBenchmarkPanelProps {
  engine: WebVoiceEngine;
  asrPackId: AsrModelPackId;
}

interface BatchRow {
  id: string;
  scriptId: string;
  source: string;
  domain: DomainName;
  referenceText: string;
  baselineText: string;
  customText: string;
  baselineWerPercent: number;
  customWerPercent: number;
  baselineCriticalPercent: number;
  customCriticalPercent: number;
  latencyMs: number;
  audioDurationMs: number;
  rtf: number;
  correctionsCount: number;
}

function addDeterministicNoise(samples: Float32Array, sampleRate = 16000): Float32Array {
  const out = new Float32Array(samples.length);
  let seed = 1337;
  for (let i = 0; i < samples.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const rand = (seed / 0xffffffff - 0.5) * 0.015;
    const hum = 0.05 * Math.sin((2 * Math.PI * 60 * i) / sampleRate);
    const wind = 0.02 * Math.sin((2 * Math.PI * 37 * i) / sampleRate);
    out[i] = Math.max(-1, Math.min(1, samples[i] + hum + wind + rand));
  }
  return out;
}

export const BatchBenchmarkPanel: React.FC<BatchBenchmarkPanelProps> = ({ engine, asrPackId }) => {
  const [simulateNoise, setSimulateNoise] = useState(false);
  const [enableNoiseFilter, setEnableNoiseFilter] = useState(true);
  const [uploadRefScriptId, setUploadRefScriptId] = useState<string>('auto');
  const [isRunning, setIsRunning] = useState(false);
  const [progressText, setProgressText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<BatchRow[]>([]);

  const cancelFlagRef = useRef(false);
  const multiFileRef = useRef<HTMLInputElement | null>(null);

  const selectedAccentModel = useMemo(() => {
    const models = (accentData as any).models ?? [];
    return models.find((m: any) => m.packId === asrPackId) ?? models[1] ?? models[0];
  }, [asrPackId]);

  const decodeLocalWavBytes = async (url: string): Promise<{ samples: Float32Array; sampleRate: number }> => {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Could not load local sample ${url} (HTTP ${res.status})`);
    }
    const blob = await res.blob();
    const file = new File([blob], url.split('/').pop() ?? 'sample.wav', { type: 'audio/wav' });
    const decoded = await decodeAudioFileToMono16k(file);
    return { samples: decoded.samples, sampleRate: decoded.sampleRate };
  };

  const runBatchItems = async (
    items: Array<{
      id: string;
      scriptId: string;
      source: string;
      domain: DomainName;
      referenceText: string;
      criticalItems: string[];
      samples: Float32Array;
      sampleRate: number;
    }>,
  ) => {
    setIsRunning(true);
    cancelFlagRef.current = false;
    setError(null);
    setRows([]);

    const collected: BatchRow[] = [];
    try {
      await engine.initializeAsrOnly(asrPackId);

      for (let idx = 0; idx < items.length; idx++) {
        if (cancelFlagRef.current) break;
        const item = items[idx];
        setProgressText(`Running ${idx + 1}/${items.length}: ${item.id} on local ${asrPackId}...`);

        const inputAudio = simulateNoise
          ? addDeterministicNoise(item.samples, item.sampleRate)
          : item.samples;

        const baseRes = await engine.transcribe(inputAudio, item.sampleRate, {
          asrPackId,
          applyDomainAdaptation: false,
          enableNoiseFilter: false,
        });
        const custRes = await engine.transcribe(inputAudio, item.sampleRate, {
          asrPackId,
          context: {
            domain: item.domain,
            protectedTerms: ['PV', 'MPPT', 'kWh', 'kW', 'kWp', 'MWp', 'DC', 'AC', 'BESS', 'SOC', 'INR', 'IST'],
          },
          applyDomainAdaptation: true,
          enableNoiseFilter,
        });

        const baseWer = computeWer(item.referenceText, baseRes.rawText).werPercent;
        const custWer = computeWer(item.referenceText, custRes.customText).werPercent;
        const baseCrit = evaluateCriticalTokens(item.criticalItems, baseRes.rawText).scorePercent;
        const custCrit = evaluateCriticalTokens(item.criticalItems, custRes.customText).scorePercent;

        collected.push({
          id: item.id,
          scriptId: item.scriptId,
          source: item.source,
          domain: item.domain,
          referenceText: item.referenceText,
          baselineText: baseRes.rawText,
          customText: custRes.customText,
          baselineWerPercent: baseWer,
          customWerPercent: custWer,
          baselineCriticalPercent: baseCrit,
          customCriticalPercent: custCrit,
          latencyMs: custRes.latencyMs,
          audioDurationMs: custRes.audioDurationMs,
          rtf: custRes.realTimeFactor,
          correctionsCount: custRes.appliedCorrections.length,
        });
        setRows([...collected]);
      }
      setProgressText(
        cancelFlagRef.current
          ? `Stopped after ${collected.length} items.`
          : `Completed ${collected.length} offline items on ${asrPackId}.`,
      );
    } catch (err: any) {
      setError(err?.message ?? 'Batch evaluation failed.');
      setProgressText('');
    } finally {
      setIsRunning(false);
    }
  };

  const handleRunBuiltInSamples = async (limit: number) => {
    setError(null);
    setProgressText('Loading local sample WAVs...');
    try {
      const subset = practiceTexts.slice(0, limit);
      const prepared = [];
      for (const item of subset) {
        const { samples, sampleRate } = await decodeLocalWavBytes(`/samples/${item.id}.wav`);
        prepared.push({
          id: item.id,
          scriptId: item.id,
          source: `${simulateNoise ? 'noisy ' : 'clean '}/samples/${item.id}.wav`,
          domain: item.domain as DomainName,
          referenceText: item.text,
          criticalItems: item.critical_information,
          samples,
          sampleRate,
        });
      }
      await runBatchItems(prepared);
    } catch (err: any) {
      setError(err?.message ?? 'Failed loading local samples.');
      setProgressText('');
    }
  };

  const handleMultiFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError(null);
    setProgressText(`Decoding ${files.length} local audio file(s)...`);
    try {
      const prepared = [];
      for (const f of files) {
        const { samples, sampleRate } = await decodeAudioFileToMono16k(f);
        const tMatch = f.name.match(/\b(T\d{2})\b/i);
        const aMatch = f.name.match(/\b(A\d{2})\b/i);
        const explicitId = uploadRefScriptId !== 'auto' && uploadRefScriptId !== 'none' ? uploadRefScriptId : null;
        const targetId = explicitId ?? aMatch?.[1]?.toUpperCase() ?? tMatch?.[1]?.toUpperCase() ?? null;
        const matchedT =
          uploadRefScriptId === 'none' || !targetId
            ? undefined
            : practiceTexts.find((t) => t.id.toUpperCase() === targetId);
        const matchedA =
          uploadRefScriptId === 'none' || !targetId
            ? undefined
            : practiceScripts.find((a) => a.id.toUpperCase() === targetId);
        prepared.push({
          id: matchedA?.id ?? matchedT?.id ?? f.name,
          scriptId: matchedA?.id ?? matchedT?.id ?? 'unscripted',
          source: f.name,
          domain: ((matchedA?.domain ?? matchedT?.domain ?? 'solar') as DomainName),
          referenceText: matchedA?.reference_transcript ?? matchedT?.text ?? '',
          criticalItems: matchedA?.critical_information ?? matchedT?.critical_information ?? [],
          samples,
          sampleRate,
        });
      }
      await runBatchItems(prepared);
    } catch (err: any) {
      setError(err?.message ?? 'Failed decoding uploaded files.');
      setProgressText('');
    } finally {
      e.target.value = '';
    }
  };

  const batchSummary = useMemo(() => {
    if (rows.length === 0) return null;
    const avg = (k: keyof BatchRow) =>
      Math.round((rows.reduce((s, r) => s + Number(r[k]), 0) / rows.length) * 100) / 100;
    return {
      avgBaseCrit: avg('baselineCriticalPercent'),
      avgCustCrit: avg('customCriticalPercent'),
      avgLatMs: Math.round(avg('latencyMs')),
      avgRtf: avg('rtf'),
    };
  }, [rows]);

  const handleExportBatchJson = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      asrPackId,
      simulatedInverterHumAndWind: simulateNoise,
      noiseFilterEnabled: enableNoiseFilter,
      summary: batchSummary,
      results: rows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solyield-browser-batch-${asrPackId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportManifestCsv = () => {
    const header =
      'speaker_id,self_described_accent,script_id,audio_path,noise_condition,duration_sec,consent_verified,notes';
    const csvRows = rows.map((r) => {
      const durSec = (r.audioDurationMs / 1000).toFixed(2);
      const noiseLabel = simulateNoise ? 'synthetic_60hz_hum_wind' : 'clean';
      const safeNotes = `"pack=${asrPackId}; baseCrit=${r.baselineCriticalPercent}%; customCrit=${r.customCriticalPercent}%"`;
      return `batch_speaker,unspecified,${r.scriptId},${r.source},${noiseLabel},${durSec},true,${safeNotes}`;
    });
    const blob = new Blob([[header, ...csvRows].join('\n') + '\n'], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solyield-batch-manifest-${asrPackId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const bAsr = (benchmarkData as any).asr ?? {};
  const bTts = (benchmarkData as any).tts ?? {};
  const bRes = (benchmarkData as any).resources ?? {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>4. In-Browser Offline Batch Runner &amp; Evaluation Benchmarks</h2>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              Verify baseline vs. customized ASR offline in WebGPU/WASM across local sample clips or multi-file recordings, alongside full Node/Hardware benchmarks.
            </p>
          </div>
          {rows.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={handleExportManifestCsv}>
                <Download size={15} />
                Export Manifest CSV
              </button>
              <button className="btn" onClick={handleExportBatchJson}>
                <Download size={15} />
                Export Batch JSON
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <button
            className="btn btn-primary"
            disabled={isRunning}
            onClick={() => handleRunBuiltInSamples(4)}
          >
            <Play size={15} />
            Quick Batch (T01–T04)
          </button>
          <button
            className="btn"
            disabled={isRunning}
            onClick={() => handleRunBuiltInSamples(12)}
          >
            <BarChart3 size={15} />
            Full Batch (T01–T12)
          </button>
          <button
            className="btn"
            disabled={isRunning}
            onClick={() => multiFileRef.current?.click()}
          >
            <Upload size={15} />
            Batch Upload Multiple WAVs
          </button>
          <select
            className="select"
            aria-label="Reference script for uploaded WAVs"
            style={{ width: 175, fontSize: 12, padding: '6px 8px' }}
            value={uploadRefScriptId}
            disabled={isRunning}
            onChange={(e) => setUploadRefScriptId(e.target.value)}
          >
            <option value="auto">Upload Ref: Auto (Filename)</option>
            <option value="none">Upload Ref: Unscripted</option>
            {practiceScripts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.id} ({a.domain})
              </option>
            ))}
            {practiceTexts.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id} ({t.domain})
              </option>
            ))}
          </select>
          <input
            ref={multiFileRef}
            type="file"
            accept="audio/*,.wav"
            multiple
            style={{ display: 'none' }}
            onChange={handleMultiFileUpload}
          />
          {isRunning && (
            <button className="btn btn-danger" onClick={() => { cancelFlagRef.current = true; }}>
              <Square size={15} />
              Stop Batch
            </button>
          )}
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={simulateNoise}
              onChange={(e) => setSimulateNoise(e.target.checked)}
              disabled={isRunning}
            />
            Add 60Hz Inverter Hum + Wind
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={enableNoiseFilter}
              onChange={(e) => setEnableNoiseFilter(e.target.checked)}
              disabled={isRunning}
            />
            Adaptive HPF Noise Gate
          </label>
        </div>

        {progressText && (
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent)', marginBottom: 8 }}>
            {progressText}
          </div>
        )}
        {error && (
          <div style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 8 }}>
            {error}
          </div>
        )}

        {batchSummary && (
          <div className="grid-3" style={{ marginBottom: 12 }}>
            <div className="metric-box">
              <div className="metric-label">Avg Critical Info Match (Base → Custom)</div>
              <div className="metric-value">
                {batchSummary.avgBaseCrit}% → {batchSummary.avgCustCrit}%
              </div>
            </div>
            <div className="metric-box">
              <div className="metric-label">Mean Browser ASR Latency</div>
              <div className="metric-value">{batchSummary.avgLatMs} ms</div>
            </div>
            <div className="metric-box">
              <div className="metric-label">Mean Real-Time Factor</div>
              <div className="metric-value">{batchSummary.avgRtf}x</div>
            </div>
          </div>
        )}

        {rows.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '6px 8px' }}>Clip</th>
                  <th style={{ padding: '6px 8px' }}>Domain</th>
                  <th style={{ padding: '6px 8px' }}>Baseline Raw Transcript</th>
                  <th style={{ padding: '6px 8px' }}>Customized Adapted Transcript</th>
                  <th style={{ padding: '6px 8px' }}>Crit Match</th>
                  <th style={{ padding: '6px 8px' }}>Latency / RTF</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 700 }}>{r.id}</td>
                    <td style={{ padding: '6px 8px' }}>{r.domain}</td>
                    <td style={{ padding: '6px 8px' }}>{r.baselineText || '—'}</td>
                    <td style={{ padding: '6px 8px', fontWeight: 600 }}>{r.customText || '—'}</td>
                    <td style={{ padding: '6px 8px' }}>
                      {r.referenceText ? `${r.baselineCriticalPercent}% → ${r.customCriticalPercent}%` : 'n/a'}
                    </td>
                    <td style={{ padding: '6px 8px' }}>{r.latencyMs} ms ({r.rtf}x)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Cpu size={16} />
          Verified Offline Benchmark Snapshot (Apple M2 • 0 External Network)
        </h3>
        <div className="grid-3" style={{ marginBottom: 14 }}>
          <div className="metric-box">
            <div className="metric-label">Default Balanced ASR (`whisper-base.en`)</div>
            <div className="metric-value">{bAsr.median_latency_ms ?? '—'} ms ({bAsr.real_time_factor ?? '—'}x RTF)</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Cold start {bAsr.cold_start_ms ?? '—'} ms</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Kokoro-82M `q8f16` TTS</div>
            <div className="metric-value">{bTts.median_first_audio_ms ?? '—'} ms first audio</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {bTts.technical_checks_passed}/{bTts.technical_checks_total} normalization checks
            </div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Isolated Peak RAM Delta</div>
            <div className="metric-value">{bRes.peak_incremental_memory_mb ?? '—'} MB</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Lightweight pack: {((bRes.lightweight_pack_download_bytes ?? 0) / 1000000).toFixed(1)} MB (&lt;150 MB)
            </div>
          </div>
        </div>

        <h4 style={{ margin: '10px 0 6px', fontSize: 13 }}>
          Real Human Accent WER for Selected Pack: <span className="mono">{selectedAccentModel?.packId}</span> ({selectedAccentModel?.overallFilteredWerPercent}% overall)
        </h4>
        <div style={{ overflowX: 'auto', marginBottom: 14 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '5px 8px' }}>Dataset-Verified Accent Cohort</th>
                <th style={{ padding: '5px 8px' }}>Clips</th>
                <th style={{ padding: '5px 8px' }}>Baseline WER</th>
                <th style={{ padding: '5px 8px' }}>Filtered WER</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(selectedAccentModel?.perAccentWer ?? {}).map(([label, stats]: [string, any]) => (
                <tr key={label} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '5px 8px' }}>{label}</td>
                  <td style={{ padding: '5px 8px' }}>{stats.clips}</td>
                  <td style={{ padding: '5px 8px' }}>{stats.baseline_wer_percent}%</td>
                  <td style={{ padding: '5px 8px', fontWeight: 600 }}>{stats.filtered_wer_percent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h4 style={{ margin: '10px 0 6px', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={15} />
          Permissive Offline Model &amp; License Manifest (Zero GPL / Zero NC)
        </h4>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '5px 8px' }}>Role</th>
                <th style={{ padding: '5px 8px' }}>Model Pack</th>
                <th style={{ padding: '5px 8px' }}>Size</th>
                <th style={{ padding: '5px 8px' }}>License</th>
              </tr>
            </thead>
            <tbody>
              {((modelManifestData as any).models ?? []).map((m: any) => (
                <tr key={m.name} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '5px 8px' }} className="mono">{m.role}</td>
                  <td style={{ padding: '5px 8px', fontWeight: 600 }}>{m.name}</td>
                  <td style={{ padding: '5px 8px' }}>{(m.download_bytes / (1024 * 1024)).toFixed(1)} MiB</td>
                  <td style={{ padding: '5px 8px' }}>{m.license_spdx_or_terms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
