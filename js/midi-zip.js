/**
 * DnB MIDI Vault v2 — Exportador binário MIDI (SMF Type 0) e ZIP sem dependências
 * - MIDI: 480 TPQ, Canal 10 (General MIDI Drums), suporte a Swing e Humanize
 * - ZIP: PKZIP método STORE com tabela CRC-32 pré-calculada (Uint32Array)
 */
(function () {
  "use strict";

  const TPQ = 480;            // Pulses per quarter note
  const STEP_TICKS = TPQ / 4; // 120 ticks = 1/16 note
  const TEXT_ENC = new TextEncoder();

  // Tabela CRC-32 pré-calculada uma única vez na carga do módulo
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function writeVLQ(out, value) {
    let v = value >>> 0;
    const buf = [v & 0x7f];
    while ((v >>= 7) > 0) buf.push((v & 0x7f) | 0x80);
    for (let i = buf.length - 1; i >= 0; i--) out.push(buf[i]);
  }

  function pushUint32BE(out, v) {
    out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }

  function pushUint16BE(out, v) {
    out.push((v >>> 8) & 0xff, v & 0xff);
  }

  function slugifyFile(str) {
    return str
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  // PRNG determinístico para que o "Humanize" soe musical e reproduzível
  function seededRand(seed) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function buildMidiBytes(beat, opts) {
    const options = opts || {};
    const tracksMeta = window.DNB_DATA.TRACKS;
    const bpm = Math.max(80, Math.min(240, Math.round(options.bpm || beat.bpm || 174)));
    const swingPct = Math.max(0, Math.min(45, Number(options.swing != null ? options.swing : beat.swing || 0)));
    const stepCount = options.stepCount === 16 ? 16 : 32;
    const humanize = Boolean(options.humanize);
    const rand = seededRand((beat.id || 1) * 7919);

    const events = [];
    const swingOffsetTicks = Math.round((swingPct / 100) * STEP_TICKS * 0.55);

    for (let t = 0; t < tracksMeta.length; t++) {
      const meta = tracksMeta[t];
      const row = beat.steps[t];
      for (let s = 0; s < stepCount; s++) {
        const level = row[s];
        if (!level) continue;

        let tick = s * STEP_TICKS;
        if (s % 2 === 1 && swingOffsetTicks > 0) tick += swingOffsetTicks;

        let vel = meta.vel[level] || 96;
        if (humanize) {
          const jitterVel = Math.round((rand() - 0.5) * 16);
          const jitterTick = Math.round((rand() - 0.5) * (t === 2 ? 10 : 5));
          vel = Math.max(24, Math.min(127, vel + jitterVel));
          tick = Math.max(0, tick + jitterTick);
        }

        const dur = (t === 4 || t === 5 || t === 6) ? Math.round(STEP_TICKS * 1.6) : Math.round(STEP_TICKS * 0.45);
        const offTick = Math.min(stepCount * STEP_TICKS - 1, tick + dur);

        // Prioriza Note Off antes de Note On se mesmo tick (type 0 vs 1)
        events.push({ tick, order: 1, data: [0x99, meta.midi, vel] });
        events.push({ tick: offTick, order: 0, data: [0x89, meta.midi, 0] });
      }
    }

    events.sort((a, b) => (a.tick - b.tick) || (a.order - b.order));

    const trk = [];
    // Track Name Meta Event
    const nameBytes = TEXT_ENC.encode(`${String(beat.id).padStart(3, "0")} - ${beat.name} [${beat.subgenreShort}]`);
    trk.push(0x00, 0xff, 0x03);
    writeVLQ(trk, nameBytes.length);
    for (let i = 0; i < nameBytes.length; i++) trk.push(nameBytes[i]);

    // Time Signature 4/4
    trk.push(0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08);

    // Tempo Meta Event (microseconds per quarter note)
    const mpqn = Math.round(60000000 / bpm);
    trk.push(0x00, 0xff, 0x51, 0x03, (mpqn >>> 16) & 0xff, (mpqn >>> 8) & 0xff, mpqn & 0xff);

    let lastTick = 0;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const delta = Math.max(0, ev.tick - lastTick);
      writeVLQ(trk, delta);
      trk.push(ev.data[0], ev.data[1], ev.data[2]);
      lastTick = ev.tick;
    }

    // End of Track alinhado ao final do loop
    const endDelta = Math.max(0, stepCount * STEP_TICKS - lastTick);
    writeVLQ(trk, endDelta);
    trk.push(0xff, 0x2f, 0x00);

    const header = [];
    header.push(0x4d, 0x54, 0x68, 0x64); // "MThd"
    pushUint32BE(header, 6);
    pushUint16BE(header, 0);             // Format 0
    pushUint16BE(header, 1);             // 1 track
    pushUint16BE(header, TPQ);           // 480 PPQ

    header.push(0x4d, 0x54, 0x72, 0x6b); // "MTrk"
    pushUint32BE(header, trk.length);

    const out = new Uint8Array(header.length + trk.length);
    out.set(header, 0);
    out.set(trk, header.length);
    return out;
  }

  function makeMidiFilename(beat, bpm) {
    const num = String(beat.id).padStart(3, "0");
    return `${num}_${slugifyFile(beat.name)}_${Math.round(bpm || beat.bpm)}bpm.mid`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadMidi(beat, opts) {
    const bytes = buildMidiBytes(beat, opts);
    const blob = new Blob([bytes], { type: "audio/midi" });
    triggerDownload(blob, makeMidiFilename(beat, (opts && opts.bpm) || beat.bpm));
  }

  function dosDateTime(date) {
    const yr = Math.max(1980, date.getFullYear());
    const mo = date.getMonth() + 1;
    const da = date.getDate();
    const hr = date.getHours();
    const mi = date.getMinutes();
    const se = Math.floor(date.getSeconds() / 2);
    return {
      time: ((hr & 0x1f) << 11) | ((mi & 0x3f) << 5) | (se & 0x1f),
      date: (((yr - 1980) & 0x7f) << 9) | ((mo & 0x0f) << 5) | (da & 0x1f)
    };
  }

  function writeU16LE(view, off, val) { view.setUint16(off, val & 0xffff, true); }
  function writeU32LE(view, off, val) { view.setUint32(off, val >>> 0, true); }

  function buildZipBytes(files) {
    const now = dosDateTime(new Date());
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const nameBytes = TEXT_ENC.encode(f.name);
      const data = f.data;
      const crc = crc32(data);

      // Local File Header (30 + nameBytes.length)
      const lfh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lfh.buffer);
      writeU32LE(lv, 0, 0x04034b50);
      writeU16LE(lv, 4, 20);          // version needed
      writeU16LE(lv, 6, 0x0800);      // UTF-8 flag
      writeU16LE(lv, 8, 0);           // method 0 = STORE
      writeU16LE(lv, 10, now.time);
      writeU16LE(lv, 12, now.date);
      writeU32LE(lv, 14, crc);
      writeU32LE(lv, 18, data.length);
      writeU32LE(lv, 22, data.length);
      writeU16LE(lv, 26, nameBytes.length);
      writeU16LE(lv, 28, 0);
      lfh.set(nameBytes, 30);

      localParts.push(lfh, data);

      // Central Directory File Header (46 + nameBytes.length)
      const cdfh = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cdfh.buffer);
      writeU32LE(cv, 0, 0x02014b50);
      writeU16LE(cv, 4, 20);          // version made by
      writeU16LE(cv, 6, 20);          // version needed
      writeU16LE(cv, 8, 0x0800);      // UTF-8 flag
      writeU16LE(cv, 10, 0);          // STORE
      writeU16LE(cv, 12, now.time);
      writeU16LE(cv, 14, now.date);
      writeU32LE(cv, 16, crc);
      writeU32LE(cv, 20, data.length);
      writeU32LE(cv, 24, data.length);
      writeU16LE(cv, 28, nameBytes.length);
      writeU16LE(cv, 30, 0);
      writeU16LE(cv, 32, 0);
      writeU16LE(cv, 34, 0);
      writeU16LE(cv, 36, 0);
      writeU32LE(cv, 38, 0);
      writeU32LE(cv, 42, offset);
      cdfh.set(nameBytes, 46);
      centralParts.push(cdfh);

      offset += lfh.length + data.length;
    }

    let cdSize = 0;
    for (let i = 0; i < centralParts.length; i++) cdSize += centralParts[i].length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    writeU32LE(ev, 0, 0x06054b50);
    writeU16LE(ev, 4, 0);
    writeU16LE(ev, 6, 0);
    writeU16LE(ev, 8, files.length);
    writeU16LE(ev, 10, files.length);
    writeU32LE(ev, 12, cdSize);
    writeU32LE(ev, 16, offset);
    writeU16LE(ev, 20, 0);

    const totalLen = offset + cdSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (let i = 0; i < localParts.length; i++) { out.set(localParts[i], pos); pos += localParts[i].length; }
    for (let i = 0; i < centralParts.length; i++) { out.set(centralParts[i], pos); pos += centralParts[i].length; }
    out.set(eocd, pos);
    return out;
  }

  function buildMidiMapText(beats, humanize) {
    const lines = [
      "DnB MIDI Vault v2 — Mapa General MIDI (Canal 10)",
      "=================================================",
      `Total de batidas neste pacote: ${beats.length}`,
      `Resolucao: 480 PPQ | Compasso: 4/4 | 32 steps (2 compassos em 16th)`,
      `Humanize aplicado: ${humanize ? "Sim" : "Nao (velocidade grid exata)"}`,
      "",
      "Mapeamento de notas (General MIDI Drums - Ch 10):",
      "  36 (C1)  - Kick / Bass Drum 1",
      "  37 (C#1) - Ghost / Side Stick",
      "  38 (D1)  - Acoustic Snare",
      "  39 (D#1) - Hand Clap / Perc",
      "  42 (F#1) - Closed Hi-Hat",
      "  46 (A#1) - Open Hi-Hat",
      "  49 (C#2) - Crash Cymbal 1",
      "  51 (D#2) - Ride Cymbal 1",
      "",
      "Lista de arquivos:"
    ];
    for (let i = 0; i < beats.length; i++) {
      const b = beats[i];
      lines.push(`  #${String(b.id).padStart(3, "0")} [${b.subgenreName}] ${b.name} (${b.bpm} BPM, swing ${b.swing}%)`);
    }
    return TEXT_ENC.encode(lines.join("\n"));
  }

  function downloadBatchZip(beats, opts, zipFilename) {
    const options = opts || {};
    const files = [];
    const subOrder = {};
    window.DNB_DATA.SUBGENRES.forEach((sg, idx) => {
      subOrder[sg.slug] = `${String(idx + 1).padStart(2, "0")}_${slugifyFile(sg.name)}`;
    });

    for (let i = 0; i < beats.length; i++) {
      const b = beats[i];
      const folder = subOrder[b.subgenre] || slugifyFile(b.subgenreName);
      const fname = makeMidiFilename(b, b.bpm);
      const midiBytes = buildMidiBytes(b, {
        bpm: b.bpm,
        swing: b.swing,
        stepCount: options.stepCount || 32,
        humanize: options.humanize
      });
      files.push({ name: `${folder}/${fname}`, data: midiBytes });
    }

    files.push({ name: "MIDI_MAP.txt", data: buildMidiMapText(beats, options.humanize) });
    const zipBytes = buildZipBytes(files);
    triggerDownload(new Blob([zipBytes], { type: "application/zip" }), zipFilename || "dnb-midi-vault.zip");
    return files.length - 1;
  }

  window.DNB_EXPORT = {
    crc32,
    buildMidiBytes,
    downloadMidi,
    buildZipBytes,
    downloadBatchZip,
    makeMidiFilename
  };
})();
