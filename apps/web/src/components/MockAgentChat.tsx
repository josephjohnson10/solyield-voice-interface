import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Square, Send, RotateCcw, VolumeX, Upload } from 'lucide-react';
import {
  LocalMockAgent,
  MOCK_SCENARIOS,
  type AsrModelPackId,
  type DomainName,
} from '@solyield/voice-core';
import type { WebVoiceEngine } from '../engine/WebVoiceEngine.js';
import { decodeAudioFileToMono16k, MicrophoneRecorder } from '../engine/audioUtils.js';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  normalizedText?: string;
  meta?: string;
}

interface MockAgentChatProps {
  engine: WebVoiceEngine;
  asrPackId: AsrModelPackId;
  handoffText?: string;
  handoffDomain?: DomainName;
}

export const MockAgentChat: React.FC<MockAgentChatProps> = ({
  engine,
  asrPackId,
  handoffText,
  handoffDomain,
}) => {
  const agent = useMemo(() => new LocalMockAgent(), []);
  const [sessionId, setSessionId] = useState(() => `session-${Date.now()}`);
  const [scenarioId, setScenarioId] = useState<string>('auto');
  const [domain, setDomain] = useState<DomainName>(handoffDomain ?? 'solar');
  const [voice, setVoice] = useState('af_heart');

  const [isRecording, setIsRecording] = useState(false);
  const [status, setStatus] = useState<string>('Ready — Hold or click Mic to speak');
  const [rawTranscript, setRawTranscript] = useState<string>('');
  const [editableDraft, setEditableDraft] = useState<string>(handoffText ?? '');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatTurn[]>([]);

  const recorderRef = useRef<MicrophoneRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const transcribeSamples = async (samples: Float32Array, sampleRate: number) => {
    setIsBusy(true);
    setStatus('Transcribing offline with local Whisper...');
    try {
      const res = await engine.transcribe(samples, sampleRate, {
        asrPackId,
        context: { domain, protectedTerms: ['PV', 'MPPT', 'kWh', 'kW', 'DC', 'AC', 'BESS', 'SOC'] },
        applyDomainAdaptation: true,
      });
      if (res.isSilence) {
        setStatus('No speech detected — please speak closer to the microphone or upload clear speech.');
        setRawTranscript('');
      } else {
        setRawTranscript(res.rawText);
        setEditableDraft(res.customText);
        setStatus(`Transcribed in ${res.latencyMs} ms — review/confirm before sending`);
      }
    } catch (err: any) {
      setError(err?.message ?? 'Transcription failed.');
      setStatus('Error during transcription');
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const { samples, sampleRate } = await decodeAudioFileToMono16k(file);
      await transcribeSamples(samples, sampleRate);
    } catch (err: any) {
      setError(`Could not decode audio file "${file.name}": ${err?.message ?? String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  useEffect(() => {
    if (handoffText) {
      setEditableDraft(handoffText);
      setRawTranscript(handoffText);
    }
    if (handoffDomain) setDomain(handoffDomain);
  }, [handoffText, handoffDomain]);

  const handleToggleMic = async () => {
    setError(null);
    if (!isRecording) {
      try {
        const rec = new MicrophoneRecorder();
        recorderRef.current = rec;
        await rec.start();
        setIsRecording(true);
        setStatus('Recording field audio... Click again to transcribe');
      } catch (err: any) {
        setError(err?.message ?? 'Microphone access failed.');
      }
    } else {
      setIsRecording(false);
      try {
        const { samples, sampleRate } = await recorderRef.current!.stop();
        await transcribeSamples(samples, sampleRate);
      } catch (err: any) {
        setError(err?.message ?? 'Microphone processing failed.');
        setStatus('Error during transcription');
      }
    }
  };

  const handleConfirmAndSend = async () => {
    const message = editableDraft.trim();
    if (!message) {
      setError('Confirm or enter a non-empty message before sending.');
      return;
    }

    setError(null);
    setIsBusy(true);
    setStatus('Querying local mock agent & synthesizing spoken reply...');
    try {
      const userTurn: ChatTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: message,
        meta: rawTranscript && rawTranscript !== message ? `Raw ASR: "${rawTranscript}"` : undefined,
      };
      setHistory((prev) => [...prev, userTurn]);
      setEditableDraft('');
      setRawTranscript('');

      const reply = await agent.sendMessage({
        sessionId,
        message,
        scenarioId: scenarioId === 'auto' ? undefined : scenarioId,
      });

      const ttsRes = await engine.speakStreaming(reply.response, {
        voice,
        domain,
      });

      const assistantTurn: ChatTurn = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: reply.response,
        normalizedText: ttsRes.normalizedText,
        meta: `Scenario ${reply.scenarioId} Turn ${reply.turnIndex} • First audio ${ttsRes.timeToFirstAudioMs} ms • Total ${ttsRes.totalSynthesisMs} ms`,
      };
      setHistory((prev) => [...prev, assistantTurn]);
      setStatus('Spoken response generated offline — ready for follow-up turn');
    } catch (err: any) {
      if (err?.message !== 'Synthesis cancelled') {
        setError(err?.message ?? 'Conversation turn failed.');
      }
      setStatus('Ready');
    } finally {
      setIsBusy(false);
    }
  };

  const handleReset = () => {
    engine.cancel();
    agent.resetSession(sessionId);
    setSessionId(`session-${Date.now()}`);
    setHistory([]);
    setRawTranscript('');
    setEditableDraft('');
    setError(null);
    setStatus('Session reset — ready');
  };

  const selectedScenario = MOCK_SCENARIOS.find((s) => s.id === scenarioId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>Push-to-Talk Two-Turn Mock Agent</h2>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              Speech → Offline ASR → Transcript Confirmation → Local Mock Agent → Technical Normalization → Offline TTS
            </p>
          </div>
          <button className="btn" onClick={handleReset}>
            <RotateCcw size={15} />
            Reset Session
          </button>
        </div>

        <div className="grid-3" style={{ marginTop: 14, marginBottom: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Mock Agent Scenario
            </label>
            <select
              className="select"
              value={scenarioId}
              onChange={(e) => {
                const next = e.target.value;
                setScenarioId(next);
                const found = MOCK_SCENARIOS.find((s) => s.id === next);
                if (found) setDomain(found.domain as DomainName);
              }}
            >
              <option value="auto">Auto-detect from transcript</option>
              {MOCK_SCENARIOS.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.id} ({sc.domain}) — {sc.turns[0].user_example}
                </option>
              ))}
            </select>
          </div>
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
              <option value="electrical">electrical</option>
              <option value="battery">battery</option>
              <option value="service">service</option>
              <option value="billing">billing</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              Assistant Voice
            </label>
            <select className="select" value={voice} onChange={(e) => setVoice(e.target.value)}>
              <option value="af_heart">af_heart (US Female)</option>
              <option value="bf_emma">bf_emma (UK Female)</option>
              <option value="bm_george">bm_george (UK Male)</option>
            </select>
          </div>
        </div>

        {selectedScenario && (
          <div className="card-muted" style={{ fontSize: 12, marginBottom: 14 }}>
            <strong>Suggested 2-turn prompts for {selectedScenario.id}:</strong>{' '}
            1) "{selectedScenario.turns[0].user_example}" → 2) "{selectedScenario.turns[1].user_example}"
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <button
            className={`btn ${isRecording ? 'btn-recording' : 'btn-primary'}`}
            onClick={handleToggleMic}
            disabled={isBusy}
          >
            {isRecording ? <Square size={15} /> : <Mic size={15} />}
            {isRecording ? 'Stop Recording' : 'Push to Talk (Speak)'}
          </button>

          <button
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRecording || isBusy}
          >
            <Upload size={15} />
            Upload Audio (WAV)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav"
            style={{ display: 'none' }}
            onChange={handleFileUpload}
          />

          <button className="btn btn-danger" onClick={() => engine.cancel()}>
            <VolumeX size={15} />
            Stop Speech
          </button>

          {selectedScenario && (
            <button
              className="btn"
              onClick={() => {
                const idx = Math.min(Math.floor(history.length / 2), selectedScenario.turns.length - 1);
                setEditableDraft(selectedScenario.turns[idx].user_example);
                setRawTranscript('');
              }}
            >
              Fill Turn {Math.min(Math.floor(history.length / 2) + 1, 2)} Text
            </button>
          )}
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
          Status: <strong>{status}</strong>
        </div>

        {rawTranscript && (
          <div style={{ fontSize: 12, marginBottom: 6, color: 'var(--text-muted)' }}>
            <strong>Automatic ASR output:</strong> <span className="mono">{rawTranscript}</span>
          </div>
        )}

        <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
          Confirm or Edit Transcript Before Sending
        </label>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <textarea
            className="textarea"
            style={{ minHeight: 64 }}
            value={editableDraft}
            onChange={(e) => setEditableDraft(e.target.value)}
            placeholder="Speak via Push-to-Talk or type/edit your message..."
          />
          <button
            className="btn btn-primary"
            style={{ height: 64, whiteSpace: 'nowrap' }}
            disabled={!editableDraft.trim() || isBusy || isRecording}
            onClick={handleConfirmAndSend}
          >
            <Send size={15} />
            Confirm & Send
          </button>
        </div>

        {error && (
          <div className="badge badge-red" style={{ marginTop: 10, borderRadius: 8, padding: '8px 12px' }}>
            {error}
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Conversation History</h3>
        {history.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            No turns yet. Record a question or load a scenario prompt above to start a 2-turn offline exchange.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {history.map((item) => (
              <div
                key={item.id}
                className="card-muted"
                style={{
                  borderLeft: `4px solid ${item.role === 'user' ? '#0f766e' : '#0f172a'}`,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase' }}>
                  {item.role === 'user' ? 'Field Technician' : 'SolYield Local Assistant'}
                </div>
                <div style={{ fontSize: 14, marginTop: 4 }}>{item.text}</div>
                {item.normalizedText && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    <strong>Spoken form:</strong> {item.normalizedText}
                  </div>
                )}
                {item.meta && (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{item.meta}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
