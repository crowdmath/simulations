# Crowdmath simulations

The simulations behind the videos of the YouTube channel Crowdmath. Every number shown in a video comes from the code in this repository, and every run can be repeated from its seed.

## Run it

Needs Node.js 22 or newer.

```bash
npm install
npm test
npm run ep001:experiments
npm run ep001:peace-sweep
```

The two experiment commands print their tables and save the raw numbers in `results/`.

## Episode 1: a village where kindness wins

About 400 villagers. When two meet, each can help the other. Helping costs the helper 1 point and gives the receiver 3. A villager who averages 1 point per meeting leaves one child on average (fewer when the village is over 400), with 50 meetings per lifetime. Children copy their parent, except for rare mutations.

| Villager | What it does |
|---|---|
| kind | always helps |
| cheat | takes help, never gives |
| retaliator | helps first, then copies its partner's last move (tit for tat) |
| judge | helps anyone with a good reputation |
| liar | never helps, and its reputation always looks good |
| leaver | always helps, and leaves a partner who does not |

- `npm run ep001:experiments` runs the villages of the video, 20 seeds each.
- `npm run ep001:peace-sweep` sends one cheat into a peaceful village after 5 to 400 generations, for several costs of watching, and repeats it with mutation in both directions.

The model is in `src/sim/world.ts`, the scenarios in `src/sim/experiments.ts` and `src/sim/peaceSweep.ts`.

## Change the numbers

Costs, benefits, mutation rates and the error rate are parameters of the scenarios. Change them, run the commands again, and compare. If you find a mistake, please open an issue. Only the channel can change this repository; to try your own changes, fork it or clone it.

## Limits

This is a toy model. It says nothing certain about real people.

## Sources

- Robert Axelrod, The Evolution of Cooperation (1984).
- Nowak and Sigmund, "Evolution of indirect reciprocity by image scoring", Nature 393, 573-577 (1998).
- Aktipis, "Know when to walk away: contingent movement and the evolution of cooperation", Journal of Theoretical Biology 231, 249-260 (2004).
- Imhof, Fudenberg and Nowak, "Evolutionary cycles of cooperation and defection", PNAS 102(31), 10797-10800 (2005).
- Nowak, "Five rules for the evolution of cooperation", Science 314, 1560-1563 (2006).

## License

MIT. See `LICENSE`.
