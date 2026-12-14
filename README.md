# gridfall-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ghdhdhhake/gridfall-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ghdhdhhake/gridfall-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Gridfall Tactics** is a complete turn-based tactics campaign in the browser: five heroes of the Lantern Company against the Ashen Court across three hand-built battlefields — a river ford, a ruined bell tower, and the Ashen Throne itself.

The heart of the game is **telegraphed enemy intent**. Every foe's plan for the coming enemy phase is drawn on the board as a dashed red arrow: who it will strike, poison, or mend, computed by the same AI that will actually execute it. Your turn is spent breaking that plan — moving the target out of reach, stunning the attacker, body-blocking the lane with your knight, or killing it first. Damage is deterministic, and hovering any target shows the exact forecast: base damage, cover, flanking, high ground, shield absorption, and the counterattack you would eat. The forecast is the truth.

## Run it

Serve the `game/` folder with any static file server and open it in desktop Chrome — no build step, no network requests, everything (art, sound, maps) is generated in code:

```sh
cd game && python3 -m http.server 8080
# then open http://localhost:8080
```

## How to play

- **Select a hero** (click, `Tab`, or `1`–`5`). Blue tiles are movement range over real terrain costs — forest and hills cost 2, rivers are impassable, enemies block, allies can be passed through. Red dots mark every tile the hero could strike from. A golden path previews the exact route.
- **Move, then act**: Attack (`Space`), the hero's signature ability (`Q`), or Wait (`W`). `U` undoes the move before you commit to an action.
- **Read the arrows**: dashed red arrows are the enemy plan for this round, and they update live as you move. The initiative ribbon at the top shows the full turn order; enemies act fastest-first.
- **Win** by routing every foe on all three missions. Between missions the Company mends and chooses a blessing (+HP, +attack, or +movement). If all five heroes fall, the lantern goes out.

### The Lantern Company

| Hero | Class | Signature ability |
| --- | --- | --- |
| Bram | Knight | **Shield Wall** — himself and adjacent allies gain a 6-point shield |
| Wren | Archer | **Venom Arrow** — range 2–3 shot that poisons for 3/turn over 2 turns |
| Ilsa | Mage | **Emberfall** — fire in a cross: full damage centre, half on neighbours |
| Noor | Cleric | **Mend** — restore 10 HP to an ally and cleanse poison |
| Kip | Scout | **Hamstring** — 6-tile movement and a stunning cut that skips a foe's turn |

The Ashen Court fields Husk Brutes, Ash Cultists, Crossbowmen, Cinder Shamans (who mend allies and poison yours), and finally **Vex, the Ashen Warlord**, on his throne hill. Their AI hunts finishable and fragile heroes, prefers cover and high ground, keeps ranged units out of sword reach, and weighs counterattacks before committing.

### Terrain matters

- **Pine Forest** — costs 2 to enter, −2 damage taken
- **Hill** — costs 2, −1 damage taken, +1 damage dealt, +1 range for bows and spells
- **Ruins** — −1 damage taken
- **River** — impassable; the ford and the bridge are the only ways across
- **Flanking** — striking a foe that another ally stands beside deals +2

## Controls

Mouse for everything, plus keyboard: `Tab` cycle hero · arrows/WASD move cursor · `Enter` confirm · `Space` attack · `Q` ability · `W` wait · `U` undo move · `E` end turn · `H` help overlay · `M` mute · `Esc` cancel.

## Features

- 3-mission campaign with escalating maps, between-mission summary, and a blessing choice that shapes your squad
- Telegraphed enemy intents from the real AI planner, updated live
- Deterministic combat with a full damage-forecast popup (cover, flank, high ground, shield, counterattack, lethality)
- Status effects: poison, stun, shields, ability cooldowns; counterattacks
- Painted battlefield and per-class unit sprites, all drawn in code on canvas — no image assets
- Synthesized WebAudio sound effects and an ambient pad — no audio files
- Particles, floating damage numbers, projectiles, screen shake, phase banners, battle log
- Plays fully offline from static files; source split into focused modules (`data`, `board`, `ai`, `render`, `audio`, `main`)

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
