import { create } from 'zustand';
import { synthesizeSpeech, fetchTtsHealth } from './api';
import { toSpeakableText } from './message-text';

export type TtsState = 'idle' | 'loading' | 'speaking';

/**
 * Voice output is a single shared resource: one utterance at a time, for the
 * whole app. Prefer the server TTS backend when available; otherwise use the
 * browser Web Speech API so "voice to reply" works without extra setup.
 */
interface TtsStore {
  state: TtsState;
  speakingId: string | null;
  error: string | null;
  errorId: string | null;
  /** null until the health probe has answered. */
  available: boolean | null;
  /** true when using browser speechSynthesis instead of server audio. */
  browserFallback: boolean;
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
        error: 'No text-to-speech available in this browser',
        errorId: id,
      });
      resolve();
      return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    browserUtterance = utter;
    // Prefer a British male voice when the OS exposes one (Jarvis-ish).
    try {
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en-GB/i.test(v.lang) && /male|daniel|george|thomas/i.test(v.name)) ||
        voices.find((v) => /en-GB/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (preferred) utter.voice = preferred;
    } catch {
      // ignore voice selection failures
    }
    utter.rate = 1.0;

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

export const useTtsStore = create<TtsStore>((set, get) => ({
  state: 'idle',
  speakingId: null,
  error: null,
  errorId: null,
  available: null,
  browserFallback: false,
  autoSpokenId: null,

  ensureHealth: () => {
    if (healthProbe) return healthProbe;
    healthProbe = fetchTtsHealth()
      .then((health) => {
        if (health.available) {
          set({ available: true, browserFallback: false });
          return;
        }
        // Server has no TTS backend — use browser voices instead of "not configured".
        if (browserSpeechAvailable()) {
          set({ available: true, browserFallback: true });
        } else {
          set({ available: false, browserFallback: false });
          healthProbe = null;
        }
      })
      .catch(() => {
        if (browserSpeechAvailable()) {
          set({ available: true, browserFallback: true });
        } else {
          set({ available: false, browserFallback: false });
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

    // Prefer browser path when health decided we should (no server TTS).
    if (get().browserFallback) {
      await speakWithBrowser(id, trimmed, mine, set);
      return;
    }

    const ac = new AbortController();
    controller = ac;

    try {
      const blob = await synthesizeSpeech(trimmed, { signal: ac.signal });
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
        set({ state: 'idle', speakingId: null, error: 'Playback failed', errorId: id });
      };

      await el.play();
      if (mine === token) set({ state: 'speaking', speakingId: id });
    } catch (err) {
      if (mine !== token) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;

      // Server synthesize failed — try browser once so the user still hears a reply.
      if (browserSpeechAvailable()) {
        set({ browserFallback: true });
        await speakWithBrowser(id, trimmed, mine, set);
        return;
      }

      teardown();
      set({
        state: 'idle',
        speakingId: null,
        error: err instanceof Error ? err.message : 'Speech synthesis failed',
        errorId: id,
      });
    }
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
    browserFallback: false,
    autoSpokenId: null,
  });
}
