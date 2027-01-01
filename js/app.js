/**
 * DnB MIDI Vault v3 — Controller Multi-Banco (Batidas, Baixo & Lead)
 * - 576 padrões únicos sincronizados por #ID (192 Batidas + 192 Baixos + 192 Leads)
 * - Sequenciador 32 steps (GM Ch 10) + Piano Roll interativo 32 steps (Mono/Poli Ch 1)
 * - Player sincronizado em camadas (+ Batida / + Baixo / + Lead) via WebAudio Worker
 * - Playhead em cache (sem re-render durante playback) e event delegation na biblioteca
 */
(function () {
  "use strict";

  const DRUMS = window.DNB_DATA;
  const BASS = window.DNB_BASS;
  const LEAD = window.DNB_LEAD;
  const { KITS, BASS_SYNTHS, LEAD_SYNTHS, engine } = window.DNB_AUDIO;
  const { downloadMidi, downloadBatchZip, downloadAllVaultZip } = window.DNB_EXPORT;

  const STORAGE_KEY = "dnb_midi_vault_v3_prefs";
  const LEGACY_STORAGE_KEY = "dnb_midi_vault_v2_prefs";

  const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const BLACK_PC = new Set([1, 3, 6, 8, 10]);
  const DEGREE_LABELS = {
    0: "R", 1: "b2", 2: "2", 3: "b3", 4: "3", 5: "4",
    6: "b5", 7: "5", 8: "b6", 9: "6", 10: "b7", 11: "7"
  };
  const DUR_CYCLE = [1, 2, 4, 6, 8];

  const BANK_META = {
    drums: { label: "Batidas",        short: "Batida", color: "#06d6a0", slug: "batidas" },
    bass:  { label: "Baixo",          short: "Baixo",  color: "#38bdf8", slug: "baixo" },
    lead:  { label: "Lead / Melodia", short: "Lead",   color: "#c084fc", slug: "lead" }
  };

  // Snapshot original key/baseMidi once so "Original" restores transpositions too
  [BASS, LEAD].forEach((mod) => {
    mod.PATTERNS.forEach((p) => {
      if (p._origKey == null) p._origKey = p.key;
      if (p._origBaseMidi == null) p._origBaseMidi = p.baseMidi;
    });
  });

  const state = {
    activeBank: "drums",
    selectedId: 1,
    playingId: null,
    layers: { drums: true, bass: false, lead: false },
    activeFilter: "all",
    search: "",
    sort: "id",
    viewMode: "cards",
    humanize: false,
    stepCount: 32,
    prMode: "scale", // "scale" | "chrom"
    prDur: 2,
    octaveOffsets: { bass: {}, lead: {} },
    userSynthOverride: { bass: false, lead: false },
    favorites: new Set(), // keys: `${bank}:${id}`
    mutes: new Array(8).fill(false),
    solos: new Array(8).fill(false),
    undoStacks: { drums: [], bass: [], lead: [] },
    tapTimes: [],
    lastPlayhead: -1,
    lastPrPlayhead: -1,
    isPainting: false,
    paintValue: 2,
    paintTrack: -1
  };

  // Cache DOM refs
  const dom = {};
  let bankTabs = [];
  let durBtns = [];
  let cellMatrix = [];      // drums: [track][step] -> button
  let headCells = [];       // drums: [step] -> div
  let trackRows = [];       // drums: [track] -> div
  let muteBtns = [];
  let soloBtns = [];
  let prHeadCells = [];     // piano roll: [step] -> div
  let prStepBgCells = [];   // piano roll: [step] -> Array<button>

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function midiToName(midi) {
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    return `${NOTE_NAMES[pc]}${oct}`;
  }

  function padId(id) {
    return String(id).padStart(3, "0");
  }

  function favKey(bank, id) {
    return `${bank}:${id}`;
  }

  function getBankMod(bank) {
    if (bank === "bass") return BASS;
    if (bank === "lead") return LEAD;
    return DRUMS;
  }

  function getBankItems(bank) {
    if (bank === "bass") return BASS.PATTERNS;
    if (bank === "lead") return LEAD.PATTERNS;
    return DRUMS.BEATS;
  }

  function getItem(bank, id) {
    const items = getBankItems(bank);
    return items.find((x) => x.id === id) || items[0];
  }

  function getCurrentItem() {
    return getItem(state.activeBank, state.selectedId);
  }

  function getOctOffset(bank, id) {
    if (bank === "drums") return 0;
    return state.octaveOffsets[bank][id] || 0;
  }

  function getEffectiveSynth(bank, item) {
    if (bank === "bass") {
      return state.userSynthOverride.bass ? engine.currentBassSynth : (item.synth || engine.currentBassSynth);
    }
    if (bank === "lead") {
      return state.userSynthOverride.lead ? engine.currentLeadSynth : (item.synth || engine.currentLeadSynth);
    }
    return engine.currentKit;
  }

  function getSynthLabel(bank, synthId) {
    const list = bank === "bass" ? BASS_SYNTHS : (bank === "lead" ? LEAD_SYNTHS : KITS);
    const found = list.find((s) => s.id === synthId);
    return found ? found.name : synthId;
  }

  function countBankFavorites(bank) {
    const prefix = `${bank}:`;
    let c = 0;
    state.favorites.forEach((k) => { if (k.startsWith(prefix)) c++; });
    return c;
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p.favorites)) state.favorites = new Set(p.favorites.map(String));
        if (p.viewMode === "cards" || p.viewMode === "list") state.viewMode = p.viewMode;
        if (typeof p.kit === "string") engine.currentKit = p.kit;
        if (typeof p.bassSynth === "string") {
          engine.currentBassSynth = p.bassSynth;
          if (p.bassSynthOverride) state.userSynthOverride.bass = true;
        }
        if (typeof p.leadSynth === "string") {
          engine.currentLeadSynth = p.leadSynth;
          if (p.leadSynthOverride) state.userSynthOverride.lead = true;
        }
        if (typeof p.volume === "number") engine.setVolume(p.volume);
        if (p.prMode === "scale" || p.prMode === "chrom") state.prMode = p.prMode;
        if (DUR_CYCLE.includes(p.prDur)) state.prDur = p.prDur;
        return;
      }
      // Migração suave de favoritos v2
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const lp = JSON.parse(legacyRaw);
        if (Array.isArray(lp.favorites)) {
          lp.favorites.forEach((id) => state.favorites.add(favKey("drums", id)));
        }
        if (lp.viewMode === "cards" || lp.viewMode === "list") state.viewMode = lp.viewMode;
        if (typeof lp.kit === "string") engine.currentKit = lp.kit;
        if (typeof lp.volume === "number") engine.setVolume(lp.volume);
      }
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        favorites: Array.from(state.favorites),
        viewMode: state.viewMode,
        kit: engine.currentKit,
        bassSynth: engine.currentBassSynth,
        leadSynth: engine.currentLeadSynth,
        bassSynthOverride: state.userSynthOverride.bass,
        leadSynthOverride: state.userSynthOverride.lead,
        volume: engine.volume,
        prMode: state.prMode,
        prDur: state.prDur
      }));
    } catch (_) {}
  }

  let toastTimer = null;
  function toast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove("is-show"), 2300);
  }

  // ---------- Sparklines SVG ultraleves ----------
  function buildDrumSparkSvg(steps) {
    const w = 160;
    const sw = w / 32;
    let kickP = "", snareP = "", hatP = "";
    for (let s = 0; s < 32; s++) {
      const x = (s * sw + 0.4).toFixed(1);
      const bw = (sw - 1).toFixed(1);
      if (steps[0][s] > 0) {
        const h = steps[0][s] === 3 ? 4.4 : 3.0;
        kickP += `M${x} ${(15 - h).toFixed(1)}h${bw}v${h.toFixed(1)}h-${bw}z`;
      }
      if (steps[1][s] > 0 || steps[2][s] > 0) {
        const v = steps[1][s] > 0 ? steps[1][s] : 1;
        const h = v >= 2 ? 3.8 : 2.1;
        snareP += `M${x} ${(10 - h).toFixed(1)}h${bw}v${h.toFixed(1)}h-${bw}z`;
      }
      if (steps[3][s] > 0 || steps[4][s] > 0 || steps[5][s] > 0) {
        const open = steps[4][s] > 0;
        const h = open ? 3.6 : 2.0;
        hatP += `M${x} ${(4.5 - h).toFixed(1)}h${bw}v${h.toFixed(1)}h-${bw}z`;
      }
    }
    return `<svg class="bc-spark" viewBox="0 0 ${w} 16" preserveAspectRatio="none" aria-hidden="true">` +
      `<path d="${hatP}" fill="#06d6a0" opacity="0.72"/>` +
      `<path d="${snareP}" fill="#ff9f1c" opacity="0.9"/>` +
      `<path d="${kickP}" fill="#ff4d6d"/>` +
      `</svg>`;
  }

  function buildMelodicSparkSvg(notes, bank) {
    const w = 160;
    const sw = w / 32;
    const color = bank === "lead" ? "#c084fc" : "#38bdf8";
    let mainP = "";
    let accP = "";
    for (let i = 0; i < notes.length; i++) {
      const [st, semi, len, vel] = notes[i];
      const x = (st * sw + 0.4).toFixed(1);
      const bw = Math.max(2.2, len * sw - 0.8).toFixed(1);
      const y = (13.2 - (semi / 24) * 11.4).toFixed(1);
      const h = bank === "lead" ? "1.9" : "2.6";
      const seg = `M${x} ${y}h${bw}v${h}h-${bw}z`;
      if (vel >= 3) accP += seg;
      else mainP += seg;
    }
    return `<svg class="bc-spark" viewBox="0 0 ${w} 16" preserveAspectRatio="none" aria-hidden="true">` +
      `<path d="M0 14h160" stroke="${color}" stroke-opacity="0.18" stroke-width="0.6"/>` +
      `<path d="${mainP}" fill="${color}" opacity="0.72"/>` +
      `<path d="${accP}" fill="${color}"/>` +
      `</svg>`;
  }

  function buildSparkSvg(item, bank) {
    const b = bank || state.activeBank;
    if (b === "drums") return buildDrumSparkSvg(item.steps);
    return buildMelodicSparkSvg(item.notes, b);
  }

  // ---------- DOM Cache ----------
  function cacheDom() {
    const ids = [
      "engineStatus", "shortcutsBtn", "exportFilteredBtn", "exportBankBtn",
      "exportAllBtn", "syncMatchHint", "prevBeatBtn", "nextBeatBtn", "playMasterBtn",
      "playMasterIcon", "beatIdBadge", "subgenreBadge", "keyBadge",
      "beatTitle", "tapTempoBtn", "bpmSlider", "bpmInput", "swingVal",
      "swingSlider", "soundLabel", "kitSelect", "keyCtrlBox", "keySelect",
      "octCtrlBox", "octSelect", "volVal", "volSlider", "layerStrip",
      "layerDrumsBtn", "layerBassBtn", "layerLeadBtn", "humanizeBtn",
      "loopLenBtn", "undoBtn", "mutateBtn", "clearBtn", "resetBtn",
      "favMasterBtn", "downloadMidiBtn", "drumSeqView", "seqHeader",
      "seqRows", "pianoRollView", "prModeScaleBtn", "prModeChromBtn",
      "prDurGroup", "prModeHint", "prHeader", "prRows", "footerLegend",
      "densityMeta", "libHeading", "visibleCount", "searchInput",
      "sortSelect", "viewCardsBtn", "viewListBtn", "filterPills",
      "beatsContainer", "shortcutsModal", "closeShortcutsBtn", "toast"
    ];
    ids.forEach((id) => { dom[id] = document.getElementById(id); });
    bankTabs = Array.from(document.querySelectorAll(".bank-tab[data-bank]"));
    durBtns = Array.from(dom.prDurGroup.querySelectorAll(".dur-btn[data-len]"));
  }

  function buildKeySelectOptions() {
    dom.keySelect.innerHTML = BASS.KEY_NAMES.map((k) =>
      `<option value="${k}">${k}m</option>`
    ).join("");
  }

  function populateSoundSelect() {
    const bank = state.activeBank;
    const item = getCurrentItem();
    if (bank === "drums") {
      dom.soundLabel.textContent = "Drum Kit";
      dom.kitSelect.innerHTML = KITS.map((k) =>
        `<option value="${k.id}">${esc(k.name)}</option>`
      ).join("");
      dom.kitSelect.value = engine.currentKit;
    } else if (bank === "bass") {
      dom.soundLabel.textContent = "Bass Synth";
      dom.kitSelect.innerHTML = BASS_SYNTHS.map((s) =>
        `<option value="${s.id}">${esc(s.name)}</option>`
      ).join("");
      if (!state.userSynthOverride.bass && item.synth) {
        engine.setBassSynth(item.synth);
      }
      dom.kitSelect.value = engine.currentBassSynth;
    } else {
      dom.soundLabel.textContent = "Lead Synth";
      dom.kitSelect.innerHTML = LEAD_SYNTHS.map((s) =>
        `<option value="${s.id}">${esc(s.name)}</option>`
      ).join("");
      if (!state.userSynthOverride.lead && item.synth) {
        engine.setLeadSynth(item.synth);
      }
      dom.kitSelect.value = engine.currentLeadSynth;
    }
  }

  // ---------- Drum Sequencer Grid ----------
  function buildSequencerGrid() {
    const headFrag = document.createDocumentFragment();
    const corner = document.createElement("div");
    corner.className = "step-head";
    corner.style.textAlign = "left";
    corner.style.paddingLeft = "6px";
    corner.textContent = "TRILHA · GM CH10";
    headFrag.appendChild(corner);

    headCells = [];
    for (let s = 0; s < 32; s++) {
      const h = document.createElement("div");
      h.className = "step-head" + (s % 4 === 0 ? " is-beat" : "") + (s === 16 ? " is-bar-split" : "");
      h.textContent = String(s + 1);
      headFrag.appendChild(h);
      headCells.push(h);
    }
    dom.seqHeader.innerHTML = "";
    dom.seqHeader.appendChild(headFrag);

    const rowsFrag = document.createDocumentFragment();
    cellMatrix = [];
    trackRows = [];
    muteBtns = [];
    soloBtns = [];

    DRUMS.TRACKS.forEach((tr, ti) => {
      const row = document.createElement("div");
      row.className = "seq-row";
      row.style.setProperty("--tc", tr.color);

      const meta = document.createElement("div");
      meta.className = "track-meta";
      meta.innerHTML =
        `<span class="track-dot" style="background:${tr.color}"></span>` +
        `<button class="track-name-btn" type="button" data-audition="${ti}" title="${esc(tr.gmName)} — Clique para ouvir">${esc(tr.label)}</button>` +
        `<button class="ms-btn mute" type="button" data-mute="${ti}" title="Mute">M</button>` +
        `<button class="ms-btn solo" type="button" data-solo="${ti}" title="Solo">S</button>`;
      row.appendChild(meta);
      muteBtns.push(meta.querySelector(".mute"));
      soloBtns.push(meta.querySelector(".solo"));

      const cells = [];
      for (let s = 0; s < 32; s++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "step-cell" + (Math.floor(s / 4) % 2 === 1 ? " is-beat-alt" : "") + (s === 16 ? " is-bar-split" : "");
        btn.dataset.t = String(ti);
        btn.dataset.s = String(s);
        btn.dataset.vel = "0";
        btn.innerHTML = `<span class="vel-fill"></span>`;
        row.appendChild(btn);
        cells.push(btn);
      }
      cellMatrix.push(cells);
      trackRows.push(row);
      rowsFrag.appendChild(row);
    });

    dom.seqRows.innerHTML = "";
    dom.seqRows.appendChild(rowsFrag);
  }

  function updateDrumGrid(beat) {
    for (let t = 0; t < 8; t++) {
      const row = beat.steps[t];
      const cells = cellMatrix[t];
      for (let s = 0; s < 32; s++) {
        const v = String(row[s]);
        if (cells[s].dataset.vel !== v) cells[s].dataset.vel = v;
        cells[s].style.opacity = s >= state.stepCount ? "0.2" : "";
      }
    }
    const density = DRUMS.calcDensity(beat.steps);
    beat.density = density;
    dom.densityMeta.textContent = `${density} notas · Hash ${DRUMS.stepsToHash(beat.steps)}`;
  }

  function updateMuteSoloVisuals() {
    let anySolo = false;
    for (let i = 0; i < 8; i++) if (state.solos[i]) anySolo = true;
    for (let i = 0; i < 8; i++) {
      muteBtns[i].classList.toggle("is-on", state.mutes[i]);
      soloBtns[i].classList.toggle("is-on", state.solos[i]);
      const audible = anySolo ? state.solos[i] : !state.mutes[i];
      trackRows[i].classList.toggle("is-muted", !audible);
    }
    engine.setMutesSolos(state.mutes, state.solos);
  }

  // ---------- Piano Roll 32 Steps (Bass / Lead) ----------
  function buildPianoRollHeader() {
    const headFrag = document.createDocumentFragment();
    const corner = document.createElement("div");
    corner.className = "step-head";
    corner.style.textAlign = "left";
    corner.style.paddingLeft = "6px";
    corner.textContent = "NOTA · CH1";
    headFrag.appendChild(corner);

    prHeadCells = [];
    for (let s = 0; s < 32; s++) {
      const h = document.createElement("div");
      h.className = "step-head" + (s % 4 === 0 ? " is-beat" : "") + (s === 16 ? " is-bar-split" : "");
      h.textContent = String(s + 1);
      headFrag.appendChild(h);
      prHeadCells.push(h);
    }
    dom.prHeader.innerHTML = "";
    dom.prHeader.appendChild(headFrag);
  }

  function renderPianoRoll() {
    const bank = state.activeBank;
    if (bank === "drums") return;
    const isLead = bank === "lead";
    const mod = getBankMod(bank);
    const item = getCurrentItem();
    const scaleArr = mod.SCALES[item.scale] || mod.SCALES.minor;
    const scaleSet = new Set(scaleArr);

    dom.pianoRollView.style.setProperty("--pr-accent", isLead ? "var(--lead)" : "var(--bass)");
    dom.prModeScaleBtn.classList.toggle("is-active", state.prMode === "scale");
    dom.prModeChromBtn.classList.toggle("is-active", state.prMode === "chrom");
    durBtns.forEach((b) => b.classList.toggle("is-active", Number(b.dataset.len) === state.prDur));
    dom.prModeHint.textContent = isLead
      ? "Modo Polifônico (Lead) · Clique na tecla à esquerda para ouvir"
      : "Modo Monofônico (Baixo) · Clique na tecla à esquerda para ouvir";

    // Quais semitons (0..24) mostrar
    const usedSemis = new Set(item.notes.map((n) => n[1]));
    const rows = [];
    for (let semi = 24; semi >= 0; semi--) {
      if (state.prMode === "chrom" || scaleSet.has(semi % 12) || usedSemis.has(semi)) {
        rows.push(semi);
      }
    }

    // Indexa notas por semitom
    const notesBySemi = new Map();
    for (let i = 0; i < item.notes.length; i++) {
      const n = item.notes[i];
      if (!notesBySemi.has(n[1])) notesBySemi.set(n[1], []);
      notesBySemi.get(n[1]).push(n);
    }

    const prevScroll = dom.prRows.scrollTop;
    prStepBgCells = Array.from({ length: 32 }, () => []);
    const frag = document.createDocumentFragment();

    for (let r = 0; r < rows.length; r++) {
      const semi = rows[r];
      const midi = item.baseMidi + semi;
      const pc = ((midi % 12) + 12) % 12;
      const isRoot = semi % 12 === 0;
      const inScale = scaleSet.has(semi % 12);
      const deg = DEGREE_LABELS[semi % 12] || "";

      const row = document.createElement("div");
      row.className = "pr-row";

      const keyBtn = document.createElement("button");
      keyBtn.type = "button";
      keyBtn.className = "pr-key-btn" +
        (BLACK_PC.has(pc) ? " is-black" : "") +
        (isRoot ? " is-root" : "") +
        (!inScale ? " is-out-scale" : "");
      keyBtn.dataset.prKey = String(midi);
      keyBtn.title = `Ouvir ${midiToName(midi)} (MIDI ${midi})`;
      keyBtn.innerHTML = `<span>${midiToName(midi)}</span><span class="pr-key-deg">${deg}</span>`;
      row.appendChild(keyBtn);

      const lane = document.createElement("div");
      lane.className = "pr-lane" + (isLead ? " is-lead" : "") + (isRoot ? " is-root-row" : "");

      for (let s = 0; s < 32; s++) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "pr-bg-cell" +
          (Math.floor(s / 4) % 2 === 1 ? " is-beat-alt" : "") +
          (s === 16 ? " is-bar-split" : "") +
          (s >= state.stepCount ? " is-dim" : "");
        cell.dataset.semi = String(semi);
        cell.dataset.step = String(s);
        cell.setAttribute("aria-label", `${midiToName(midi)} step ${s + 1}`);
        lane.appendChild(cell);
        prStepBgCells[s].push(cell);
      }

      const rowNotes = notesBySemi.get(semi);
      if (rowNotes) {
        for (let i = 0; i < rowNotes.length; i++) {
          const [st, sm, ln, vel] = rowNotes[i];
          const visLen = Math.max(1, Math.min(ln, 32 - st));
          const bar = document.createElement("div");
          bar.className = "pr-note-bar" + (isLead ? " is-lead" : "");
          bar.dataset.step = String(st);
          bar.dataset.semi = String(sm);
          bar.dataset.vel = String(vel);
          bar.dataset.len = String(ln);
          bar.style.left = `calc(${(st / 32) * 100}% + 1px)`;
          bar.style.width = `calc(${(visLen / 32) * 100}% - 2px)`;
          if (st >= state.stepCount) bar.style.opacity = "0.22";
          if (visLen >= 2) bar.textContent = midiToName(midi);
          const velTxt = vel === 1 ? "Ghost" : vel === 3 ? "Accent" : "Normal";
          bar.title = `${midiToName(midi)} · Step ${st + 1} · Duração ${ln} · ${velTxt} (Clique: remover · Shift+Clique: velocity · Botão direito: duração)`;
          lane.appendChild(bar);
        }
      }

      row.appendChild(lane);
      frag.appendChild(row);
    }

    dom.prRows.innerHTML = "";
    dom.prRows.appendChild(frag);
    dom.prRows.scrollTop = prevScroll;

    // Restaura destaque de playhead atual caso esteja tocando
    state.lastPrPlayhead = -1;
    if (engine.isPlaying && engine.currentStep >= 0) {
      const shown = (engine.currentStep - 1 + state.stepCount) % state.stepCount;
      updatePrPlayhead(shown);
    }

    item.density = item.notes.length;
    const hash = mod.calcNotesHash(item.notes);
    dom.densityMeta.textContent = `${item.notes.length} notas · ${item.key} ${item.scaleLabel} · Hash ${hash}`;
  }

  function updatePrPlayhead(step) {
    const prev = state.lastPrPlayhead;
    if (prev === step) return;
    if (prev >= 0 && prev < 32) {
      if (prHeadCells[prev]) prHeadCells[prev].classList.remove("is-playhead");
      const oldCells = prStepBgCells[prev];
      if (oldCells) for (let i = 0; i < oldCells.length; i++) oldCells[i].classList.remove("is-playhead");
    }
    if (step >= 0 && step < 32) {
      if (prHeadCells[step]) prHeadCells[step].classList.add("is-playhead");
      const newCells = prStepBgCells[step];
      if (newCells) for (let i = 0; i < newCells.length; i++) newCells[i].classList.add("is-playhead");
    }
    state.lastPrPlayhead = step;
  }

  function updatePlayhead(step) {
    if (state.activeBank === "drums") {
      if (state.lastPrPlayhead !== -1) updatePrPlayhead(-1);
      const prev = state.lastPlayhead;
      if (prev === step) return;
      if (prev >= 0 && prev < 32) {
        headCells[prev].classList.remove("is-playhead");
        for (let t = 0; t < 8; t++) cellMatrix[t][prev].classList.remove("is-playhead");
      }
      if (step >= 0 && step < 32) {
        headCells[step].classList.add("is-playhead");
        for (let t = 0; t < 8; t++) cellMatrix[t][step].classList.add("is-playhead");
      }
      state.lastPlayhead = step;
    } else {
      if (state.lastPlayhead !== -1) {
        headCells[state.lastPlayhead].classList.remove("is-playhead");
        for (let t = 0; t < 8; t++) cellMatrix[t][state.lastPlayhead].classList.remove("is-playhead");
        state.lastPlayhead = -1;
      }
      updatePrPlayhead(step);
    }
  }

  // ---------- Layer Sync ----------
  function getActiveLayersPayload() {
    const drumItem = getItem("drums", state.selectedId);
    const bassItem = getItem("bass", state.selectedId);
    const leadItem = getItem("lead", state.selectedId);
    return {
      drums: state.layers.drums ? { steps: drumItem.steps } : null,
      bass: state.layers.bass ? {
        notes: bassItem.notes,
        baseMidi: bassItem.baseMidi,
        synth: getEffectiveSynth("bass", bassItem)
      } : null,
      lead: state.layers.lead ? {
        notes: leadItem.notes,
        baseMidi: leadItem.baseMidi,
        synth: getEffectiveSynth("lead", leadItem)
      } : null
    };
  }

  function renderLayerStrip() {
    dom.layerDrumsBtn.classList.toggle("is-active", state.layers.drums);
    dom.layerBassBtn.classList.toggle("is-active", state.layers.bass);
    dom.layerLeadBtn.classList.toggle("is-active", state.layers.lead);

    const activeNames = [];
    if (state.layers.drums) activeNames.push("Batida");
    if (state.layers.bass) activeNames.push("Baixo");
    if (state.layers.lead) activeNames.push("Lead");
    dom.syncMatchHint.innerHTML =
      `Sincronizado no <strong>#${padId(state.selectedId)}</strong> · ${activeNames.join(" + ")}`;
  }

  function renderFooterLegend() {
    if (state.activeBank === "drums") {
      dom.footerLegend.innerHTML =
        `<span>Clique: liga/desliga · Arraste: pinta · Shift+Clique: Ghost/Normal/Accent · Botão direito: Ghost</span>` +
        `<span class="vel-chip"><i class="vel-swatch g"></i>Ghost</span>` +
        `<span class="vel-chip"><i class="vel-swatch n"></i>Normal</span>` +
        `<span class="vel-chip"><i class="vel-swatch a"></i>Accent</span>`;
    } else {
      const c = state.activeBank === "lead" ? "var(--lead)" : "var(--bass)";
      dom.footerLegend.innerHTML =
        `<span>Clique vazio: cria nota · Clique na barra: remove · Shift+Clique: velocity · Botão direito: duração</span>` +
        `<span class="vel-chip"><i class="vel-swatch g" style="background:${c}"></i>Ghost</span>` +
        `<span class="vel-chip"><i class="vel-swatch n" style="background:${c}"></i>Normal</span>` +
        `<span class="vel-chip"><i class="vel-swatch a" style="background:${c};box-shadow:0 0 6px ${c}"></i>Accent</span>`;
    }
  }

  // ---------- Master Header & Editor Sync ----------
  function renderMasterHeader() {
    const bank = state.activeBank;
    const item = getCurrentItem();
    const isMelodic = bank !== "drums";

    bankTabs.forEach((tab) => {
      tab.classList.toggle("is-active", tab.dataset.bank === bank);
    });

    dom.beatIdBadge.textContent = `#${padId(item.id)}`;
    dom.subgenreBadge.textContent = item.subgenreName;
    dom.subgenreBadge.style.color = item.color;
    dom.subgenreBadge.style.background = `${item.color}22`;
    dom.beatTitle.textContent = item.name;

    // Key & Octave controls (somente Bass / Lead)
    dom.keyBadge.hidden = !isMelodic;
    dom.keyCtrlBox.hidden = !isMelodic;
    dom.octCtrlBox.hidden = !isMelodic;
    if (isMelodic) {
      const octOff = getOctOffset(bank, item.id);
      const octTag = octOff === 0 ? "" : (octOff > 0 ? " (+1)" : " (-1)");
      dom.keyBadge.textContent = `${item.key} ${item.scaleLabel}${octTag}`;
      dom.keyBadge.classList.toggle("is-lead", bank === "lead");
      dom.keySelect.value = item.key;
      dom.octSelect.value = String(octOff);
    }

    dom.bpmSlider.value = String(item.bpm);
    dom.bpmInput.value = String(item.bpm);
    dom.swingSlider.value = String(item.swing);
    dom.swingVal.textContent = `${item.swing}%`;
    dom.volSlider.value = String(Math.round(engine.volume * 100));
    dom.volVal.textContent = `${Math.round(engine.volume * 100)}%`;

    dom.humanizeBtn.classList.toggle("is-active", state.humanize);
    dom.loopLenBtn.textContent = `${state.stepCount} Steps`;
    dom.favMasterBtn.classList.toggle("is-active", state.favorites.has(favKey(bank, item.id)));

    const undoLen = state.undoStacks[bank].length;
    dom.undoBtn.disabled = undoLen === 0;
    dom.undoBtn.style.opacity = undoLen === 0 ? "0.45" : "1";

    const isPlaying = engine.isPlaying;
    dom.playMasterBtn.classList.toggle("is-playing", isPlaying);
    dom.playMasterIcon.innerHTML = isPlaying
      ? `<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>`
      : `<path d="M7 4.5v15l13-7.5z"/>`;

    dom.drumSeqView.hidden = isMelodic;
    dom.pianoRollView.hidden = !isMelodic;
    dom.libHeading.textContent = `Biblioteca · ${BANK_META[bank].label}`;

    populateSoundSelect();
    renderLayerStrip();
    renderFooterLegend();

    if (isMelodic) renderPianoRoll();
    else updateDrumGrid(item);
  }

  function selectItem(id, autoPlay) {
    const items = getBankItems(state.activeBank);
    const clamped = Math.max(1, Math.min(items.length, Number(id) || 1));
    if (state.selectedId !== clamped) {
      state.undoStacks = { drums: [], bass: [], lead: [] };
    }
    state.selectedId = clamped;
    const item = getCurrentItem();
    engine.bpm = item.bpm;
    engine.swing = item.swing;
    engine.stepCount = state.stepCount;
    renderMasterHeader();
    syncCardSelectionState();
    try { history.replaceState(null, "", `#${state.activeBank}=${item.id}`); } catch (_) {}
    if (autoPlay) startPlayback(item.id);
  }

  function switchBank(bank) {
    if (!BANK_META[bank] || state.activeBank === bank) return;
    // Limpa playhead visual do banco anterior
    updatePlayhead(-1);
    state.activeBank = bank;
    // Garante que o banco selecionado esteja ativo no player em camadas
    state.layers[bank] = true;

    const item = getCurrentItem();
    engine.bpm = item.bpm;
    engine.swing = item.swing;
    buildFilterPills();
    renderMasterHeader();
    renderLibrary();
    try { history.replaceState(null, "", `#${state.activeBank}=${item.id}`); } catch (_) {}
  }

  async function startPlayback(id) {
    if (id != null) state.selectedId = id;
    const item = getCurrentItem();
    state.playingId = state.selectedId;
    engine.bpm = item.bpm;
    engine.swing = item.swing;
    engine.stepCount = state.stepCount;
    await engine.play(getActiveLayersPayload);
    dom.engineStatus.textContent = engine.usingWorker ? "Worker ativo" : "Timer ativo";
    renderMasterHeader();
    syncCardSelectionState();
  }

  function stopPlayback() {
    engine.stop();
    state.playingId = null;
    renderMasterHeader();
    syncCardSelectionState();
  }

  // ---------- Library ----------
  function buildFilterPills() {
    const bank = state.activeBank;
    const items = getBankItems(bank);
    const pills = [
      { key: "all", label: "Todos", count: items.length, color: BANK_META[bank].color },
      { key: "fav", label: "★ Favoritos", count: countBankFavorites(bank), color: "#ffd166" }
    ];
    DRUMS.SUBGENRES.forEach((sg) => {
      pills.push({ key: sg.slug, label: sg.short, count: 16, color: sg.color });
    });

    dom.filterPills.innerHTML = pills.map((p) =>
      `<button type="button" class="filter-pill ${state.activeFilter === p.key ? "is-active" : ""}" data-filter="${p.key}" style="--pc:${p.color}">` +
      `<span class="pill-dot" style="background:${p.color}"></span>` +
      `${esc(p.label)} <span style="opacity:.6;font-family:var(--font-mono)">${p.count}</span></button>`
    ).join("");
  }

  function getFilteredItems() {
    const bank = state.activeBank;
    const items = getBankItems(bank).slice();
    const q = state.search.trim().toLowerCase();

    const list = items.filter((b) => {
      if (state.activeFilter === "fav" && !state.favorites.has(favKey(bank, b.id))) return false;
      if (state.activeFilter !== "all" && state.activeFilter !== "fav" && b.subgenre !== state.activeFilter) return false;
      if (q) {
        const extra = bank !== "drums"
          ? `${b.key} ${b.key}m ${b.scaleLabel} ${b.synth} ${getSynthLabel(bank, b.synth)}`
          : "";
        const hay = `${b.id} #${padId(b.id)} ${b.name} ${b.subgenreName} ${b.subgenreShort} ${(b.tags || []).join(" ")} ${b.bpm} ${extra}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sort === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (state.sort === "bpm") {
      list.sort((a, b) => a.bpm - b.bpm || a.id - b.id);
    } else if (state.sort === "density") {
      list.sort((a, b) => (b.density || 0) - (a.density || 0) || a.id - b.id);
    } else if (state.sort === "key" && bank !== "drums") {
      list.sort((a, b) => {
        const ka = BASS.KEY_NAMES.indexOf(a.key);
        const kb = BASS.KEY_NAMES.indexOf(b.key);
        return ka - kb || a.id - b.id;
      });
    } else {
      list.sort((a, b) => a.id - b.id);
    }
    return list;
  }

  function renderLibrary() {
    const bank = state.activeBank;
    const total = getBankItems(bank).length;
    const list = getFilteredItems();

    dom.visibleCount.textContent = `${list.length} / ${total}`;
    dom.beatsContainer.className = `beats-container view-${state.viewMode}`;
    dom.viewCardsBtn.classList.toggle("is-active", state.viewMode === "cards");
    dom.viewListBtn.classList.toggle("is-active", state.viewMode === "list");

    if (list.length === 0) {
      dom.beatsContainer.innerHTML = `<div class="empty-state">Nenhum padrão encontrado para esse filtro.</div>`;
      return;
    }

    const html = list.map((b) => {
      const sel = b.id === state.selectedId ? "is-selected" : "";
      const ply = (engine.isPlaying && state.playingId === b.id) ? "is-playing" : "";
      const fav = state.favorites.has(favKey(bank, b.id));
      const idStr = `#${padId(b.id)}`;
      const bpmLabel = bank === "drums" ? `${b.bpm} BPM` : `${b.bpm} BPM · ${b.key}m`;

      if (state.viewMode === "cards") {
        return `<article class="beat-card ${sel} ${ply}" data-id="${b.id}">` +
          `<div class="bc-head">` +
          `<span class="bc-id">${idStr}</span>` +
          `<span class="bc-sg" style="color:${b.color}">${esc(b.subgenreShort)}</span>` +
          `</div>` +
          `<div class="bc-title" title="${esc(b.name)}">${esc(b.name)}</div>` +
          buildSparkSvg(b, bank) +
          `<div class="bc-foot">` +
          `<span class="bc-bpm">${esc(bpmLabel)}</span>` +
          `<div class="bc-btns">` +
          `<button class="mini-btn play ${ply ? "is-on" : ""}" type="button" data-action="play" data-id="${b.id}" title="Preview">${ply ? "■" : "▶"}</button>` +
          `<button class="mini-btn fav ${fav ? "is-on" : ""}" type="button" data-action="fav" data-id="${b.id}" title="Favoritar">${fav ? "★" : "☆"}</button>` +
          `<button class="mini-btn" type="button" data-action="dl" data-id="${b.id}" title="Baixar .mid">↓</button>` +
          `</div></div></article>`;
      }

      return `<div class="beat-row ${sel} ${ply}" data-id="${b.id}">` +
        `<span class="br-id">${idStr}</span>` +
        `<span class="br-title">${esc(b.name)}</span>` +
        `<span class="br-sg" style="color:${b.color}"><span class="pill-dot" style="background:${b.color}"></span>${esc(b.subgenreShort)}</span>` +
        buildSparkSvg(b, bank) +
        `<span class="br-bpm">${esc(bpmLabel)}</span>` +
        `<div class="br-btns">` +
        `<button class="mini-btn play ${ply ? "is-on" : ""}" type="button" data-action="play" data-id="${b.id}" title="Preview">${ply ? "■" : "▶"}</button>` +
        `<button class="mini-btn fav ${fav ? "is-on" : ""}" type="button" data-action="fav" data-id="${b.id}" title="Favoritar">${fav ? "★" : "☆"}</button>` +
        `<button class="mini-btn" type="button" data-action="dl" data-id="${b.id}" title="Baixar .mid">↓</button>` +
        `</div></div>`;
    }).join("");

    dom.beatsContainer.innerHTML = html;
  }

  function syncCardSelectionState() {
    const bank = state.activeBank;
    const items = dom.beatsContainer.children;
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      const id = Number(el.dataset.id);
      if (!id) continue;
      el.classList.toggle("is-selected", id === state.selectedId);
      const isPly = engine.isPlaying && id === state.playingId;
      el.classList.toggle("is-playing", isPly);
      const pBtn = el.querySelector('[data-action="play"]');
      if (pBtn) {
        pBtn.classList.toggle("is-on", isPly);
        pBtn.textContent = isPly ? "■" : "▶";
      }
      const fBtn = el.querySelector('[data-action="fav"]');
      if (fBtn) {
        const fav = state.favorites.has(favKey(bank, id));
        fBtn.classList.toggle("is-on", fav);
        fBtn.textContent = fav ? "★" : "☆";
      }
    }
  }

  function refreshCurrentCardSparkline() {
    const bank = state.activeBank;
    const item = getCurrentItem();
    item.density = bank === "drums" ? DRUMS.calcDensity(item.steps) : item.notes.length;
    const el = dom.beatsContainer.querySelector(`[data-id="${item.id}"]`);
    if (!el) return;
    const spark = el.querySelector(".bc-spark");
    if (spark) spark.outerHTML = buildSparkSvg(item, bank);
    if (bank !== "drums") {
      const metaEl = el.querySelector(".bc-bpm, .br-bpm");
      if (metaEl) metaEl.textContent = `${item.bpm} BPM · ${item.key}m`;
    }
  }

  // ---------- Undo ----------
  function pushUndo() {
    const bank = state.activeBank;
    const item = getCurrentItem();
    const stack = state.undoStacks[bank];
    if (bank === "drums") {
      stack.push({ steps: DRUMS.cloneSteps(item.steps) });
    } else {
      const mod = getBankMod(bank);
      stack.push({
        notes: mod.cloneNotes(item.notes),
        key: item.key,
        baseMidi: item.baseMidi,
        oct: getOctOffset(bank, item.id)
      });
    }
    if (stack.length > 25) stack.shift();
  }

  function buildSingleMidiOpts(item, bank) {
    const opts = {
      bpm: item.bpm,
      swing: item.swing,
      stepCount: state.stepCount,
      humanize: state.humanize
    };
    if (bank !== "drums") {
      opts.key = item.key;
      opts.baseMidi = item.baseMidi;
      opts.synth = getEffectiveSynth(bank, item);
    }
    return opts;
  }

  function toggleFavorite(id) {
    const bank = state.activeBank;
    const key = favKey(bank, id);
    if (state.favorites.has(key)) state.favorites.delete(key);
    else state.favorites.add(key);
    savePrefs();
    buildFilterPills();
    renderMasterHeader();
    if (state.activeFilter === "fav") renderLibrary();
    else syncCardSelectionState();
  }

  // ---------- Events ----------
  function bindEvents() {
    engine.onStep = updatePlayhead;

    // Bank Tabs
    bankTabs.forEach((tab) => {
      tab.addEventListener("click", () => switchBank(tab.dataset.bank));
    });

    // Layer toggles
    const onLayerClick = (layer) => {
      const next = !state.layers[layer];
      if (!next && !Object.keys(state.layers).some((k) => k !== layer && state.layers[k])) {
        toast("Mantenha ao menos 1 camada ativa no player");
        return;
      }
      state.layers[layer] = next;
      renderLayerStrip();
      const label = BANK_META[layer].short;
      toast(next ? `Camada ${label} ativada (#${padId(state.selectedId)})` : `Camada ${label} silenciada`);
    };
    dom.layerDrumsBtn.addEventListener("click", () => onLayerClick("drums"));
    dom.layerBassBtn.addEventListener("click", () => onLayerClick("bass"));
    dom.layerLeadBtn.addEventListener("click", () => onLayerClick("lead"));

    // Transport
    dom.playMasterBtn.addEventListener("click", () => {
      if (engine.isPlaying) stopPlayback();
      else startPlayback(state.selectedId);
    });

    dom.prevBeatBtn.addEventListener("click", () => {
      const len = getBankItems(state.activeBank).length;
      const prev = state.selectedId <= 1 ? len : state.selectedId - 1;
      selectItem(prev, engine.isPlaying);
    });

    dom.nextBeatBtn.addEventListener("click", () => {
      const len = getBankItems(state.activeBank).length;
      const next = state.selectedId >= len ? 1 : state.selectedId + 1;
      selectItem(next, engine.isPlaying);
    });

    // BPM / Tap / Swing / Volume
    const onBpm = (val) => {
      const bpm = Math.max(120, Math.min(210, Math.round(Number(val) || 174)));
      const item = getCurrentItem();
      item.bpm = bpm;
      engine.bpm = bpm;
      dom.bpmSlider.value = String(bpm);
      dom.bpmInput.value = String(bpm);
      refreshCurrentCardSparkline();
    };
    dom.bpmSlider.addEventListener("input", (e) => onBpm(e.target.value));
    dom.bpmInput.addEventListener("change", (e) => onBpm(e.target.value));

    dom.tapTempoBtn.addEventListener("click", () => {
      const now = performance.now();
      const arr = state.tapTimes;
      if (arr.length && now - arr[arr.length - 1] > 2000) arr.length = 0;
      arr.push(now);
      if (arr.length >= 2) {
        let sum = 0;
        for (let i = 1; i < arr.length; i++) sum += arr[i] - arr[i - 1];
        onBpm(Math.round(60000 / (sum / (arr.length - 1))));
      }
      if (arr.length > 6) arr.shift();
    });

    dom.swingSlider.addEventListener("input", (e) => {
      const sw = Number(e.target.value);
      getCurrentItem().swing = sw;
      engine.swing = sw;
      dom.swingVal.textContent = `${sw}%`;
    });

    dom.kitSelect.addEventListener("change", async (e) => {
      const val = e.target.value;
      const txt = e.target.options[e.target.selectedIndex].text;
      if (state.activeBank === "drums") {
        await engine.setKit(val);
        toast(`Drum Kit: ${txt}`);
      } else if (state.activeBank === "bass") {
        engine.setBassSynth(val);
        state.userSynthOverride.bass = true;
        toast(`Bass Synth: ${txt}`);
      } else {
        engine.setLeadSynth(val);
        state.userSynthOverride.lead = true;
        toast(`Lead Synth: ${txt}`);
      }
      savePrefs();
    });

    dom.keySelect.addEventListener("change", (e) => {
      const bank = state.activeBank;
      if (bank === "drums") return;
      const mod = getBankMod(bank);
      const item = getCurrentItem();
      pushUndo();
      item.key = e.target.value;
      item.baseMidi = mod.KEY_TO_BASE_MIDI[item.key] + getOctOffset(bank, item.id) * 12;
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast(`Tom alterado para ${item.key} ${item.scaleLabel}`);
    });

    dom.octSelect.addEventListener("change", (e) => {
      const bank = state.activeBank;
      if (bank === "drums") return;
      const mod = getBankMod(bank);
      const item = getCurrentItem();
      pushUndo();
      const oct = Number(e.target.value) || 0;
      state.octaveOffsets[bank][item.id] = oct;
      item.baseMidi = mod.KEY_TO_BASE_MIDI[item.key] + oct * 12;
      renderMasterHeader();
      toast(`Oitava: ${oct > 0 ? "+1" : oct}`);
    });

    dom.volSlider.addEventListener("input", (e) => {
      const v = Number(e.target.value) / 100;
      engine.setVolume(v);
      dom.volVal.textContent = `${Math.round(v * 100)}%`;
      savePrefs();
    });

    // Deck Action Buttons
    dom.humanizeBtn.addEventListener("click", () => {
      state.humanize = !state.humanize;
      dom.humanizeBtn.classList.toggle("is-active", state.humanize);
      toast(state.humanize ? "Humanize MIDI ativado" : "Humanize MIDI desativado");
    });

    dom.loopLenBtn.addEventListener("click", () => {
      state.stepCount = state.stepCount === 32 ? 16 : 32;
      engine.stepCount = state.stepCount;
      renderMasterHeader();
    });

    dom.undoBtn.addEventListener("click", () => {
      const bank = state.activeBank;
      const stack = state.undoStacks[bank];
      if (!stack.length) return;
      const snap = stack.pop();
      const item = getCurrentItem();
      if (bank === "drums") {
        item.steps = snap.steps;
      } else {
        item.notes = snap.notes;
        item.key = snap.key;
        item.baseMidi = snap.baseMidi;
        state.octaveOffsets[bank][item.id] = snap.oct || 0;
      }
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast("Edição desfeita");
    });

    dom.mutateBtn.addEventListener("click", () => {
      const bank = state.activeBank;
      const item = getCurrentItem();
      pushUndo();
      if (bank === "drums") {
        item.steps = DRUMS.mutateSteps(item.steps, item.id);
        toast("Variação de batida gerada mantendo o pulso");
      } else {
        const mod = getBankMod(bank);
        const isMono = bank === "bass";
        item.notes = mod.mutateNotes(item.notes, item.scale, item.id, isMono);
        toast(`Variação melódica gerada em ${item.key} ${item.scaleLabel}`);
      }
      renderMasterHeader();
      refreshCurrentCardSparkline();
    });

    dom.clearBtn.addEventListener("click", () => {
      const bank = state.activeBank;
      const item = getCurrentItem();
      pushUndo();
      if (bank === "drums") {
        item.steps = Array.from({ length: 8 }, () => new Uint8Array(32));
        toast("Grade de bateria limpa");
      } else {
        item.notes = [];
        toast("Piano Roll limpo");
      }
      renderMasterHeader();
      refreshCurrentCardSparkline();
    });

    dom.resetBtn.addEventListener("click", () => {
      const bank = state.activeBank;
      const item = getCurrentItem();
      pushUndo();
      if (bank === "drums") {
        item.steps = DRUMS.cloneSteps(item.originalSteps);
      } else {
        const mod = getBankMod(bank);
        item.notes = mod.cloneNotes(item.originalNotes);
        item.key = item._origKey;
        item.baseMidi = item._origBaseMidi;
        state.octaveOffsets[bank][item.id] = 0;
      }
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast("Padrão original restaurado");
    });

    dom.favMasterBtn.addEventListener("click", () => toggleFavorite(state.selectedId));

    // Downloads / Exports
    dom.downloadMidiBtn.addEventListener("click", () => {
      const bank = state.activeBank;
      const item = getCurrentItem();
      downloadMidi(item, buildSingleMidiOpts(item, bank));
      toast(`Baixado: #${padId(item.id)} ${item.name}.mid`);
    });

    dom.exportFilteredBtn.addEventListener("click", () => {
      const list = getFilteredItems();
      if (!list.length) return toast("Nenhum padrão no filtro atual");
      const slug = BANK_META[state.activeBank].slug;
      const count = downloadBatchZip(
        list,
        { humanize: state.humanize, stepCount: state.stepCount },
        `dnb_midi_${slug}_filtro_${list.length}_padroes.zip`
      );
      toast(`ZIP exportado (${count} padrões de ${BANK_META[state.activeBank].label})`);
    });

    dom.exportBankBtn.addEventListener("click", () => {
      const items = getBankItems(state.activeBank);
      const slug = BANK_META[state.activeBank].slug;
      const count = downloadBatchZip(
        items,
        { humanize: state.humanize, stepCount: state.stepCount },
        `dnb_midi_${slug}_192_padroes.zip`
      );
      toast(`Banco completo exportado (${count} padrões MIDI)`);
    });

    dom.exportAllBtn.addEventListener("click", () => {
      const count = downloadAllVaultZip({ humanize: state.humanize, stepCount: state.stepCount });
      toast(`Vault completo exportado (${count} padrões em 3 pastas)`);
    });

    // ---------- Drum Sequencer Interaction ----------
    dom.seqRows.addEventListener("contextmenu", (e) => {
      if (e.target.closest(".step-cell")) e.preventDefault();
    });

    dom.seqRows.addEventListener("pointerdown", (e) => {
      const audBtn = e.target.closest("[data-audition]");
      if (audBtn) { engine.audition(Number(audBtn.dataset.audition), 2); return; }

      const mBtn = e.target.closest("[data-mute]");
      if (mBtn) {
        const ti = Number(mBtn.dataset.mute);
        state.mutes[ti] = !state.mutes[ti];
        updateMuteSoloVisuals();
        return;
      }

      const sBtn = e.target.closest("[data-solo]");
      if (sBtn) {
        const ti = Number(sBtn.dataset.solo);
        state.solos[ti] = !state.solos[ti];
        updateMuteSoloVisuals();
        return;
      }

      const cell = e.target.closest(".step-cell");
      if (!cell) return;
      const t = Number(cell.dataset.t);
      const s = Number(cell.dataset.s);
      const beat = getItem("drums", state.selectedId);
      const cur = beat.steps[t][s];
      let next;
      if (e.button === 2) next = cur === 1 ? 0 : 1;
      else if (e.shiftKey) next = (cur + 1) % 4;
      else next = cur > 0 ? 0 : 2;

      pushUndo();
      beat.steps[t][s] = next;
      cell.dataset.vel = String(next);
      if (next > 0) engine.audition(t, next);
      dom.densityMeta.textContent = `${DRUMS.calcDensity(beat.steps)} notas · Hash ${DRUMS.stepsToHash(beat.steps)}`;
      refreshCurrentCardSparkline();
      dom.undoBtn.disabled = false;
      dom.undoBtn.style.opacity = "1";

      state.isPainting = true;
      state.paintTrack = t;
      state.paintValue = next;
    });

    dom.seqRows.addEventListener("pointerover", (e) => {
      if (!state.isPainting || state.activeBank !== "drums") return;
      const cell = e.target.closest(".step-cell");
      if (!cell || Number(cell.dataset.t) !== state.paintTrack) return;
      const s = Number(cell.dataset.s);
      const beat = getItem("drums", state.selectedId);
      if (beat.steps[state.paintTrack][s] !== state.paintValue) {
        beat.steps[state.paintTrack][s] = state.paintValue;
        cell.dataset.vel = String(state.paintValue);
        dom.densityMeta.textContent = `${DRUMS.calcDensity(beat.steps)} notas · Hash ${DRUMS.stepsToHash(beat.steps)}`;
        refreshCurrentCardSparkline();
      }
    });

    window.addEventListener("pointerup", () => { state.isPainting = false; });

    // ---------- Piano Roll Toolbar & Interaction ----------
    dom.prModeScaleBtn.addEventListener("click", () => {
      state.prMode = "scale";
      savePrefs();
      renderPianoRoll();
    });
    dom.prModeChromBtn.addEventListener("click", () => {
      state.prMode = "chrom";
      savePrefs();
      renderPianoRoll();
    });

    dom.prDurGroup.addEventListener("click", (e) => {
      const btn = e.target.closest(".dur-btn[data-len]");
      if (!btn) return;
      state.prDur = Number(btn.dataset.len) || 2;
      savePrefs();
      durBtns.forEach((b) => b.classList.toggle("is-active", Number(b.dataset.len) === state.prDur));
    });

    dom.prRows.addEventListener("contextmenu", (e) => {
      if (e.target.closest(".pr-note-bar, .pr-bg-cell")) e.preventDefault();
    });

    dom.prRows.addEventListener("pointerdown", (e) => {
      const bank = state.activeBank;
      if (bank === "drums") return;
      const mod = getBankMod(bank);
      const isMono = bank === "bass";
      const item = getCurrentItem();
      const synth = getEffectiveSynth(bank, item);

      const keyBtn = e.target.closest("[data-pr-key]");
      if (keyBtn) {
        const midi = Number(keyBtn.dataset.prKey);
        engine.auditionNote(bank, midi, synth, 2, bank === "bass" ? 0.28 : 0.34);
        return;
      }

      const bar = e.target.closest(".pr-note-bar");
      if (bar) {
        const st = Number(bar.dataset.step);
        const sm = Number(bar.dataset.semi);
        const idx = item.notes.findIndex((n) => n[0] === st && n[1] === sm);
        if (idx === -1) return;
        pushUndo();

        if (e.button === 2) {
          // Botão direito: alternar duração da nota
          const maxAllowed = 32 - st;
          const validCycle = DUR_CYCLE.filter((d) => d <= maxAllowed);
          if (!validCycle.length) validCycle.push(1);
          const curLen = item.notes[idx][2];
          const pos = validCycle.indexOf(curLen);
          const nextLen = validCycle[(pos + 1) % validCycle.length];
          item.notes[idx][2] = nextLen;
          item.notes = mod.normalizeNotes(item.notes, isMono);
          const durSec = Math.max(0.08, (60 / item.bpm / 4) * nextLen);
          engine.auditionNote(bank, item.baseMidi + sm, synth, item.notes.find((n) => n[0] === st && n[1] === sm)?.[3] || 2, durSec);
        } else if (e.shiftKey) {
          // Shift+Clique: alternar velocity (Ghost / Normal / Accent)
          const nextVel = (item.notes[idx][3] % 3) + 1;
          item.notes[idx][3] = nextVel;
          engine.auditionNote(bank, item.baseMidi + sm, synth, nextVel, 0.24);
        } else {
          // Clique esquerdo: remover nota
          item.notes.splice(idx, 1);
        }

        renderPianoRoll();
        refreshCurrentCardSparkline();
        dom.undoBtn.disabled = false;
        dom.undoBtn.style.opacity = "1";
        return;
      }

      const cell = e.target.closest(".pr-bg-cell");
      if (!cell || e.button === 2) return;
      const st = Number(cell.dataset.step);
      const sm = Number(cell.dataset.semi);
      const len = Math.max(1, Math.min(state.prDur, 32 - st));

      pushUndo();
      item.notes.push([st, sm, len, 2]);
      item.notes = mod.normalizeNotes(item.notes, isMono);
      const durSec = Math.max(0.08, (60 / item.bpm / 4) * len);
      engine.auditionNote(bank, item.baseMidi + sm, synth, 2, durSec);

      renderPianoRoll();
      refreshCurrentCardSparkline();
      dom.undoBtn.disabled = false;
      dom.undoBtn.style.opacity = "1";
    });

    // ---------- Biblioteca: filtros, busca, ordenação, visualização ----------
    dom.filterPills.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter]");
      if (!btn) return;
      state.activeFilter = btn.dataset.filter;
      buildFilterPills();
      renderLibrary();
    });

    dom.searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderLibrary();
    });

    dom.sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderLibrary();
    });

    dom.viewCardsBtn.addEventListener("click", () => {
      state.viewMode = "cards"; savePrefs(); renderLibrary();
    });

    dom.viewListBtn.addEventListener("click", () => {
      state.viewMode = "list"; savePrefs(); renderLibrary();
    });

    // Event delegation única para os 192 padrões
    dom.beatsContainer.addEventListener("click", (e) => {
      const actBtn = e.target.closest("[data-action]");
      if (actBtn) {
        e.stopPropagation();
        const id = Number(actBtn.dataset.id);
        const action = actBtn.dataset.action;
        if (action === "play") {
          if (engine.isPlaying && state.playingId === id) stopPlayback();
          else selectItem(id, true);
        } else if (action === "fav") {
          toggleFavorite(id);
        } else if (action === "dl") {
          const item = getItem(state.activeBank, id);
          downloadMidi(item, buildSingleMidiOpts(item, state.activeBank));
          toast(`Baixado: #${padId(item.id)} ${item.name}.mid`);
        }
        return;
      }

      const card = e.target.closest("[data-id]");
      if (card) selectItem(Number(card.dataset.id), false);
    });

    // Modal de atalhos
    dom.shortcutsBtn.addEventListener("click", () => { dom.shortcutsModal.hidden = false; });
    dom.closeShortcutsBtn.addEventListener("click", () => { dom.shortcutsModal.hidden = true; });
    dom.shortcutsModal.addEventListener("click", (e) => {
      if (e.target === dom.shortcutsModal) dom.shortcutsModal.hidden = true;
    });

    // Atalhos de teclado
    window.addEventListener("keydown", (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") {
        if (e.key === "Escape") e.target.blur();
        return;
      }
      if (e.key === "1") {
        switchBank("drums");
      } else if (e.key === "2") {
        switchBank("bass");
      } else if (e.key === "3") {
        switchBank("lead");
      } else if (e.code === "Space") {
        e.preventDefault();
        if (engine.isPlaying) stopPlayback();
        else startPlayback(state.selectedId);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "j") {
        const len = getBankItems(state.activeBank).length;
        selectItem(state.selectedId >= len ? 1 : state.selectedId + 1, engine.isPlaying);
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "k") {
        const len = getBankItems(state.activeBank).length;
        selectItem(state.selectedId <= 1 ? len : state.selectedId - 1, engine.isPlaying);
      } else if (e.key.toLowerCase() === "d") {
        const item = getCurrentItem();
        downloadMidi(item, buildSingleMidiOpts(item, state.activeBank));
        toast(`Baixado: #${padId(item.id)} ${item.name}.mid`);
      } else if (e.key.toLowerCase() === "f") {
        toggleFavorite(state.selectedId);
      } else if (e.key.toLowerCase() === "m") {
        dom.mutateBtn.click();
      } else if (e.key === "?") {
        dom.shortcutsModal.hidden = !dom.shortcutsModal.hidden;
      } else if (e.key === "Escape") {
        dom.shortcutsModal.hidden = true;
      }
    });
  }

  function initFromHash() {
    const m = location.hash.match(/(beat|drums|bass|lead)=(\d+)/);
    if (!m) return;
    const bank = m[1] === "beat" ? "drums" : m[1];
    const id = Number(m[2]);
    if (BANK_META[bank]) {
      state.activeBank = bank;
      state.layers[bank] = true;
    }
    const max = getBankItems(state.activeBank).length;
    if (id >= 1 && id <= max) state.selectedId = id;
  }

  function init() {
    loadPrefs();
    cacheDom();
    initFromHash();
    buildKeySelectOptions();
    buildSequencerGrid();
    buildPianoRollHeader();
    updateMuteSoloVisuals();
    buildFilterPills();
    bindEvents();
    const item = getCurrentItem();
    engine.bpm = item.bpm;
    engine.swing = item.swing;
    engine.stepCount = state.stepCount;
    renderMasterHeader();
    renderLibrary();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
