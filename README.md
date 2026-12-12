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
npm run ep003:experiments
npm run ep004:experiments
npm run ep005:experiments
npm run ep006:experiments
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

## Episode 4: a town where everybody starts with the same money

1,000 people start with 1,000 coins each. Twelve times a year everybody is paired at random and each pair flips a coin. The loser pays the winner 20% of what the poorer of the two holds, so money only moves. A run is 40 years.

| Rule | What it does | Parameter |
|---|---|---|
| talent | everybody gets a talent from a bell curve; the chance of winning is 50% plus the edge times the difference in talent (kept between 5% and 95%) | `talentEdge` (0.02: one step more talented wins 52%) |
| wage | at the end of each year everybody receives the same number of coins | `wagePerYear` |
| pot | at the end of each year everybody puts in a share of what they hold, and the total is handed back in equal parts | `taxRate` |

- `npm run ep004:experiments` runs the towns of the video, 500 seeds each: fair trades only, four strengths of talent, two wages, five sizes of the pot, and the towns where one resident more talented than 9 in 10 is followed.
- `npm run ep004:long` runs the towns for 400 years, 100 seeds each.
- `npm run ep004:robustness` changes one rule at a time (bets of 10% and 30%, a trade every week, 200 people, 5,000 people, 80 years), 100 seeds each.

The model is in `src/sim/wealth/world.ts`, the scenarios in `src/sim/wealth/experiments.ts`. The size of the gap depends strongly on the size of the bet and the number of trades.

## Episode 5: one infected passenger on a cruise ship

The outbreak model of episode 2 on a ship. The deck is 300 units long and cut into 5 sections by 4 walls with one doorway each; nobody sees through a wall. 400 people are aboard: 200 run from any zombie they can see, 200 stay where they are and are seen from a quarter of the distance. One passenger is bitten before the start and turns after one day; that is the alarm. A voyage lasts 100 days.

| Order | What it does |
|---|---|
| open | the doors stay open |
| shut | every door shuts a number of days after the alarm (0: at the alarm) |
| evacuate | the runners in the section of the alarm walk to its nearest door for a number of days, then every door shuts |

- `npm run ep005:experiments` runs the voyages of the video: doors open and shut at the alarm (1,000 seeds each), shut after 1 to 45 days, half a day to 14 days to get out, a crew of 40 or 80 who fight, and ships with 2 or 10 sections (300 seeds each).
- `npm run ep005:robustness` changes one assumption at a time (14 versions: everybody runs, slower or faster bites, speeds, sight, walls that do not block sight, passengers who sometimes win a fight, 200 or 800 aboard, wider or narrower doors, an empty deck), 60 seeds for each order.

The 13,760 voyages take a while. `npm run ep005:experiments -- 0 4` runs every fourth voyage and saves a part, so four processes (`0 4` to `3 4`) can share the work; `npm run ep005:experiments -- merge 4` joins the parts.

The ship is in `src/sim/outbreak/ship.ts`, the orders and scenarios in `src/sim/outbreak/voyage.ts`. "The people behind the door" are the healthy people in the section of the first passenger just before that passenger turns.

## Episode 6: 20 towns evolving through 1,000 outbreaks

The town and the outbreak of episode 2 (200 people, 5 zombies, at most 100 days), run again and again. After every outbreak the town is 200 people again: each is the child of somebody who was healthy on the last day, picked at random, and takes that parent's plan (fight, hide, run or stay together). 1 child in 100 picks one of the four plans at random instead. In a world of several towns, a town nobody came out of is resettled by the children of the survivors of another town, picked at random; a town on its own starts again with the people it had.

- `npm run ep006:experiments` runs the two worlds of the video, 1,000 outbreaks each: 20 towns that resettle each other, and 20 towns on their own (40,000 outbreaks).
- `npm run ep006:designed` runs 56 towns nobody evolved, every mix of the four plans in steps of 40 people, 100 outbreaks each (5,600 outbreaks).
- `npm run ep006:robustness` changes one assumption at a time (the base world and 14 versions, 12 towns and 300 outbreaks each: how often a child picks at random, towns of 100, towns that start with 200 fighters, 20 zombies, slower bites, speeds, sight, stronger fighters, helpers that add nothing or twice as much, no buildings).

The 99,600 outbreaks take a while; the outbreaks of a generation are spread over the processor cores, and the result does not depend on how many there are. `npm run ep006:experiments -- world` runs one world only.

The rules of the generations are in `src/sim/outbreak/evolution.ts`, the worlds in `src/sim/outbreak/evolutionExperiments.ts`. "Come through" means healthy on the last day. The share of runners a town settles at depends strongly on the assumptions (4% to 64% in the changed worlds).

## Change the numbers

Costs, benefits, mutation rates, the error rate, speeds, sight, fighting chances, bets, wages and the pot are parameters of the scenarios. Change them, run the commands again, and compare. If you find a mistake, please open an issue. Only the channel can change this repository; to try your own changes, fork it or clone it.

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

Episode 4:

- Chakraborti, "Distributions of money in model markets of economy", Int. J. Mod. Phys. C 13(10), 1315-1321 (2002).
- Boghosian, "The Inescapable Casino", Scientific American 321(5), 70 (2019).
- Li, Boghosian and Li, "The Affine Wealth Model", Physica A 516, 423-442 (2019).
- Pluchino, Biondo and Rapisarda, "Talent versus Luck", Advances in Complex Systems 21(03n04), 1850014 (2018).

Episode 5:

- Gensini, Yacoub and Conti, "The concept of quarantine in history: from plague to SARS", Journal of Infection 49(4), 257-261 (2004).
- Tognotti, "Lessons from the History of Quarantine, from Plague to Influenza A", Emerging Infectious Diseases 19(2), 254-259 (2013).
- Rocklöv, Sjödin and Wilder-Smith, "COVID-19 outbreak on the Diamond Princess cruise ship: estimating the epidemic potential and effectiveness of public health countermeasures", Journal of Travel Medicine 27(3), taaa030 (2020).

Episode 6:

- Hamilton, "Geometry for the selfish herd", Journal of Theoretical Biology 31(2), 295-311 (1971).
- Heinsohn and Packer, "Complex cooperative strategies in group-territorial African lions", Science 269(5228), 1260-1262 (1995).
- Parvinen, "Evolutionary suicide", Acta Biotheoretica 53(3), 241-264 (2005).
- Rankin and López-Sepulcre, "Can adaptation lead to extinction?", Oikos 111(3), 616-619 (2005).

## License

MIT. See `LICENSE`.
