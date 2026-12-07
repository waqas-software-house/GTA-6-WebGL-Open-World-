// Immersive 3D Spatial Web Audio API Synthesizer (100% procedural, zero external files)
import { VehicleKind, WeaponId, WeatherType } from './types';
import { BulletImpactSurface } from './vfx';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private surfSource: AudioBufferSourceNode | null = null;
  private surfGain: GainNode | null = null;
  private surfPanner: StereoPannerNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private heliPulseTimer = 0;
  private noiseBuffer: AudioBuffer | null = null;

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.45;
    this.masterGain.connect(this.ctx.destination);

    // 2-second white/pink noise buffer
    const sampleRate = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
    }

    this.startAmbientLoops();
  }

  private startAmbientLoops(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // Rain noise loop
    this.rainSource = this.ctx.createBufferSource();
    this.rainSource.buffer = this.noiseBuffer;
    this.rainSource.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1350;
    rainFilter.Q.value = 0.7;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    this.rainSource.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    this.rainSource.start();

    // Spatial ocean surf loop (panned toward beach)
    this.surfSource = this.ctx.createBufferSource();
    this.surfSource.buffer = this.noiseBuffer;
    this.surfSource.loop = true;
    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 460;
    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0;
    this.surfPanner = this.ctx.createStereoPanner();
    this.surfPanner.pan.value = 0.4;
    this.surfSource.connect(surfFilter);
    surfFilter.connect(this.surfGain);
    this.surfGain.connect(this.surfPanner);
    this.surfPanner.connect(this.masterGain);
    this.surfSource.start();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateAmbience(
    weather: WeatherType,
    playerX: number,
    camYaw: number,
    interior: boolean,
  ): void {
    if (!this.ctx || !this.rainGain || !this.surfGain || !this.surfPanner) return;
    const now = this.ctx.currentTime;

    const rainTarget =
      weather === 'storm' ? (interior ? 0.06 : 0.24) : weather === 'rain' ? (interior ? 0.03 : 0.14) : 0;
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.35);

    const distToBeach = Math.max(0, 115 - playerX);
    const surfVol = interior ? 0.01 : Math.max(0, 0.24 * Math.exp(-distToBeach * 0.025));
    this.surfGain.gain.setTargetAtTime(surfVol, now, 0.25);

    const rightX = Math.cos(camYaw);
    this.surfPanner.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, rightX * 0.85)), now, 0.1);
  }

  public playThunder(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + 1.8);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 2.1);
  }

  public playFootstep(
    sprint: boolean,
    surface: 'asphalt' | 'sand' | 'marble' | 'grass' | 'rock',
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = surface === 'marble' ? 'highpass' : 'bandpass';
    const freq =
      surface === 'sand'
        ? 950
        : surface === 'marble'
          ? 700
          : surface === 'grass'
            ? 620
            : surface === 'rock'
              ? 480
              : sprint
                ? 360
                : 250;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(1.4, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(sprint ? 0.2 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    src.start(now);
    src.stop(now + 0.095);
  }

  public playJump(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playLand(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.12);
    oscGain.gain.setValueAtTime(0.28, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playPunchSwing(heavy = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 650 : 920, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.15);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.32 : 0.24, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.17);
  }

  public playPunchImpact(heavy = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 210 : 150, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);
    gain.gain.setValueAtTime(heavy ? 0.56 : 0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.35, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.12);
  }

  public playGunshot(weaponId: WeaponId, distance = 0, pan = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (distance > 195) return;
    const atten = Math.max(0.04, Math.exp(-distance * 0.016));
    const now = this.ctx.currentTime;

    const outNode: AudioNode = (() => {
      if (Math.abs(pan) > 0.05 && this.ctx && this.masterGain) {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(THREE_CLAMP(pan, -0.95, 0.95), now);
        panner.connect(this.masterGain);
        return panner;
      }
      return this.masterGain!;
    })();

    const isSniper = weaponId === 'sniper';
    const isShotgun = weaponId === 'shotgun';
    const isRifle = weaponId === 'rifle';

    // Low-end mechanical/muzzle punch
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = isSniper || isShotgun ? 'sawtooth' : 'triangle';
    const startF = isSniper ? 260 : isShotgun ? 165 : isRifle ? 290 : 340;
    const endF = isSniper ? 38 : isShotgun ? 34 : 58;
    const punchDur = isSniper ? 0.22 : isShotgun ? 0.19 : 0.11;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + punchDur);
    oscGain.gain.setValueAtTime((isSniper ? 0.56 : isShotgun ? 0.52 : 0.36) * atten, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + punchDur);
    osc.connect(oscGain);
    oscGain.connect(outNode);
    osc.start(now);
    osc.stop(now + punchDur + 0.02);

    // Broadband crack & propellant tail
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = isShotgun ? 'lowpass' : 'bandpass';
    filter.frequency.setValueAtTime(isSniper ? 1850 : isShotgun ? 1400 : isRifle ? 2100 : 1950, now);
    filter.frequency.exponentialRampToValueAtTime(isSniper ? 360 : 480, now + (isSniper ? 0.38 : 0.18));
    filter.Q.value = isShotgun ? 0.7 : 0.9;

    const nGain = this.ctx.createGain();
    const tailDur = isSniper ? 0.42 : isShotgun ? 0.28 : isRifle ? 0.16 : 0.14;
    nGain.gain.setValueAtTime((isSniper ? 0.78 : isShotgun ? 0.74 : 0.52) * atten, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + tailDur);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(outNode);
    noise.start(now);
    noise.stop(now + tailDur + 0.02);

    // Mechanical bolt/slide transient
    const mechOsc = this.ctx.createOscillator();
    const mechGain = this.ctx.createGain();
    mechOsc.type = 'square';
    mechOsc.frequency.setValueAtTime(1650, now + 0.012);
    mechOsc.frequency.exponentialRampToValueAtTime(520, now + 0.038);
    mechGain.gain.setValueAtTime(0.08 * atten, now + 0.012);
    mechGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    mechOsc.connect(mechGain);
    mechGain.connect(outNode);
    mechOsc.start(now + 0.012);
    mechOsc.stop(now + 0.048);

    // Brass shell casing concrete clink for player shots
    if (distance < 6) {
      const clinkT = now + (isShotgun ? 0.42 : 0.34);
      const clink = this.ctx.createOscillator();
      const clinkGain = this.ctx.createGain();
      clink.type = 'sine';
      clink.frequency.setValueAtTime(2800 + Math.random() * 600, clinkT);
      clink.frequency.exponentialRampToValueAtTime(1750, clinkT + 0.045);
      clinkGain.gain.setValueAtTime(0.038, clinkT);
      clinkGain.gain.exponentialRampToValueAtTime(0.001, clinkT + 0.05);
      clink.connect(clinkGain);
      clinkGain.connect(outNode);
      clink.start(clinkT);
      clink.stop(clinkT + 0.055);
    }
  }

  public playReload(weaponId: WeaponId): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const stepOffsets = weaponId === 'shotgun' ? [0.05, 0.26, 0.48, 0.74] : [0.06, 0.32, 0.62];
    stepOffsets.forEach((offset, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(idx === stepOffsets.length - 1 ? 680 : 420 + idx * 90, now + offset);
      osc.frequency.exponentialRampToValueAtTime(190, now + offset + 0.045);
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    });
  }

  public playDryFire(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.028);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playBulletImpact(surface: BulletImpactSurface, distance = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (distance > 120) return;
    const atten = Math.max(0.06, Math.exp(-distance * 0.035));
    const now = this.ctx.currentTime;

    if (surface === 'metal') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1450 + Math.random() * 550, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.1);
      gain.gain.setValueAtTime(0.14 * atten, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.12);
    } else {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(surface === 'water' ? 1100 : surface === 'flesh' ? 420 : 880, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16 * atten, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      noise.connect(f);
      f.connect(gain);
      gain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.085);
    }
  }

  public playExplosion(distance = 0, pan = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (distance > 340) return;
    const atten = Math.max(0.06, Math.exp(-distance * 0.0085));
    const now = this.ctx.currentTime;

    const outNode: AudioNode = (() => {
      if (Math.abs(pan) > 0.05 && this.ctx && this.masterGain) {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(THREE_CLAMP(pan, -0.95, 0.95), now);
        panner.connect(this.masterGain);
        return panner;
      }
      return this.masterGain!;
    })();

    // Deep sub-bass concussion
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    oscGain.gain.setValueAtTime(0.85 * atten, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(oscGain);
    oscGain.connect(outNode);
    osc.start(now);
    osc.stop(now + 0.75);

    // Wide blast roar
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + 1.35);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.88 * atten, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(outNode);
    noise.start(now);
    noise.stop(now + 1.5);
  }

  public updateSiren(policeActive: boolean, emsActive: boolean, closestDist: number, dt: number): void {
    if (!this.ctx || !this.masterGain) return;
    if ((!policeActive && !emsActive) || this.muted || closestDist > 155) {
      if (this.sirenGain) {
        this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      }
      return;
    }

    if (!this.sirenOsc || !this.sirenGain) {
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1450;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(filter);
      filter.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();
    }

    this.sirenPhase += dt * (policeActive ? 2.4 : 1.5);
    const now = this.ctx.currentTime;
    const freq = policeActive
      ? 680 + Math.sin(this.sirenPhase * Math.PI) * 260
      : Math.sin(this.sirenPhase * Math.PI) > 0
        ? 640
        : 480;
    const atten = Math.max(0.01, Math.exp(-closestDist * 0.02));
    this.sirenOsc.frequency.setTargetAtTime(freq, now, 0.04);
    this.sirenGain.gain.setTargetAtTime(0.085 * atten, now, 0.06);
  }

  public playHorn(isMoto = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = isMoto ? [520] : [392, 494];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  }

  public playPickup(isMission = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isMission ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.21);
    });
  }

  public updateVehicleEngine(
    active: boolean,
    kind: VehicleKind | null,
    speedRatio: number,
    dt: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    if (!active || this.muted) {
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      }
      return;
    }

    if (kind === 'helicopter') {
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
      }
      this.heliPulseTimer -= dt;
      const interval = Math.max(0.055, 0.11 - Math.abs(speedRatio) * 0.045);
      if (this.heliPulseTimer <= 0 && this.noiseBuffer) {
        this.heliPulseTimer = interval;
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(190, now);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        src.connect(f);
        f.connect(g);
        g.connect(this.masterGain);
        src.start(now);
        src.stop(now + 0.075);
      }
      return;
    }

    if (!this.engineOsc || !this.engineSubOsc || !this.engineGain) {
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc.connect(filter);
      this.engineSubOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc.start();
      this.engineSubOsc.start();
    }

    const isJet = kind === 'airplane';
    const isBoat = kind === 'boat';
    const isHeavy = kind === 'truck' || kind === 'bus';
    const baseFreq = isJet ? 120 : isBoat ? 64 : kind === 'motorcycle' ? 78 : isHeavy ? 38 : 54;
    const range = isJet ? 220 : isBoat ? 140 : kind === 'motorcycle' ? 165 : isHeavy ? 62 : 125;
    const freq = baseFreq + Math.abs(speedRatio) * range;
    const vol = (isJet ? 0.09 : 0.08) + Math.abs(speedRatio) * (isJet ? 0.14 : 0.11);
    this.engineOsc.type = isJet ? 'sine' : isBoat ? 'triangle' : 'sawtooth';
    this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.05);
    this.engineSubOsc.frequency.setTargetAtTime(freq * (isJet ? 1.5 : 0.5), this.ctx.currentTime, 0.05);
    this.engineGain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.07);
  }

  public dispose(): void {
    [this.engineOsc, this.engineSubOsc, this.rainSource, this.surfSource, this.sirenOsc].forEach((node) => {
      if (node) {
        try {
          node.stop();
        } catch {
          // ignore
        }
      }
    });
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.engineOsc = null;
    this.engineSubOsc = null;
    this.engineGain = null;
    this.sirenOsc = null;
    this.sirenGain = null;
    this.rainSource = null;
    this.rainGain = null;
    this.surfSource = null;
    this.surfGain = null;
    this.surfPanner = null;
    this.noiseBuffer = null;
  }
}

function THREE_CLAMP(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const soundEngine = new SoundEngine();
