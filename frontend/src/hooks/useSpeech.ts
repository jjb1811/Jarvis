import { useState, useCallback, useRef, useEffect } from 'react';
import { transcribeAudio, fetchSpeechHealth } from '../lib/api';

export type SpeechState = 'idle' | 'recording' | 'transcribing';

type SpeechRecognitionCtor = new () => SpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function browserSttAvailable(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function useSpeech() {
  const [state, setState] = useState<SpeechState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [browserFallback, setBrowserFallback] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  // Prefer server STT; fall back to browser Web Speech API so the mic works
  // without Whisper/Deepgram installed.
  useEffect(() => {
    fetchSpeechHealth()
      .then((health) => {
        if (health.available) {
          setAvailable(true);
          setBrowserFallback(false);
          return;
        }
        if (browserSttAvailable()) {
          setAvailable(true);
          setBrowserFallback(true);
        } else {
          setAvailable(false);
          setBrowserFallback(false);
        }
      })
      .catch(() => {
        if (browserSttAvailable()) {
          setAvailable(true);
          setBrowserFallback(true);
        } else {
          setAvailable(false);
          setBrowserFallback(false);
        }
      });
  }, []);

  const startBrowserRecognition = useCallback((): Promise<void> => {
    return new Promise((resolve, reject) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        reject(new Error('Browser speech recognition not supported'));
        return;
      }
      setError(null);
      const recognition = new Ctor();
      recognition.lang = 'en-GB';
      recognition.interimResults = false;
      recognition.continuous = true;
      recognitionRef.current = recognition;
      recognition.onstart = () => {
        setState('recording');
        resolve();
      };
      recognition.onerror = (ev) => {
        const msg =
          (ev as SpeechRecognitionErrorEvent).error === 'not-allowed'
            ? 'Microphone access denied'
            : `Speech recognition error: ${(ev as SpeechRecognitionErrorEvent).error}`;
        setError(msg);
        setState('idle');
        recognitionRef.current = null;
      };
      try {
        recognition.start();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not start recognition');
        setState('idle');
        reject(err);
      }
    });
  }, []);

  const stopBrowserRecognition = useCallback((): Promise<string> => {
    return new Promise((resolve, reject) => {
      const recognition = recognitionRef.current;
      if (!recognition) {
        reject(new Error('Not recording'));
        return;
      }

      let finalText = '';
      recognition.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) {
            finalText += (finalText ? ' ' : '') + result[0].transcript;
          }
        }
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setState('idle');
        resolve(finalText.trim());
      };

      setState('transcribing');
      try {
        recognition.stop();
      } catch {
        recognitionRef.current = null;
        setState('idle');
        resolve(finalText.trim());
      }
    });
  }, []);

  const startRecording = useCallback(async (): Promise<void> => {
    setError(null);

    if (browserFallback) {
      await startBrowserRecognition();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      // Last resort: try browser recognition without MediaRecorder
      if (browserSttAvailable()) {
        setBrowserFallback(true);
        await startBrowserRecognition();
        return;
      }
      setError('Microphone not supported in this browser');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setState('recording');
    } catch (err) {
      setError('Microphone access denied');
      setState('idle');
    }
  }, [browserFallback, startBrowserRecognition]);

  const stopRecording = useCallback(async (): Promise<string> => {
    if (browserFallback || recognitionRef.current) {
      return stopBrowserRecognition();
    }

    return new Promise((resolve, reject) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state !== 'recording') {
        reject(new Error('Not recording'));
        return;
      }

      recorder.onstop = async () => {
        setState('transcribing');

        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        chunksRef.current = [];

        try {
          const result = await transcribeAudio(blob);
          setState('idle');
          resolve(result.text);
        } catch (err) {
          // Server STT failed — try browser recognition next time
          if (browserSttAvailable()) {
            setBrowserFallback(true);
          }
          setState('idle');
          const msg = err instanceof Error ? err.message : 'Transcription failed';
          setError(msg);
          reject(err);
        }
      };

      recorder.stop();
    });
  }, [browserFallback, stopBrowserRecognition]);

  return {
    state,
    error,
    available,
    browserFallback,
    startRecording,
    stopRecording,
    isRecording: state === 'recording',
    isTranscribing: state === 'transcribing',
  };
}
