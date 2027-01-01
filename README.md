# DnB MIDI Vault v3

Aplicação web interativa (zero dependências externas) com **576 padrões MIDI Drum & Bass únicos** — **192 batidas (Ch 10)**, **192 linhas de baixo (Ch 1)** e **192 leads/melodias (Ch 1)** distribuídos em **12 subgêneros** — com sequenciador de 32 steps, Piano Roll interativo, preview sincronizado em camadas e exportação binária individual (`.mid`) ou em lote (`.zip`).

---

## Principais Recursos

- **576 padrões únicos em 3 bancos (12 subgêneros × 16 padrões por banco):**
  - **Batidas (`01_DRUMS/`):** 192 padrões de 32 steps (2 compassos em 16th notes) em General MIDI Drums (Canal 10).
  - **Baixo (`02_BASS/`):** 192 linhas monofônicas (Canal 1) com faixa de sub/mid (`E1`–`G3`), tom gravado no nome do arquivo e meta evento Key Signature.
  - **Lead / Melodia (`03_LEAD_MELODY/`):** 192 padrões polifônicos (Canal 1) com Program Change automático.
  - **Sincronia por `#ID`:** Cada `#ID` de Batida, Baixo e Lead combina diretamente na mesma timeline da DAW (ex.: `#017` de cada pasta compartilha subgênero, BPM e tonalidade entre Baixo e Lead).
- **Player sincronizado em camadas:** Botões `+ Batida`, `+ Baixo` e `+ Lead`, BPM (120–210) com Tap Tempo, Swing (0–40%), loop 16/32 steps, Volume Master, `Humanize`, `Desfazer`, `Variar`, `Limpar`, `Original` e favoritos por banco (com migração automática dos favoritos da v2).
- **Editores dedicados:** Grade de bateria de 32 steps (com Mute/Solo e choke real de hi-hat) e **Piano Roll de 32 steps** com modos **Escala** e **Cromático**, seletor de duração de nota (`1`, `2`, `4`, `6`, `8` steps), transposição de tom e oitava (`-1`, `0`, `+1`).
- **Biblioteca compacta:** Alternância entre **Mini Cards** e **Lista**, busca instantânea (nome, `#id`, subgênero, tom, synth, tag, BPM), filtros por subgênero/favoritos e ordenação por `#ID`, `Nome`, `BPM`, `Densidade` ou `Tom`.
- **Exportação binária pura em JavaScript:**
  - `.mid` (Standard MIDI File **Format 0**, 480 PPQ, Time Signature 4/4, Tempo, Track Name e, nos bancos melódicos, Key Signature menor + Program Change).
  - `.zip` (PKZIP `STORE` com CRC-32 pré-calculado): filtro atual, banco ativo (192) ou pacote completo `dnb_midi_vault_576_padroes.zip` organizado em `01_DRUMS/`, `02_BASS/`, `03_LEAD_MELODY/` + `MIDI_MAP.txt`.

## Engine de Áudio (`js/audio-engine.js`)

- **4 Drum Kits pré-renderizados via `OfflineAudioContext`:** `Classic Studio`, `Amen Vintage`, `Neuro Surgical` e `Liquid Warm`, com choke real (`CHH` corta `OHH`).
- **4 Synths de Baixo em tempo real:** `Reese Classic`, `808 / Sub Pure`, `Neuro Growl` e `Jump Up Frog` (bus dedicado com HPF em 28 Hz).
- **4 Synths de Lead / Melodia em tempo real:** `Liquid Keys`, `Rave Stab`, `Neuro Pluck` e `Atmo Bell/Pad` (bus dedicado com HPF em 150 Hz e LPF em 8,8 kHz).
- **Relógio lookahead em Web Worker inline** (com fallback automático para `setInterval`) e `DynamicsCompressor` master anti-clipping.

## 12 Subgêneros Inclusos

| # | Subgênero | BPM base | Swing base | Drum Kit sugerido |
|---:|---|---:|---:|---|
| 1 | Classic Two-Step | 172 | 6% | Classic Studio |
| 2 | Jungle / Amen | 166 | 12% | Amen Vintage |
| 3 | Liquid Funk | 174 | 10% | Liquid Warm |
| 4 | Neurofunk | 174 | 2% | Neuro Surgical |
| 5 | Jump Up | 175 | 4% | Classic Studio |
| 6 | Darkstep | 174 | 0% | Neuro Surgical |
| 7 | Rollers | 174 | 8% | Classic Studio |
| 8 | Halftime / Drumstep | 172 | 5% | Neuro Surgical |
| 9 | Techstep | 172 | 0% | Neuro Surgical |
| 10 | Ragga Jungle | 168 | 14% | Amen Vintage |
| 11 | Atmospheric / Intelligent | 170 | 11% | Liquid Warm |
| 12 | Breakcore / Glitch | 178 | 3% | Amen Vintage |

