// The computer has no haptics: a soft two-note chime marks the end of a segment.
let ctx: AudioContext | null = null;

function chime(notes: number[], gap = 0.16) {
  try {
    ctx ??= new AudioContext();
    const t0 = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = t0 + i * gap;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(t);
      osc.stop(t + 1);
    });
  } catch {
    // Audio blocked or unavailable: the visual change is enough.
  }
}

export function segmentDone() {
  chime([659.25, 987.77]);
}

export function chainDone() {
  chime([523.25, 659.25, 783.99, 1046.5], 0.14);
}

export function minuteTick() {}

/** The first tap unlocks audio in browsers that block it until the page is used. */
export function tap() {
  ctx ??= typeof AudioContext === 'undefined' ? null : new AudioContext();
  if (ctx?.state === 'suspended') ctx.resume();
}
