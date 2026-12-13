import React, { useMemo, useState } from 'react';
import { Mic, Volume2, MessageSquare, BarChart3 } from 'lucide-react';
import type { AsrModelPackId, DomainName } from '@solyield/voice-core';
import { WebVoiceEngine } from './engine/WebVoiceEngine.js';
import { ModelManagerBar } from './components/ModelManagerBar.js';
import { AsrPlayground } from './components/AsrPlayground.js';
import { TtsPlayground } from './components/TtsPlayground.js';
import { MockAgentChat } from './components/MockAgentChat.js';
import { BatchBenchmarkPanel } from './components/BatchBenchmarkPanel.js';

type TabId = 'asr' | 'tts' | 'agent' | 'batch';

export const App: React.FC = () => {
  const engine = useMemo(() => new WebVoiceEngine(), []);
  const [activeTab, setActiveTab] = useState<TabId>('asr');
  const [asrPackId, setAsrPackId] = useState<AsrModelPackId>('whisper-base.en');
  const [asrReady, setAsrReady] = useState(false);
  const [ttsReady, setTtsReady] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState<string | null>(null);
  const [asrColdStartMs, setAsrColdStartMs] = useState<number | null>(null);
  const [ttsColdStartMs, setTtsColdStartMs] = useState<number | null>(null);
  const [asrBackend, setAsrBackend] = useState<'webgpu' | 'wasm'>('wasm');
  const [ttsBackend, setTtsBackend] = useState<'webgpu' | 'wasm'>('wasm');

  const [handoffText, setHandoffText] = useState<string | undefined>(undefined);
  const [handoffDomain, setHandoffDomain] = useState<DomainName | undefined>(undefined);

  const handleWarmupAll = async () => {
    setLoadingStatus(`Loading local offline ${asrPackId} + Kokoro-82M q8f16...`);
    try {
      const asrInit = await engine.initializeAsrOnly(asrPackId);
      setAsrReady(true);
      setAsrBackend(asrInit.backend);
      if (asrInit.coldStartMs > 0) setAsrColdStartMs(asrInit.coldStartMs);

      const ttsInit = await engine.initializeTtsOnly('af_heart');
      setTtsReady(true);
      setTtsBackend(ttsInit.backend);
      if (ttsInit.coldStartMs > 0) setTtsColdStartMs(ttsInit.coldStartMs);
      setLoadingStatus(null);
    } catch (err: any) {
      setLoadingStatus(`Error loading offline models: ${err?.message ?? String(err)}`);
    }
  };

  const handleSwitchPack = async (nextPack: AsrModelPackId) => {
    setAsrPackId(nextPack);
    setAsrReady(false);
    setLoadingStatus(`Switching offline ASR pack to ${nextPack}...`);
    try {
      const asrInit = await engine.initializeAsrOnly(nextPack);
      setAsrReady(true);
      setAsrBackend(asrInit.backend);
      if (asrInit.coldStartMs > 0) setAsrColdStartMs(asrInit.coldStartMs);
      setLoadingStatus(null);
    } catch (err: any) {
      setLoadingStatus(`Failed switching pack: ${err?.message ?? String(err)}`);
    }
  };

  return (
    <div className="app-shell">
      <ModelManagerBar
        asrPackId={asrPackId}
        onChangePack={handleSwitchPack}
        asrReady={asrReady}
        ttsReady={ttsReady}
        asrBackend={asrBackend}
        ttsBackend={ttsBackend}
        loadingStatus={loadingStatus}
        asrColdStartMs={asrColdStartMs ?? engine.asrColdStartMs}
        ttsColdStartMs={ttsColdStartMs ?? engine.ttsColdStartMs}
        onPreloadAll={handleWarmupAll}
      />

      <div className="tabs">
        <button
          className={`tab ${activeTab === 'asr' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('asr')}
        >
          <Mic size={16} />
          1. ASR Playground
        </button>
        <button
          className={`tab ${activeTab === 'tts' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('tts')}
        >
          <Volume2 size={16} />
          2. TTS & Normalization Playground
        </button>
        <button
          className={`tab ${activeTab === 'agent' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('agent')}
        >
          <MessageSquare size={16} />
          3. Push-to-Talk Mock Agent
        </button>
        <button
          className={`tab ${activeTab === 'batch' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('batch')}
        >
          <BarChart3 size={16} />
          4. Batch &amp; Evaluations
        </button>
      </div>

      <div style={{ display: activeTab === 'asr' ? 'block' : 'none' }}>
        <AsrPlayground
          engine={engine}
          asrPackId={asrPackId}
          onSendToMockAgent={(text, domain) => {
            setHandoffText(text);
            setHandoffDomain(domain);
            setActiveTab('agent');
          }}
        />
      </div>

      <div style={{ display: activeTab === 'tts' ? 'block' : 'none' }}>
        <TtsPlayground engine={engine} />
      </div>

      <div style={{ display: activeTab === 'agent' ? 'block' : 'none' }}>
        <MockAgentChat
          engine={engine}
          asrPackId={asrPackId}
          handoffText={handoffText}
          handoffDomain={handoffDomain}
        />
      </div>

      <div style={{ display: activeTab === 'batch' ? 'block' : 'none' }}>
        <BatchBenchmarkPanel engine={engine} asrPackId={asrPackId} />
      </div>
    </div>
  );
};