## Mapeamento MIDI

### Batidas — Canal 10 (General MIDI Drums)

| Trilha | Nota MIDI | Nome GM |
|---|---:|---|
| Kick | `36` | Bass Drum 1 (C1) |
| Ghost / Rim | `37` | Side Stick (C#1) |
| Snare | `38` | Acoustic Snare (D1) |
| Perc / Clap | `39` | Hand Clap (D#1) |
| Closed HH | `42` | Closed Hi-Hat (F#1) |
| Open HH | `46` | Open Hi-Hat (A#1) |
| Crash | `49` | Crash Cymbal 1 (C#2) |
| Ride | `51` | Ride Cymbal 1 (D#2) |

### Program Changes Melódicos — Canal 1

| Synth ID | Nome | Program MIDI |
|---|---|---:|
| `reese` | Reese Classic | `38` (Synth Bass 1) |
| `sub808` | 808 / Sub Pure | `33` (Electric Bass finger) |
| `neuro` | Neuro Growl | `39` (Synth Bass 2) |
| `jumpup` | Jump Up Frog | `38` (Synth Bass 1) |
| `liquid_keys` | Liquid Keys | `4` (Electric Piano 1) |
| `rave_stab` | Rave Stab | `81` (Lead 2 sawtooth) |
| `neuro_pluck` | Neuro Pluck | `80` (Lead 1 square) |
| `atmo_pad` | Atmo Bell/Pad | `89` (Pad 2 warm) |

## Estrutura do Repositório

```text
dnb-midi-vault-v3/
├── index.html                        # Interface principal (GitHub Pages)
├── css/
│   └── styles.css                    # Tema dark studio DAW + Piano Roll
├── js/
│   ├── patterns.js                   # 192 batidas (GM Ch 10)
│   ├── patterns-bass.js              # 192 linhas de baixo (Mono Ch 1)
│   ├── patterns-lead.js              # 192 leads/melodias (Poli Ch 1)
│   ├── midi-zip.js                   # Exportador binário SMF Type 0 (.mid) e ZIP CRC-32
│   ├── audio-engine.js               # OfflineAudioContext + synths Bass/Lead + Worker
│   └── app.js                        # Controlador UI, grid, Piano Roll e camadas
├── .github/
│   └── workflows/
│       └── deploy-pages.yml          # Workflow para deploy automático no GitHub Pages
├── .gitignore
├── LICENSE
└── README.md
```

## Como Usar Localmente

Não exige build nem Node.js — abra `index.html` diretamente no navegador ou sirva localmente:

```bash
python3 -m http.server 8080
```

Depois acesse `http://localhost:8080`.

## Atualizar no GitHub / GitHub Pages

1. Substitua os arquivos do seu repositório pelo conteúdo desta pasta `dnb-midi-vault-v3/` (incluindo os novos `js/patterns-bass.js` e `js/patterns-lead.js`).
2. Envie as alterações para a branch `main`:
   ```bash
   git add .
   git commit -m "feat: upgrade to DnB MIDI Vault v3 (576 patterns, Piano Roll & layers)"
   git push origin main
   ```
3. Se o GitHub Pages ainda não estiver ativo: em **Settings → Pages → Build and deployment**, escolha **Source: GitHub Actions** (usando `.github/workflows/deploy-pages.yml`) ou **Deploy from a branch** (`main` / `/ (root)`).

## Atalhos de Teclado

- `1 / 2 / 3`: Trocar banco (`Batidas` / `Baixo` / `Lead`)
- `Espaço`: Play / Stop do player sincronizado
- `← / →` (ou `J / K`): Padrão anterior / próximo
- `D`: Baixar padrão atual (`.mid`)
- `F`: Favoritar / desfavoritar
- `M`: Variar padrão (`Mutate`)
- `Shift + Clique`: Alternar `Ghost` / `Normal` / `Accent`
- `Botão direito`: `Ghost` (Batida) / Duração (Piano Roll)
- `?`: Abrir / fechar guia de atalhos

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [`LICENSE`](LICENSE).
