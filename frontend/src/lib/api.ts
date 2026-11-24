import type { ModelInfo, SavingsData, ServerInfo } from '../types';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export const isTauri = () => typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

export type CloudKeyStatus = Record<string, boolean>;

/** Agent shape used by store, SystemPulse, Agents page */
export interface ManagedAgent {
  id: string;
  name: string;
  agent_type?: string;
  config?: Record<string, unknown>;
  status: 'idle' | 'running' | 'paused' | 'error' | 'archived' | 'needs_attention' | 'budget_exceeded' | 'stalled' | string;
  summary_memory?: string;
  created_at?: number;
  updated_at?: number;
  total_runs?: number;
  total_cost?: number;
  total_tokens?: number;
  last_run_at?: number | null;
  budget?: number;
  learning_enabled?: boolean;
  current_activity?: string;
  description?: string;
  enabled?: boolean;
  [key: string]: unknown;
}

/** Pending agent approval shown in the ApprovalBell dropdown */
export interface PendingApproval {
  id: string;
  action_type: string;
  description: string;
  tier: string;
  created_at: string;
  payload?: Record<string, unknown>;
}

let _tauriApiBase: string | null = null;

export async function initApiBase(): Promise<void> {
  if (!isTauri()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    _tauriApiBase = await invoke<string>('get_api_base');
  } catch {
    // ignore
  }
}

const DESKTOP_API_FALLBACK = 'http://127.0.0.1:8000';

const getSettingsApiUrl = (): string => {
  try {
    const raw = localStorage.getItem('openjarvis-settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.apiUrl) return parsed.apiUrl.replace(/\/+$/, '');
    }
  } catch {}
  return '';
};

export const getBase = (): string => {
  const settingsUrl = getSettingsApiUrl();
  if (settingsUrl) return settingsUrl;
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (isTauri()) return _tauriApiBase || DESKTOP_API_FALLBACK;
  return 'http://127.0.0.1:8000';
};

export const getApiKey = (): string => {
  try {
    const raw = localStorage.getItem('openjarvis-settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.apiKey) return String(parsed.apiKey);
    }
  } catch {}
  return '';
};

export const authHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
  const key = getApiKey();
  return key ? { ...extra, Authorization: `Bearer ${key}` } : { ...extra };
};

export const apiFetch = (path: string, init: RequestInit = {}): Promise<Response> => {
  const headers = authHeaders((init.headers as Record<string, string> | undefined) ?? {});
  return fetch(`${getBase()}${path}`, { ...init, headers });
};

async function tauriInvoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, { apiUrl: getBase(), ...args });
}

export async function getCloudKeyStatus(): Promise<CloudKeyStatus> {
  if (!isTauri()) return {};
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<Array<{ key: string; set: boolean }>>('get_cloud_key_status');
    return Object.fromEntries(rows.map((row) => [row.key, row.set]));
  } catch {
    return {};
  }
}

export async function saveCloudKey(keyName: string, keyValue: string): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('save_cloud_key', { keyName, keyValue });
}

export async function fetchModels(): Promise<ModelInfo[]> {
  const res = await apiFetch('/v1/models');
  if (!res.ok) throw new Error(`Failed to fetch models: ${res.status}`);
  const data = await res.json();
  return data.data || [];
}

export async function fetchRecommendedModel(): Promise<{ model: string; reason: string }> {
  const res = await apiFetch('/v1/recommended-model');
  if (!res.ok) return { model: '', reason: 'Failed' };
  return res.json();
}

export async function pullModel(modelName: string): Promise<void> {
  const res = await apiFetch('/v1/models/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName }),
  });
  if (!res.ok) throw new Error('Failed to pull model');
}

