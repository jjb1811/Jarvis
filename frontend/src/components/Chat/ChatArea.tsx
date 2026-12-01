import { useRef, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { MessageBubble } from './MessageBubble';
import { InputArea } from './InputArea';
import { StreamingDots } from './StreamingDots';
import { useAppStore } from '../../lib/store';
import { shouldAutoplayFinishedReply, useTtsStore } from '../../lib/tts';
import {
  stripThinkTags,
  extractFirstSpeakableSentence,
  toSpeakableText,
} from '../../lib/message-text';
import { PanelRightOpen, PanelRightClose, Database, MessageSquare, X } from 'lucide-react';
import { listConnectors } from '../../lib/connectors-api';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Pull complete sentences from growing text; returns spoken remainder tracker. */
function drainSentences(
  fullSpeakable: string,
  alreadySpokenChars: number,
): { chunks: string[]; nextOffset: number } {
  const rest = fullSpeakable.slice(alreadySpokenChars);
  if (!rest.trim()) return { chunks: [], nextOffset: alreadySpokenChars };

  const chunks: string[] = [];
  let offset = 0;
  // Prefer terminal punctuation; require a bit of length so we don't chirp
  const re = /[^.!?]*[.!?]+(?:\s+|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest)) !== null) {
    const piece = m[0].trim();
    if (piece.length >= 8) {
      chunks.push(piece);
      offset = m.index + m[0].length;
    }
  }
  return {
    chunks,
    nextOffset: alreadySpokenChars + offset,
  };
}

