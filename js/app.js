/**
 * DnB MIDI Vault v2 — Controller Principal
 * - Playhead em cache (sem re-render da grade durante playback)
 * - Event delegation única na biblioteca inferior de 192 padrões
 * - Mini sparklines SVG compactas (apenas 3 paths por batida)
 */
(function () {
  "use strict";

  const { TRACKS, SUBGENRES, BEATS, cloneSteps, calcDensity, mutateSteps } = window.DNB_DATA;
  const { KITS, engine } = window.DNB_AUDIO;
  const { downloadMidi, downloadBatchZip } = window.DNB_EXPORT;

  const STORAGE_KEY = "dnb_midi_vault_v2_prefs";

  const state = {
    selectedId: 1,
    playingId: null,
    activeFilter: "all",
    search: "",
    sort: "id",
    viewMode: "cards",
    humanize: false,
    stepCount: 32,
    favorites: new Set(),
    mutes: new Array(8).fill(false),
    solos: new Array(8).fill(false),
    undoStack: [],
    tapTimes: [],
    lastPlayhead: -1,
    isPainting: false,
    paintValue: 2,
    paintTrack: -1
  };

  // Cache DOM refs
  const dom = {};
  let cellMatrix = [];    // [track][step] -> button
  let headCells = [];     // [step] -> div
  let trackRows = [];     // [track] -> div
  let muteBtns = [];
  let soloBtns = [];

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (Array.isArray(p.favorites)) state.favorites = new Set(p.favorites);
      if (p.viewMode === "cards" || p.viewMode === "list") state.viewMode = p.viewMode;
      if (typeof p.kit === "string") engine.currentKit = p.kit;
      if (typeof p.volume === "number") engine.setVolume(p.volume);
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        favorites: Array.from(state.favorites),
        viewMode: state.viewMode,
        kit: engine.currentKit,
        volume: engine.volume
      }));
    } catch (_) {}
  }

  function getBeat(id) {
    return BEATS.find((b) => b.id === id) || BEATS[0];
  }

  let toastTimer = null;
  function toast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove("is-show"), 2200);
  }

  // Gera SVG sparkline ultraleve (apenas 3 elementos <path> por card)
  function buildSparkSvg(steps) {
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

  function cacheDom() {
    const ids = [
      "playMasterBtn", "playMasterIcon", "prevBeatBtn", "nextBeatBtn",
      "beatIdBadge", "subgenreBadge", "beatTitle", "bpmSlider", "bpmInput",
      "tapTempoBtn", "swingSlider", "swingVal", "kitSelect", "volSlider",
      "volVal", "humanizeBtn", "loopLenBtn", "undoBtn", "mutateBtn",
      "clearBtn", "resetBtn", "favMasterBtn", "downloadMidiBtn",
      "exportFilteredBtn", "exportAllBtn", "engineStatus", "seqHeader",
      "seqRows", "searchInput", "sortSelect", "viewCardsBtn", "viewListBtn",
      "filterPills", "beatsContainer", "visibleCount", "shortcutsBtn",
      "shortcutsModal", "closeShortcutsBtn", "toast", "densityMeta"
    ];
    ids.forEach((id) => { dom[id] = document.getElementById(id); });
  }

  function buildKitOptions() {
    dom.kitSelect.innerHTML = KITS.map((k) =>
      `<option value="${k.id}">${k.name}</option>`
    ).join("");
    dom.kitSelect.value = engine.currentKit;
  }

  function buildSequencerGrid() {
    // Cabeçalho 32 steps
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

    // 8 Trilhas × 32 steps em cache
    const rowsFrag = document.createDocumentFragment();
    cellMatrix = [];
    trackRows = [];
    muteBtns = [];
    soloBtns = [];

    TRACKS.forEach((tr, ti) => {
      const row = document.createElement("div");
      row.className = "seq-row";
      row.style.setProperty("--tc", tr.color);

      const meta = document.createElement("div");
      meta.className = "track-meta";
      meta.innerHTML =
        `<span class="track-dot" style="background:${tr.color}"></span>` +
        `<button class="track-name-btn" type="button" data-audition="${ti}" title="${tr.gmName} — Clique para ouvir">${tr.label}</button>` +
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

  function updateGridCellsFromBeat(beat) {
    for (let t = 0; t < 8; t++) {
      const row = beat.steps[t];
      const cells = cellMatrix[t];
      for (let s = 0; s < 32; s++) {
        const v = String(row[s]);
        if (cells[s].dataset.vel !== v) cells[s].dataset.vel = v;
        cells[s].style.opacity = s >= state.stepCount ? "0.2" : "";
      }
    }
    dom.densityMeta.textContent = `${calcDensity(beat.steps)} notas · Hash ${beat.hash}`;
  }

  function updatePlayhead(step) {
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

  function renderMasterHeader() {
    const beat = getBeat(state.selectedId);
    dom.beatIdBadge.textContent = `#${String(beat.id).padStart(3, "0")}`;
    dom.subgenreBadge.textContent = beat.subgenreName;
    dom.subgenreBadge.style.color = beat.color;
    dom.subgenreBadge.style.background = `${beat.color}22`;
    dom.beatTitle.textContent = beat.name;
    dom.bpmSlider.value = String(beat.bpm);
    dom.bpmInput.value = String(beat.bpm);
    dom.swingSlider.value = String(beat.swing);
    dom.swingVal.textContent = `${beat.swing}%`;
    dom.volSlider.value = String(Math.round(engine.volume * 100));
    dom.volVal.textContent = `${Math.round(engine.volume * 100)}%`;
    dom.humanizeBtn.classList.toggle("is-active", state.humanize);
    dom.loopLenBtn.textContent = `${state.stepCount} Steps`;
    dom.favMasterBtn.classList.toggle("is-active", state.favorites.has(beat.id));
    dom.undoBtn.disabled = state.undoStack.length === 0;
    dom.undoBtn.style.opacity = state.undoStack.length === 0 ? "0.45" : "1";

    const isPlaying = engine.isPlaying;
    dom.playMasterBtn.classList.toggle("is-playing", isPlaying);
    dom.playMasterIcon.innerHTML = isPlaying
      ? `<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>`
      : `<path d="M7 4.5v15l13-7.5z"/>`;
    updateGridCellsFromBeat(beat);
  }

  function selectBeat(id, autoPlay) {
    const beat = getBeat(id);
    if (state.selectedId !== beat.id) state.undoStack = [];
    state.selectedId = beat.id;
    engine.bpm = beat.bpm;
    engine.swing = beat.swing;
    engine.stepsRef = beat.steps;
    renderMasterHeader();
    syncCardSelectionState();
    try { history.replaceState(null, "", `#beat=${beat.id}`); } catch (_) {}
    if (autoPlay) startPlayback(beat.id);
  }

  async function startPlayback(id) {
    const beat = getBeat(id || state.selectedId);
    state.playingId = beat.id;
    engine.bpm = beat.bpm;
    engine.swing = beat.swing;
    engine.stepCount = state.stepCount;
    await engine.play(beat.steps);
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

  function buildFilterPills() {
    const pills = [
      { key: "all", label: "Todos", count: BEATS.length, color: "#06d6a0" },
      { key: "fav", label: "★ Favoritos", count: state.favorites.size, color: "#ffd166" }
    ];
    SUBGENRES.forEach((sg) => {
      pills.push({ key: sg.slug, label: sg.short, count: 16, color: sg.color });
    });

    dom.filterPills.innerHTML = pills.map((p) =>
      `<button type="button" class="filter-pill ${state.activeFilter === p.key ? "is-active" : ""}" data-filter="${p.key}" style="--pc:${p.color}">` +
      `<span class="pill-dot" style="background:${p.color}"></span>` +
      `${p.label} <span style="opacity:.6;font-family:var(--font-mono)">${p.count}</span></button>`
    ).join("");
  }

  function getFilteredBeats() {
    const q = state.search.trim().toLowerCase();
    const list = BEATS.filter((b) => {
      if (state.activeFilter === "fav" && !state.favorites.has(b.id)) return false;
      if (state.activeFilter !== "all" && state.activeFilter !== "fav" && b.subgenre !== state.activeFilter) return false;
      if (q) {
        const hay = `${b.id} ${b.name} ${b.subgenreName} ${b.tags.join(" ")} ${b.bpm}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (state.sort === "bpm") list.sort((a, b) => a.bpm - b.bpm || a.id - b.id);
    else if (state.sort === "density") list.sort((a, b) => b.density - a.density || a.id - b.id);
    else list.sort((a, b) => a.id - b.id);
    return list;
  }

  function renderLibrary() {
    const list = getFilteredBeats();
    dom.visibleCount.textContent = `${list.length} / ${BEATS.length}`;
    dom.beatsContainer.className = `beats-container view-${state.viewMode}`;
    dom.viewCardsBtn.classList.toggle("is-active", state.viewMode === "cards");
    dom.viewListBtn.classList.toggle("is-active", state.viewMode === "list");

    if (list.length === 0) {
      dom.beatsContainer.innerHTML = `<div class="empty-state">Nenhuma batida encontrada para esse filtro.</div>`;
      return;
    }

    const html = list.map((b) => {
      const sel = b.id === state.selectedId ? "is-selected" : "";
      const ply = (engine.isPlaying && state.playingId === b.id) ? "is-playing" : "";
      const fav = state.favorites.has(b.id);
      const idStr = `#${String(b.id).padStart(3, "0")}`;

      if (state.viewMode === "cards") {
        return `<article class="beat-card ${sel} ${ply}" data-id="${b.id}">` +
          `<div class="bc-head">` +
          `<span class="bc-id">${idStr}</span>` +
          `<span class="bc-sg" style="color:${b.color}">${b.subgenreShort}</span>` +
          `</div>` +
          `<div class="bc-title" title="${b.name}">${b.name}</div>` +
          buildSparkSvg(b.steps) +
          `<div class="bc-foot">` +
          `<span class="bc-bpm">${b.bpm} BPM</span>` +
          `<div class="bc-btns">` +
          `<button class="mini-btn play ${ply ? "is-on" : ""}" type="button" data-action="play" data-id="${b.id}" title="Preview">${ply ? "■" : "▶"}</button>` +
          `<button class="mini-btn fav ${fav ? "is-on" : ""}" type="button" data-action="fav" data-id="${b.id}" title="Favoritar">${fav ? "★" : "☆"}</button>` +
          `<button class="mini-btn" type="button" data-action="dl" data-id="${b.id}" title="Baixar .mid">↓</button>` +
          `</div></div></article>`;
      }

      return `<div class="beat-row ${sel} ${ply}" data-id="${b.id}">` +
        `<span class="br-id">${idStr}</span>` +
        `<span class="br-title">${b.name}</span>` +
        `<span class="br-sg" style="color:${b.color}"><span class="pill-dot" style="background:${b.color}"></span>${b.subgenreShort}</span>` +
        buildSparkSvg(b.steps) +
        `<span class="br-bpm">${b.bpm} BPM</span>` +
        `<div class="br-btns">` +
        `<button class="mini-btn play ${ply ? "is-on" : ""}" type="button" data-action="play" data-id="${b.id}" title="Preview">${ply ? "■" : "▶"}</button>` +
        `<button class="mini-btn fav ${fav ? "is-on" : ""}" type="button" data-action="fav" data-id="${b.id}" title="Favoritar">${fav ? "★" : "☆"}</button>` +
        `<button class="mini-btn" type="button" data-action="dl" data-id="${b.id}" title="Baixar .mid">↓</button>` +
        `</div></div>`;
    }).join("");

    dom.beatsContainer.innerHTML = html;
  }

  function syncCardSelectionState() {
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
        const fav = state.favorites.has(id);
        fBtn.classList.toggle("is-on", fav);
        fBtn.textContent = fav ? "★" : "☆";
      }
    }
  }

  function pushUndo() {
    const beat = getBeat(state.selectedId);
    state.undoStack.push(cloneSteps(beat.steps));
    if (state.undoStack.length > 20) state.undoStack.shift();
  }

  function refreshCurrentCardSparkline() {
    const beat = getBeat(state.selectedId);
    beat.density = calcDensity(beat.steps);
    const el = dom.beatsContainer.querySelector(`[data-id="${beat.id}"] .bc-spark`);
    if (el) el.outerHTML = buildSparkSvg(beat.steps);
  }

  function bindEvents() {
    engine.onStep = updatePlayhead;

    dom.playMasterBtn.addEventListener("click", () => {
      if (engine.isPlaying) stopPlayback();
      else startPlayback(state.selectedId);
    });

    dom.prevBeatBtn.addEventListener("click", () => {
      const prev = state.selectedId <= 1 ? BEATS.length : state.selectedId - 1;
      selectBeat(prev, engine.isPlaying);
    });

    dom.nextBeatBtn.addEventListener("click", () => {
      const next = state.selectedId >= BEATS.length ? 1 : state.selectedId + 1;
      selectBeat(next, engine.isPlaying);
    });

    const onBpm = (val) => {
      const bpm = Math.max(120, Math.min(210, Number(val) || 174));
      const beat = getBeat(state.selectedId);
      beat.bpm = bpm;
      engine.bpm = bpm;
      dom.bpmSlider.value = String(bpm);
      dom.bpmInput.value = String(bpm);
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
        const avg = sum / (arr.length - 1);
        onBpm(Math.round(60000 / avg));
      }
      if (arr.length > 6) arr.shift();
    });

    dom.swingSlider.addEventListener("input", (e) => {
      const sw = Number(e.target.value);
      getBeat(state.selectedId).swing = sw;
      engine.swing = sw;
      dom.swingVal.textContent = `${sw}%`;
    });

    dom.kitSelect.addEventListener("change", async (e) => {
      await engine.setKit(e.target.value);
      savePrefs();
      toast(`Kit ativo: ${e.target.options[e.target.selectedIndex].text}`);
    });

    dom.volSlider.addEventListener("input", (e) => {
      const v = Number(e.target.value) / 100;
      engine.setVolume(v);
      dom.volVal.textContent = `${Math.round(v * 100)}%`;
      savePrefs();
    });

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
      if (!state.undoStack.length) return;
      const beat = getBeat(state.selectedId);
      beat.steps = state.undoStack.pop();
      engine.stepsRef = beat.steps;
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast("Edição desfeita");
    });

    dom.mutateBtn.addEventListener("click", () => {
      pushUndo();
      const beat = getBeat(state.selectedId);
      beat.steps = mutateSteps(beat.steps, beat.id);
      engine.stepsRef = beat.steps;
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast("Variação gerada mantendo o pulso");
    });

    dom.clearBtn.addEventListener("click", () => {
      pushUndo();
      const beat = getBeat(state.selectedId);
      beat.steps = Array.from({ length: 8 }, () => new Uint8Array(32));
      engine.stepsRef = beat.steps;
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast("Grid limpo");
    });

    dom.resetBtn.addEventListener("click", () => {
      pushUndo();
      const beat = getBeat(state.selectedId);
      beat.steps = cloneSteps(beat.originalSteps);
      engine.stepsRef = beat.steps;
      renderMasterHeader();
      refreshCurrentCardSparkline();
      toast("Padrão original restaurado");
    });

    dom.favMasterBtn.addEventListener("click", () => toggleFavorite(state.selectedId));

    dom.downloadMidiBtn.addEventListener("click", () => {
      const beat = getBeat(state.selectedId);
      downloadMidi(beat, { bpm: beat.bpm, swing: beat.swing, stepCount: state.stepCount, humanize: state.humanize });
      toast(`Baixado: ${beat.name}.mid`);
    });

    dom.exportFilteredBtn.addEventListener("click", () => {
      const list = getFilteredBeats();
      if (!list.length) return toast("Nenhuma batida no filtro atual");
      const count = downloadBatchZip(list, { humanize: state.humanize, stepCount: state.stepCount }, `dnb_midi_filtro_${list.length}_batidas.zip`);
      toast(`ZIP exportado com ${count} arquivos MIDI`);
    });

    dom.exportAllBtn.addEventListener("click", () => {
      const count = downloadBatchZip(BEATS, { humanize: state.humanize, stepCount: state.stepCount }, "dnb_midi_vault_192_batidas.zip");
      toast(`ZIP completo exportado (${count} batidas MIDI)`);
    });

    // Sequencer grid interaction (Event Delegation + Drag Paint)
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
      const beat = getBeat(state.selectedId);
      const cur = beat.steps[t][s];
      let next;
      if (e.button === 2) next = cur === 1 ? 0 : 1; // right click ghost
      else if (e.shiftKey) next = (cur + 1) % 4;    // shift click cycle velocity
      else next = cur > 0 ? 0 : 2;                  // left click toggle

      pushUndo();
      beat.steps[t][s] = next;
      cell.dataset.vel = String(next);
      if (next > 0) engine.audition(t, next);
      dom.densityMeta.textContent = `${calcDensity(beat.steps)} notas · Hash ${beat.hash}`;
      refreshCurrentCardSparkline();
      dom.undoBtn.disabled = false;
      dom.undoBtn.style.opacity = "1";

      state.isPainting = true;
      state.paintTrack = t;
      state.paintValue = next;
    });

    dom.seqRows.addEventListener("pointerover", (e) => {
      if (!state.isPainting) return;
      const cell = e.target.closest(".step-cell");
      if (!cell || Number(cell.dataset.t) !== state.paintTrack) return;
      const s = Number(cell.dataset.s);
      const beat = getBeat(state.selectedId);
      if (beat.steps[state.paintTrack][s] !== state.paintValue) {
        beat.steps[state.paintTrack][s] = state.paintValue;
        cell.dataset.vel = String(state.paintValue);
        refreshCurrentCardSparkline();
      }
    });

    window.addEventListener("pointerup", () => { state.isPainting = false; });

    // Biblioteca: filtros, busca, ordenação, visualização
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

    // Event Delegation única para as 192 batidas
    dom.beatsContainer.addEventListener("click", (e) => {
      const actBtn = e.target.closest("[data-action]");
      if (actBtn) {
        e.stopPropagation();
        const id = Number(actBtn.dataset.id);
        const action = actBtn.dataset.action;
        if (action === "play") {
          if (engine.isPlaying && state.playingId === id) stopPlayback();
          else selectBeat(id, true);
        } else if (action === "fav") {
          toggleFavorite(id);
        } else if (action === "dl") {
          const b = getBeat(id);
          downloadMidi(b, { bpm: b.bpm, swing: b.swing, stepCount: state.stepCount, humanize: state.humanize });
          toast(`Baixado: ${b.name}.mid`);
        }
        return;
      }

      const card = e.target.closest("[data-id]");
      if (card) selectBeat(Number(card.dataset.id), false);
    });

    // Atalhos de modal
    dom.shortcutsBtn.addEventListener("click", () => { dom.shortcutsModal.hidden = false; });
    dom.closeShortcutsBtn.addEventListener("click", () => { dom.shortcutsModal.hidden = true; });
    dom.shortcutsModal.addEventListener("click", (e) => {
      if (e.target === dom.shortcutsModal) dom.shortcutsModal.hidden = true;
    });

    // Atalhos de teclado
    window.addEventListener("keydown", (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") {
        if (e.key === "Escape") { e.target.blur(); }
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (engine.isPlaying) stopPlayback();
        else startPlayback(state.selectedId);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "j") {
        selectBeat(state.selectedId >= BEATS.length ? 1 : state.selectedId + 1, engine.isPlaying);
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "k") {
        selectBeat(state.selectedId <= 1 ? BEATS.length : state.selectedId - 1, engine.isPlaying);
      } else if (e.key.toLowerCase() === "d") {
        const b = getBeat(state.selectedId);
        downloadMidi(b, { bpm: b.bpm, swing: b.swing, stepCount: state.stepCount, humanize: state.humanize });
        toast(`Baixado: ${b.name}.mid`);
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

  function toggleFavorite(id) {
    if (state.favorites.has(id)) state.favorites.delete(id);
    else state.favorites.add(id);
    savePrefs();
    buildFilterPills();
    renderMasterHeader();
    if (state.activeFilter === "fav") renderLibrary();
    else syncCardSelectionState();
  }

  function initFromHash() {
    const m = location.hash.match(/beat=(\d+)/);
    if (m) {
      const id = Number(m[1]);
      if (id >= 1 && id <= BEATS.length) state.selectedId = id;
    }
  }

  function init() {
    loadPrefs();
    cacheDom();
    initFromHash();
    buildKitOptions();
    buildSequencerGrid();
    updateMuteSoloVisuals();
    buildFilterPills();
    bindEvents();
    selectBeat(state.selectedId, false);
    renderLibrary();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
