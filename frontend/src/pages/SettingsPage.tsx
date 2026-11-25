import { useState, useEffect, useCallback, useRef } from 'react';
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
  Upload,
  Trash2,
  Mic,
  Key,
  Search,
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
  fetchToolCredentialStatus,
  saveToolCredentials,
  deleteToolCredential,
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
  const [memoryBackend, setMemoryBackend] = useState(() => localStorage.getItem('oj-memory-backend') || 'auto');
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
    fetchSpeechHealth().then(setSpeechHealth).catch(() => setSpeechHealth({ available: false }));
    fetchTtsHealth().then(setTtsHealth).catch(() => setTtsHealth({ available: false }));
    getCloudKeyStatus().then(setCloudKeys).catch(() => {});
    getInferenceSource().then((s) => {
      setSrcKind(s.kind);
      if (s.kind === 'custom') {
        setCustomHost(s.host);
        setCustomModel(s.model);
        setCustomEngine(s.engine);
        setCustomKey(s.apiKey || '');
      }
    }).catch(() => {});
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
    const onFocus = () => { void refreshMemoryStatus(); };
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
    return () => { cancelled = true; };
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
              Tell Jarvis about yourself. This is saved to USER.md and injected into the assistant context so it persists across chats.
            </p>
            {profileLoading ? (
              <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Loading profile…</p>
            ) : (
              <>
                <textarea
                  value={profileContent}
                  onChange={(e) => setProfileContent(e.target.value)}
                  rows={8}
                  placeholder="Name, preferences, timezone, projects, how you like responses…"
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
                    style={{
                      background: 'var(--color-accent)',
                      color: '#0a0a0a',
                    }}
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
                style={{
                  color: healthy ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                }}
              >
                {healthy === null ? '…' : healthy ? 'Online' : 'Offline'}
              </span>
            </SettingRow>
            <SettingRow label="API URL" description="Set if backend runs on a different host or port">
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
            <SettingRow label="API key" description="Optional Bearer token for the backend">
              <input
                type="password"
                value={settings.apiKey || ''}
                onChange={(e) => {
                  updateSettings({ apiKey: e.target.value });
                  showSaved();
                }}
                placeholder="(optional)"
                className="text-xs rounded-md px-2 py-1.5 w-56 outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                }}
              />
            </SettingRow>
          </Section>

          <Section title="Inference source" icon={Cpu}>
            <SettingRow label="Source" description="Local Ollama or a custom OpenAI-compatible endpoint">
              <select
                value={srcKind}
                onChange={(e) => {
                  setSrcKind(e.target.value as InferenceSource['kind']);
                  setSrcMsg('');
                }}
                className="text-xs rounded-md px-2 py-1.5 outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                }}
              >
                <option value="ollama">Ollama (local)</option>
                <option value="custom">Custom endpoint</option>
              </select>
            </SettingRow>
            {srcKind === 'custom' && (
              <div className="flex flex-col gap-2 py-2">
                <input
                  type="text"
                  value={customHost}
                  onChange={(e) => setCustomHost(e.target.value)}
                  placeholder="Host URL"
                  className="text-xs rounded-md px-2 py-1.5 outline-none"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="Model name"
                  className="text-xs rounded-md px-2 py-1.5 outline-none"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  type="text"
                  value={customEngine}
                  onChange={(e) => setCustomEngine(e.target.value)}
                  placeholder="Engine (ollama, openai, …)"
                  className="text-xs rounded-md px-2 py-1.5 outline-none"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
                <input
                  type="password"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value)}
                  placeholder="API key (optional)"
                  className="text-xs rounded-md px-2 py-1.5 outline-none"
                  style={{ background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                />
              </div>
            )}
            <div className="flex items-center justify-between pt-2">
              <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{srcMsg}</span>
              <button
                type="button"
                onClick={applyInferenceSource}
                className="text-xs font-medium px-3 py-1.5 rounded-lg cursor-pointer"
                style={{ background: 'var(--color-accent)', color: '#0a0a0a' }}
              >
                Apply
              </button>
            </div>
          </Section>

          <Section title="Models" icon={Cpu}>
            <p className="text-xs mb-2" style={{ color: 'var(--color-text-secondary)' }}>
              Models available on the local Ollama instance.
            </p>
            <OllamaModelList />
          </Section>

          <Section title="Model Defaults" icon={Cpu}>
            <SettingRow label="Temperature" description={`Creativity: ${settings.temperature} (0 = focused, 2 = creative)`}>
              <input
                type="range"
                min="0"
                max="2"
                step="0.1"
                value={settings.temperature}
                onChange={(e) => { updateSettings({ temperature: parseFloat(e.target.value) }); showSaved(); }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
            <SettingRow label="Max tokens" description={`Reply length limit: ${settings.maxTokens}`}>
              <input
                type="range"
                min="256"
                max="32768"
                step="256"
                value={settings.maxTokens}
                onChange={(e) => { updateSettings({ maxTokens: parseInt(e.target.value, 10) }); showSaved(); }}
                className="w-32 cursor-pointer accent-[var(--color-accent)]"
              />
            </SettingRow>
          </Section>

          <Section title="API Keys" icon={Key}>
            <p className="text-xs mb-3" style={{ color: 'var(--color-text-secondary)' }}>
              Cloud provider keys (desktop app). Keys are stored securely on this machine.
            </p>
            {(['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY', 'OPENROUTER_API_KEY'] as const).map((keyName) => (
              <SettingRow
                key={keyName}
                label={keyName.replace('_API_KEY', '')}
                description={cloudKeys[keyName] ? 'Set' : 'Not set'}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={cloudKeyInputs[keyName] || ''}
                    onChange={(e) =>
                      setCloudKeyInputs((prev) => ({ ...prev, [keyName]: e.target.value }))
                    }
                    placeholder={cloudKeys[keyName] ? '••••••••' : 'Paste key'}
                    className="text-xs rounded-md px-2 py-1.5 w-40 outline-none"
                    style={{
                      background: 'var(--color-bg-secondary)',
                      border: '1px solid var(--color-border)',
                      color: 'var(--color-text)',
                    }}
                  />
                  <button
                    type="button"
                    className="text-xs px-2 py-1 rounded cursor-pointer"
                    style={{ background: 'var(--color-bg-tertiary)', color: 'var(--color-text)' }}
                    onClick={async () => {
                      const val = cloudKeyInputs[keyName];
                      if (!val) return;
                      try {
                        await saveCloudKey(keyName, val);
                        setCloudKeys((prev) => ({ ...prev, [keyName]: true }));
                        setCloudKeyInputs((prev) => ({ ...prev, [keyName]: '' }));
                        window.dispatchEvent(new Event(CLOUD_KEY_STATUS_CHANGED));
                        showSaved();
                      } catch (e: any) {
                        alert(e?.message || 'Failed to save key');
                      }
                    }}
                  >
                    Save
                  </button>
                </div>
              </SettingRow>
            ))}
          </Section>

          <Section title="Memory" icon={Brain}>
            <MemoryStatusRow status={memoryStatus} onRefresh={refreshMemoryStatus} />
            <SettingRow label="Enable memory" description="Inject relevant memories into chat context">
              <input
                type="checkbox"
                checked={memoryEnabled}
                onChange={(e) => {
                  setMemoryEnabled(e.target.checked);
                  persistMemoryLocal('oj-memory-enabled', e.target.checked ? '1' : '0');
                }}
              />
            </SettingRow>
            <SettingRow label="Top-K results" description="How many memory snippets to retrieve">
              <input
                type="number"
                min={1}
                max={20}
                value={memoryTopK}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMemoryTopK(v);
                  persistMemoryLocal('oj-memory-topk', String(v));
                }}
                className="text-xs rounded-md px-2 py-1 w-16 outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                }}
              />
            </SettingRow>
            <SettingRow label="Min score" description="Minimum similarity score (0–1)">
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={memoryMinScore}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMemoryMinScore(v);
                  persistMemoryLocal('oj-memory-minscore', String(v));
                }}
                className="text-xs rounded-md px-2 py-1 w-16 outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                }}
              />
            </SettingRow>
            <SettingRow label="Max tokens" description="Cap on memory tokens injected into prompts">
              <input
                type="number"
                min={100}
                max={8000}
                step={100}
                value={memoryMaxTokens}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMemoryMaxTokens(v);
                  persistMemoryLocal('oj-memory-maxtokens', String(v));
                }}
                className="text-xs rounded-md px-2 py-1 w-20 outline-none"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text)',
                }}
              />
            </SettingRow>
          </Section>

          <Section title="Speech" icon={Mic}>
            <SettingRow label="Speech-to-Text" description="Enable microphone input for voice dictation">
              <button
                type="button"
                onClick={() => { updateSettings({ speechEnabled: !settings.speechEnabled }); showSaved(); }}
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
                onClick={() => { updateSettings({ voiceOutputEnabled: !settings.voiceOutputEnabled }); showSaved(); }}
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
                onClick={() => { updateSettings({ voiceAutoplay: !settings.voiceAutoplay }); showSaved(); }}
                disabled={!settings.voiceOutputEnabled}
                className="relative w-11 h-6 rounded-full transition-colors"
                style={{
                  background: settings.voiceAutoplay && settings.voiceOutputEnabled ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                  opacity: settings.voiceOutputEnabled ? 1 : 0.4,
                  cursor: settings.voiceOutputEnabled ? 'pointer' : 'default',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform bg-white"
                  style={{
                    transform: settings.voiceAutoplay && settings.voiceOutputEnabled ? 'translateX(20px)' : 'translateX(0)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                />
              </button>
            </SettingRow>
            <SettingRow label="Voice backend" description="Backend and voice used for spoken replies">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    background: ttsHealth?.available ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  {ttsHealth === null
                    ? 'Checking...'
                    : ttsHealth.available
                      ? `${ttsHealth.backend || 'ready'}${ttsHealth.voice_id ? ` / ${ttsHealth.voice_id}` : ''}`
                      : 'Not configured'}
                </span>
              </div>
            </SettingRow>
            <SettingRow label="Mic backend" description="Requires Whisper, Deepgram, or another speech backend">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    background: speechHealth?.available ? 'var(--color-success)' : 'var(--color-text-tertiary)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  {speechHealth === null
                    ? 'Checking...'
                    : speechHealth.available
                      ? `Available${speechHealth.backend ? ` (${speechHealth.backend})` : ''}`
                      : 'Not configured'}
                </span>
              </div>
            </SettingRow>
            {speechHealth && !speechHealth.available && (
              <div className="text-xs mt-2 px-1" style={{ color: 'var(--color-text-tertiary)' }}>
                Set up a speech backend to use voice input. See the OpenJarvis docs for Whisper / Deepgram setup.
              </div>
            )}
          </Section>

          <Section title="Data" icon={Database}>
            <SettingRow label="Export conversations" description="Download a JSON backup of local chats">
              <button
                type="button"
                className="flex items-center gap-1.5 text-xs px-2 py-1 rounded cursor-pointer"
                style={{ background: 'var(--color-bg-tertiary)', color: 'var(--color-text)' }}
                onClick={() => {
                  try {
                    const raw = localStorage.getItem('openjarvis-conversations') || '[]';
                    const blob = new Blob([raw], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `jarvis-conversations-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  } catch {
                    alert('Export failed');
                  }
                }}
              >
                <Download size={13} /> Export
              </button>
            </SettingRow>
            <SettingRow label="Clear local data" description="Remove cached settings and conversations from this browser">
              <button
                type="button"
                className="flex items-center gap-1.5 text-xs px-2 py-1 rounded cursor-pointer"
                style={{ background: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}
                onClick={() => {
                  if (confirm('Clear local OpenJarvis data from this browser?')) {
                    Object.keys(localStorage)
                      .filter((k) => k.startsWith('openjarvis') || k.startsWith('oj-'))
                      .forEach((k) => localStorage.removeItem(k));
                    window.location.reload();
                  }
                }}
              >
                <Trash2 size={13} /> Clear
              </button>
            </SettingRow>
          </Section>

          {isTauri() && (
            <Section title="Updates" icon={Download}>
              <SettingRow label="Automatic updates" description="Check for desktop app updates on launch">
                <input
                  type="checkbox"
                  checked={autoUpdateEnabled}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    setAutoUpdateEnabled(enabled);
                    setAutoUpdateDisabled(!enabled);
                    showSaved();
                  }}
                />
              </SettingRow>
            </Section>
          )}

          <Section title="About" icon={Info}>
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              OpenJarvis — local-first AI assistant with Iron Man HUD.
            </p>
            <p className="text-xs mt-2" style={{ color: 'var(--color-text-tertiary)' }}>
              Profile, memory, and inference settings above control how Jarvis behaves across sessions.
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}
