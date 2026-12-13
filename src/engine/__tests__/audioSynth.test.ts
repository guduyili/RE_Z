import { expect, it } from 'vitest';
import { synthesizeAudio } from '../audioSynth';

const cues = [
  'footstepConcrete', 'footstepWood', 'heartbeat',
  'safeRoomPiano', 'coldAmbience', 'walkieStatic', 'pistolShot', 'shotgunBlast', 'reloadClick', 'dryFire',
  'shoveWhoosh', 'keypadBeep', 'keypadError', 'safeUnlock', 'powerRestoreShatter', 'pickupChime',
  'craftMix', 'doorUnlock', 'saveChime', 'zombieGroan', 'zombieHit', 'zombieKneel', 'zombieDeath', 'playerHurt',
] as const;

it.each(cues)('generates a non-silent 16-bit mono PCM WAV for %s', (cue) => {
  const uri = synthesizeAudio(cue);
  expect(uri).toMatch(/^data:audio\/wav;base64,[A-Za-z0-9+/]+=*$/);
  const bytes = Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), (character) => character.charCodeAt(0));
  const pcm = new DataView(bytes.buffer);
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  expect(text(0, 4)).toBe('RIFF');
  expect(text(8, 16)).toBe('WAVEfmt ');
  expect(pcm.getUint32(4, true)).toBe(bytes.length - 8);
  expect(pcm.getUint16(20, true)).toBe(1);
  expect(pcm.getUint16(22, true)).toBe(1);
  expect(pcm.getUint16(34, true)).toBe(16);
  expect(text(36, 40)).toBe('data');
  expect(pcm.getUint32(40, true)).toBe(bytes.length - 44);
  expect(bytes.subarray(44).some((byte) => byte !== 0)).toBe(true);
  if (cue === 'walkieStatic') {
    const seconds = (bytes.length - 44) / pcm.getUint32(28, true);
    expect(seconds).toBeGreaterThanOrEqual(3.5);
    expect(seconds).toBeLessThanOrEqual(4);
  }
});
