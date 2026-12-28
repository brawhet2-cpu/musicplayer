import { useEffect, useRef, useState, type RefObject } from 'react';

export type LiveMicStatus = 'off' | 'connecting' | 'active' | 'error';

interface UseBeatPulseOptions {
  rootRef: RefObject<HTMLElement | null>;
  isPlaying: boolean;
  currentTime: number;
  bpm: number;
  enabled: boolean;
  liveMicEnabled: boolean;
}

function resetBeatVars(el: HTMLElement | null) {
  if (!el) return;
  el.style.setProperty('--beat-kick', '0');
  el.style.setProperty('--beat-scale', '1');
  el.style.setProperty('--beat-scale-strong', '1');
  el.style.setProperty('--beat-glow', '0.28');
  el.style.setProperty('--beat-bar-1', '0.25');
  el.style.setProperty('--beat-bar-2', '0.32');
  el.style.setProperty('--beat-bar-3', '0.28');
  el.style.setProperty('--beat-bar-4', '0.35');
  el.style.setProperty('--beat-bar-5', '0.24');
}

function writeBeatVars(el: HTMLElement, kick: number, bands?: [number, number, number, number, number]) {
  const k = Math.max(0, Math.min(1, kick));
  el.style.setProperty('--beat-kick', k.toFixed(3));
  el.style.setProperty('--beat-scale', (1 + k * 0.052).toFixed(4));
  el.style.setProperty('--beat-scale-strong', (1 + k * 0.115).toFixed(4));
  el.style.setProperty('--beat-glow', (0.24 + k * 0.76).toFixed(3));
  if (bands) {
    el.style.setProperty('--beat-bar-1', bands[0].toFixed(3));
    el.style.setProperty('--beat-bar-2', bands[1].toFixed(3));
    el.style.setProperty('--beat-bar-3', bands[2].toFixed(3));
    el.style.setProperty('--beat-bar-4', bands[3].toFixed(3));
    el.style.setProperty('--beat-bar-5', bands[4].toFixed(3));
  }
}

/**
 * Lightweight (~30fps) beat pulsation engine with ZERO React re-renders per frame.
 * Writes CSS custom properties directly onto `rootRef.current.style`:
 * - Mode 1 (Default): Song-position-locked musical kick envelope using real track BPM
 * - Mode 2 (Optional Live Mic): Real-time Web Audio AnalyserNode bass-kick detector
 */
