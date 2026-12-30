export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // Ignore audio failures in headless environments
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.unlock();
    }
    return this.muted;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.08,
    delay = 0
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  public playPlaceScaffold(): void {
    this.unlock();
    this.playTone(210, 125, 0.11, 'triangle', 0.09);
    this.playTone(320, 260, 0.08, 'sine', 0.04, 0.05);
  }

  public playHammer(): void {
    const jitter = (Math.random() - 0.5) * 45;
    this.playTone(280 + jitter, 110, 0.075, 'triangle', 0.055);
    this.playTone(880 + jitter, 520, 0.035, 'square', 0.015);
  }

  public playBuildComplete(): void {
    this.playTone(392, 392, 0.14, 'triangle', 0.07, 0);
    this.playTone(523.25, 523.25, 0.18, 'triangle', 0.07, 0.08);
    this.playTone(659.25, 659.25, 0.28, 'sine', 0.06, 0.16);
  }

  public playCancel(): void {
    this.playTone(320, 180, 0.12, 'triangle', 0.06);
  }

  public playCollapse(): void {
    this.playTone(130, 48, 0.42, 'sawtooth', 0.08);
    this.playTone(92, 42, 0.5, 'triangle', 0.09, 0.06);
  }

  public playPanic(): void {
    this.playTone(520, 420, 0.12, 'sine', 0.04);
    this.playTone(460, 380, 0.14, 'sine', 0.035, 0.11);
  }
}