export function ChatArea() {
  const activeId = useAppStore((s) => s.activeId);
  const messages = useAppStore((s) => s.messages);
  const streamState = useAppStore((s) => s.streamState);
  const systemPanelOpen = useAppStore((s) => s.systemPanelOpen);
  const toggleSystemPanel = useAppStore((s) => s.toggleSystemPanel);
  const navigate = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);
  const shouldAutoScroll = useRef(true);
  const wasStreaming = useRef(false);
  const lastScrollTop = useRef(0);
  const isCurrentChatStreaming = streamState.isStreaming && streamState.conversationId === activeId;

  const voiceOutputEnabled = useAppStore((s) => s.settings.voiceOutputEnabled);
  const voiceAutoplay = useAppStore((s) => s.settings.voiceAutoplay);

  // Progressive TTS: how much of the speakable text has been enqueued
  const spokenOffsetRef = useRef(0);
  const streamMsgIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!voiceOutputEnabled) return;
    useTtsStore.getState().ensureHealth();
  }, [voiceOutputEnabled]);

  // While streaming: enqueue complete sentences as soon as they appear so
  // synthesis starts before the model finishes (cuts the post-answer gap).
  useEffect(() => {
    if (!voiceOutputEnabled || !voiceAutoplay) return;
    if (!isCurrentChatStreaming) return;

    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;

    if (streamMsgIdRef.current !== last.id) {
      streamMsgIdRef.current = last.id;
      spokenOffsetRef.current = 0;
    }

    const raw = streamState.content || last.content || '';
    const speakable = toSpeakableText(stripThinkTags(raw));
    if (!speakable) return;

    const { chunks, nextOffset } = drainSentences(speakable, spokenOffsetRef.current);
    if (chunks.length === 0) return;

    spokenOffsetRef.current = nextOffset;
    const tts = useTtsStore.getState();
    for (const c of chunks) {
      tts.enqueue(last.id, c);
    }
  }, [
    isCurrentChatStreaming,
    streamState.content,
    messages,
    voiceOutputEnabled,
    voiceAutoplay,
  ]);

  const streamingConversationRef = useRef<string | null>(null);
  useEffect(() => {
    const last = messages[messages.length - 1];
    const tts = useTtsStore.getState();
    const justFinished = shouldAutoplayFinishedReply(
      streamingConversationRef.current,
      activeId,
      streamState.isStreaming,
      last,
      tts.autoSpokenId,
    );
    streamingConversationRef.current = isCurrentChatStreaming ? activeId : null;

    if (!justFinished) return;
    if (!voiceOutputEnabled || !voiceAutoplay) return;
    if (!last || last.role !== 'assistant' || activeId === null) return;

    const completedConversationId = activeId;
    const completedMessageId = last.id;

    void tts.ensureHealth().then(() => {
      const app = useAppStore.getState();
      const currentTts = useTtsStore.getState();
      const currentLast = app.messages[app.messages.length - 1];
      if (app.activeId !== completedConversationId || app.streamState.isStreaming) return;
      if (!app.settings.voiceOutputEnabled || !app.settings.voiceAutoplay) return;
      if (currentLast?.id !== completedMessageId || currentTts.available !== true) return;
      if (currentTts.autoSpokenId === completedMessageId) return;

      const text = stripThinkTags(currentLast.content);
      if (!text) return;

      currentTts.markAutoSpoken(completedMessageId);

      const speakable = toSpeakableText(text);
      const remaining = speakable.slice(spokenOffsetRef.current).trim();

      if (remaining) {
        // If we already streamed some sentences, queue the tail; else one-shot speak
        if (spokenOffsetRef.current > 0) {
          currentTts.enqueue(completedMessageId, remaining);
          currentTts.endQueue(completedMessageId);
        } else {
          // Prefer a single continuous synthesis when nothing was pre-queued
          void currentTts.speak(completedMessageId, speakable);
        }
      } else {
        currentTts.endQueue(completedMessageId);
      }

      spokenOffsetRef.current = 0;
      streamMsgIdRef.current = null;
    });
  }, [activeId, messages, streamState.isStreaming, isCurrentChatStreaming, voiceOutputEnabled, voiceAutoplay]);

  const currentStreamContent = isCurrentChatStreaming ? streamState.content : '';

  const [hasConnectedSources, setHasConnectedSources] = useState<boolean | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    listConnectors()
      .then((list) => setHasConnectedSources(list.some((c) => c.connected)))
      .catch(() => setHasConnectedSources(null));
  }, []);

  useEffect(() => {
    if (isCurrentChatStreaming && !wasStreaming.current) {
      shouldAutoScroll.current = true;
      spokenOffsetRef.current = 0;
      streamMsgIdRef.current = null;
    }
    wasStreaming.current = isCurrentChatStreaming;
    if (shouldAutoScroll.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, currentStreamContent, isCurrentChatStreaming, streamState.phase]);

  const handleScroll = () => {
    if (!listRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = listRef.current;
    const distance = scrollHeight - scrollTop - clientHeight;
    const scrolledUp = scrollTop < lastScrollTop.current;
    lastScrollTop.current = scrollTop;
    if (scrolledUp && distance >= 1) {
      shouldAutoScroll.current = false;
    } else if (!scrolledUp) {
      shouldAutoScroll.current = distance < 2;
    }
  };

  const isEmpty = messages.length === 0 && !isCurrentChatStreaming;
  const PanelIcon = systemPanelOpen ? PanelRightClose : PanelRightOpen;

  const showPhase =
    isCurrentChatStreaming &&
    !!streamState.phase &&
    (streamState.content === '' || /still working|calling |searching|thinking/i.test(streamState.phase));

  return (
    <div className="flex flex-col h-full">
      <div
        className="flex items-center justify-between px-4 py-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--color-border-subtle)' }}
      >
        <div
          className="text-[10px] uppercase tracking-[0.25em] font-medium"
          style={{ color: 'var(--color-accent)' }}
        >
          Communications
        </div>
        <button
          onClick={toggleSystemPanel}
          className="p-1.5 rounded-md transition-colors cursor-pointer"
          style={{ color: 'var(--color-text-tertiary)' }}
          title={`${systemPanelOpen ? 'Hide' : 'Show'} system panel`}
        >
          <PanelIcon size={15} />
        </button>
      </div>

      {hasConnectedSources === false && !bannerDismissed && (
        <div
          className="mx-3 mt-2 mb-1 flex items-center gap-2 px-3 py-2 rounded-lg text-xs shrink-0"
          style={{
            background: 'var(--color-accent-subtle)',
            border: '1px solid var(--color-border)',
          }}
        >
          <Database size={14} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
          <span style={{ color: 'var(--color-text-secondary)', flex: 1 }}>
            Connect data sources for personalized answers.
          </span>
          <button
            onClick={() => navigate('/data-sources')}
            className="px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer"
            style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)', border: 'none' }}
          >
            Connect
          </button>
          <button
            onClick={() => setBannerDismissed(true)}
            className="p-0.5 rounded cursor-pointer"
            style={{ color: 'var(--color-text-tertiary)', background: 'transparent', border: 'none' }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div ref={listRef} onScroll={handleScroll} className="flex-1 overflow-y-auto">
        {isEmpty ? (
          <div className="flex flex-col items-center justify-center h-full px-4 text-center">
            <h2 className="text-base font-semibold mb-1" style={{ color: 'var(--color-text)' }}>
              {getGreeting()}
            </h2>
            <p className="text-xs max-w-[240px] mb-4" style={{ color: 'var(--color-text-secondary)' }}>
              Ask anything. Your AI runs locally — private and always available.
            </p>
            <div className="flex flex-col gap-2 w-full max-w-[220px]">
              <button
                onClick={() => navigate('/data-sources')}
                className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs cursor-pointer"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <Database size={13} style={{ color: 'var(--color-accent)' }} />
                Connect Data Sources
              </button>
              <button
                onClick={() => {
                  navigate('/data-sources');
                  setTimeout(
                    () => window.dispatchEvent(new CustomEvent('switch-tab', { detail: 'messaging' })),
                    100,
                  );
                }}
                className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs cursor-pointer"
                style={{
                  background: 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <MessageSquare size={13} style={{ color: 'var(--color-accent)' }} />
                Messaging Channels
              </button>
            </div>
          </div>
        ) : (
          <div className="px-3 py-3">
            {messages.map((msg, i) => {
              const isLastAssistant =
                i === messages.length - 1 && msg.role === 'assistant';
              return (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  isLive={isLastAssistant && isCurrentChatStreaming}
                />
              );
            })}
            {showPhase && (
              <div className="flex justify-start mb-3">
                <StreamingDots phase={streamState.phase} />
              </div>
            )}
          </div>
        )}
      </div>

      <InputArea />
    </div>
  );
}