export function useBeatPulse({
  rootRef,
  isPlaying,
  currentTime,
  bpm,
  enabled,
  liveMicEnabled,
}: UseBeatPulseOptions): {
  liveMicStatus: LiveMicStatus;
  liveMicError: string | null;
} {
  const [liveMicStatus, setLiveMicStatus] = useState<LiveMicStatus>('off');
  const [liveMicError, setLiveMicError] = useState<string | null>(null);

  // Smooth sub-tick playback clock anchor so beat phase never stutters between player ticks
  const clockAnchorRef = useRef<{ songTime: number; perfMs: number }>({
    songTime: currentTime,
    perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;

  useEffect(() => {
    clockAnchorRef.current = {
      songTime: Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0,
      perfMs: performance.now(),
    };
  }, [currentTime]);

  // Web Audio live microphone analyser refs (only created when user clicks "Живой бит")
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!liveMicEnabled || !enabled) {
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      analyserRef.current = null;
      setLiveMicStatus('off');
      setLiveMicError(null);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setLiveMicStatus('error');
      setLiveMicError('Браузер не поддерживает захват микрофона');
      return;
    }

    let cancelled = false;
    setLiveMicStatus('connecting');
    setLiveMicError(null);

    navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128; // ultra-lightweight 64 frequency bins
        analyser.smoothingTimeConstant = 0.45;
        source.connect(analyser);

        micStreamRef.current = stream;
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        setLiveMicStatus('active');
      })
      .catch(() => {
        if (cancelled) return;
        setLiveMicStatus('error');
        setLiveMicError('Нет доступа к микрофону — работает пульс по BPM');
      });

    return () => {
      cancelled = true;
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      analyserRef.current = null;
    };
  }, [liveMicEnabled, enabled]);

  // Single 30fps throttled animation loop (pauses completely when hidden or paused)
  useEffect(() => {
    const el = rootRef.current;
    if (!enabled || !el) {
      resetBeatVars(el);
      return;
    }

    // If not playing and live mic isn't active, park cleanly with zero CPU usage
    if (!isPlaying && liveMicStatus !== 'active') {
      resetBeatVars(el);
      return;
    }

    let rafId = 0;
    let lastFrameMs = 0;
    let smoothKick = 0;
    let rollingBass = 42;
    let freqData: Uint8Array<ArrayBuffer> | null = null;

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);

      if (document.hidden) return;
      // Cap updates at ~24fps (~42ms) to avoid excessive style recalcs on integrated laptop GPUs
      if (nowMs - lastFrameMs < 42) return;
      lastFrameMs = nowMs;

      const targetEl = rootRef.current;
      if (!targetEl) return;

      const analyser = analyserRef.current;
      if (liveMicStatus === 'active' && analyser) {
        if (!freqData || freqData.length !== analyser.frequencyBinCount) {
          freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
        analyser.getByteFrequencyData(freqData);

        // Low-frequency kick band (bins 1..6 ~ 60-240Hz)
        let bassSum = 0;
        for (let i = 1; i <= 6 && i < freqData.length; i++) {
          bassSum += freqData[i];
        }
        const bassAvg = bassSum / 6;

        // Adaptive rolling floor so quiet rooms and loud clubs both thump crisply
        rollingBass = rollingBass * 0.92 + bassAvg * 0.08;
        const threshold = Math.max(24, rollingBass * 1.18);
        const rawPeak =
          bassAvg > threshold
            ? Math.min(1, (bassAvg - threshold) / Math.max(28, 195 - threshold))
            : Math.max(0, (bassAvg - rollingBass * 0.85) / 140) * 0.35;

        // Fast punch attack, musical release
        smoothKick = rawPeak > smoothKick ? smoothKick * 0.25 + rawPeak * 0.75 : smoothKick * 0.76;

        const norm = (idx: number) => Math.max(0.18, Math.min(1, (freqData![idx] ?? 0) / 215));
        const bands: [number, number, number, number, number] = [
          norm(1),
          norm(3),
          norm(6),
          norm(11),
          norm(18),
        ];
        writeBeatVars(targetEl, smoothKick, bands);
        return;
      }

      // Automatic song-position-locked kick envelope using real BPM
      const safeBpm = Math.max(60, Math.min(195, bpmRef.current || 118));
      const beatSec = 60 / safeBpm;
      const anchor = clockAnchorRef.current;
      const interpolatedSongSec = anchor.songTime + Math.max(0, (nowMs - anchor.perfMs) / 1000);
      const beatIndex = interpolatedSongSec / beatSec;
      const phase = beatIndex - Math.floor(beatIndex); // 0..1 within current beat
      const barBeat = Math.floor(beatIndex) % 4; // 0, 1, 2, 3 in 4/4 measure

      // Sharp punchy kick-drum transient at phase 0 (stronger on beat 1 & 3)
      const accentMult = barBeat === 0 ? 1.0 : barBeat === 2 ? 0.9 : 0.78;
      const kickPulse = phase < 0.38 ? Math.pow(1 - phase / 0.38, 2.2) * accentMult : 0;
      // Subtle off-beat percussion bounce at 0.5
      const offbeatPulse =
        phase >= 0.48 && phase < 0.72 ? Math.pow(1 - (phase - 0.48) / 0.24, 2.0) * 0.28 : 0;
      const targetKick = Math.min(1, kickPulse + offbeatPulse);
      smoothKick = targetKick > smoothKick ? targetKick : smoothKick * 0.78 + targetKick * 0.22;

      // 5 pseudo-spectral bands derived cleanly from beat phase + bar accent
      const wave = (offset: number, amp: number) =>
        Math.max(
          0.18,
          Math.min(1, 0.22 + smoothKick * amp + 0.16 * Math.sin(beatIndex * Math.PI * 2 + offset))
        );
      const bands: [number, number, number, number, number] = [
        wave(0, 0.78),
        wave(1.1, 0.68),
        wave(2.2, 0.74),
        wave(3.3, 0.6),
        wave(4.4, 0.52),
      ];

      writeBeatVars(targetEl, smoothKick, bands);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        resetBeatVars(rootRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
      resetBeatVars(rootRef.current);
    };
  }, [rootRef, enabled, isPlaying, liveMicStatus]);

  return { liveMicStatus, liveMicError };
}
