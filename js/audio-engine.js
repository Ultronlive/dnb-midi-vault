/**
 * DnB MIDI Vault v3 — Audio Engine Multi-Banco
 * - 4 Drum Kits pré-renderizados via OfflineAudioContext (zero criação de oscilador por hit)
 * - 4 Synths de Baixo em tempo real (Reese, 808 Sub, Neuro Growl, Jump Up Frog)
 * - 4 Synths de Lead / Melodia em tempo real (Liquid Keys, Rave Stab, Neuro Pluck, Atmo Pad)
 * - Sincronia sample-accurate em Web Worker lookahead clock (camadas Drums + Bass + Lead juntas)
 * - Mix buses dedicados (HPF sub / HPF lead) + DynamicsCompressor master anti-clipping
 */
(function () {
  "use strict";

  const KITS = [
    { id: "classic", name: "Classic Studio", desc: "Punch equilibrado para Two-Step e Rollers" },
    { id: "amen",    name: "Amen Vintage",   desc: "Crunch quente e curto inspirado em breaks 90s" },
    { id: "neuro",   name: "Neuro Surgical", desc: "Transientes secos, kick preciso e metalidade" },
    { id: "liquid",  name: "Liquid Warm",    desc: "Grave redondo, ghosts suaves e pratos sedosos" }
  ];

  const BASS_SYNTHS = [
    { id: "reese",  name: "Reese Classic",  desc: "Dual-saw desafinado com filtro quente e sub firme" },
    { id: "sub808", name: "808 / Sub Pure", desc: "Sine profundo e redondo com leve punch de ataque" },
    { id: "neuro",  name: "Neuro Growl",    desc: "Saw + saturação agressiva com corte cirúrgico" },
    { id: "jumpup", name: "Jump Up Frog",   desc: "Square/saw elástico com sweep ressonante" }
  ];

  const LEAD_SYNTHS = [
    { id: "liquid_keys", name: "Liquid Keys",   desc: "Rhodes quente com brilho suave e cauda sedosa" },
    { id: "rave_stab",   name: "Rave Stab",     desc: "Stab detuned 90s Jungle com ataque explosivo" },
    { id: "neuro_pluck", name: "Neuro Pluck",   desc: "Pluck metálico preciso com envelope rápido" },
    { id: "atmo_pad",    name: "Atmo Bell/Pad", desc: "Sineta etérea espacial com sustentação longa" }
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

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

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

  const SOFT_SAT = makeSaturationCurve(14);
  const HARD_SAT = makeSaturationCurve(38);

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

    buffers.ride = await renderVoice(sampleRate, 0.45, (ctx) => {
      [1, 1.47, 2.09, 2.71].forEach((r, idx) => {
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
      this.drumBus = null;
      this.bassBus = null;
      this.leadBus = null;
      this.kitCache = new Map();

      this.currentKit = "classic";
      this.currentBassSynth = "reese";
      this.currentLeadSynth = "liquid_keys";
      this.volume = 0.85;
      this.bpm = 172;
      this.swing = 6;
      this.stepCount = 32;

      this.isPlaying = false;
      this.currentStep = 0;
      this.nextNoteTime = 0;
      this.activeOHH = null;
      this.activeVoices = new Set();

      // Dynamic layers provider callback returns { drums, bass, lead }
      this.getLayers = null;
      this.stepsRef = null;

      this.mutes = new Array(8).fill(false);
      this.solos = new Array(8).fill(false);
      this.worker = null;
      this.fallbackTimer = null;
      this.usingWorker = false;
      this.uiQueue = [];
      this.rafId = null;
      this.onStep = null;
    }

    async ensureReady() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC({ latencyHint: "interactive" });

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 14;
        this.compressor.ratio.value = 5;
        this.compressor.attack.value = 0.004;
        this.compressor.release.value = 0.1;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;

        this.drumBus = this.ctx.createGain();
        this.drumBus.gain.value = 0.82;

        // Bass bus with sub-cleaning HPF
        this.bassBus = this.ctx.createGain();
        this.bassBus.gain.value = 0.44;
        const bassHpf = this.ctx.createBiquadFilter();
        bassHpf.type = "highpass";
        bassHpf.frequency.value = 28;
        this.bassBus.connect(bassHpf);
        bassHpf.connect(this.compressor);

        // Lead bus tucked gently with clean EQ pocket
        this.leadBus = this.ctx.createGain();
        this.leadBus.gain.value = 0.28;
        const leadHpf = this.ctx.createBiquadFilter();
        leadHpf.type = "highpass";
        leadHpf.frequency.value = 150;
        const leadLpf = this.ctx.createBiquadFilter();
        leadLpf.type = "lowpass";
        leadLpf.frequency.value = 8800;
        this.leadBus.connect(leadHpf);
        leadHpf.connect(leadLpf);
        leadLpf.connect(this.compressor);

        this.drumBus.connect(this.compressor);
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

    setBassSynth(id) { this.currentBassSynth = id; }
    setLeadSynth(id) { this.currentLeadSynth = id; }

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

    registerVoice(oscs, envGain, stopTime) {
      const entry = { oscs, envGain };
      this.activeVoices.add(entry);
      const leadOsc = oscs[0];
      leadOsc.onended = () => { this.activeVoices.delete(entry); };
      oscs.forEach((o) => { try { o.stop(stopTime); } catch (_) {} });
    }

    triggerVoice(trackIndex, level, when) {
      if (!this.ctx || !this.kitCache.has(this.currentKit)) return;
      const trackMeta = window.DNB_DATA.TRACKS[trackIndex];
      const buf = this.kitCache.get(this.currentKit)[trackMeta.key];
      if (!buf) return;

      const time = Math.max(this.ctx.currentTime, when || this.ctx.currentTime);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      if (level === 1) src.playbackRate.value = trackIndex === 1 ? 0.96 : 0.985;
      else if (level === 3) src.playbackRate.value = trackIndex === 0 ? 1.02 : 1.015;

      const g = this.ctx.createGain();
      g.gain.value = [0, 0.34, 0.72, 1.0][level] || 0.72;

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
      g.connect(this.drumBus);
      src.start(time);

      if (trackIndex === 4) {
        this.activeOHH = { src, gain: g };
        src.onended = () => { if (this.activeOHH && this.activeOHH.src === src) this.activeOHH = null; };
      }
    }

    triggerBassNote(midi, durSec, level, synthId, when) {
      if (!this.ctx || !this.bassBus) return;
      const id = synthId || this.currentBassSynth || "reese";
      const t0 = Math.max(this.ctx.currentTime, when || this.ctx.currentTime);
      const dur = Math.max(0.045, durSec || 0.16);
      const amp = ([0, 0.42, 0.76, 1.0][level] || 0.76);
      const freq = midiToFreq(Math.max(20, Math.min(72, midi)));

      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      const oscs = [];

      if (id === "sub808") {
        const sub = this.ctx.createOscillator();
        sub.type = "sine";
        sub.frequency.setValueAtTime(freq * 1.12, t0);
        sub.frequency.exponentialRampToValueAtTime(freq, t0 + 0.022);
        const harm = this.ctx.createOscillator();
        harm.type = "triangle";
        harm.frequency.setValueAtTime(freq * 2, t0);
        const hg = this.ctx.createGain();
        hg.gain.value = 0.09;
        filter.frequency.setValueAtTime(260, t0);
        filter.frequency.exponentialRampToValueAtTime(140, t0 + dur);
        sub.connect(filter);
        harm.connect(hg); hg.connect(filter);
        filter.connect(env);
        oscs.push(sub, harm);
      } else if (id === "neuro") {
        const o1 = this.ctx.createOscillator(); o1.type = "sawtooth"; o1.frequency.setValueAtTime(freq, t0); o1.detune.value = -16;
        const o2 = this.ctx.createOscillator(); o2.type = "square";   o2.frequency.setValueAtTime(freq * 0.5, t0); o2.detune.value = 11;
        const shaper = this.ctx.createWaveShaper(); shaper.curve = HARD_SAT;
        filter.Q.value = 5.4;
        filter.frequency.setValueAtTime(220, t0);
        filter.frequency.exponentialRampToValueAtTime(1350, t0 + Math.min(0.06, dur * 0.35));
        filter.frequency.exponentialRampToValueAtTime(280, t0 + dur);
        o1.connect(shaper); o2.connect(shaper); shaper.connect(filter); filter.connect(env);
        oscs.push(o1, o2);
      } else if (id === "jumpup") {
        const o1 = this.ctx.createOscillator(); o1.type = "square";   o1.frequency.setValueAtTime(freq, t0);
        const o2 = this.ctx.createOscillator(); o2.type = "sawtooth"; o2.frequency.setValueAtTime(freq * 1.005, t0);
        const sub = this.ctx.createOscillator(); sub.type = "sine";   sub.frequency.setValueAtTime(freq * 0.5, t0);
        const sg = this.ctx.createGain(); sg.gain.value = 0.55;
        filter.Q.value = 7.5;
        filter.frequency.setValueAtTime(1800, t0);
        filter.frequency.exponentialRampToValueAtTime(190, t0 + Math.min(0.14, dur * 0.85));
        o1.connect(filter); o2.connect(filter); filter.connect(env);
        sub.connect(sg); sg.connect(env);
        oscs.push(o1, o2, sub);
      } else {
        // reese classic
        const o1 = this.ctx.createOscillator(); o1.type = "sawtooth"; o1.frequency.setValueAtTime(freq, t0); o1.detune.value = -14;
        const o2 = this.ctx.createOscillator(); o2.type = "sawtooth"; o2.frequency.setValueAtTime(freq, t0); o2.detune.value = 14;
        const sub = this.ctx.createOscillator(); sub.type = "sine";    sub.frequency.setValueAtTime(freq, t0);
        const sg = this.ctx.createGain(); sg.gain.value = 0.45;
        const shaper = this.ctx.createWaveShaper(); shaper.curve = SOFT_SAT;
        filter.Q.value = 2.6;
        filter.frequency.setValueAtTime(920, t0);
        filter.frequency.exponentialRampToValueAtTime(240, t0 + dur * 0.9);
        o1.connect(shaper); o2.connect(shaper); shaper.connect(filter); filter.connect(env);
        sub.connect(sg); sg.connect(env);
        oscs.push(o1, o2, sub);
      }

      const rel = id === "sub808" ? 0.055 : 0.032;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(amp, t0 + 0.006);
      env.gain.setValueAtTime(amp * 0.86, t0 + Math.max(0.01, dur - 0.015));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + rel);

      env.connect(this.bassBus);
      oscs.forEach((o) => o.start(t0));
      this.registerVoice(oscs, env, t0 + dur + rel + 0.02);
    }

    triggerLeadNote(midi, durSec, level, synthId, when) {
      if (!this.ctx || !this.leadBus) return;
      const id = synthId || this.currentLeadSynth || "liquid_keys";
      const t0 = Math.max(this.ctx.currentTime, when || this.ctx.currentTime);
      const dur = Math.max(0.05, durSec || 0.16);
      const amp = ([0, 0.36, 0.68, 0.95][level] || 0.68);
      const freq = midiToFreq(Math.max(40, Math.min(108, midi)));

      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      const oscs = [];
      let rel = 0.08;

      if (id === "rave_stab") {
        [-11, 0, 11].forEach((dt) => {
          const o = this.ctx.createOscillator();
          o.type = "sawtooth"; o.frequency.setValueAtTime(freq, t0); o.detune.value = dt;
          const og = this.ctx.createGain(); og.gain.value = 0.32;
          o.connect(og); og.connect(filter);
          oscs.push(o);
        });
        filter.Q.value = 2.0;
        filter.frequency.setValueAtTime(4200, t0);
        filter.frequency.exponentialRampToValueAtTime(650, t0 + Math.min(0.18, dur));
        rel = 0.07;
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp, t0 + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + rel);
      } else if (id === "neuro_pluck") {
        const o1 = this.ctx.createOscillator(); o1.type = "square";   o1.frequency.setValueAtTime(freq, t0); o1.detune.value = -5;
        const o2 = this.ctx.createOscillator(); o2.type = "triangle"; o2.frequency.setValueAtTime(freq * 2, t0);
        const og = this.ctx.createGain(); og.gain.value = 0.25;
        filter.Q.value = 3.2;
        filter.frequency.setValueAtTime(3400, t0);
        filter.frequency.exponentialRampToValueAtTime(380, t0 + Math.min(0.11, dur));
        o1.connect(filter); o2.connect(og); og.connect(filter);
        oscs.push(o1, o2);
        rel = 0.05;
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp, t0 + 0.003);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.08, dur) + rel);
      } else if (id === "atmo_pad") {
        const o1 = this.ctx.createOscillator(); o1.type = "sine";     o1.frequency.setValueAtTime(freq, t0);
        const o2 = this.ctx.createOscillator(); o2.type = "triangle"; o2.frequency.setValueAtTime(freq * 2, t0); o2.detune.value = 6;
        const og = this.ctx.createGain(); og.gain.value = 0.24;
        filter.frequency.setValueAtTime(2400, t0);
        o1.connect(filter); o2.connect(og); og.connect(filter);
        oscs.push(o1, o2);
        rel = 0.28;
        const atk = Math.min(0.045, dur * 0.28);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp * 0.72, t0 + atk);
        env.gain.setValueAtTime(amp * 0.62, t0 + Math.max(atk + 0.01, dur));
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + rel);
      } else {
        // liquid_keys (warm Rhodes)
        const o1 = this.ctx.createOscillator(); o1.type = "sine";     o1.frequency.setValueAtTime(freq, t0);
        const o2 = this.ctx.createOscillator(); o2.type = "triangle"; o2.frequency.setValueAtTime(freq * 2, t0);
        const bellG = this.ctx.createGain();
        bellG.gain.setValueAtTime(0.32, t0);
        bellG.gain.exponentialRampToValueAtTime(0.02, t0 + 0.14);
        filter.frequency.setValueAtTime(3200, t0);
        filter.frequency.exponentialRampToValueAtTime(1100, t0 + dur + 0.12);
        o1.connect(filter); o2.connect(bellG); bellG.connect(filter);
        oscs.push(o1, o2);
        rel = 0.18;
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp * 0.85, t0 + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + rel);
      }

      filter.connect(env);
      env.connect(this.leadBus);
      oscs.forEach((o) => o.start(t0));
      this.registerVoice(oscs, env, t0 + dur + rel + 0.03);
    }

    async audition(trackIndex, level) {
      await this.ensureReady();
      this.triggerVoice(trackIndex, level || 2, this.ctx.currentTime);
    }

    async auditionNote(bank, midi, synthId, level, durSec) {
      await this.ensureReady();
      if (bank === "bass") this.triggerBassNote(midi, durSec || 0.24, level || 2, synthId, this.ctx.currentTime);
      else this.triggerLeadNote(midi, durSec || 0.28, level || 2, synthId, this.ctx.currentTime);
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
      if (!this.isPlaying || !this.ctx) return;
      const lookahead = 0.11;
      while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
        const step = this.currentStep;
        const base16th = 60.0 / this.bpm / 4.0;
        const layers = typeof this.getLayers === "function"
          ? this.getLayers()
          : { drums: this.stepsRef ? { steps: this.stepsRef } : null, bass: null, lead: null };

        if (layers && layers.drums && layers.drums.steps) {
          for (let t = 0; t < 8; t++) {
            const level = layers.drums.steps[t][step];
            if (level > 0 && this.isTrackAudible(t)) {
              this.triggerVoice(t, level, this.nextNoteTime);
            }
          }
        }

        if (layers && layers.bass && Array.isArray(layers.bass.notes)) {
          const notes = layers.bass.notes;
          const base = layers.bass.baseMidi;
          const syn = layers.bass.synth || this.currentBassSynth;
          for (let i = 0; i < notes.length; i++) {
            const n = notes[i];
            if (n[0] === step) {
              const clipped = Math.min(n[2], this.stepCount - step);
              this.triggerBassNote(base + n[1], Math.max(0.05, clipped * base16th * 0.94), n[3], syn, this.nextNoteTime);
            }
          }
        }

        if (layers && layers.lead && Array.isArray(layers.lead.notes)) {
          const notes = layers.lead.notes;
          const base = layers.lead.baseMidi;
          const syn = layers.lead.synth || this.currentLeadSynth;
          for (let i = 0; i < notes.length; i++) {
            const n = notes[i];
            if (n[0] === step) {
              const clipped = Math.min(n[2], this.stepCount - step);
              this.triggerLeadNote(base + n[1], Math.max(0.05, clipped * base16th * 0.96), n[3], syn, this.nextNoteTime);
            }
          }
        }

        this.uiQueue.push({ step, time: this.nextNoteTime });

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

    async play(layersOrSteps) {
      if (typeof layersOrSteps === "function") {
        this.getLayers = layersOrSteps;
        this.stepsRef = null;
      } else if (Array.isArray(layersOrSteps)) {
        this.stepsRef = layersOrSteps;
        this.getLayers = null;
      }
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
      // Fade out active melodic voices cleanly
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.activeVoices.forEach(({ oscs, envGain }) => {
          try {
            envGain.gain.cancelScheduledValues(now);
            envGain.gain.setValueAtTime(Math.max(0.0001, envGain.gain.value), now);
            envGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
            oscs.forEach((o) => { try { o.stop(now + 0.035); } catch (_) {} });
          } catch (_) {}
        });
      }
      this.activeVoices.clear();
      if (typeof this.onStep === "function") this.onStep(-1);
    }
  }

  window.DNB_AUDIO = {
    KITS,
    BASS_SYNTHS,
    LEAD_SYNTHS,
    midiToFreq,
    engine: new DnBAudioEngine()
  };
})();
