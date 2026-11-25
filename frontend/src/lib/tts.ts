import { create } from 'zustand';
import { synthesizeSpeech, fetchTtsHealth } from './api';
import { toSpeakableText } from './message-text';
import { useAppStore } from './store';

export type TtsState = 'idle' | 'loading' | 'speaking';

/**
 * Prefer server TTS (Piper Jarvis, etc.). Browser speech is a last resort only
 * when the server is unavailable — never stick permanently on the browser path
 * after a single failed probe, so installing Piper later takes effect on the
 * next speak without a full reload.
 */
interface TtsStore {
  state: TtsState;
  speakingId: string | null;
  error: string | null;
  errorId: string | null;
  available: boolean | null;
  /** Server reported a real TTS backend (piper/kokoro/…). */
  serverAvailable: boolean;
  /** Last known backend label from health, for Settings-style display. */
  backendLabel: string | null;
  autoSpokenId: string | null;
  speak: (id: string, text: string) => Promise<void>;
  stop: () => void;
  ensureHealth: () => Promise<void>;
  markAutoSpoken: (id: string) => void;
}

let audio: HTMLAudioElement | null = null;
let objectUrl: string | null = null;
let controller: AbortController | null = null;
let token = 0;
let healthProbe: Promise<void> | null = null;
let browserUtterance: SpeechSynthesisUtterance | null = null;

function browserSpeechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function currentVoiceSpeed(): number {
  try {
    const s = useAppStore.getState().settings.voiceSpeed;
    if (typeof s === 'number' && Number.isFinite(s)) {
      return Math.min(1.5, Math.max(0.5, s));
    }
  } catch {
    // store not ready
  }
  return 1.0;
}

export function shouldAutoplayFinishedReply(
  previousStreamingConversationId: string | null,
  activeId: string | null,
  streamIsActive: boolean,
  lastMessage: { id: string; role: string } | undefined,
  autoSpokenId: string | null,
): boolean {
  return previousStreamingConversationId !== null
    && previousStreamingConversationId === activeId
    && !streamIsActive
    && lastMessage !== undefined
    && lastMessage.role === 'assistant'
    && lastMessage.id !== autoSpokenId;
}

function teardown(): void {
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.src = '';
    audio = null;
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  if (controller) {
    controller.abort();
    controller = null;
  }
  if (browserUtterance && typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    browserUtterance = null;
  }
}

function speakWithBrowser(id: string, text: string, mine: number, set: (partial: Partial<TtsStore>) => void): Promise<void> {
  return new Promise((resolve) => {
    if (!browserSpeechAvailable()) {
      set({
        state: 'idle',
        speakingId: null,
        error: 'No text-to-speech available',
        errorId: id,
      });
      resolve();
      return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    browserUtterance = utter;
    try {
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en-GB/i.test(v.lang) && /male|daniel|george|thomas/i.test(v.name)) ||
        voices.find((v) => /en-GB/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (preferred) utter.voice = preferred;
    } catch {
      // ignore
    }
    utter.rate = currentVoiceSpeed();

    utter.onend = () => {
      if (mine !== token) {
        resolve();
        return;
      }
      browserUtterance = null;
      set({ state: 'idle', speakingId: null });
      resolve();
    };
    utter.onerror = () => {
      if (mine !== token) {
        resolve();
        return;
      }
      browserUtterance = null;
      set({
        state: 'idle',
        speakingId: null,
        error: 'Browser speech failed',
        errorId: id,
      });
      resolve();
    };

    set({ state: 'speaking', speakingId: id });
    window.speechSynthesis.speak(utter);
  });
}

async function probeServerHealth(): Promise<{ ok: boolean; label: string | null }> {
  try {
    const health = await fetchTtsHealth();
    if (health.available) {
      const label = health.backend
        ? `${health.backend}${health.voice_id ? ` / ${health.voice_id}` : ''}`
        : 'server';
      return { ok: true, label };
    }
  } catch {
    // ignore
  }
  return { ok: false, label: null };
}

export const useTtsStore = create<TtsStore>((set, get) => ({
  state: 'idle',
  speakingId: null,
  error: null,
  errorId: null,
  available: null,
  serverAvailable: false,
  backendLabel: null,
  autoSpokenId: null,

  ensureHealth: () => {
    if (healthProbe) return healthProbe;
    healthProbe = probeServerHealth().then(({ ok, label }) => {
      if (ok) {
        set({ available: true, serverAvailable: true, backendLabel: label });
      } else if (browserSpeechAvailable()) {
        set({
          available: true,
          serverAvailable: false,
          backendLabel: 'browser',
        });
        // Allow a later speak() to re-probe in case Piper was installed mid-session.
        healthProbe = null;
      } else {
        set({ available: false, serverAvailable: false, backendLabel: null });
        healthProbe = null;
      }
    });
    return healthProbe;
  },

  markAutoSpoken: (id: string) => set({ autoSpokenId: id }),

  speak: async (id: string, text: string) => {
    const trimmed = toSpeakableText(text);
    if (!trimmed) return;

    token += 1;
    const mine = token;
    teardown();
    set({ state: 'loading', speakingId: id, error: null, errorId: null });

    const speed = currentVoiceSpeed();

    // Always re-check server if we are not already sure Piper/server TTS works.
    // This is what makes "I installed Piper but still hear browser" recover.
    if (!get().serverAvailable) {
      const { ok, label } = await probeServerHealth();
      if (mine !== token) return;
      if (ok) {
        set({ available: true, serverAvailable: true, backendLabel: label });
      }
    }

    if (get().serverAvailable) {
      const ac = new AbortController();
      controller = ac;
      try {
        const blob = await synthesizeSpeech(trimmed, { speed, signal: ac.signal });
        if (mine !== token) return;

        const url = URL.createObjectURL(blob);
        objectUrl = url;
        const el = new Audio(url);
        audio = el;

        el.onended = () => {
          if (mine !== token) return;
          teardown();
          set({ state: 'idle', speakingId: null });
        };
        el.onerror = () => {
          if (mine !== token) return;
          teardown();
          set({
            state: 'idle',
            speakingId: null,
            error: 'Playback failed',
            errorId: id,
          });
        };

        await el.play();
        if (mine === token) set({ state: 'speaking', speakingId: id });
        return;
      } catch (err) {
        if (mine !== token) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Mark server unhealthy so next attempts re-probe; fall through to browser.
        set({ serverAvailable: false });
        healthProbe = null;
      }
    }

    // Server missing or failed — browser last resort.
    if (browserSpeechAvailable()) {
      set({ available: true, backendLabel: 'browser' });
      await speakWithBrowser(id, trimmed, mine, set);
      return;
    }

    teardown();
    set({
      state: 'idle',
      speakingId: null,
      error: 'Speech synthesis failed',
      errorId: id,
    });
  },

  stop: () => {
    token += 1;
    teardown();
    set({ state: 'idle', speakingId: null, error: null, errorId: null });
  },
}));

/** Test seam: reset module-level playback handles between cases. */
export function __resetTtsForTests(): void {
  teardown();
  token = 0;
  healthProbe = null;
  useTtsStore.setState({
    state: 'idle',
    speakingId: null,
    error: null,
    errorId: null,
    available: null,
    serverAvailable: false,
    backendLabel: null,
    autoSpokenId: null,
  });
}
