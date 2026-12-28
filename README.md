# DnB MIDI Vault v2

Aplicação web interativa (zero dependências externas) com **192 batidas MIDI Drum & Bass únicas** distribuídas em **12 subgêneros**, sequencer de 32 steps em tempo real, síntese de áudio pré-renderizada via `OfflineAudioContext` e exportação binária individual (`.mid`) ou em lote (`.zip`).

---

## Principais Recursos

- **Banco com 192 padrões únicos (2 compassos / 32 steps):** 12 subgêneros autênticos (16 batidas cada), com verificação por hash FNV-1a e limpeza automática de choque entre chimbal fechado (`CHH`) e aberto (`OHH`).
- **Player e Sequenciador em destaque:** Controles de transporte, BPM (120–210) + Tap Tempo, Swing (0–40%), 4 Drum Kits, volume master, loop 16/32 steps, Undo, Mutate (variação mantendo o pulso), Limpar, Restaurar Original e botão `Humanize` para exportação MIDI.
- **Biblioteca inferior de alta densidade:** Alternância entre **Mini Cards** compactos e **Lista**, busca instantânea, filtros por subgênero/favoritos, ordenação e mini sparklines SVG ultraleves (3 elementos `<path>` por item).
- **Exportação pura em JavaScript:**
  - `.mid` (Standard MIDI File **Format 0**, 480 PPQ, Canal 10 General MIDI Drums).
  - `.zip` (PKZIP `STORE` com tabela **CRC-32 pré-calculada**), exportando o filtro atual ou todas as 192 batidas organizadas em pastas por subgênero + arquivo `MIDI_MAP.txt`.

## Otimizações da Engine

- **Pré-renderização de áudio (`OfflineAudioContext`):** Os 4 Drum Kits (`Classic Studio`, `Amen Vintage`, `Neuro Surgical`, `Liquid Warm`) são sintetizados uma única vez para `AudioBuffer` em cache.
- **Relógio lookahead em Web Worker inline:** Agendamento de áudio desacoplado da thread principal (com fallback automático para `setInterval` se o ambiente bloquear Blob Workers).
- **Hi-hat choke real:** Disparar `Closed HH` interrompe suavemente um `Open HH` ativo.
- **Playhead em cache & Event Delegation:** O avanço do playhead apenas alterna a classe CSS nos nós em cache dentro de `requestAnimationFrame` — sem re-render da grade — e toda a biblioteca usa um único listener delegado + `content-visibility: auto; contain: layout paint style;`.

## 12 Subgêneros Inclusos (16 batidas cada)

| # | Subgênero | BPM base | Swing base | Kit sugerido |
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

## Mapa General MIDI (Canal 10)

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

## Estrutura do Repositório

```text
dnb-midi-vault/
├── index.html                           # Ponto de entrada (pronto para GitHub Pages)
├── css/
│   └── styles.css                       # Tema dark studio DAW + layout responsivo
├── js/
│   ├── patterns.js                      # 192 padrões únicos em 12 subgêneros
│   ├── midi-zip.js                      # Gerador binário SMF Type 0 (.mid) e ZIP CRC-32
│   ├── audio-engine.js                  # OfflineAudioContext + Web Worker lookahead
│   └── app.js                           # Player, grid 32 steps, biblioteca e atalhos
├── .github/
│   └── workflows/
│       └── deploy-pages.yml             # Workflow opcional para GitHub Pages
├── .gitignore
├── LICENSE
└── README.md
```

## Como Usar Localmente

Não exige build, Node.js ou servidor obrigatório — os scripts são clássicos (sem `type="module"`), então você pode abrir `index.html` diretamente no navegador. Se preferir servir localmente:

```bash
python3 -m http.server 8080
```

Depois acesse `http://localhost:8080`.

## Publicar no GitHub Pages

1. Crie um repositório no GitHub e envie todos os arquivos desta pasta na branch `main`:
   ```bash
   git init
   git add .
   git commit -m "feat: DnB MIDI Vault v2 with 192 unique beats"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/dnb-midi-vault.git
   git push -u origin main
   ```
2. No repositório, abra **Settings → Pages → Build and deployment**:
   - Escolha **Source: GitHub Actions** (o workflow `.github/workflows/deploy-pages.yml` já está incluso) **ou** **Deploy from a branch** (`main` / `/ (root)`).

## Atalhos de Teclado

- `Espaço`: Play / Stop
- `←` / `→` (ou `J` / `K`): Batida anterior / próxima
- `D`: Baixar batida atual (`.mid`)
- `F`: Favoritar / desfavoritar
- `M`: Gerar variação (Mutate)
- `Shift + Clique`: Alternar velocidade (`Ghost` / `Normal` / `Accent`)
- `Botão direito`: Alternar nota `Ghost`
- `?`: Abrir guia de atalhos

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [`LICENSE`](LICENSE).
