import { SurfaceType, WeaponId } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private windNode: AudioBufferSourceNode | null = null;
  private windGain: GainNode | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(2.0);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private createNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Blend crisp white noise with slight pink warmth
      lastOut = (lastOut + 0.08 * white) / 1.08;
      data[i] = white * 0.75 + lastOut * 0.55;
    }
    return buffer;
  }

  private ready(): boolean {
    if (this.muted) return false;
    if (!this.ctx || !this.compressor || !this.noiseBuffer) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  public playGunshot(weaponId: WeaponId, distance = 0): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Distance attenuation for bot gunshots
    const maxHearingDist = weaponId === 'awm' ? 190 : 135;
    if (distance > maxHearingDist) return;
    const atten = distance <= 2 ? 1.0 : Math.pow(1 - distance / maxHearingDist, 1.8) * 0.75;
    if (atten < 0.02) return;

    const out = ctx.createGain();
    out.gain.value = atten;

    // Distance lowpass muffling
    const distFilter = ctx.createBiquadFilter();
    distFilter.type = 'lowpass';
    distFilter.frequency.value = distance <= 3 ? 16000 : Math.max(650, 9000 - distance * 62);
    out.connect(distFilter);
    distFilter.connect(this.compressor!);

    // 1. Crack / Noise Transient
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const noiseFilter = ctx.createBiquadFilter();
    const noiseGain = ctx.createGain();

    let crackDur = 0.16;
    let crackFreq = 1600;
    let punchFreqStart = 185;
    let punchFreqEnd = 42;
    let punchDur = 0.12;
    let punchLevel = 0.65;
    let noiseLevel = 0.8;

    switch (weaponId) {
      case 'ak47':
        crackDur = 0.2;
        crackFreq = 1450;
        punchFreqStart = 210;
        punchFreqEnd = 48;
        punchDur = 0.13;
        punchLevel = 0.78;
        noiseLevel = 0.85;
        break;
      case 'm4a1':
        crackDur = 0.14;
        crackFreq = 2200;
        punchFreqStart = 240;
        punchFreqEnd = 65;
        punchDur = 0.09;
        punchLevel = 0.58;
        noiseLevel = 0.72;
        break;
      case 'mp40':
        crackDur = 0.09;
        crackFreq = 2800;
        punchFreqStart = 290;
        punchFreqEnd = 90;
        punchDur = 0.06;
        punchLevel = 0.42;
        noiseLevel = 0.58;
        break;
      case 'm1887':
        crackDur = 0.34;
        crackFreq = 950;
        punchFreqStart = 145;
        punchFreqEnd = 28;
        punchDur = 0.24;
        punchLevel = 1.0;
        noiseLevel = 1.0;
        break;
      case 'awm':
        crackDur = 0.46;
        crackFreq = 1300;
        punchFreqStart = 175;
        punchFreqEnd = 32;
        punchDur = 0.28;
        punchLevel = 1.0;
        noiseLevel = 1.0;
        break;
      case 'usp':
        crackDur = 0.11;
        crackFreq = 2600;
        punchFreqStart = 260;
        punchFreqEnd = 75;
        punchDur = 0.08;
        punchLevel = 0.45;
        noiseLevel = 0.55;
        break;
    }

    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(crackFreq * (0.94 + Math.random() * 0.12), now);
    noiseFilter.Q.value = weaponId === 'm1887' ? 0.5 : 0.85;

    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(noiseLevel, now + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + crackDur);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(out);
    noise.start(now, Math.random() * 1.2, crackDur + 0.02);

    // 2. Low-end ballistic punch
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = weaponId === 'awm' || weaponId === 'm1887' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(punchFreqStart, now);
    osc.frequency.exponentialRampToValueAtTime(punchFreqEnd, now + punchDur);

    oscGain.gain.setValueAtTime(punchLevel, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + punchDur);

    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + punchDur + 0.02);

    // 3. Mechanical metallic bolt snap (close range only)
    if (distance < 5) {
      const snap = ctx.createOscillator();
      const snapGain = ctx.createGain();
      snap.type = 'square';
      snap.frequency.setValueAtTime(weaponId === 'awm' ? 3200 : 4100, now + 0.012);
      snap.frequency.exponentialRampToValueAtTime(1100, now + 0.045);
      snapGain.gain.setValueAtTime(0.14, now + 0.012);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      snap.connect(snapGain);
      snapGain.connect(out);
      snap.start(now + 0.012);
      snap.stop(now + 0.05);
    }
  }

  public playHitmarker(headshot: boolean, eliminated: boolean): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    if (headshot) {
      // Crisp helmet crunch + metallic ping
      const ping = ctx.createOscillator();
      const pingGain = ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1860, now);
      ping.frequency.exponentialRampToValueAtTime(2480, now + 0.055);
      pingGain.gain.setValueAtTime(0.32, now);
      pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ping.connect(pingGain);
      pingGain.connect(this.compressor!);
      ping.start(now);
      ping.stop(now + 0.15);

      const crunch = ctx.createOscillator();
      const crunchGain = ctx.createGain();
      crunch.type = 'triangle';
      crunch.frequency.setValueAtTime(720, now);
      crunch.frequency.exponentialRampToValueAtTime(240, now + 0.06);
      crunchGain.gain.setValueAtTime(0.35, now);
      crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      crunch.connect(crunchGain);
      crunchGain.connect(this.compressor!);
      crunch.start(now);
      crunch.stop(now + 0.07);
    } else {
      // Tactical body hit tick
      const tick = ctx.createOscillator();
      const tickGain = ctx.createGain();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(1150, now);
      tick.frequency.exponentialRampToValueAtTime(480, now + 0.045);
      tickGain.gain.setValueAtTime(0.24, now);
      tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      tick.connect(tickGain);
      tickGain.connect(this.compressor!);
      tick.start(now);
      tick.stop(now + 0.055);
    }

    if (eliminated) {
      // Satisfying kill confirmation double chime
      [587.33, 880].forEach((freq, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        const start = now + 0.06 + idx * 0.07;
        o.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.22, start);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.19);
        o.connect(g);
        g.connect(this.compressor!);
        o.start(start);
        o.stop(start + 0.2);
      });
    }
  }

  public playFootstep(surface: SurfaceType, sprinting: boolean): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    let freq = 620;
    let dur = 0.075;
    let vol = sprinting ? 0.16 : 0.1;

    if (surface === 'concrete' || surface === 'road') {
      freq = 1250;
      dur = 0.055;
      vol *= 1.15;
    } else if (surface === 'sand') {
      freq = 1900;
      dur = 0.095;
      vol *= 0.85;
    }

    filter.type = 'bandpass';
    filter.frequency.value = freq * (0.88 + Math.random() * 0.24);
    filter.Q.value = 1.4;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor!);
    noise.start(now, Math.random() * 1.5, dur + 0.01);
  }

  public playJump(landing: boolean): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    if (landing) {
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else {
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    }
    osc.connect(gain);
    gain.connect(this.compressor!);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playReload(stage: 'start' | 'end'): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const playClick = (offset: number, f1: number, f2: number, vol = 0.2) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(f1, now + offset);
      o.frequency.exponentialRampToValueAtTime(f2, now + offset + 0.045);
      g.gain.setValueAtTime(vol, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.055);
      o.connect(g);
      g.connect(this.compressor!);
      o.start(now + offset);
      o.stop(now + offset + 0.06);
    };

    if (stage === 'start') {
      playClick(0, 1400, 520, 0.16);
      playClick(0.14, 920, 380, 0.12);
    } else {
      playClick(0, 680, 1420, 0.18);
      playClick(0.11, 2200, 1080, 0.2);
    }
  }

  public playGlooWall(shatter = false): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    if (!shatter) {
      // Rapid pneumatic expand + heavy crystalline thump
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.22);
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g);
      g.connect(this.compressor!);
      osc.start(now);
      osc.stop(now + 0.25);

      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.frequency.exponentialRampToValueAtTime(600, now + 0.2);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.compressor!);
      noise.start(now, Math.random(), 0.24);
    } else {
      // Ice / composite shatter burst
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer!;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.45, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      noise.connect(hp);
      hp.connect(ng);
      ng.connect(this.compressor!);
      noise.start(now, Math.random(), 0.3);
    }
  }

  public playPickup(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(620, now);
    o.frequency.exponentialRampToValueAtTime(1040, now + 0.07);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    o.connect(g);
    g.connect(this.compressor!);
    o.start(now);
    o.stop(now + 0.1);
  }

  public playHealComplete(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      const t = now + i * 0.07;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g);
      g.connect(this.compressor!);
      o.start(t);
      o.stop(t + 0.24);
    });
  }

  public playParachuteOpen(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(1200, now + 0.18);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.01, now);
    ng.gain.linearRampToValueAtTime(0.42, now + 0.08);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    noise.connect(lp);
    lp.connect(ng);
    ng.connect(this.compressor!);
    noise.start(now, Math.random(), 0.38);
  }

  public setSkydivingWind(active: boolean, intensity = 0.25): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer) return;
    if (active && !this.windNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.7;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.001;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);
      src.start();
      this.windNode = src;
      this.windGain = gain;
    }
    if (this.windGain) {
      const target = active && !this.muted ? intensity : 0.0001;
      this.windGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
    }
    if (!active && this.windNode) {
      const node = this.windNode;
      this.windNode = null;
      this.windGain = null;
      window.setTimeout(() => {
        try {
          node.stop();
          node.disconnect();
        } catch {
          // ignore
        }
      }, 280);
    }
  }

  public playDamageTaken(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(130, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    o.connect(g);
    g.connect(this.compressor!);
    o.start(now);
    o.stop(now + 0.14);
  }

  public playBooyahFanfare(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      const t = now + i * 0.11;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      o.connect(g);
      g.connect(this.compressor!);
      o.start(t);
      o.stop(t + 0.68);
    });
  }

  public dispose(): void {
    this.setSkydivingWind(false);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
