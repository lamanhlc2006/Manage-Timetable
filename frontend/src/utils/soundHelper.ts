// Web Audio API Synthesizer for Pomodoro timer & reminder notifications

let sharedAudioContext: AudioContext | null = null;

/** Reuses a single AudioContext across chimes instead of leaking a new one per sound (POM-07). */
export const getSharedAudioContext = (): AudioContext | null => {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended' && typeof sharedAudioContext.resume === 'function') {
    void sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
};

export const closeSharedAudioContext = async (): Promise<void> => {
  if (!sharedAudioContext) return;
  const ctx = sharedAudioContext;
  sharedAudioContext = null;
  if (ctx.state !== 'closed' && typeof ctx.close === 'function') {
    await ctx.close().catch(() => {});
  }
};

const cleanupOnEnded = (osc: OscillatorNode, gain: GainNode) => {
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // ignore disconnect errors in mock environments
    }
  };
};

export const playChimeSound = (type: 'focusComplete' | 'breakComplete' | 'tick' | 'reminder' = 'focusComplete') => {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;

    if (type === 'focusComplete') {
      // Pleasant multi-tone victory melody (C5 -> E5 -> G5 -> C6)
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.15);

        gain.gain.setValueAtTime(0, ctx.currentTime + idx * 0.15);
        gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + idx * 0.15 + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.15 + 0.4);

        osc.connect(gain);
        gain.connect(ctx.destination);
        cleanupOnEnded(osc, gain);

        osc.start(ctx.currentTime + idx * 0.15);
        osc.stop(ctx.currentTime + idx * 0.15 + 0.45);
      });
    } else if (type === 'breakComplete') {
      // Gentle double chime (A5 -> D6)
      const notes = [880.0, 1174.66];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.2);

        gain.gain.setValueAtTime(0, ctx.currentTime + idx * 0.2);
        gain.gain.linearRampToValueAtTime(0.15, ctx.currentTime + idx * 0.2 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.2 + 0.5);

        osc.connect(gain);
        gain.connect(ctx.destination);
        cleanupOnEnded(osc, gain);

        osc.start(ctx.currentTime + idx * 0.2);
        osc.stop(ctx.currentTime + idx * 0.2 + 0.55);
      });
    } else if (type === 'tick') {
      // Soft woodblock tick sound
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, ctx.currentTime);

      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);

      osc.connect(gain);
      gain.connect(ctx.destination);
      cleanupOnEnded(osc, gain);

      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.04);
    } else if (type === 'reminder') {
      // Soft bell-like reminder chime (E6 → A6)
      const notes = [1318.51, 1760.0];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.25);

        gain.gain.setValueAtTime(0, ctx.currentTime + idx * 0.25);
        gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + idx * 0.25 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.25 + 0.6);

        osc.connect(gain);
        gain.connect(ctx.destination);
        cleanupOnEnded(osc, gain);

        osc.start(ctx.currentTime + idx * 0.25);
        osc.stop(ctx.currentTime + idx * 0.25 + 0.65);
      });
    }
  } catch (err) {
    console.warn('AudioContext sound generation warning:', err);
  }
};
