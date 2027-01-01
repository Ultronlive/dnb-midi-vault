/**
 * DnB MIDI Vault v3 — Exportador binário MIDI (SMF Type 0) e ZIP sem dependências
 * - MIDI: 480 TPQ, Canal 10 (GM Drums) e Canal 1 (Bass / Lead melódico com Program Change + Key Sig)
 * - Suporte a Swing, Humanize, Transposição de Tom/Oitava e loop de 16 ou 32 steps
 * - ZIP: PKZIP método STORE com tabela CRC-32 pré-calculada (Uint32Array)
 */
(function () {
  "use strict";

  const TPQ = 480;            // Pulses per quarter note
  const STEP_TICKS = TPQ / 4; // 120 ticks = 1/16 note
  const TEXT_ENC = new TextEncoder();

  // Mapeamento de Key Signature (quintas / bemóis em modo menor)
  const MINOR_KEY_SIG = {
    "A": 0, "E": 1, "B": 2, "F#": 3, "C#": 4, "Ab": -7,
    "D": -1, "G": -2, "C": -3, "F": -4, "Bb": -5, "Eb": -6
  };

  const SYNTH_PROGRAMS = {
    reese: 38,       // Synth Bass 1
    sub808: 33,      // Electric Bass (finger) / warm sub
    neuro: 39,       // Synth Bass 2
    jumpup: 38,      // Synth Bass 1
    liquid_keys: 4,  // Electric Piano 1 (Rhodes)
    rave_stab: 81,   // Lead 2 (sawtooth)
    neuro_pluck: 80, // Lead 1 (square)
    atmo_pad: 89     // Pad 2 (warm)
  };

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
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/#/g, "s")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  function seededRand(seed) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function pushMetaText(trk, typeByte, text) {
    const bytes = TEXT_ENC.encode(text);
    trk.push(0x00, 0xff, typeByte);
    writeVLQ(trk, bytes.length);
    for (let i = 0; i < bytes.length; i++) trk.push(bytes[i]);
  }

  function buildMidiBytes(item, opts) {
    const options = opts || {};
    const bank = item.bank || "drums";
    const bpm = Math.max(80, Math.min(240, Math.round(options.bpm || item.bpm || 174)));
    const swingPct = Math.max(0, Math.min(45, Number(options.swing != null ? options.swing : item.swing || 0)));
    const stepCount = options.stepCount === 16 ? 16 : 32;
    const humanize = Boolean(options.humanize);
    const rand = seededRand(((item.id || 1) * 7919) ^ (bank === "bass" ? 313 : bank === "lead" ? 977 : 11));
    const swingOffsetTicks = Math.round((swingPct / 100) * STEP_TICKS * 0.55);
    const totalTicks = stepCount * STEP_TICKS;

    const events = [];
    const trk = [];

    // Track Name + Time Sig + Tempo
    const idStr = String(item.id).padStart(3, "0");
    if (bank === "drums") {
      pushMetaText(trk, 0x03, `${idStr} - ${item.name} [DRUMS · ${item.subgenreShort}]`);
    } else {
      const keyLabel = `${options.key || item.key} ${item.scaleLabel || "Minor"}`;
      pushMetaText(trk, 0x03, `${idStr} - ${item.name} [${bank.toUpperCase()} · ${keyLabel} · ${item.subgenreShort}]`);
    }
    trk.push(0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08);
    const mpqn = Math.round(60000000 / bpm);
    trk.push(0x00, 0xff, 0x51, 0x03, (mpqn >>> 16) & 0xff, (mpqn >>> 8) & 0xff, mpqn & 0xff);

    if (bank === "drums") {
      const tracksMeta = window.DNB_DATA.TRACKS;
      for (let t = 0; t < tracksMeta.length; t++) {
        const meta = tracksMeta[t];
        const row = item.steps[t];
        for (let s = 0; s < stepCount; s++) {
          const level = row[s];
          if (!level) continue;
          let tick = s * STEP_TICKS;
          if (s % 2 === 1 && swingOffsetTicks > 0) tick += swingOffsetTicks;
          let vel = meta.vel[level] || 96;
          if (humanize) {
            vel = Math.max(24, Math.min(127, vel + Math.round((rand() - 0.5) * 16)));
            tick = Math.max(0, tick + Math.round((rand() - 0.5) * (t === 2 ? 10 : 5)));
          }
          const dur = (t === 4 || t === 5 || t === 6) ? Math.round(STEP_TICKS * 1.6) : Math.round(STEP_TICKS * 0.45);
          const offTick = Math.min(totalTicks - 1, tick + dur);
          events.push({ tick, order: 1, data: [0x99, meta.midi, vel] });
          events.push({ tick: offTick, order: 0, data: [0x89, meta.midi, 0] });
        }
      }
    } else {
      // Melodic bank: Channel 1 (0x90 / 0x80)
      const keyName = options.key || item.key || "F";
      const sf = MINOR_KEY_SIG[keyName] != null ? MINOR_KEY_SIG[keyName] : 0;
      trk.push(0x00, 0xff, 0x59, 0x02, sf & 0xff, 0x01); // Key Signature (minor mode)

      const synthId = options.synth || item.synth || (bank === "bass" ? "reese" : "liquid_keys");
      const program = SYNTH_PROGRAMS[synthId] != null ? SYNTH_PROGRAMS[synthId] : (bank === "bass" ? 38 : 81);
      trk.push(0x00, 0xc0, program & 0x7f);

      const baseMidi = Math.max(12, Math.min(96, Number(options.baseMidi != null ? options.baseMidi : item.baseMidi)));
      const velMap = [0, 62, 100, 127];
      const notes = item.notes || [];

      for (let i = 0; i < notes.length; i++) {
        const [step, semi, lenSteps, velLevel] = notes[i];
        if (step >= stepCount) continue;

        const pitch = Math.max(0, Math.min(127, baseMidi + semi));
        let tick = step * STEP_TICKS;
        if (step % 2 === 1 && swingOffsetTicks > 0) tick += swingOffsetTicks;

        let vel = velMap[velLevel] || 100;
        if (humanize) {
          vel = Math.max(30, Math.min(127, vel + Math.round((rand() - 0.5) * 14)));
          tick = Math.max(0, tick + Math.round((rand() - 0.5) * 6));
        }

        const clippedSteps = Math.min(lenSteps, stepCount - step);
        const rawDur = clippedSteps * STEP_TICKS;
        const gatePad = bank === "bass" ? Math.min(6, Math.round(rawDur * 0.08)) : Math.min(4, Math.round(rawDur * 0.06));
        const offTick = Math.min(totalTicks - 1, Math.max(tick + 18, tick + rawDur - gatePad));

        events.push({ tick, order: 1, data: [0x90, pitch, vel] });
        events.push({ tick: offTick, order: 0, data: [0x80, pitch, 0] });
      }
    }

    events.sort((a, b) => (a.tick - b.tick) || (a.order - b.order));

    let lastTick = 0;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      writeVLQ(trk, Math.max(0, ev.tick - lastTick));
      trk.push(ev.data[0], ev.data[1], ev.data[2]);
      lastTick = ev.tick;
    }

    writeVLQ(trk, Math.max(0, totalTicks - lastTick));
    trk.push(0xff, 0x2f, 0x00);

    const header = [];
    header.push(0x4d, 0x54, 0x68, 0x64); // MThd
    pushUint32BE(header, 6);
    pushUint16BE(header, 0);             // SMF Format 0
    pushUint16BE(header, 1);             // 1 track
    pushUint16BE(header, TPQ);           // 480 TPQ
    header.push(0x4d, 0x54, 0x72, 0x6b); // MTrk
    pushUint32BE(header, trk.length);

    const out = new Uint8Array(header.length + trk.length);
    out.set(header, 0);
    out.set(trk, header.length);
    return out;
  }

  function makeMidiFilename(item, opts) {
    const options = typeof opts === "number" ? { bpm: opts } : (opts || {});
    const bank = item.bank || "drums";
    const num = String(item.id).padStart(3, "0");
    const bpm = Math.round(options.bpm || item.bpm || 174);
    const nameSlug = slugifyFile(item.name);
    if (bank === "drums") return `${num}_${nameSlug}_${bpm}bpm.mid`;
    const keyRaw = options.key || item.key || "F";
    const keySlug = keyRaw.replace("#", "s") + "m";
    return `${num}_${nameSlug}_${keySlug}_${bpm}bpm.mid`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1800);
  }

  function downloadMidi(item, opts) {
    const bytes = buildMidiBytes(item, opts);
    const blob = new Blob([bytes], { type: "audio/midi" });
    triggerDownload(blob, makeMidiFilename(item, opts));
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
      const nameBytes = TEXT_ENC.encode(f.path);
      const data = f.data;
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      writeU32LE(lv, 0, 0x04034b50);
      writeU16LE(lv, 4, 20);
      writeU16LE(lv, 6, 0x0800); // UTF-8
      writeU16LE(lv, 8, 0);      // STORE
      writeU16LE(lv, 10, now.time);
      writeU16LE(lv, 12, now.date);
      writeU32LE(lv, 14, crc);
      writeU32LE(lv, 18, data.length);
      writeU32LE(lv, 22, data.length);
      writeU16LE(lv, 26, nameBytes.length);
      writeU16LE(lv, 28, 0);
      lh.set(nameBytes, 30);

      localParts.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      writeU32LE(cv, 0, 0x02014b50);
      writeU16LE(cv, 4, 20);
      writeU16LE(cv, 6, 20);
      writeU16LE(cv, 8, 0x0800);
      writeU16LE(cv, 10, 0);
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
      ch.set(nameBytes, 46);

      centralParts.push(ch);
      offset += lh.length + data.length;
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

  function buildReadmeMap(items) {
    const drumsCount = items.filter((x) => (x.bank || "drums") === "drums").length;
    const bassCount = items.filter((x) => x.bank === "bass").length;
    const leadCount = items.filter((x) => x.bank === "lead").length;
    return [
      "DnB MIDI Vault v3 — Mapa MIDI & Guia de Importacao",
      "==================================================",
      `Arquivos neste pacote: ${items.length} (${drumsCount} Batidas · ${bassCount} Baixos · ${leadCount} Leads)`,
      "",
      "1) BATIDAS (Canal 10 — General MIDI Drums)",
      "   Kick: C1 (36) | Snare: D1 (38) | Ghost/Rim: C#1 (37)",
      "   CHH: F#1 (42) | OHH: A#1 (46) | Ride: D#2 (51) | Crash: C#2 (49) | Perc/Clap: D#1 (39)",
      "",
      "2) BAIXO / BASS (Canal 1 — Melodico Monofonico)",
      "   Tom original gravado no nome do arquivo (ex.: _Fm_172bpm.mid) e no evento Key Signature.",
      "   Faixa de notas: E1..G3 (sub/mid prontos para Reese, 808, Neuro ou Jump Up).",
      "",
      "3) LEAD / MELODIA (Canal 1 — Melodico Polifonico)",
      "   Program Change automatico (Rhodes / Saw Stab / Square Pluck / Warm Pad).",
      "   Cada arquivo #ID corresponde diretamente ao mesmo #ID de Batida e Baixo!",
      "   Dica: arraste Batida #017 + Baixo #017 + Lead #017 para a mesma timeline na sua DAW.",
      ""
    ].join("\n");
  }

  function downloadBatchZip(items, opts, zipFilename) {
    const subOrder = {};
    window.DNB_DATA.SUBGENRES.forEach((sg, idx) => {
      subOrder[sg.slug] = `${String(idx + 1).padStart(2, "0")}_${slugifyFile(sg.short)}`;
    });

    const banksPresent = new Set(items.map((x) => x.bank || "drums"));
    const multiBank = banksPresent.size > 1;
    const bankFolder = {
      drums: "01_DRUMS",
      bass: "02_BASS",
      lead: "03_LEAD_MELODY"
    };

    const files = items.map((item) => {
      const bank = item.bank || "drums";
      const sgFolder = subOrder[item.subgenre] || slugifyFile(item.subgenreShort || "Other");
      const fname = makeMidiFilename(item, opts);
      const path = multiBank ? `${bankFolder[bank]}/${sgFolder}/${fname}` : `${sgFolder}/${fname}`;
      return {
        path,
        data: buildMidiBytes(item, opts)
      };
    });

    files.push({
      path: "MIDI_MAP.txt",
      data: TEXT_ENC.encode(buildReadmeMap(items))
    });

    const zipBytes = buildZipBytes(files);
    const blob = new Blob([zipBytes], { type: "application/zip" });
    triggerDownload(blob, zipFilename || "dnb_midi_vault_v3.zip");
    return items.length;
  }

  function downloadAllVaultZip(opts) {
    const all = [
      ...window.DNB_DATA.BEATS,
      ...window.DNB_BASS.PATTERNS,
      ...window.DNB_LEAD.PATTERNS
    ];
    return downloadBatchZip(all, opts, "dnb_midi_vault_576_padroes.zip");
  }

  window.DNB_EXPORT = {
    buildMidiBytes,
    makeMidiFilename,
    downloadMidi,
    downloadBatchZip,
    downloadAllVaultZip
  };
})();
