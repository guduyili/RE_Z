const SAMPLE_RATE = 22_050;
const TAU = Math.PI * 2;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
type Wave = (time: number, noise: number) => number;

const tone = (frequency: number, time: number) => Math.sin(TAU * frequency * time);
const burst = (time: number, decay: number) => time < 0 ? 0 : Math.min(1, time * 430) * Math.exp(-time * decay);

function pianoNote(frequency: number, time: number): number {
  if (time < 0) return 0;
  const wobble = time + tone(3.1, time) * 0.0011;
  const harmonics = tone(frequency, wobble) + 0.34 * tone(frequency * 2.003, wobble)
    + 0.14 * tone(frequency * 3.01, wobble);
  return Math.tanh(harmonics * 1.3) * burst(time, 2.7);
}

const pianoMelody = [220, 261.63, 329.63, 293.66, 196, 246.94, 293.66, 261.63, 174.61, 220, 261.63, 246.94] as const;
const pianoBeat = 0.65;
const pianoDuration = pianoMelody.length * pianoBeat;

function safeRoomPiano(time: number, noise: number): number {
  const treble = pianoMelody.reduce((sum, frequency, index) => {
    const age = (time - index * pianoBeat + pianoDuration) % pianoDuration;
    return sum + pianoNote(frequency, age);
  }, 0);
  const bass = pianoMelody.reduce((sum, frequency, index) => {
    if (index % 4 !== 0) return sum;
    const age = (time - index * pianoBeat + pianoDuration) % pianoDuration;
    return sum + pianoNote(frequency / 2, age);
  }, 0);
  return treble * 0.26 + bass * 0.21 + noise * 0.012;
}

function chimes(frequencies: readonly number[], gap: number, decay = 13): Wave {
  return (time) => frequencies.reduce((total, frequency, index) => {
    const age = time - gap * index;
    return total + (tone(frequency, age) + 0.17 * tone(frequency * 2, age)) * burst(age, decay) * 0.41;
  }, 0);
}

function impact(time: number, noise: number, duration: number, weight: number): number {
  const rumble = tone(weight, time) * 0.52 + tone(weight * 1.41, time) * 0.18;
  return (noise * 0.72 + rumble) * burst(time, duration);
}

const sounds = {
  footstepConcrete: [0.16, (t, n) => (
    (0.52 * tone(87 - 105 * t, t) + 0.17 * n) * burst(t, 31)
    + (0.19 * n + 0.13 * tone(385 + 980 * t, t)) * burst(t - 0.052, 39)
  )],
  footstepWood: [0.16, (t, n) => (
    (0.42 * tone(151, t) + 0.21 * tone(276, t) + 0.08 * n) * burst(t, 34)
    + impact(t - 0.038, n, 77, 232) * 0.14
  )],
  heartbeat: [0.52, (t) => (
    (0.85 * tone(62 - 45 * t, t) + 0.19 * tone(112, t)) * burst(t, 18)
    + 0.68 * tone(76 - 42 * (t - 0.21), t - 0.21) * burst(t - 0.21, 21)
  )],
  safeRoomPiano: [pianoDuration, safeRoomPiano],
  coldAmbience: [4, (t, n) => (
    0.23 * tone(49, t) + 0.09 * tone(98, t) + 0.07 * tone(53, t) + 0.036 * n
  ) * (0.72 + 0.22 * tone(0.5, t))],
  walkieStatic: [3.8, (t, n) => {
    const packet = Math.max(0.12, tone(3.75, t) + 0.28 * tone(13, t));
    const envelope = Math.min(1, t * 9, (3.8 - t) * 8);
    return envelope * packet * (n * 0.57 + 0.15 * tone(780 + 81 * tone(5, t), t));
  }],
  pistolShot: [0.24, (t, n) => impact(t, n, 29, 125)],
  shotgunBlast: [0.48, (t, n) => impact(t, n, 14, 67) + impact(t - 0.044, n, 29, 96) * 0.25],
  reloadClick: [0.36, (t, n) => impact(t, n, 69, 370) * 0.36 + impact(t - 0.135, n, 41, 153) * 0.57],
  zombieGroan: [0.83, (t, n) => {
    const breath = Math.sin(Math.PI * t / 0.83);
    return breath * (tone(77 - 22 * t, t) * 0.38 + tone(114, t) * 0.18 + n * 0.17);
  }],
  zombieHit: [0.28, (t, n) => impact(t, n, 22, 106) * 0.73],
  zombieKneel: [0.42, (t, n) => impact(t, n, 25, 69) * 0.7 + impact(t - 0.14, n, 28, 88) * 0.35],
  zombieDeath: [0.72, (t, n) => impact(t, n, 9, 53) * 0.62 + impact(t - 0.32, n, 15, 74) * 0.43],
  playerHurt: [0.39, (t, n) => impact(t, n, 18, 95) * 0.66 + tone(146, t) * burst(t, 10) * 0.22],
  dryFire: [0.14, (t, n) => impact(t, n, 82, 400) * 0.39],
  shoveWhoosh: [0.34, (t, n) => (n * 0.3 + tone(77, t) * 0.26) * Math.sin(Math.PI * t / 0.34) ** 4],
  keypadBeep: [0.12, chimes([820], 0, 32)],
  keypadError: [0.36, chimes([174, 145], 0.12, 23)],
  safeUnlock: [0.58, (t, n) => impact(t, n, 31, 116) * 0.59 + chimeUnlock(t, n)],
  powerRestoreShatter: [1.44, (t, n) => {
    const breaker = impact(t, n, 10, 57) * 0.61;
    const glass = t - 0.28;
    const sparks = (n * 0.63 + tone(2050, glass) * 0.37) * burst(glass, 5);
    return breaker + sparks * (0.6 + 0.4 * tone(37, glass));
  }],
  pickupChime: [0.32, chimes([523, 698], 0.06, 20)],
  craftMix: [0.41, (t, n) => n * burst(t, 9) * 0.24 + chimeMix(t, n)],
  doorUnlock: [0.48, (t, n) => impact(t, n, 46, 210) * 0.5 + impact(t - 0.1, n, 17, 87) * 0.57],
  saveChime: [0.95, chimes([293.66, 440, 587.33], 0.13, 7)],
} satisfies Record<string, readonly [seconds: number, wave: Wave]>;

