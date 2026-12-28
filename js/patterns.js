/**
 * DnB MIDI Vault v2 — Banco determinístico de 192 batidas Drum & Bass
 * 12 subgêneros × 16 padrões únicos de 32 steps (2 compassos em 16th notes)
 * Codificação dos templates: '.' = off (0), 'g' = ghost (1), 'x' = normal (2), 'X' = accent (3)
 */
(function () {
  "use strict";

  const TRACKS = [
    { key: "kick",  label: "Kick",       short: "KCK", midi: 36, gmName: "Bass Drum 1 (C1)",   color: "#ff4d6d", vel: [0, 56, 100, 127] },
    { key: "snare", label: "Snare",      short: "SNR", midi: 38, gmName: "Acoustic Snare (D1)", color: "#ff9f1c", vel: [0, 52, 98, 126] },
    { key: "ghost", label: "Ghost / Rim",short: "GST", midi: 37, gmName: "Side Stick (C#1)",   color: "#ffd166", vel: [0, 44, 78, 108] },
    { key: "chh",   label: "Closed HH",  short: "CHH", midi: 42, gmName: "Closed Hi-Hat (F#1)",color: "#06d6a0", vel: [0, 46, 84, 112] },
    { key: "ohh",   label: "Open HH",    short: "OHH", midi: 46, gmName: "Open Hi-Hat (A#1)",  color: "#00b4d8", vel: [0, 54, 92, 116] },
    { key: "ride",  label: "Ride",       short: "RDE", midi: 51, gmName: "Ride Cymbal 1 (D#2)",color: "#4895ef", vel: [0, 48, 84, 110] },
    { key: "crash", label: "Crash",      short: "CRS", midi: 49, gmName: "Crash Cymbal 1 (C#2)",color: "#9b5de5", vel: [0, 62, 96, 122] },
    { key: "perc",  label: "Perc / Clap",short: "PRC", midi: 39, gmName: "Hand Clap (D#1)",    color: "#f15bb5", vel: [0, 48, 86, 114] }
  ];

  const SUBGENRES = [
    {
      slug: "classic-two-step", name: "Classic Two-Step", short: "Two-Step",
      color: "#ff4d6d", bpm: 172, swing: 6, kit: "classic",
      desc: "Grooves diretos de kick e snare com condução firme de chimbal.",
      names: [
        "London Foundation", "Borough Punch", "Night Bus Groove", "Camden Drive",
        "Thames Pocket", "Bricklane Step", "East End Two-Step", "Subway Pulse",
        "Steel Frame Beat", "Vinyl Dubplate", "Overground Snap", "Neon Crossing",
        "Midnight Express", "Warehouse Classic", "Redline Two-Step", "Final Call 172"
      ],
      kicks:   ["X.........x.....", "X.......x.x.....", "X.....g...x.....", "X.........x...g.",
                "X..g......x.....", "X.........x..x..", "X.g.......x.....", "X.........x.g..."],
      snares:  ["....X.......X...", "....X.......X..g", "....X.....g.X...", "....X..g....X...",
                "....X..g..g.X...", "....X.......X.g.", "....X..x....X...", "....X...g...X..."],
      ghosts:  [".......g.g......", ".......g..g....g", "......g..g.....g", ".......g.g...g..",
                "..g....g.g......", ".......g.g..g..g", ".......g...g...g", ".......g.g....g."],
      hats:    ["x.x.x.x.x.x.x.x.", "Xgx.Xgx.Xgx.Xgx.", "x.xxx.xxx.xxx.xx", "x.x.x.xxx.x.x.x."],
      ohhs:    ["..............x.", "......x.......x.", "..x...........x.", "..........x...x."],
      rides:   ["................", "x...x...x...x...", "x.x.x.x.x.x.x.x.", "................"],
      crashes: ["X...............", "................", "X...............", "................"],
      percs:   ["....g.......g...", "................", "....x.......x...", "..g...g...g...g."]
    },
    {
      slug: "jungle-amen", name: "Jungle / Amen", short: "Jungle",
      color: "#ff9f1c", bpm: 166, swing: 12, kit: "amen",
      desc: "Chops autênticos inspirados no Amen break, viradas sincopadas e rides.",
      names: [
        "Amen Chopper 01", "Kingston Tape", "Pirate FM Break", "Rudeboy Shuffle",
        "Hackney Rinseout", "Siren Rollout", "Oldskool Cutter", "Tape Splice 94",
        "Suburban Jungle", "Breakbeat Fever", "Brassplate Chop", "Yardie Pressure",
        "Dub Siren Fill", "Crate Digger", "Rewind Selector", "Amen Finale"
      ],
      kicks:   ["X.x.......X.g...", "X.x.......x.x...", "X...g.....X.x...", "X.x..g....X.....",
                "X..x......x.x...", "X.x.......x..g..", "X.X.......x.g...", "X.x...g...X.x..."],
      snares:  ["....X..g.X..X..g", "....X..g..gX..X.", "....X.g..X..X.x.", "....X..g.X.gX.X.",
                "....X..g.x..X.xX", "....X.gX..g.X..g", "....X..g.X..X.X.", "....X..X..gX.gX."],
      ghosts:  [".......g..g..g.g", "......gg..g...g.", "..g....g...g.g.g", ".......g.g.g..gg",
                "......g.g..g.gg.", ".......gg.g..g..", ".......g.g..gg.g", ".g.....g..g.g..g"],
      hats:    ["x.x.x.x.x.x.x.x.", "xxxxxxxxxxxxxxxx", "x.xxx.x.x.xxx.x.", "Xgx.x.x.Xgx.x.x."],
      ohhs:    ["......x.......x.", "..x.......x.....", "........x.....x.", "....x.......x..."],
      rides:   ["x.x.x.x.x.x.x.x.", "X.x.X.x.X.x.X.x.", "x.xxx.x.x.xxx.x.", "x...x.x.x...x.x."],
      crashes: ["X...............", "................", "X.......x.......", "................"],
      percs:   ["..g...g...g...g.", "....g...g...g...", "................", "x.....g...x...g."]
    },
    {
      slug: "liquid-funk", name: "Liquid Funk", short: "Liquid",
      color: "#06d6a0", bpm: 174, swing: 10, kit: "liquid",
      desc: "Batidas fluidas e musicais com chimbais rolantes, ghosts suaves e rides.",
      names: [
        "Velvet Roll", "Sunset Highway", "Rain On Glass", "Silk Horizon",
        "Blue Note 174", "Floating Harbor", "Warm Tape Drift", "Morning Breeze",
        "Amber Skyline", "Soulful Pocket", "Coastal Motion", "Paper Lanterns",
        "Quiet Boulevard", "Golden Reflections", "Driftwood Groove", "Deep Tide"
      ],
      kicks:   ["X.........x.....", "X.......g.x.....", "X.........x..g..", "X..g......x.....",
                "X.........g.x...", "X.g.......x.....", "X.......x..g....", "X.........x...g."],
      snares:  ["....X.......X...", "....x.......X...", "....X..g....X...", "....X.......x..g",
                "....X.....g.X...", "....x..g....X..g", "....X..g..g.X...", "....X.......X.g."],
      ghosts:  [".......g.g.....g", "......g..g.....g", ".......g.g...g..", ".......g..g...g.",
                ".......gg.g....g", "......g.g.g...g.", "..g....g.g.....g", ".......g.g..g..g"],
      hats:    ["xgx.xgx.xgx.xgx.", "x.xxx.xxx.xxx.xx", "xgxgxgxgxgxgxgxg", "x.x.xgx.x.x.xgx."],
      ohhs:    ["..............x.", "......g.......x.", "..x...........g.", "..........x....."],
      rides:   ["x.x.x.x.x.x.x.x.", "x..gx..gx..gx..g", "x.x.x..gx.x.x..g", "x...x...x...x..."],
      crashes: ["x...............", "................", "................", "x..............."],
      percs:   ["..g...g...g...g.", "g.g.g.g.g.g.g.g.", "....g.......g...", ".g..g..g.g..g..g"]
    },
    {
      slug: "neurofunk", name: "Neurofunk", short: "Neuro",
      color: "#9b5de5", bpm: 174, swing: 2, kit: "neuro",
      desc: "Grooves cirúrgicos, kicks deslocados e ghosts técnicos de precisão.",
      names: [
        "Chrome Vector", "Biotech Snap", "Circuit Breaker", "Subzero Lab",
        "Laser Grid", "Reactor Core", "Cybernetic Pulse", "Phase Locked",
        "Titanium Step", "Dark Matter", "Quantum Valve", "Obsidian Edge",
        "Neural Fork", "Apex Protocol", "Voltage Spike", "System Override"
      ],
      kicks:   ["X.........X.....", "X..x......X.....", "X.........x.g...", "X.x.......X.....",
                "X.....g...X.....", "X.........X..x..", "X...x.....X.....", "X......g..X.x..."],
      snares:  ["....X.......X...", "....X..g....X...", "....X...g...X...", "....X..x....X...",
                "....X.......X..x", "....X.g.....X...", "....X...x...X..g", "....X..g...gX..."],
      ghosts:  [".......gg.g.....", "......g.g..g...g", ".......g.g.g....", "..g....g.g....g.",
                ".......g...gg...", "......gg..g..g..", ".......g.gg....g", ".g.....g.g...g.."],
      hats:    ["X.x.x.x.X.x.x.x.", "X.xxx.x.X.xxx.x.", "x.x.X.xxx.x.X.xx", "Xgx.x.x.Xgx.x.x."],
      ohhs:    ["........x.......", "..........x...x.", "......x.........", "..x...........x."],
      rides:   ["................", "x...x...x...x...", "................", "..x...x...x...x."],
      crashes: ["X...............", "................", "................", "X..............."],
      percs:   ["...g..g....g..g.", "....X.......X...", "..g.......g...g.", "......x.......x."]
    },
    {
      slug: "jump-up", name: "Jump Up", short: "Jump Up",
      color: "#f15bb5", bpm: 175, swing: 4, kit: "classic",
      desc: "Energia de pista máxima, kicks saltitantes, palmas fortes e offbeats.",
      names: [
        "Bounce Factory", "Bassface Alarm", "Rave Stomp", "Airhorn Pocket",
        "Crowd Crusher", "Mainstage Jump", "Subwoofer Shake", "Turbo Frog",
        "Festival Drop", "Strobe Rocket", "Wobble Runner", "Floor Shaker",
        "Energy Spike", "Heavyweight Bounce", "Double Dropper", "Closing Anthem"
      ],
      kicks:   ["X.x.......X.....", "X.....X...x.....", "X...X.....X.....", "X.x...x...X.....",
                "X.........X.X...", "X..X......X.....", "X.x.......x.X...", "X.....x...X..x.."],
      snares:  ["....X.......X...", "....X.......X.x.", "....X..x....X...", "....X.......X..X",
                "....X...x...X...", "....X..X....X...", "....X.....x.X...", "....X.x.....X.x."],
      ghosts:  [".......g.g......", "..g.....g.......", ".......g...g....", "......g..g......",
                ".......g.g..g...", "..g....g.g......", ".......g..g..g..", "......g.g..g...."],
      hats:    ["x.x.x.x.x.x.x.x.", "X.X.X.X.X.X.X.X.", "x.xxx.x.x.xxx.x.", "x.x.x.xxx.x.x.xx"],
      ohhs:    ["..x...x...x...x.", "......x.......x.", "..x...........x.", "..........x...x."],
      rides:   ["x...x...x...x...", "................", "x.x.x.x.x.x.x.x.", "....x.......x..."],
      crashes: ["X...............", "X.......X.......", "................", "X..............."],
      percs:   ["....X.......X...", "..x...x...x...x.", "....x...x...x...", "..g.X...g.X...g."]
    },
    {
      slug: "darkstep", name: "Darkstep", short: "Darkstep",
      color: "#e63946", bpm: 174, swing: 0, kit: "neuro",
      desc: "Atmosfera pesada e industrial com pratos abertos, duplos kicks e tensão.",
      names: [
        "Iron Bunker", "Shadow Foundry", "Abyss Hammer", "Cinder Tunnel",
        "Blackout 174", "Concrete Dread", "Rust Piston", "Ashes & Steel",
        "Grim Machinery", "Dead Signal", "Nocturne Impact", "Hollow Engine",
        "Storm Cellar", "Voltage Cage", "Brutal March", "End Of Line"
      ],
      kicks:   ["X.X.......X.....", "X.......X.X.....", "X.x.g.....X.x...", "X..x....X.x.....",
                "X.........X.X.x.", "X.X.x.....X.....", "X.....X...X.g...", "X.x.....x.X..x.."],
      snares:  ["....X.......X...", "....X...X...X...", "....X..g....X.X.", "....X.X.....X...",
                "....X.....g.X.x.", "....X..x..X.X...", "....X...g...X..X", "....X..X....X.g."],
      ghosts:  [".......g..g.....", "..g....gg..g....", "......g.g..g...g", ".......g.g.g.g..",
                "...g...g..g.....", "......gg..g..g..", ".......g.g...gg.", ".g.....g..g.g..."],
      hats:    ["X.x.X.x.X.x.X.x.", "xxxxxxxxxxxxxxxx", "x.x.x.X.x.x.x.X.", "X.xxx.x.X.xxx.x."],
      ohhs:    ["........X.......", "....x.......x...", "..........x...X.", "......X.......X."],
      rides:   ["................", "X...X...X...X...", "................", "x.x.x.x.x.x.x.x."],
      crashes: ["X...............", "X...............", "X.......x.......", "................"],
      percs:   ["....X.......X...", "x.....x...x...x.", "..X.......X.....", "....x..x....x..x"]
    },
    {
      slug: "rollers", name: "Rollers", short: "Rollers",
      color: "#4895ef", bpm: 174, swing: 8, kit: "classic",
      desc: "Groove minimalista e hipnótico focado em percussão contínua e pocket.",
      names: [
        "Foggy Roller", "Subsurface Loop", "Minimal Drift", "Hypnotic Wheel",
        "Night Cargo", "Deep Roller 01", "Tunnel Cruise", "Velvet Diesel",
        "Stealth Motion", "Amber Meter", "Tarmac Pulse", "Low Pressure",
        "Rubber & Sub", "Circular Groove", "Steady Torque", "Late Shift"
      ],
      kicks:   ["X.........x.....", "X.........x...g.", "X.......g.x.....", "X..g......x.....",
                "X.........x..g..", "X.........g.x...", "X.g.......x.....", "X.......x...g..."],
      snares:  ["....X.......X...", "....X..g....X...", "....X.....g.X...", "....x.......X...",
                "....X.......X.g.", "....X..g..g.X...", "....X...g...X...", "....x..g....X..."],
      ghosts:  ["..g....g.g.....g", ".......g.g.g...g", "......g..g.....g", ".......g..g..g..",
                ".g.....g.g.....g", ".......gg.g...g.", "......g.g..g...g", ".......g.g...g.g"],
      hats:    ["xgxgxgxgxgxgxgxg", "x.xxx.xxx.xxx.xx", "xgx.xgx.xgx.xgx.", "X.x.x.x.X.x.x.x."],
      ohhs:    ["..............g.", "......g.......g.", "..g...........g.", "..........g....."],
      rides:   ["................", "x...x...x...x...", "g.g.g.g.g.g.g.g.", "x..gx..gx..gx..g"],
      crashes: ["................", "x...............", "................", "................"],
      percs:   ["g.g.g.g.g.g.g.g.", "..g...g...g...g.", ".g..g..g.g..g..g", "x.g.g.g.x.g.g.g."]
    },
    {
      slug: "halftime-drumstep", name: "Halftime / Drumstep", short: "Halftime",
      color: "#00b4d8", bpm: 172, swing: 5, kit: "neuro",
      desc: "Peso em meio-tempo com snare no tempo 3, sub kicks e chimbais trap.",
      names: [
        "Half-Time Titan", "Gravity Well", "Sub Smash 172", "Slow Burn Drop",
        "Tectonic Snare", "Trapstep Hybrid", "Heavy Orbit", "Colossus Step",
        "Shatter Point", "Seismic Wave", "Deep Anchor", "Slow Motion Riot",
        "Hammer Drop", "Monolith Beat", "Phantom Weight", "Final Impact"
      ],
      kicks:   ["X.........x..x..", "X..x...x..x.....", "X.....x...x.....", "X..x......X..x..",
                "X.......g...x...", "X.x....x....x...", "X.....g...x.x...", "X..x........X.x."],
      snares:  ["........X.......", "........X.....g.", "........X...g...", "........X..x....",
                "........X.g...g.", "........X...x...", "........X....g..", "........X..g.x.."],
      ghosts:  ["....g.......g...", "....g..g....g..g", "...g........g...", "....g.....g....g",
                "..g.g.......g...", "....g.g.....g.g.", "....g....g..g...", "......g..g...g.."],
      hats:    ["x.x.x.xxx.x.x.xx", "x.xxxx.xx.xxxx.x", "xxxxxxxxxxxxxxxx", "x.x.x.x.x.xxx.xx"],
      ohhs:    ["....x.......x...", "......x.......x.", "............x...", "..x.......x....."],
      rides:   ["................", "x.......x.......", "x...x...x...x...", "................"],
      crashes: ["X...............", "................", "X...............", "X..............."],
      percs:   ["........x.......", "..g...g...g...g.", "....g...x...g...", "........X.....x."]
    },
    {
      slug: "techstep", name: "Techstep", short: "Techstep",
      color: "#a8dadc", bpm: 172, swing: 0, kit: "neuro",
      desc: "Precisão mecânica fria, rimshots cirúrgicos e chimbais industriais.",
      names: [
        "Steel Turbine", "Binary Clock", "Cold Transmission", "Metal Corridor",
        "Vector Field", "Telemetry 98", "Servo Drive", "Sonar Array",
        "Data Conduit", "Valve Pressure", "Zero Tolerance", "Grid Calibration",
        "Precision Cut", "Signal Noise", "Dry Concrete", "Terminal Lock"
      ],
      kicks:   ["X.........x.....", "X.....x...x.....", "X...g.....x.....", "X.x.......x.....",
                "X.........x..x..", "X.......x.x.....", "X..x......g.x...", "X.........x.x..."],
      snares:  ["....X.......X...", "....X...g...X...", "....X..g....X...", "....X.....g.X...",
                "....X.......X..g", "....X.g.....X...", "....X..x....X...", "....X...x...X..."],
      ghosts:  ["..g...g...g...g.", "...g..g..g..g...", ".......g..g..g..", ".g.....g.g....g.",
                "......g.g..g...g", ".......g.g..g...", "..g....g...g.g..", "......gg..g..g.."],
      hats:    ["X.x.x.x.X.x.x.x.", "x.x.X.x.x.x.X.x.", "X.xxx.x.X.xxx.x.", "xxxxxxxxxxxxxxxx"],
      ohhs:    ["......x.......x.", "..............x.", "........x.......", "..x...........x."],
      rides:   ["x.x.x.x.x.x.x.x.", "................", "x...x...x...x...", "................"],
      crashes: ["X...............", "................", "................", "................"],
      percs:   ["...g...g...g...g", "....g.......g...", "..x...g...x...g.", "g...g...g...g..."]
    },
    {
      slug: "ragga-jungle", name: "Ragga Jungle", short: "Ragga",
      color: "#ffd166", bpm: 168, swing: 14, kit: "amen",
      desc: "Balada sincopada de sound system com offbeats, breaks duplos e dub.",
      names: [
        "Soundbwoy Alert", "Dubwise Shuffle", "Kingston Skank", "Selecta Special",
        "Brixton Dubplate", "Lion Pressure", "Bassbin Rumble", "Skank & Rinse",
        "Horn Section 95", "Jah Groove", "Roots Chopper", "Dancehall Break",
        "Uptown Sound", "Forward Pullup", "Vibe Regulator", "Rub-A-Dub End"
      ],
      kicks:   ["X.x.......X.g...", "X.x...g...X.x...", "X..x......X.x...", "X.x.......x.x...",
                "X.....x...X.g...", "X.X...g...x.x...", "X..g.x....X.x...", "X.x...x...X....."],
      snares:  ["....X..g.X..X...", "....X..g..g.X.x.", "....X.g..X..X..g", "....X..g.X..X.X.",
                "....X..g.x.gX.x.", "....X..X..g.X..g", "....X.gX.g..X...", "....X..g.X.gX.x."],
      ghosts:  ["..g...g.g..g...g", ".......g.g.g.g..", "......gg..g...g.", "..g....g...g.g.g",
                "......g..g..gg..", ".......gg.g..g.g", ".g.....g.g..g...", ".......g..g.gg.."],
      hats:    ["x.xxx.x.x.xxx.x.", "x.x.x.x.x.x.x.x.", "Xgx.x.x.Xgx.x.x.", "xxxxxxxxxxxxxxxx"],
      ohhs:    ["..x...x...x...x.", "..x.......x...x.", "......x.......x.", "..x...x.......x."],
      rides:   ["x.x.x.x.x.x.x.x.", "x...x.x.x...x.x.", "................", "X.x.X.x.X.x.X.x."],
      crashes: ["X...............", "................", "X.......X.......", "................"],
      percs:   ["..X...X...X...X.", "..g...g...x...g.", "....x...g...x...", "x..g..x..g..x..."]
    },
    {
      slug: "atmospheric", name: "Atmospheric / Intelligent", short: "Atmo",
      color: "#72efdd", bpm: 170, swing: 11, kit: "liquid",
      desc: "Rides espaçosos, escovas sutis e dinâmica cinematográfica leve.",
      names: [
        "Orbital Dawn", "Glass Nebula", "Horizon Drift", "Arctic Echo",
        "Satellite Rain", "Blue Horizon", "Celestial Pulse", "Quiet Orbit",
        "Polaris Break", "Silver Mist", "Floating State", "Tidal Glass",
        "Pale Horizon", "Midnight Halo", "Stratosphere", "Calm Departure"
      ],
      kicks:   ["X.........x.....", "X.......g...x...", "X.........g.x...", "X..g........x...",
                "X...........x.g.", "X.......x...g...", "X.g.......x.....", "X.........x...g."],
      snares:  ["....x.......x...", "....X..g....x...", "....x.....g.X...", "....X.......x..g",
                "....x..g..g.x...", "....X...g...x...", "....x..g....X...", "....X.......x.g."],
      ghosts:  [".......g.g.....g", "......g..g...g..", ".......g..g....g", "..g....g.g...g..",
                ".......g.g.g...g", "......g.g..g..g.", ".g.....g..g....g", ".......gg.g...g."],
      hats:    ["x..gx..gx..gx..g", "x.x.x.x.x.x.x.x.", "xgx.xgx.xgx.xgx.", "..g...g...g...g."],
      ohhs:    ["..............g.", "......g.........", "..........g.....", "..............x."],
      rides:   ["x.x.x.x.x.x.x.x.", "x.xxx.x.x.xxx.x.", "X.x.x.x.X.x.x.x.", "x..gx..gx..gx..g"],
      crashes: ["x...............", "................", "................", "x..............."],
      percs:   ["..g...g...g...g.", "................", "g...g...g...g...", "....g.......g..."]
    },
    {
      slug: "breakcore-glitch", name: "Breakcore / Glitch", short: "Breakcore",
      color: "#ff5400", bpm: 178, swing: 3, kit: "amen",
      desc: "Stutters frenéticos, flams de snare, rajadas de kick e micro-edições.",
      names: [
        "Buffer Overflow", "Glitch Reactor", "Snare Rush 178", "Pixel Shredder",
        "Bitcrush Panic", "Fragmented Amen", "Stutter Engine", "Microedit Storm",
        "Corrupted Tape", "Syntax Error", "Hyper Chop 11", "Packet Loss",
        "Overclocked Kick", "Noise Cascade", "Binary Fracture", "Kernel Crash"
      ],
      kicks:   ["X.x.x.....X.x...", "X.X...X...x.X...", "X..x.x....X.x.x.", "X.x.g.x...X.X...",
                "X.x...x.x.X.....", "X.X.x.....X..x..", "X..xx.....X.x.g.", "X.x.....X.X.x.x."],
      snares:  ["....X.xX.x..XXXX", "....XX.g.X.xX.X.", "....X..XX.g.XxXX", "....X.xX..XX.xX.",
                "....X.gX.X.gXXXX", "....XX.X.g.X.XX.", "....X.x.gXXX.x.X", "....X..XX.XX.gXX"],
      ghosts:  [".g.g..gg.gg..g.g", "g..g..g.gg.g..gg", "..gg..gg..gg.g..", ".g..g.gg.g.gg.g.",
                "g.g...gg..g.g.gg", "..g.g.g.g.g.gg..", "g..gg..g..gg..g.", ".gg..g..gg..gg.."],
      hats:    ["xxxxxxxxxxxxxxxx", "XxxXXxxXXxxXXxxX", "x.xxx.xxx.xxx.xx", "XXXXXXXXXXXXXXXX"],
      ohhs:    ["..x...x...x...x.", "....X...X...X...", "..X...X...X...X.", "x...x...x...x..."],
      rides:   ["x.x.x.x.x.x.x.x.", "X.X.X.X.X.X.X.X.", "x.xxx.x.x.xxx.x.", "................"],
      crashes: ["X.......X.......", "X...x...X...x...", "X...............", "X.......x...X..."],
      percs:   ["x.g.X.g.x.g.X.g.", "..X...X...X...X.", "g.x.g.X.g.x.g.X.", "X...x...X...x..."]
    }
  ];

  const CHAR_MAP = { ".": 0, "g": 1, "x": 2, "X": 3 };

  function parse16(str) {
    const arr = new Uint8Array(16);
    for (let i = 0; i < 16; i++) arr[i] = CHAR_MAP[str[i]] || 0;
    return arr;
  }

  function applyBar2Turnaround(sg, i, bar) {
    const variant = i % 4;
    if (variant === 1) {
      bar[1][14] = Math.max(bar[1][14], (sg.slug === "liquid-funk" || sg.slug === "atmospheric" || sg.slug === "rollers") ? 1 : 2);
      bar[1][15] = (sg.slug === "jungle-amen" || sg.slug === "ragga-jungle" || sg.slug === "breakcore-glitch" || sg.slug === "darkstep") ? 2 : 1;
    } else if (variant === 2) {
      bar[0][12] = Math.max(bar[0][12], (sg.slug === "jump-up" || sg.slug === "darkstep" || sg.slug === "neurofunk" || sg.slug === "breakcore-glitch") ? 2 : 1);
      bar[4][14] = Math.max(bar[4][14], 2);
      bar[3][14] = 0;
    } else if (variant === 3) {
      bar[2][13] = Math.max(bar[2][13], 1);
      bar[2][14] = Math.max(bar[2][14], 1);
      bar[1][15] = Math.max(bar[1][15], sg.slug === "atmospheric" ? 1 : 2);
      bar[7][14] = Math.max(bar[7][14], 2);
    } else {
      if (sg.slug === "breakcore-glitch") {
        bar[1][13] = 2; bar[1][14] = 3; bar[1][15] = 2; bar[0][14] = 3;
      } else if (sg.slug === "jungle-amen" || sg.slug === "ragga-jungle") {
        bar[0][10] = 2; bar[1][11] = 2; bar[1][14] = 2;
      } else {
        bar[1][15] = Math.max(bar[1][15], 1);
        if (bar[1][15] > 0) bar[0][15] = 0;
      }
    }
    if (sg.slug !== "breakcore-glitch" && sg.slug !== "darkstep") bar[6][0] = 0;
    return bar;
  }

  // FNV-1a 32-bit hash for instant uniqueness verification
  function stepsToHash(steps) {
    let h = 0x811c9dc5;
    for (let t = 0; t < 8; t++) {
      const row = steps[t];
      for (let s = 0; s < 32; s++) {
        h ^= (row[s] + t * 4);
        h = Math.imul(h, 0x01000193);
      }
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function cloneSteps(steps) {
    return steps.map((row) => new Uint8Array(row));
  }

  function applyChokeCleanup(steps) {
    // Limpa CHH quando OHH bate com intensidade normal/accent no mesmo step
    for (let s = 0; s < 32; s++) {
      if (steps[4][s] >= 2 && steps[3][s] > 0) {
        steps[3][s] = 0;
      }
    }
    return steps;
  }

  function calcDensity(steps) {
    let count = 0;
    for (let t = 0; t < 8; t++) {
      for (let s = 0; s < 32; s++) if (steps[t][s] > 0) count++;
    }
    return count;
  }

  function buildLibrary() {
    const beats = [];
    const seen = new Set();
    let id = 1;

    for (let si = 0; si < SUBGENRES.length; si++) {
      const sg = SUBGENRES[si];
      for (let i = 0; i < 16; i++) {
        const b1 = [
          parse16(sg.kicks[i % sg.kicks.length]),
          parse16(sg.snares[(i + Math.floor(i / 4)) % sg.snares.length]),
          parse16(sg.ghosts[(i * 3) % sg.ghosts.length]),
          parse16(sg.hats[Math.floor(i / 2) % sg.hats.length]),
          parse16(sg.ohhs[(Math.floor(i / 4) + i) % sg.ohhs.length]),
          parse16(sg.rides[Math.floor(i / 3) % sg.rides.length]),
          parse16(sg.crashes[i % sg.crashes.length]),
          parse16(sg.percs[(i + Math.floor(i / 2)) % sg.percs.length])
        ];

        if (i >= 8) {
          if (i % 2 === 0) {
            b1[0][6] = Math.max(b1[0][6], (sg.slug === "liquid-funk" || sg.slug === "atmospheric" || sg.slug === "rollers") ? 1 : 2);
          } else {
            b1[2][(i * 2 + 1) % 16] = 1;
            if (b1[1][15] === 0) b1[1][15] = 1;
          }
        }

        const b2 = applyBar2Turnaround(sg, i, [
          parse16(sg.kicks[(i + 1) % sg.kicks.length]),
          parse16(sg.snares[(i + 2) % sg.snares.length]),
          parse16(sg.ghosts[(i + 3) % sg.ghosts.length]),
          parse16(sg.hats[(Math.floor(i / 2) + (i % 5 === 0 ? 1 : 0)) % sg.hats.length]),
          parse16(sg.ohhs[(i + 1) % sg.ohhs.length]),
          parse16(sg.rides[Math.floor(i / 3) % sg.rides.length]),
          new Uint8Array(16),
          parse16(sg.percs[(i + 1) % sg.percs.length])
        ]);

        const steps = Array.from({ length: 8 }, (_, t) => {
          const row = new Uint8Array(32);
          row.set(b1[t], 0);
          row.set(b2[t], 16);
          return row;
        });

        applyChokeCleanup(steps);
        let hash = stepsToHash(steps);
        let salt = 0;
        while (seen.has(hash)) {
          const pos = (salt * 3 + 1) % 32;
          steps[2][pos] = (steps[2][pos] + 1) % 2;
          hash = stepsToHash(steps);
          salt++;
        }
        seen.add(hash);

        const bpmOffset = sg.slug === "breakcore-glitch" ? (i % 4) : ((i % 5) - 2);
        const bpm = Math.max(162, Math.min(182, sg.bpm + bpmOffset));
        const swing = Math.max(0, Math.min(20, sg.swing + ((i % 3) - 1)));
        const density = calcDensity(steps);

        const tags = [sg.short.toLowerCase()];
        if (density >= 85) tags.push("denso");
        else if (density <= 50) tags.push("minimal");
        else tags.push("equilibrado");
        let hasRide = false;
        for (let s = 0; s < 32; s++) { if (steps[5][s] > 0) { hasRide = true; break; } }
        if (hasRide) tags.push("ride");
        if (i % 4 === 1 || i % 4 === 3) tags.push("virada-b2");

        beats.push({
          id: id++,
          name: sg.names[i],
          subgenre: sg.slug,
          subgenreName: sg.name,
          subgenreShort: sg.short,
          color: sg.color,
          bpm,
          swing,
          kit: sg.kit,
          density,
          tags,
          hash,
          steps,
          originalSteps: cloneSteps(steps)
        });
      }
    }
    return beats;
  }

  function mutateSteps(steps, seedHint) {
    const next = cloneSteps(steps);
    let seed = (Date.now() ^ (seedHint * 2654435761)) >>> 0;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // Mantém o pulso central (kick no 1, snare nos tempos 2 e 4 de cada compasso) e varia ghosts/hats/viradas
    for (let s = 0; s < 32; s++) {
      if (s === 0 || s === 16) continue;
      if (s === 4 || s === 12 || s === 20 || s === 28) continue;
      if (rand() < 0.14) next[2][s] = rand() < 0.65 ? 1 : 0; // ghosts
      if (rand() < 0.10) next[3][s] = rand() < 0.7 ? (rand() < 0.25 ? 3 : 2) : 0; // chh
      if (rand() < 0.05) next[4][s] = rand() < 0.5 ? 2 : 0; // ohh
      if (rand() < 0.06) next[7][s] = rand() < 0.5 ? 1 : 0; // perc
      if (s >= 28 && rand() < 0.28) next[1][s] = rand() < 0.5 ? 2 : 1; // virada bar 2
    }
    return applyChokeCleanup(next);
  }

  window.DNB_DATA = {
    TRACKS,
    SUBGENRES,
    BEATS: buildLibrary(),
    cloneSteps,
    stepsToHash,
    calcDensity,
    mutateSteps
  };
})();
