// Microphone loudness detection + shake/accelerometer detection.
// Both emit a 'reset' callback when threshold is exceeded (with internal cooldown).

export class MicSensor {
  constructor(audioCtx) {
    this.ctx = audioCtx;
    this.enabled = false;
    this.sensitivity = 0.6;       // 0..1 (higher = more sensitive; lower threshold)
    this.analyser = null;
    this.dataArr = null;
    this.stream = null;
    this.onLevel = null;          // (level 0..1)
    this.onTrigger = null;        // ()
    this.lastTriggerAt = 0;
    this.cooldownMs = 2500;
    this.sustained = 0;           // consecutive loud frames
    this._rafId = null;
    this._tick = this._tick.bind(this);
  }

  async start() {
    if (this.analyser) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
    } catch (e) {
      console.warn('Dostęp do mikrofonu odrzucony', e);
      return false;
    }
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.4;
    src.connect(this.analyser);
    this.dataArr = new Uint8Array(this.analyser.fftSize);
    this.enabled = true;
    this._rafId = requestAnimationFrame(this._tick);
    return true;
  }

  stop() {
    this.enabled = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.analyser = null;
  }

  setSensitivity(v01) {
    this.sensitivity = Math.max(0, Math.min(1, v01));
  }

  _tick() {
    if (!this.enabled || !this.analyser) return;
    this.analyser.getByteTimeDomainData(this.dataArr);
    let sumSq = 0;
    for (let i = 0; i < this.dataArr.length; i++) {
      const v = (this.dataArr[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.dataArr.length); // 0..1-ish
    const level = Math.min(1, rms * 3);
    this.onLevel?.(level);

    // Threshold inversely scales with sensitivity
    const threshold = 0.85 - this.sensitivity * 0.65; // 0.85 .. 0.20
    if (level > threshold) {
      this.sustained++;
    } else {
      this.sustained = 0;
    }
    // Needs ~5 frames (~80ms) of loudness to count
    if (this.sustained >= 5) {
      const now = performance.now();
      if (now - this.lastTriggerAt > this.cooldownMs) {
        this.lastTriggerAt = now;
        this.sustained = 0;
        this.onTrigger?.();
      }
    }
    this._rafId = requestAnimationFrame(this._tick);
  }
}

export class ShakeSensor {
  constructor() {
    this.enabled = false;
    this.sensitivity = 0.55;     // 0..1
    this.onTrigger = null;
    this.lastTriggerAt = 0;
    this.cooldownMs = 2500;
    this.lastAccel = { x: 0, y: 0, z: 0 };
    this.jerkAccum = 0;
    this.lastTs = 0;
    this._handler = this._handler.bind(this);
  }

  async start() {
    if (this.enabled) return true;
    // iOS requires permission
    if (typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function') {
      try {
        const s = await DeviceMotionEvent.requestPermission();
        if (s !== 'granted') return false;
      } catch (e) { return false; }
    }
    if (!window.DeviceMotionEvent) return false;
    window.addEventListener('devicemotion', this._handler);
    this.enabled = true;
    return true;
  }

  stop() {
    if (!this.enabled) return;
    window.removeEventListener('devicemotion', this._handler);
    this.enabled = false;
  }

  setSensitivity(v01) {
    this.sensitivity = Math.max(0, Math.min(1, v01));
  }

  _handler(e) {
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a) return;
    const x = a.x || 0, y = a.y || 0, z = a.z || 0;
    const now = performance.now();
    const dt = this.lastTs ? Math.max(0.008, (now - this.lastTs) / 1000) : 0.016;
    this.lastTs = now;

    const dx = x - this.lastAccel.x;
    const dy = y - this.lastAccel.y;
    const dz = z - this.lastAccel.z;
    this.lastAccel = { x, y, z };

    const jerk = Math.sqrt(dx*dx + dy*dy + dz*dz) / dt; // m/s^3 approx
    // Decay accumulator
    this.jerkAccum = this.jerkAccum * 0.85 + jerk * 0.15;

    // Threshold scales inversely with sensitivity: 80 (insensitive) .. 18 (very sensitive)
    const threshold = 80 - this.sensitivity * 62;
    if (this.jerkAccum > threshold) {
      if (now - this.lastTriggerAt > this.cooldownMs) {
        this.lastTriggerAt = now;
        this.jerkAccum = 0;
        this.onTrigger?.();
      }
    }
  }
}