const chimeUnlock = chimes([330, 499], 0.12);
const chimeMix = chimes([294, 392, 494], 0.075);

export type AudioCue = keyof typeof sounds;

function encodeBase64(bytes: Uint8Array): string {
  const blocks: string[] = [];
  for (let start = 0; start < bytes.length; start += 12_288) {
    let block = '';
    const end = Math.min(start + 12_288, bytes.length);
    for (let index = start; index < end; index += 3) {
      const packed = ((bytes[index] ?? 0) << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
      block += BASE64.charAt(packed >>> 18) + BASE64.charAt((packed >>> 12) & 63);
      block += index + 1 < end ? BASE64.charAt((packed >>> 6) & 63) : '=';
      block += index + 2 < end ? BASE64.charAt(packed & 63) : '=';
    }
    blocks.push(block);
  }
  return blocks.join('');
}

function writeWaveHeader(buffer: DataView, pcmBytes: number): void {
  buffer.setUint32(0, 0x52494646); // RIFF
  buffer.setUint32(4, 36 + pcmBytes, true);
  buffer.setUint32(8, 0x57415645); // WAVE
  buffer.setUint32(12, 0x666d7420); // fmt
  buffer.setUint32(16, 16, true);
  buffer.setUint16(20, 1, true); // Linear PCM
  buffer.setUint16(22, 1, true); // Mono
  buffer.setUint32(24, SAMPLE_RATE, true);
  buffer.setUint32(28, SAMPLE_RATE * 2, true);
  buffer.setUint16(32, 2, true);
  buffer.setUint16(34, 16, true);
  buffer.setUint32(36, 0x64617461); // data
  buffer.setUint32(40, pcmBytes, true);
}

export function synthesizeAudio(cue: AudioCue): string {
  const [duration, wave] = sounds[cue];
  const samples = Math.round(duration * SAMPLE_RATE);
  const bytes = new Uint8Array(44 + samples * 2);
  const buffer = new DataView(bytes.buffer);
  writeWaveHeader(buffer, samples * 2);
  let seed = 0x415234;
  for (let index = 0; index < samples; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 0x80000000 - 1;
    const sample = Math.max(-1, Math.min(1, wave(index / SAMPLE_RATE, noise)));
    buffer.setInt16(44 + index * 2, Math.round(sample * 32767), true);
  }
  return `data:audio/wav;base64,${encodeBase64(bytes)}`;
}
