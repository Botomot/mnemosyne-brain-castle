import { CastleZoneId } from "../types/brainCastle";

/**
 * Lightweight, 100% offline procedural Web Audio ambient soundscape tailored per castle wing.
 * Zero external files, zero network calls, zero interference with microphone capture streams.
 */
export class CastleAmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseGain: GainNode | null = null;
  private muted = false;
  private currentZone: CastleZoneId = "courtyard";
  private roomMuteMap: Record<string, boolean> = {};

  public start(): void {
    if (typeof window === "undefined") return;
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtor) return;

    try {
      const ctx = new AudioCtor();
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.0001;
      masterGain.connect(ctx.destination);

      // Filtered noise layer for soft wind / hearth crackle / library air
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.04;
      }

      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 320;

      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.16;

      noiseSource.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(masterGain);
      noiseSource.start();

      // Gentle resonant harmonic drone (very subtle, architectural feel)
      const oscPrimary = ctx.createOscillator();
      oscPrimary.type = "sine";
      oscPrimary.frequency.value = 110;
      const oscGain = ctx.createGain();
      oscGain.gain.value = 0.035;
      oscPrimary.connect(oscGain);
      oscGain.connect(masterGain);
      oscPrimary.start();

      const oscSub = ctx.createOscillator();
      oscSub.type = "triangle";
      oscSub.frequency.value = 165;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.015;
      oscSub.connect(subGain);
      subGain.connect(masterGain);
      oscSub.start();

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.filter = filter;
      this.noiseSource = noiseSource;
      this.noiseGain = noiseGain;
      this.oscPrimary = oscPrimary;
      this.oscSub = oscSub;

      this.applyZoneTone(this.currentZone);
      this.applyMuteGain();
    } catch {
      // Ignore Web Audio restriction errors safely
    }
  }

  public setMuted(muted: boolean, roomMuteMap?: Record<string, boolean>): void {
    this.muted = muted;
    if (roomMuteMap) {
      this.roomMuteMap = roomMuteMap;
    }
    this.applyMuteGain();
  }

  public setZone(zone: CastleZoneId): void {
    if (this.currentZone === zone) return;
    this.currentZone = zone;
    this.applyZoneTone(zone);
    this.applyMuteGain();
  }

  private applyMuteGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const isRoomMuted = Boolean(this.roomMuteMap[this.currentZone]);
    const target = this.muted || isRoomMuted ? 0.0001 : 0.18;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  private applyZoneTone(zone: CastleZoneId): void {
    if (!this.ctx || !this.filter || !this.oscPrimary || !this.oscSub || !this.noiseGain) {
      return;
    }
    const now = this.ctx.currentTime;
    switch (zone) {
      case "knowledge_library":
        this.filter.frequency.setTargetAtTime(240, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.11, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(110, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(165, now, 0.5);
        break;
      case "idea_workshop":
        this.filter.frequency.setTargetAtTime(380, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.16, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(98, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(147, now, 0.5);
        break;
      case "experience_archive":
        this.filter.frequency.setTargetAtTime(290, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.1, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(130.8, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(196, now, 0.5);
        break;
      case "identity_chamber":
        this.filter.frequency.setTargetAtTime(460, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.18, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(146.8, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(220, now, 0.5);
        break;
      case "unsorted_hall":
        this.filter.frequency.setTargetAtTime(520, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.22, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(92.5, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(138.6, now, 0.5);
        break;
      case "temporary_storage":
        this.filter.frequency.setTargetAtTime(175, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.14, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(73.4, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(110, now, 0.5);
        break;
      case "courtyard":
      default:
        this.filter.frequency.setTargetAtTime(440, now, 0.4);
        this.noiseGain.gain.setTargetAtTime(0.2, now, 0.4);
        this.oscPrimary.frequency.setTargetAtTime(110, now, 0.5);
        this.oscSub.frequency.setTargetAtTime(164.8, now, 0.5);
        break;
    }
  }

  public playInteractionChime(kind: "door" | "drawer" | "object"): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = kind === "door" ? "triangle" : "sine";
      const freq = kind === "door" ? 196 : kind === "drawer" ? 330 : 440;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + 0.14);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch {
      // Safe no-op
    }
  }

  public dispose(): void {
    try {
      this.noiseSource?.stop();
      this.oscPrimary?.stop();
      this.oscSub?.stop();
      void this.ctx?.close();
    } catch {
      // Safe cleanup
    }
    this.ctx = null;
    this.masterGain = null;
    this.filter = null;
    this.noiseSource = null;
    this.noiseGain = null;
    this.oscPrimary = null;
    this.oscSub = null;
  }
}
