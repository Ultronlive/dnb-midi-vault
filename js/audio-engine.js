/**
 * DnB MIDI Vault v2 — Audio Engine otimizada
 * - 4 Drum Kits pré-renderizados via OfflineAudioContext (zero criação de oscilador por hit)
 * - Lookahead clock em Web Worker inline (com fallback automático setInterval)
 * - Choke real de hi-hat (CHH corta OHH instantaneamente)
 * - Master Bus com DynamicsCompressor para prevenir clipping em Breakcore/Jungle
 */
(function () {
  "use strict";

  const KITS = [
    { id: "classic", name: "Classic Studio", desc: "Punch equilibrado para Two-Step e Rollers" },
    { id: "amen",    name: "Amen Vintage",   desc: "Crunch quente e curto inspirado em breaks 90s" },
    { id: "neuro",   name: "Neuro Surgical", desc: "Transientes secos, kick preciso e metalidade" },
    { id: "liquid",  name: "Liquid Warm",    desc: "Grave redondo, ghosts suaves e pratos sedosos" }
  ];

  const WORKER_CODE = `
    let timer = null;
    self.onmessage = function(e) {
      if (e.data === "start") {
        if (timer) clearInterval(timer);
        timer = setInterval(() => self.postMessage("tick"), 25);
      } else if (e.data === "stop") {
        if (timer) clearInterval(timer);
        timer = null;
      }
    };
  `;

  function createNoiseBuffer(ctx, durationSec) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x12345678;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648) - 1;
    }
    return buf;
  }

  function makeSaturationCurve(amount) {
    const n = 512;
    const curve = new Float32Array(n);
    const k = amount;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  async function renderVoice(sampleRate, duration, buildFn) {
    const offline = new OfflineAudioContext(2, Math.ceil(sampleRate * duration), sampleRate);
    buildFn(offline);
    return offline.startRendering();
  }

  async function synthesizeKit(kitId, sampleRate) {
    const p = {
      classic: { kickF: 145, kickEnd: 46, kickD: 0.24, snareF: 205, snareHP: 1400, snareD: 0.21, drive: 8,  hatHP: 7600, rideF: 3600 },
      amen:    { kickF: 170, kickEnd: 56, kickD: 0.19, snareF: 245, snareHP: 1100, snareD: 0.18, drive: 26, hatHP: 6400, rideF: 3200 },
      neuro:   { kickF: 195, kickEnd: 43, kickD: 0.21, snareF: 225, snareHP: 1850, snareD: 0.17, drive: 18, hatHP: 8800, rideF: 4300 },
      liquid:  { kickF: 132, kickEnd: 48, kickD: 0.27, snareF: 188, snareHP: 1550, snareD: 0.22, drive: 4,  hatHP: 7200, rideF: 3900 }
    }[kitId] || { kickF: 145, kickEnd: 46, kickD: 0.24, snareF: 205, snareHP: 1400, snareD: 0.21, drive: 8, hatHP: 7600, rideF: 3600 };

    const buffers = {};

    // 0: Kick
    buffers.kick = await renderVoice(sampleRate, 0.34, (ctx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeSaturationCurve(p.drive);
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.kickF, 0);
      osc.frequency.exponentialRampToValueAtTime(p.kickEnd, 0.055);
      osc.frequency.exponentialRampToValueAtTime(34, p.kickD);
      gain.gain.setValueAtTime(1.0, 0);
      gain.gain.exponentialRampToValueAtTime(0.001, p.kickD);
      osc.connect(shaper); shaper.connect(gain); gain.connect(ctx.destination);
      osc.start(0); osc.stop(p.kickD + 0.02);

      // Click transient
      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.02);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = kitId === "neuro" ? 3200 : 2100; bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(kitId === "liquid" ? 0.12 : 0.26, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.015);
      n.connect(bp); bp.connect(ng); ng.connect(ctx.destination);
      n.start(0);
    });

    // 1: Snare
    buffers.snare = await renderVoice(sampleRate, 0.28, (ctx) => {
      const body = ctx.createOscillator();
      body.type = "triangle";
      body.frequency.setValueAtTime(p.snareF, 0);
      body.frequency.exponentialRampToValueAtTime(p.snareF * 0.56, 0.09);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.68, 0);
      bg.gain.exponentialRampToValueAtTime(0.001, 0.11);
      body.connect(bg); bg.connect(ctx.destination);
      body.start(0); body.stop(0.12);

      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, p.snareD + 0.02);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = p.snareHP;
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeSaturationCurve(p.drive * 0.6);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.75, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, p.snareD);
      noise.connect(hp); hp.connect(shaper); shaper.connect(ng); ng.connect(ctx.destination);
      noise.start(0);
    });

    // 2: Ghost / Rim
    buffers.ghost = await renderVoice(sampleRate, 0.12, (ctx) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(p.snareF * 1.48, 0);
      osc.frequency.exponentialRampToValueAtTime(p.snareF * 0.9, 0.03);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.35, 0);
      g.gain.exponentialRampToValueAtTime(0.001, 0.045);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(0); osc.stop(0.05);

      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.07);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = 2600; bp.Q.value = 1.4;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.38, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.06);
      n.connect(bp); bp.connect(ng); ng.connect(ctx.destination);
      n.start(0);
    });

    // 3: Closed Hi-Hat
    buffers.chh = await renderVoice(sampleRate, 0.09, (ctx) => {
      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.08);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = p.hatHP;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = p.hatHP + 2200; bp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, 0);
      g.gain.exponentialRampToValueAtTime(0.001, kitId === "neuro" ? 0.038 : 0.052);
      n.connect(hp); hp.connect(bp); bp.connect(g); g.connect(ctx.destination);
      n.start(0);
    });

    // 4: Open Hi-Hat
    buffers.ohh = await renderVoice(sampleRate, 0.34, (ctx) => {
      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.32);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = p.hatHP - 700;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, 0);
      g.gain.exponentialRampToValueAtTime(0.001, 0.28);
      n.connect(hp); hp.connect(g); g.connect(ctx.destination);
      n.start(0);
    });

    // 5: Ride
    buffers.ride = await renderVoice(sampleRate, 0.45, (ctx) => {
      const ratios = [1, 1.47, 2.09, 2.71];
      ratios.forEach((r, idx) => {
        const osc = ctx.createOscillator();
        osc.type = "square";
        osc.frequency.value = (p.rideF * r) / 4;
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass"; hp.frequency.value = 4800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.08 / (idx + 1), 0);
        g.gain.exponentialRampToValueAtTime(0.0008, 0.36);
        osc.connect(hp); hp.connect(g); g.connect(ctx.destination);
        osc.start(0); osc.stop(0.38);
      });
      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.32);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = 8200; bp.Q.value = 1.5;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.18, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.28);
      n.connect(bp); bp.connect(ng); ng.connect(ctx.destination);
      n.start(0);
    });

    // 6: Crash
    buffers.crash = await renderVoice(sampleRate, 0.95, (ctx) => {
      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.92);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass"; hp.frequency.value = 3900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.36, 0);
      g.gain.exponentialRampToValueAtTime(0.001, 0.88);
      n.connect(hp); hp.connect(g); g.connect(ctx.destination);
      n.start(0);
    });

    // 7: Perc / Clap
    buffers.perc = await renderVoice(sampleRate, 0.19, (ctx) => {
      [0, 0.011, 0.022].forEach((offset, i) => {
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, 0.14);
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.value = kitId === "amen" ? 1350 : 1780; bp.Q.value = 1.8;
        const g = ctx.createGain();
        g.gain.setValueAtTime(i === 2 ? 0.34 : 0.22, offset);
        g.gain.exponentialRampToValueAtTime(0.001, offset + (i === 2 ? 0.13 : 0.028));
        n.connect(bp); bp.connect(g); g.connect(ctx.destination);
        n.start(offset);
      });
    });

    return buffers;
  }

  class DnBAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.kitCache = new Map();
      this.currentKit = "classic";
      this.volume = 0.85;
      this.bpm = 172;
      this.swing = 6;
      this.stepCount = 32;
      this.isPlaying = false;
      this.currentStep = 0;
      this.nextNoteTime = 0;
      this.activeOHH = null;
      this.stepsRef = null;
      this.mutes = new Array(8).fill(false);
      this.solos = new Array(8).fill(false);
      this.worker = null;
      this.fallbackTimer = null;
      this.usingWorker = false;
      this.uiQueue = [];
      this.rafId = null;
      this.onStep = null;
      this.initPromise = null;
    }

    async ensureReady() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC({ latencyHint: "interactive" });
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.09;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") await this.ctx.resume();
      if (!this.kitCache.has(this.currentKit)) {
        const bufs = await synthesizeKit(this.currentKit, this.ctx.sampleRate);
        this.kitCache.set(this.currentKit, bufs);
      }
    }

    async setKit(kitId) {
      this.currentKit = kitId;
      if (this.ctx && !this.kitCache.has(kitId)) {
        const bufs = await synthesizeKit(kitId, this.ctx.sampleRate);
        this.kitCache.set(kitId, bufs);
      }
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
      }
    }

    setMutesSolos(mutes, solos) {
      this.mutes = mutes;
      this.solos = solos;
    }

    isTrackAudible(t) {
      let anySolo = false;
      for (let i = 0; i < 8; i++) { if (this.solos[i]) { anySolo = true; break; } }
      return anySolo ? Boolean(this.solos[t]) : !this.mutes[t];
    }

    triggerVoice(trackIndex, level, when) {
      if (!this.ctx || !this.kitCache.has(this.currentKit)) return;
      const trackMeta = window.DNB_DATA.TRACKS[trackIndex];
      const buf = this.kitCache.get(this.currentKit)[trackMeta.key];
      if (!buf) return;

      const time = Math.max(this.ctx.currentTime, when || this.ctx.currentTime);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      // Micro variação de pitch para humanização orgânica em ghosts/hats
      if (level === 1) src.playbackRate.value = trackIndex === 1 ? 0.96 : 0.985;
      else if (level === 3) src.playbackRate.value = trackIndex === 0 ? 1.02 : 1.015;

      const g = this.ctx.createGain();
      const gainMap = [0, 0.34, 0.72, 1.0];
      g.gain.value = gainMap[level] || 0.7;

      // Hi-hat choke real
      if (trackIndex === 3 && this.activeOHH) {
        try {
          this.activeOHH.gain.gain.cancelScheduledValues(time);
          this.activeOHH.gain.gain.setValueAtTime(this.activeOHH.gain.gain.value, time);
          this.activeOHH.gain.gain.linearRampToValueAtTime(0.0001, time + 0.014);
          this.activeOHH.src.stop(time + 0.018);
        } catch (_) {}
        this.activeOHH = null;
      }

      src.connect(g);
      g.connect(this.compressor);
      src.start(time);

      if (trackIndex === 4) {
        this.activeOHH = { src, gain: g };
        src.onended = () => { if (this.activeOHH && this.activeOHH.src === src) this.activeOHH = null; };
      }
    }

    async audition(trackIndex, level) {
      await this.ensureReady();
      this.triggerVoice(trackIndex, level || 2, this.ctx.currentTime);
    }

    setupClock() {
      if (this.worker || this.fallbackTimer) return;
      try {
        const blob = new Blob([WORKER_CODE], { type: "application/javascript" });
        const url = URL.createObjectURL(blob);
        this.worker = new Worker(url);
        URL.revokeObjectURL(url);
        this.worker.onmessage = () => this.scheduler();
        this.usingWorker = true;
      } catch (_) {
        this.worker = null;
        this.usingWorker = false;
      }
    }

    scheduler() {
      if (!this.isPlaying || !this.ctx || !this.stepsRef) return;
      const lookahead = 0.11; // 110ms buffer de agendamento
      while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
        const step = this.currentStep;
        for (let t = 0; t < 8; t++) {
          const level = this.stepsRef[t][step];
          if (level > 0 && this.isTrackAudible(t)) {
            this.triggerVoice(t, level, this.nextNoteTime);
          }
        }
        this.uiQueue.push({ step, time: this.nextNoteTime });

        const base16th = 60.0 / this.bpm / 4.0;
        const swingRatio = (this.swing / 100) * 0.55;
        const dur = (step % 2 === 0) ? base16th * (1 + swingRatio) : base16th * (1 - swingRatio);
        this.nextNoteTime += dur;
        this.currentStep = (this.currentStep + 1) % this.stepCount;
      }
    }

    startRafLoop() {
      const tick = () => {
        if (!this.isPlaying || !this.ctx) return;
        const now = this.ctx.currentTime;
        let lastStep = -1;
        while (this.uiQueue.length > 0 && this.uiQueue[0].time <= now + 0.012) {
          lastStep = this.uiQueue.shift().step;
        }
        if (lastStep !== -1 && typeof this.onStep === "function") {
          this.onStep(lastStep);
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    async play(stepsRef) {
      this.stepsRef = stepsRef;
      await this.ensureReady();
      this.setupClock();
      this.isPlaying = true;
      this.currentStep = 0;
      this.uiQueue.length = 0;
      this.nextNoteTime = this.ctx.currentTime + 0.03;

      if (this.worker) this.worker.postMessage("start");
      else {
        if (this.fallbackTimer) clearInterval(this.fallbackTimer);
        this.fallbackTimer = setInterval(() => this.scheduler(), 25);
      }
      this.scheduler();
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.startRafLoop();
    }

    stop() {
      this.isPlaying = false;
      if (this.worker) this.worker.postMessage("stop");
      if (this.fallbackTimer) { clearInterval(this.fallbackTimer); this.fallbackTimer = null; }
      if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
      this.uiQueue.length = 0;
      if (typeof this.onStep === "function") this.onStep(-1);
    }
  }

  window.DNB_AUDIO = {
    KITS,
    engine: new DnBAudioEngine()
  };
})();
