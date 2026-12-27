'use client';

/**
 * Tiny game-feel sounds, synthesised with Web Audio so there are no audio
 * files to download. Every sound is short and quiet, plays only after a tap
 * (browsers block audio before a user gesture anyway), and respects the
 * player's sound setting. Haptics use navigator.vibrate where it exists
 * (Android); iOS Safari ignores it.
 */

const STORAGE_KEY = 'fanbrain:sound';
let ctx: AudioContext | null = null;

export function soundEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(STORAGE_KEY) !== 'off';
}

export function setSoundEnabled(on: boolean) {
  window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !soundEnabled()) return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, endFreq: number, duration: number, volume: number, type: OscillatorType, delay = 0) {
  const ac = audio();
  if (!ac) return;
  const start = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function buzz(ms = 8) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
}

/** A soft tick for each score tap. */
export function tick() {
  tone(1400, 900, 0.05, 0.06, 'triangle');
  buzz(6);
}

/** A solid thunk when picks are locked in. */
export function thunk() {
  tone(180, 70, 0.18, 0.22, 'sine');
  tone(90, 50, 0.22, 0.12, 'square', 0.01);
  buzz(18);
}

/** A rising swell when a Big Call is marked. */
export function swell() {
  tone(330, 660, 0.28, 0.1, 'sawtooth');
  tone(495, 990, 0.3, 0.06, 'triangle', 0.05);
  buzz(14);
}

/** A short low note when something is refused (locked match, save error). */
export function nope() {
  tone(220, 160, 0.14, 0.08, 'square');
  buzz(30);
}