export async function deleteModel(modelName: string): Promise<void> {
  const res = await apiFetch(`/v1/models/${encodeURIComponent(modelName)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete model');
}

export async function preloadModel(_modelName: string, _owner?: string): Promise<void> {}

export async function fetchSavings(): Promise<SavingsData> {
  const res = await apiFetch('/v1/savings');
  if (!res.ok) throw new Error(`Failed to fetch savings: ${res.status}`);
  return res.json();
}

export async function fetchServerInfo(): Promise<ServerInfo> {
  const res = await apiFetch('/v1/info');
  if (!res.ok) throw new Error(`Failed to fetch server info: ${res.status}`);
  return res.json();
}

export async function checkHealth(): Promise<boolean> {
  try {
    const base = getBase().replace(/\/+$/, '');
    const res = await fetch(`${base}/health`, { cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchEnergy(): Promise<unknown> {
  const res = await apiFetch('/v1/telemetry/energy');
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
  return res.json();
}

export async function fetchTelemetry(): Promise<unknown> {
  const res = await apiFetch('/v1/telemetry/stats');
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
  return res.json();
}

export async function fetchTraces(limit: number = 50): Promise<unknown> {
  const res = await apiFetch(`/v1/traces?limit=${limit}`);
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
  return res.json();
}

export interface TranscriptionResult {
  text: string;
  language: string | null;
  confidence: number | null;
  duration_seconds: number;
}

export interface SpeechHealth {
  available: boolean;
  backend?: string;
  reason?: string;
}

export async function transcribeAudio(audioBlob: Blob, filename = 'recording.webm'): Promise<TranscriptionResult> {
  const formData = new FormData();
  formData.append('file', audioBlob, filename);
  const res = await apiFetch('/v1/speech/transcribe', { method: 'POST', body: formData });
  if (!res.ok) throw new Error(`Transcription failed: ${res.status}`);
  return res.json();
}

export interface TtsHealth {
  available: boolean;
  backend?: string;
  voice_id?: string;
  speed?: number;
  reason?: string;
}

export async function synthesizeSpeech(
  text: string,
  opts: { voiceId?: string; speed?: number; signal?: AbortSignal } = {},
): Promise<Blob> {
  const res = await apiFetch('/v1/speech/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice_id: opts.voiceId, speed: opts.speed }),
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(`Speech synthesis failed: ${res.status}`);
  return res.blob();
}

export async function fetchTtsHealth(): Promise<TtsHealth> {
  const res = await apiFetch('/v1/speech/tts/health');
  if (!res.ok) return { available: false };
  return res.json();
}

export async function fetchSpeechHealth(): Promise<SpeechHealth> {
  const res = await apiFetch('/v1/speech/health');
  if (!res.ok) return { available: false };
  return res.json();
}

export interface MemoryStats {
  entries: number;
  backend: string;
  status?: string;
}

export async function getMemoryStats(): Promise<MemoryStats> {
  const res = await apiFetch('/v1/memory/stats');
  if (!res.ok) return { entries: 0, backend: 'none' };
  return res.json();
}

export type InferenceSource =
  | { kind: 'ollama' }
  | { kind: 'custom'; host: string; model: string; engine: string; apiKey?: string };

export async function getInferenceSource(): Promise<InferenceSource> {
  return { kind: 'ollama' };
}

export async function setInferenceSource(_src: InferenceSource): Promise<void> {}

export async function fetchToolCredentialStatus(_toolName: string): Promise<Record<string, boolean>> {
  return {};
}

export async function saveToolCredentials(_toolName: string, _creds: Record<string, string>): Promise<void> {}

export async function deleteToolCredential(_toolName: string, _keyName: string): Promise<void> {}

export async function submitSavings(_data: unknown): Promise<boolean> {
  return false;
}

export interface UserProfile {
  content: string;
  path: string;
  exists: boolean;
  saved?: boolean;
}

export async function getUserProfile(): Promise<UserProfile> {
  const res = await apiFetch('/v1/user-profile');
  if (!res.ok) return { content: '', path: '', exists: false };
  return res.json();
}

export async function saveUserProfile(content: string): Promise<UserProfile> {
  const res = await apiFetch('/v1/user-profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) throw new Error('Failed to save profile');
  return res.json();
}

// ---------------------------------------------------------------------------
// Managed agents (SystemPulse, Agents page)
// ---------------------------------------------------------------------------

export async function fetchManagedAgents(): Promise<ManagedAgent[]> {
  try {
    const res = await apiFetch('/v1/managed-agents');
    if (!res.ok) return [];
    const data = await res.json();
    return data.agents || data || [];
  } catch {
    return [];
  }
}

export async function fetchManagedAgent(agentId: string): Promise<ManagedAgent> {
  const res = await apiFetch(`/v1/managed-agents/${agentId}`);
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
  return res.json();
}

export async function createManagedAgent(body: {
  name: string;
  agent_type?: string;
  template_id?: string;
  config?: Record<string, unknown>;
}): Promise<ManagedAgent> {
  const res = await apiFetch('/v1/managed-agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
  return res.json();
}

export async function updateManagedAgent(
  agentId: string,
  body: Partial<{ name: string; agent_type: string; config: Record<string, unknown> }>,
): Promise<ManagedAgent> {
  const res = await apiFetch(`/v1/managed-agents/${agentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
  return res.json();
}

export async function deleteManagedAgent(agentId: string): Promise<void> {
  const res = await apiFetch(`/v1/managed-agents/${agentId}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Failed: ${res.status}`);
}

// ---------------------------------------------------------------------------
// Agent approvals (ApprovalBell)
// ---------------------------------------------------------------------------

export async function fetchPendingApprovals(): Promise<PendingApproval[]> {
  try {
    const res = await apiFetch('/v1/approvals/pending');
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : data.approvals ?? data.items ?? [];
  } catch {
    return [];
  }
}

export async function approveAction(actionId: string): Promise<void> {
  const res = await apiFetch(`/v1/approvals/${encodeURIComponent(actionId)}/approve`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Failed to approve action: ${res.status}`);
}

export async function denyAction(actionId: string): Promise<void> {
  const res = await apiFetch(`/v1/approvals/${encodeURIComponent(actionId)}/deny`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Failed to deny action: ${res.status}`);
}

// Stubs for desktop setup (browser mode)
export async function getSetupStatus(): Promise<null> {
  return null;
}

export async function startBackend(): Promise<void> {}
export async function resetInferenceSource(): Promise<void> {}
