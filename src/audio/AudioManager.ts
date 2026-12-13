import { Howl, Howler } from 'howler';
import type { RoomId, Vec3 } from '../config/level';
import { synthesizeAudio } from '../engine/audioSynth';
import type { AudioCue } from '../engine/audioSynth';
import type { Position } from '../engine/runtimeState';

type AmbienceCue = 'coldAmbience' | 'safeRoomPiano';
type SpatialCue = 'walkieStatic' | 'zombieGroan';
type SfxCue = Exclude<AudioCue, AmbienceCue | SpatialCue>;

const cueVolumes: Partial<Record<AudioCue, number>> = {
  footstepConcrete: 0.32, footstepWood: 0.27, heartbeat: 0.45,
};

interface LoopTrack {
  howl: Howl;
  id: number;
}

class AudioManager {
  private started = false;
  private muted = false;
  private activeLoop: AmbienceCue | null = null;
  private readonly sounds = new Map<AudioCue, Howl>();
  private readonly loops = new Map<AmbienceCue, LoopTrack>();
  private spatialUntilMs = 0;
  private lastListenerUpdateMs = -Infinity;

  unlock(room: RoomId = 'R01'): void {
    if (typeof window === 'undefined' || Howler.noAudio) return;
    this.started = true;
    this.syncRoomAmbience(room);
    try {
      void Howler.ctx?.resume().catch(() => undefined);
    } catch {
      // Playback may be unavailable if the browser disables its audio context.
    }
  }

  syncRoomAmbience(room: RoomId): void {
    if (!this.started) return;
    const cue = room === 'R04' ? 'safeRoomPiano' : 'coldAmbience';
    if (cue === this.activeLoop) return;
    const next = this.loopTrack(cue);
    if (!next) return;
    const previous = this.activeLoop ? this.loops.get(this.activeLoop) : undefined;
    if (previous) this.fadeTrack(previous, 0);
    this.activeLoop = cue;
    this.fadeTrack(next, cue === 'safeRoomPiano' ? 0.35 : 0.28);
  }

  updateListener(pos: Position, yaw: number): void {
    if (!this.started || !Howler.usingWebAudio) return;
    const now = performance.now();
    if (now >= this.spatialUntilMs || now - this.lastListenerUpdateMs < 100) return;
    this.lastListenerUpdateMs = now;
    Howler.pos(pos.x, pos.y, pos.z);
    Howler.orientation(-Math.sin(yaw), 0, -Math.cos(yaw), 0, 1, 0);
  }

  playWalkieStatic(position: Vec3): void {
    this.playSpatialCue('walkieStatic', position, 4_000);
  }

  playZombieGroan({ x, y, z }: Position): void {
    this.playSpatialCue('zombieGroan', [x, y + 1.5, z], 900);
  }

  private playSpatialCue(cue: SpatialCue, position: Vec3, durationMs: number): void {
    const howl = this.sound(cue);
    if (!howl) return;
    const id = howl.play();
    howl.pannerAttr({ refDistance: 1.7, rolloffFactor: 0.85 }, id);
    howl.pos(...position, id);
    this.lastListenerUpdateMs = -Infinity;
    this.spatialUntilMs = Math.max(this.spatialUntilMs, performance.now() + durationMs);
  }

  playSfx(name: SfxCue): void {
    this.sound(name)?.play();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (typeof window !== 'undefined' && !Howler.noAudio) Howler.mute(this.muted);
    return this.muted;
  }

  private sound(cue: AudioCue, loop = false): Howl | undefined {
    if (!this.started || Howler.noAudio) return undefined;
    const existing = this.sounds.get(cue);
    if (existing) return existing;
    try {
      const volume = loop ? 0 : cueVolumes[cue] ?? 0.56;
      const howl = new Howl({ src: [synthesizeAudio(cue)], format: ['wav'], loop, volume });
      this.sounds.set(cue, howl);
      return howl;
    } catch {
      return undefined;
    }
  }

  private loopTrack(cue: AmbienceCue): LoopTrack | undefined {
    const existing = this.loops.get(cue);
    if (existing) return existing;
    const howl = this.sound(cue, true);
    if (!howl) return undefined;
    const track = { howl, id: howl.play() };
    this.loops.set(cue, track);
    return track;
  }

  private fadeTrack({ howl, id }: LoopTrack, target: number): void {
    const volume = howl.volume(id);
    howl.fade(typeof volume === 'number' ? volume : 0, target, 1_000, id);
  }
}

export const audioManager = new AudioManager();
