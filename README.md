# Crowdmath simulations

The simulations behind the videos of the YouTube channel Crowdmath. Every number shown in a video comes from the code in this repository, and every run can be repeated from its seed.

## Run it

Needs Node.js 22 or newer.

```bash
npm install
npm test
npm run ep001:experiments
npm run ep001:peace-sweep
npm run ep002:experiments
npm run ep002:robustness
npm run ep002:imitation
```

The experiment commands print their tables and save the raw numbers in `results/`.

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

## Episode 2: a zombie outbreak, and four ways to survive it

A town of 100 by 100 with streets, twelve blocks of buildings and a square. 200 people and 5 zombies (20 in some towns). One day is 10 steps, and a run lasts at most 100 days.

| Plan | What the person does | Chance of killing a zombie alone |
|---|---|---|
| run | moves away from the zombies it sees; people are a little faster than zombies | 10% |
| hide | stays still, and zombies notice it only from close up | 10% |
| gather | walks to the middle of the people it sees | 20% |
| fight | walks towards the zombies it sees | 50% |

A zombie chases the nearest person it notices. When it reaches the person, the person either kills it or is bitten and turns. Every nearby person who gathers or fights adds 10 points to the chance of killing it, up to 90%. People who run or hide do not help.

- `npm run ep002:experiments` runs 26 towns, 100 seeds each: the mixed town, towns where everybody has the same plan, and mixes of runners and fighters.
- `npm run ep002:robustness` changes one rule at a time (speed, sight, strength of fighters and helpers, no buildings, 300 days, a delay before a bite shows) in three towns, 30 seeds each.
- `npm run ep002:imitation` repeats the outbreak 30 times in 40 towns. After each outbreak the town is rebuilt to 200 people, and everyone copies the plan of a randomly picked survivor. In the check called neutral, residents copy anyone, survivor or not.

The model is in `src/sim/outbreak/world.ts`, the town in `town.ts` and `obstacles.ts`, the scenarios in `experiments.ts` and the copying experiment in `imitation.ts`.

## Episode 3: the same town, with a cure

The town and the four plans of episode 2, with one new rule: a fixed number of days after turning, a zombie turns back into the person it was, with the same plan. It can be bitten again at once. A killed zombie stays dead. The five first zombies are residents too, so the town has 205 people.

- `npm run ep003:experiments` runs five towns (everybody runs, hides, gathers or fights, and the mixed town) with no cure and with cures of 1 to 14 days, 100 seeds each.
- `npm run ep003:robustness` changes one rule at a time (speed, sight, no buildings, 20 zombies at the start, a delay before a bite shows) with a 3-day and a 10-day cure, 30 seeds each.
- `npm run ep003:bites` measures how often zombies bite.

The cure is the `recoveryTicks` parameter of `src/sim/outbreak/world.ts`; the scenarios are in `cure.ts`.

## Change the numbers

Costs, benefits, mutation rates, the error rate, speeds, sight and fighting chances are parameters of the scenarios. Change them, run the commands again, and compare. If you find a mistake, please open an issue. Only the channel can change this repository; to try your own changes, fork it or clone it.

## Limits

This is a toy model. It says nothing certain about real people.

## Sources

Episode 1:

- Robert Axelrod, The Evolution of Cooperation (1984).
- Nowak and Sigmund, "Evolution of indirect reciprocity by image scoring", Nature 393, 573-577 (1998).
- Aktipis, "Know when to walk away: contingent movement and the evolution of cooperation", Journal of Theoretical Biology 231, 249-260 (2004).
- Imhof, Fudenberg and Nowak, "Evolutionary cycles of cooperation and defection", PNAS 102(31), 10797-10800 (2005).
- Nowak, "Five rules for the evolution of cooperation", Science 314, 1560-1563 (2006).

Episode 2:

- Hardin, "The Tragedy of the Commons", Science 162, 1243-1248 (1968).
- Bauch and Earn, "Vaccination and the theory of games", PNAS 101(36), 13391-13394 (2004).
- Funk, Salathe and Jansen, "Modelling the influence of human behaviour on the spread of infectious diseases: a review", J. R. Soc. Interface 7(50), 1247-1256 (2010).
- Munz, Hudea, Imad and Smith?, "When zombies attack!: mathematical modelling of an outbreak of zombie infection", in Infectious Disease Modelling Research Progress, 133-150 (2009).

Episode 3:

- Kermack and McKendrick, "A contribution to the mathematical theory of epidemics", Proc. R. Soc. Lond. A 115(772), 700-721 (1927).
- Hethcote, "The Mathematics of Infectious Diseases", SIAM Review 42(4), 599-653 (2000).

## License

MIT. See `LICENSE`.
