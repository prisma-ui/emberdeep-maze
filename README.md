# Emberdeep — Lantern of the Sunken Maze

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/prisma-ui/emberdeep-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/prisma-ui/emberdeep-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

An entry for the make.fun [Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200) bounty.

Carry a lantern through a drowned temple maze. The golden exit gate is marked from your first step — on the minimap, by a thread of gold light, and by a compass arrow at the screen edge — but it stays barred until every sun-seal hidden in the maze is gathered. Shadow wardens hunt you by the shortest path; being caught sends you back to the shrine with a +10 second penalty. Fog of war lifts as you explore and the minimap fills in with your explored percentage. Every run is timed to a tenth of a second and move-counted, across five escalating depths (bigger mazes, more seals, faster wardens) and then endless mode, with par times and star ratings.

- **Move:** WASD / arrow keys / hold the mouse to steer (slides along walls)
- **Dash:** Shift or Space, on a stamina meter — for outrunning wardens
- **Pause** P/Esc · **Restart** R · **Mute** M
- Canvas shapes only, zero assets, zero network, synthesized WebAudio sound (seal chimes rise in pitch, warden proximity warnings, gate fanfare)
- Lantern flicker and fog, particles, screen shake, title / pause / depth-cleared screens, best times saved locally
- Seeded mazes (`?seed=`), screenshot staging (`?shot=start|play|end`) that walks real shortest paths

## Run

Serve the game folder with any static server and open it in desktop Chrome:

```sh
python3 -m http.server --directory game 8000
# open http://localhost:8000/
```

## Hand-in

`main.ts` copies `game/` and `screenshots/` to `/output` (or `MAKEFUN_OUTPUT_DIR`) and writes `/output/dossier.json` with the kit's `buildDossier` from `vendor/makefun-game.ts`.

## License

MIT — see `LICENSE`.
