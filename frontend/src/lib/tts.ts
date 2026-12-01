import { create } from 'zustand';
import { synthesizeSpeech, fetchTtsHealth } from './api';
import { toSpeakableText } from './message-text';
import { useAppStore } from './store';

export type TtsState = 'idle' | 'loading' | 'speaking';

interface TtsStore {
  state: TtsState;
  speakingId: string | null;
  error: string | null;
  errorId: string | null;
  available: boolean | null;
  serverAvailable: boolean;
  backendLabel: string | null;
  autoSpokenId: string | null;
  /** Speak a complete utterance (clears any queue). */
  speak: (id: string, text: string) => Promise<void>;
  /**
   * Queue speakable chunks for gapless playback. Synthesizes the next chunk
   * while the current one plays so there is little/no dead air between parts.
   */
  enqueue: (id: string, text: string) => void;
  /** Mark streaming session finished — flush any pending synthesis. */
  endQueue: (id: string) => void;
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

/** Pending plain-text chunks waiting to be synthesized. */
let textQueue: string[] = [];
/** Pre-fetched audio blobs ready to play (gapless handoff). */
let blobQueue: Blob[] = [];
let synthesizing = false;
let queueSessionId: string | null = null;
let queueFinal = false;
let setState: ((partial: Partial<TtsStore>) => void) | null = null;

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

function teardownAudioOnly(): void {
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
}

function teardown(): void {
  teardownAudioOnly();
  if (controller) {
    controller.abort();
    controller = null;
  }
  if (browserUtterance && typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    browserUtterance = null;
  }
  textQueue = [];
  blobQueue = [];
  synthesizing = false;
  queueSessionId = null;
  queueFinal = false;
}

function speakWithBrowser(id: string, text: string, mine: number): Promise<void> {
  return new Promise((resolve) => {
    if (!browserSpeechAvailable() || !setState) {
      setState?.({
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
      setState?.({ state: 'idle', speakingId: null });
      resolve();
    };
    utter.onerror = () => {
      if (mine !== token) {
        resolve();
        return;
      }
      browserUtterance = null;
      setState?.({
        state: 'idle',
        speakingId: null,
        error: 'Browser speech failed',
        errorId: id,
      });
      resolve();
    };

    setState({ state: 'speaking', speakingId: id });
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

async function playBlob(id: string, blob: Blob, mine: number): Promise<void> {
  if (mine !== token || !setState) return;
  teardownAudioOnly();
  const url = URL.createObjectURL(blob);
  objectUrl = url;
  const el = new Audio(url);
  audio = el;

  await new Promise<void>((resolve) => {
    el.onended = () => resolve();
    el.onerror = () => resolve();
    void el.play().then(() => {
      if (mine === token) setState?.({ state: 'speaking', speakingId: id });
    }).catch(() => resolve());
  });
}

async function pumpQueue(id: string, mine: number): Promise<void> {
  // Fill blob queue from text while playing
  const fill = async () => {
    if (synthesizing || mine !== token) return;
    if (textQueue.length === 0) return;
    synthesizing = true;
    try {
      while (textQueue.length > 0 && mine === token) {
        // Keep at most 1 ready blob ahead to limit memory / stale audio
        if (blobQueue.length >= 1 && audio) break;
        const chunk = textQueue.shift()!;
        const ac = new AbortController();
        controller = ac;
        try {
          const blob = await synthesizeSpeech(chunk, {
            speed: currentVoiceSpeed(),
            signal: ac.signal,
          });
          if (mine !== token) return;
          blobQueue.push(blob);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          // Fall through — try browser for this chunk only if nothing playing
          break;
        }
      }
    } finally {
      synthesizing = false;
    }
  };

  await fill();

  while (mine === token) {
    if (blobQueue.length === 0) {
      if (textQueue.length > 0) {
        await fill();
        continue;
      }
      // Waiting for more chunks from stream?
      if (queueSessionId === id && !queueFinal) {
        await new Promise((r) => setTimeout(r, 40));
        continue;
      }
      break;
    }

    const next = blobQueue.shift()!;
    // Prefetch next while this plays
    void fill();
    await playBlob(id, next, mine);
  }

  if (mine === token) {
    setState?.({ state: 'idle', speakingId: null });
  }
}

export const useTtsStore = create<TtsStore>((set, get) => {
  setState = set;

  return {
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
          healthProbe = null;
        } else {
          set({ available: false, serverAvailable: false, backendLabel: null });
          healthProbe = null;
        }
      });
      return healthProbe;
    },

    markAutoSpoken: (id: string) => set({ autoSpokenId: id }),

    enqueue: (id: string, text: string) => {
      const trimmed = toSpeakableText(text);
      if (!trimmed) return;

      // New session
      if (queueSessionId !== id) {
        token += 1;
        teardown();
        queueSessionId = id;
        queueFinal = false;
        set({ state: 'loading', speakingId: id, error: null, errorId: null });
        const mine = token;

        void (async () => {
          if (!get().serverAvailable) {
            const { ok, label } = await probeServerHealth();
            if (mine !== token) return;
            if (ok) set({ available: true, serverAvailable: true, backendLabel: label });
          }

          if (!get().serverAvailable) {
            // Browser path: speak concatenated later via endQueue / speak
            textQueue.push(trimmed);
            return;
          }

          textQueue.push(trimmed);
          await pumpQueue(id, mine);
        })();
        return;
      }

      textQueue.push(trimmed);
      // Kick pump if idle
      if (get().state === 'idle' || get().state === 'loading') {
        const mine = token;
        void pumpQueue(id, mine);
      }
    },

    endQueue: (id: string) => {
      if (queueSessionId === id) {
        queueFinal = true;
      }
    },

    speak: async (id: string, text: string) => {
      const trimmed = toSpeakableText(text);
      if (!trimmed) return;

      token += 1;
      const mine = token;
      teardown();
      queueSessionId = id;
      queueFinal = true;
      set({ state: 'loading', speakingId: id, error: null, errorId: null });

      const speed = currentVoiceSpeed();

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
          await playBlob(id, blob, mine);
          if (mine === token) set({ state: 'idle', speakingId: null });
          return;
        } catch (err) {
          if (mine !== token) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          set({ serverAvailable: false });
          healthProbe = null;
        }
      }

      if (browserSpeechAvailable()) {
        set({ available: true, backendLabel: 'browser' });
        await speakWithBrowser(id, trimmed, mine);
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
  };
});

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
