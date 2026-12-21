import { ModulationType } from '../types/ew';

/**
 * Real-time Web Audio API RF Demodulator.
 * Synthesizes authentic radio static, CW Morse tone, FM carrier hum,
 * encrypted PTT digital buzz, FHSS frequency-hopping chirps, and EMI crackle.
 */
export class AudioDemodulator {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseGain: GainNode | null = null;
  private toneOsc: OscillatorNode | null = null;
  private toneGain: GainNode | null = null;
  private modOsc: OscillatorNode | null = null;
  private modGain: GainNode | null = null;
  private initialized = false;
  private enabled = false;

  public init() {
    if (this.initialized) return;
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);

      // White noise buffer for RF static floor
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1400;
      bandpass.Q.value = 0.8;

      this.noiseGain = this.ctx.createGain();
      this.noiseGain.gain.value = 0.08;

      noiseSource.connect(bandpass);
      bandpass.connect(this.noiseGain);
      this.noiseGain.connect(this.masterGain);
      noiseSource.start();

      // Demodulated carrier tone oscillator
      this.toneOsc = this.ctx.createOscillator();
      this.toneOsc.type = 'sine';
      this.toneOsc.frequency.value = 720;

      this.modOsc = this.ctx.createOscillator();
      this.modOsc.type = 'square';
      this.modOsc.frequency.value = 18;

      this.modGain = this.ctx.createGain();
      this.modGain.gain.value = 0;

      this.modOsc.connect(this.modGain);
      this.modGain.connect(this.toneOsc.frequency);

      this.toneGain = this.ctx.createGain();
      this.toneGain.gain.value = 0;

      this.toneOsc.connect(this.toneGain);
      this.toneGain.connect(this.masterGain);

      this.toneOsc.start();
      this.modOsc.start();
      this.initialized = true;
    } catch {
      // Browser blocked audio until gesture
    }
  }

  public resumeIfNeeded() {
    if (this.enabled && !this.initialized) {
      this.init();
    }
    if (this.ctx && this.ctx.state === 'suspended' && this.enabled) {
      this.ctx.resume();
    }
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (enabled && !this.initialized) {
      this.init();
    }
    if (this.ctx && this.ctx.state === 'suspended' && enabled) {
      this.ctx.resume();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.22 : 0, this.ctx.currentTime, 0.04);
    }
  }

  public update(
    snrDb: number,
    modulation: ModulationType | null,
    isClipping: boolean,
    timeSec: number
  ) {
    if (!this.initialized || !this.enabled || !this.ctx || !this.noiseGain || !this.toneGain || !this.toneOsc || !this.modGain || !this.modOsc) {
      return;
    }

    const now = this.ctx.currentTime;
    const normSnr = Math.max(0, Math.min(1, snrDb / 32));

    // Quieting effect: stronger clean signal quiets the static floor
    const staticVol = isClipping ? 0.24 : 0.11 * (1 - normSnr * 0.65);
    this.noiseGain.gain.setTargetAtTime(staticVol, now, 0.05);

    if (!modulation || normSnr < 0.08) {
      this.toneGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    let targetToneVol = normSnr * 0.16;

    switch (modulation) {
      case 'CW': {
        // Rhythmic Morse-like pulse pattern
        const beat = (timeSec * 3.5) % 4;
        const keyDown = beat < 0.7 || (beat > 1.1 && beat < 2.2) || (beat > 2.6 && beat < 3.1);
        this.toneOsc.type = 'sine';
        this.toneOsc.frequency.setTargetAtTime(760, now, 0.02);
        this.modGain.gain.setTargetAtTime(0, now, 0.02);
        targetToneVol = keyDown ? normSnr * 0.18 : 0;
        break;
      }
      case 'BURST_PTT': {
        // Digital encrypted voice / FSK warble
        this.toneOsc.type = 'sawtooth';
        this.toneOsc.frequency.setTargetAtTime(340 + Math.sin(timeSec * 29) * 80, now, 0.02);
        this.modOsc.frequency.setTargetAtTime(42, now, 0.02);
        this.modGain.gain.setTargetAtTime(95, now, 0.02);
        targetToneVol = normSnr * 0.12;
        break;
      }
      case 'FHSS': {
        // Rapid frequency-hopping chirp
        this.toneOsc.type = 'triangle';
        this.toneOsc.frequency.setTargetAtTime(520 + ((timeSec * 400) % 480), now, 0.015);
        this.modOsc.frequency.setTargetAtTime(65, now, 0.02);
        this.modGain.gain.setTargetAtTime(140, now, 0.02);
        targetToneVol = normSnr * 0.14;
        break;
      }
      case 'FM': {
        this.toneOsc.type = 'sine';
        this.toneOsc.frequency.setTargetAtTime(220 + Math.sin(timeSec * 6) * 35, now, 0.04);
        this.modGain.gain.setTargetAtTime(15, now, 0.03);
        targetToneVol = normSnr * 0.09;
        break;
      }
      case 'EMI_NOISE': {
        // 60 Hz transformer buzz + harmonics
        this.toneOsc.type = 'sawtooth';
        this.toneOsc.frequency.setTargetAtTime(120, now, 0.02);
        this.modOsc.frequency.setTargetAtTime(60, now, 0.02);
        this.modGain.gain.setTargetAtTime(35, now, 0.02);
        targetToneVol = normSnr * 0.11;
        break;
      }
      default: {
        this.toneOsc.type = 'triangle';
        this.toneOsc.frequency.setTargetAtTime(440, now, 0.03);
        this.modGain.gain.setTargetAtTime(40, now, 0.03);
        targetToneVol = normSnr * 0.07;
      }
    }

    this.toneGain.gain.setTargetAtTime(targetToneVol, now, 0.03);
  }

  public playBeep(freq = 880, duration = 0.08) {
    if (!this.initialized) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }

  public dispose() {
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
      this.initialized = false;
    }
  }
}
