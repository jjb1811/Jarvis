import { useState, useEffect, useCallback } from 'react';
import {
  Palette,
  Globe,
  Cpu,
  Database,
  Info,
  Check,
  Sun,
  Moon,
  Monitor,
  Download,
  Trash2,
  Mic,
  Key,
  Brain,
  RefreshCw,
  User,
} from 'lucide-react';
import { useAppStore, type ThemeMode } from '../lib/store';
import {
  checkHealth,
  fetchSpeechHealth,
  fetchTtsHealth,
  getMemoryStats,
  getInferenceSource,
  setInferenceSource,
  getCloudKeyStatus,
  saveCloudKey,
  isTauri,
  getUserProfile,
  saveUserProfile,
  type InferenceSource,
  type MemoryStats,
} from '../lib/api';
import { isAutoUpdateDisabled, setAutoUpdateDisabled } from '../components/Desktop/UpdateChecker';

const CLOUD_KEY_STATUS_CHANGED = 'openjarvis-cloud-key-status-changed';

function OllamaModelList() {
  const [models, setModels] = useState<Array<{ name: string; size: number }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('http://127.0.0.1:11434/api/tags')
      .then((r) => r.json())
      .then((data) => setModels((data.models || []).map((m: any) => ({ name: m.name, size: m.size }))))
      .catch(() => setModels([]))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Loading models…</p>;
  }
  if (models.length === 0) {
    return (
      <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
        No Ollama models found. Install models with{' '}
        <code className="px-1 rounded" style={{ background: 'var(--color-bg-tertiary)' }}>{'ollama pull <model>'}</code>
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5 mt-1">
      {models.map((m) => (
        <li
          key={m.name}
          className="flex items-center justify-between text-xs px-2 py-1.5 rounded-lg"
          style={{ background: 'var(--color-bg-secondary)' }}
        >
          <span style={{ color: 'var(--color-text)' }}>{m.name}</span>
          <span style={{ color: 'var(--color-text-tertiary)' }}>
            {(m.size / 1e9).toFixed(1)} GB
          </span>
        </li>
      ))}
    </ul>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon?: typeof Palette; children: React.ReactNode }) {
  return (
    <div
      className="rounded-xl p-5"
      style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
    >
      <h3 className="text-sm font-semibold mb-4 flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
        {Icon && <Icon size={15} style={{ color: 'var(--color-accent)' }} />}
        {title}
      </h3>
      {children}
    </div>
  );
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="flex items-center justify-between py-3 gap-4"
      style={{ borderBottom: '1px solid var(--color-border-subtle)' }}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm" style={{ color: 'var(--color-text)' }}>
          {label}
        </div>
        {description && (
          <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const themeOptions: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

type MemoryStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; stats: MemoryStats }
  | { kind: 'error'; message: string };

export function MemoryStatusRow({
  status,
  onRefresh,
}: {
  status: MemoryStatus;
  onRefresh?: () => void;
}) {
  const description =
    status.kind === 'loading'
      ? 'Checking…'
      : status.kind === 'error'
        ? status.message || 'Memory is not configured'
        : status.stats.entries === 0
          ? `Backend: ${status.stats.backend} · no entries yet`
          : `Backend: ${status.stats.backend} · ${status.stats.entries} entries`;

  return (
    <SettingRow label="Memory status" description={description}>
      <div className="flex items-center gap-2">
        {status.kind === 'ready' && (
          <span
            className="text-xs px-2 py-0.5 rounded-full"
            style={{
              background: 'var(--color-accent-subtle)',
              color: 'var(--color-success)',
            }}
          >
            Ready
          </span>
        )}
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="p-1 rounded cursor-pointer"
            style={{ color: 'var(--color-text-tertiary)' }}
            title="Refresh"
          >
            <RefreshCw size={13} />
          </button>
        )}
      </div>
    </SettingRow>
  );
}

function browserSttAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

function browserTtsAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const serverInfo = useAppStore((s) => s.serverInfo);
  const [healthy, setHealthy] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  const [speechHealth, setSpeechHealth] = useState<{ available: boolean; backend?: string } | null>(null);
  const [ttsHealth, setTtsHealth] = useState<{ available: boolean; backend?: string; voice_id?: string } | null>(null);

  const [memoryStatus, setMemoryStatus] = useState<MemoryStatus>({ kind: 'loading' });
  const [memoryEnabled, setMemoryEnabled] = useState(() => localStorage.getItem('oj-memory-enabled') !== '0');
  const [memoryTopK, setMemoryTopK] = useState(() => Number(localStorage.getItem('oj-memory-topk') || '5'));
  const [memoryMinScore, setMemoryMinScore] = useState(() => Number(localStorage.getItem('oj-memory-minscore') || '0.3'));
  const [memoryMaxTokens, setMemoryMaxTokens] = useState(() => Number(localStorage.getItem('oj-memory-maxtokens') || '1500'));

  const [srcKind, setSrcKind] = useState<InferenceSource['kind']>('ollama');
  const [customHost, setCustomHost] = useState('http://127.0.0.1:11434');
  const [customModel, setCustomModel] = useState('');
  const [customEngine, setCustomEngine] = useState('ollama');
  const [customKey, setCustomKey] = useState('');
  const [srcMsg, setSrcMsg] = useState('');

  const [profileContent, setProfileContent] = useState('');
  const [profilePath, setProfilePath] = useState('');
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');

  const [cloudKeys, setCloudKeys] = useState<Record<string, boolean>>({});
  const [cloudKeyInputs, setCloudKeyInputs] = useState<Record<string, string>>({});

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(() => !isAutoUpdateDisabled());

  const showSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  useEffect(() => {
    checkHealth().then(setHealthy).catch(() => setHealthy(false));

    fetchSpeechHealth()
      .then((h) => {
        if (h.available) setSpeechHealth(h);
        else if (browserSttAvailable()) setSpeechHealth({ available: true, backend: 'browser' });
        else setSpeechHealth({ available: false });
      })
      .catch(() => {
        setSpeechHealth(
          browserSttAvailable()
            ? { available: true, backend: 'browser' }
            : { available: false },
        );
      });

    fetchTtsHealth()
      .then((h) => {
        if (h.available) setTtsHealth(h);
        else if (browserTtsAvailable()) setTtsHealth({ available: true, backend: 'browser' });
        else setTtsHealth({ available: false });
      })
      .catch(() => {
        setTtsHealth(
          browserTtsAvailable()
            ? { available: true, backend: 'browser' }
            : { available: false },
        );
      });

    getCloudKeyStatus().then(setCloudKeys).catch(() => {});
    getInferenceSource()
      .then((s) => {
        setSrcKind(s.kind);
        if (s.kind === 'custom') {
          setCustomHost(s.host);
          setCustomModel(s.model);
          setCustomEngine(s.engine);
          setCustomKey(s.apiKey || '');
        }
      })
      .catch(() => {});
  }, []);

  const refreshMemoryStatus = useCallback(async () => {
    setMemoryStatus({ kind: 'loading' });
    try {
      const stats = await getMemoryStats();
      setMemoryStatus({ kind: 'ready', stats });
    } catch (e: any) {
      setMemoryStatus({ kind: 'error', message: e?.message || 'Unavailable' });
    }
  }, []);

  useEffect(() => {
    void refreshMemoryStatus();
    const onFocus = () => {
      void refreshMemoryStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshMemoryStatus, settings.apiUrl]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setProfileLoading(true);
      try {
        const p = await getUserProfile();
        if (!cancelled) {
          setProfileContent(p.content || '');
          setProfilePath(p.path || '');
        }
      } catch {
        if (!cancelled) setProfileContent('');
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveProfile = async () => {
    setProfileSaving(true);
    setProfileMsg('');
    try {
      const r = await saveUserProfile(profileContent);
      setProfilePath(r.path || profilePath);
      setProfileMsg('Saved — Jarvis will use this in future chats.');
      showSaved();
    } catch (e: any) {
      setProfileMsg(e?.message || 'Failed to save');
    } finally {
      setProfileSaving(false);
    }
  };

  const applyInferenceSource = async () => {
    setSrcMsg('');
    try {
      if (srcKind === 'custom') {
        await setInferenceSource({
          kind: 'custom',
          host: customHost,
          model: customModel,
          engine: customEngine,
          apiKey: customKey || undefined,
        });
      } else {
        await setInferenceSource({ kind: 'ollama' });
      }
      setSrcMsg('Inference source updated.');
      showSaved();
    } catch (e: any) {
      setSrcMsg(e?.message || 'Failed to update');
    }
  };

  const persistMemoryLocal = (key: string, value: string) => {
    localStorage.setItem(key, value);
    showSaved();
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-10">
      <div className="max-w-2xl mx-auto">
        <header className="mb-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>
              Settings
            </h1>
            {saved && (
              <span
                className="flex items-center gap-1 text-xs px-2 py-1 rounded-full"
                style={{
                  background: 'var(--color-accent-subtle)',
                  color: 'var(--color-success)',
                }}
              >
                <Check size={12} /> Saved
              </span>
            )}
          </div>
          <p className="text-sm mt-2" style={{ color: 'var(--color-text-secondary)' }}>
            Appearance, profile, connection, model defaults, memory, and speech.
          </p>
        </header>

        <div className="flex flex-col gap-4">
          <Section title="Appearance" icon={Palette}>
            <SettingRow label="Theme" description="Choose how OpenJarvis looks">
              <div
                className="flex gap-1 p-0.5 rounded-lg"
                style={{ background: 'var(--color-bg-secondary)' }}
              >
                {themeOptions.map((opt) => {
                  const isActive = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => {
                        updateSettings({ theme: opt.value });
                        showSaved();
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                      style={{
                        background: isActive ? 'var(--color-surface)' : 'transparent',
                        color: isActive ? 'var(--color-text)' : 'var(--color-text-tertiary)',
                      }}
                    >
                      <opt.icon size={14} />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </SettingRow>
          </Section>

          <Section title="About You" icon={User}>
            <p className="text-xs mb-3" style={{ color: 'var(--color-text-secondary)' }}>
              Tell Jarvis about yourself. Saved to USER.md and injected into chat context.
            </p>
            {profileLoading ? (
              <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Loading profile…</p>
            ) : (
              <>
                <textarea
                  value={profileContent}
                  onChange={(e) => setProfileContent(e.target.value)}
                  rows={8}
                  placeholder="Name, preferences, timezone, projects…"
                  className="w-full text-sm rounded-lg px-3 py-2 outline-none resize-y"
                  style={{
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-text)',
                  }}
                />
                <div className="flex items-center justify-between mt-2 gap-3">
                  <span className="text-[11px] truncate" style={{ color: 'var(--color-text-tertiary)' }}>
                    {profilePath || '~/.openjarvis/USER.md'}
                  </span>
                  <button
                    type="button"
                    onClick={saveProfile}
                    disabled={profileSaving}
                    className="text-xs font-medium px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--color-accent)', color: '#0a0a0a' }}
                  >
                    {profileSaving ? 'Saving…' : 'Save profile'}
                  </button>
                </div>
                {profileMsg && (
                  <p className="text-xs mt-2" style={{ color: 'var(--color-text-secondary)' }}>
                    {profileMsg}
                  </p>
                )}
              </>
            )}
          </Section>

          <Section title="Connection" icon={Globe}>
            <SettingRow
              label="Server status"
              description={
                serverInfo
                  ? `${serverInfo.engine || 'engine'} / ${serverInfo.model || 'model'}`
                  : 'Checking…'
              }
            >
              <span
                className="text-xs"
                style={{ color: healthy ? 'var(--color-success)' : 'var(--color-text-tertiary)' }}
              >
                {healthy === null ? '…' : healthy ? 'Online' : 'Offline'}
              </span>
            </SettingRow>
            <SettingRow label="API URL" description="Backend host if not default">
              <input
                type="text"
                value={settings.apiUrl || ''}
                onChange={(e) => {
                  updateSettings({ apiUrl: e.target.value });
                  showSaved();
                }}
                placeholder="http://127.0.0.1:8000"
                className="text-xs rounded-md px-2 py-1.5 w-56 outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                }}
              />
            </SettingRow>
          </Section>

          <Section title="Model Defaults" icon={Cpu}>
            <SettingRow
              label="Temperature"
              description={`Creativity: ${settings.temperature} (0 = focused, 2 = creative)`}
            >
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={settings.temperature}
                onChange={(e) => {
                  updateSettings({ temperature: parseFloat(e.target.value) });
                  showSaved();
                }}
                className="w-40"
              />
            </SettingRow>
            <SettingRow label="Max tokens" description={`Reply length limit: ${settings.maxTokens}`}>
              <input
                type="range"
                min={256}
                max={8192}
                step={256}
                value={settings.maxTokens}
                onChange={(e) => {
                  updateSettings({ maxTokens: parseInt(e.target.value, 10) });
                  showSaved();
                }}
                className="w-40"
              />
            </SettingRow>
          </Section>

          <Section title="Speech" icon={Mic}>
            <SettingRow label="Speech-to-Text" description="Enable microphone input for voice dictation">
              <button
                type="button"
                onClick={() => {
                  updateSettings({ speechEnabled: !settings.speechEnabled });
                  showSaved();
                }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: settings.speechEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.speechEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Text-to-Speech" description="Show a read-aloud button on assistant replies">
              <button
                type="button"
                onClick={() => {
                  updateSettings({ voiceOutputEnabled: !settings.voiceOutputEnabled });
                  showSaved();
                }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: settings.voiceOutputEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.voiceOutputEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Auto-play voice" description="Automatically speak each assistant reply">
              <button
                type="button"
                onClick={() => {
                  updateSettings({ voiceAutoplay: !settings.voiceAutoplay });
                  showSaved();
                }}
                disabled={!settings.voiceOutputEnabled}
                className="relative w-11 h-6 rounded-full transition-colors"
                style={{
                  background:
                    settings.voiceAutoplay && settings.voiceOutputEnabled
                      ? 'var(--color-accent)'
                      : 'var(--color-bg-tertiary)',
                  opacity: settings.voiceOutputEnabled ? 1 : 0.4,
                  cursor: settings.voiceOutputEnabled ? 'pointer' : 'default',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform:
                      settings.voiceAutoplay && settings.voiceOutputEnabled
                        ? 'translateX(20px)'
                        : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow
              label="Speaking speed"
              description={`Voice rate: ${Number(settings.voiceSpeed ?? 1).toFixed(2)}x (lower = slower)`}
            >
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={settings.voiceSpeed ?? 1}
                onChange={(e) => {
                  updateSettings({ voiceSpeed: parseFloat(e.target.value) });
                  showSaved();
                }}
                disabled={!settings.voiceOutputEnabled}
                className="w-40"
                style={{ opacity: settings.voiceOutputEnabled ? 1 : 0.4 }}
              />
            </SettingRow>
            <SettingRow label="Voice backend" description="Server TTS when available, otherwise browser speech">
              <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                {ttsHealth?.available
                  ? ttsHealth.backend === 'browser'
                    ? 'Browser (built-in)'
                    : `${ttsHealth.backend || 'server'}${ttsHealth.voice_id ? ` / ${ttsHealth.voice_id}` : ''}`
                  : 'Not configured'}
              </div>
            </SettingRow>
            <SettingRow label="Speech input backend" description="Server STT when available, otherwise browser recognition">
              <div className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                {speechHealth?.available
                  ? speechHealth.backend === 'browser'
                    ? 'Browser (built-in)'
                    : speechHealth.backend || 'server'
                  : 'Not configured'}
              </div>
            </SettingRow>
          </Section>

          <Section title="Memory" icon={Brain}>
            <MemoryStatusRow status={memoryStatus} onRefresh={refreshMemoryStatus} />
            <SettingRow label="Use memory in chat" description="Inject retrieved memories into prompts">
              <button
                type="button"
                onClick={() => {
                  const next = !memoryEnabled;
                  setMemoryEnabled(next);
                  persistMemoryLocal('oj-memory-enabled', next ? '1' : '0');
                }}
                className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                style={{
                  background: memoryEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: memoryEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Top-K results" description={`Retrieve ${memoryTopK} memories per query`}>
              <input
                type="range"
                min={1}
                max={20}
                step={1}
                value={memoryTopK}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setMemoryTopK(v);
                  persistMemoryLocal('oj-memory-topk', String(v));
                }}
                className="w-40"
              />
            </SettingRow>
            <SettingRow label="Min score" description={`Relevance threshold: ${memoryMinScore}`}>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={memoryMinScore}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setMemoryMinScore(v);
                  persistMemoryLocal('oj-memory-minscore', String(v));
                }}
                className="w-40"
              />
            </SettingRow>
            <SettingRow label="Max memory tokens" description={`Budget: ${memoryMaxTokens} tokens`}>
              <input
                type="range"
                min={200}
                max={4000}
                step={100}
                value={memoryMaxTokens}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setMemoryMaxTokens(v);
                  persistMemoryLocal('oj-memory-maxtokens', String(v));
                }}
                className="w-40"
              />
            </SettingRow>
          </Section>

          <Section title="Models" icon={Download}>
            <p className="text-xs mb-2" style={{ color: 'var(--color-text-secondary)' }}>
              Local Ollama models on this machine.
            </p>
            <OllamaModelList />
          </Section>

          <Section title="About" icon={Info}>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              OpenJarvis / Jarvis desktop UI. Voice speed controls Piper and browser TTS rate.
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}
