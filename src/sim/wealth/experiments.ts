import type { WealthConfig, WealthResult } from './types';
import { runEconomy } from './world';

export interface WealthScenario {
  readonly id: string;
  readonly title: string;
  readonly config: Omit<WealthConfig, 'seed'>;
}

/** Where the followed person (the first one, with a fixed talent) ends, over all runs. */
export interface FollowedSummary {
  readonly talent: number;
  readonly inTop1: number;
  readonly inTop10: number;
  readonly belowStart: number;
  readonly medianWealth: number;
}

/** Means over all runs, measured at the end unless the name says otherwise. */
export interface WealthSummary {
  readonly id: string;
  readonly title: string;
  readonly runs: number;
  readonly gini: number;
  readonly top1Share: number;
  readonly top10Share: number;
  readonly bottomHalfShare: number;
  readonly richestShare: number;
  /** Share of people who end with less than they started with. */
  readonly belowStart: number;
  /** Share of people who end with less than a tenth of what they started with. */
  readonly underTenth: number;
  /** Share of runs in which the richest person is among the most talented tenth. */
  readonly richestFromTalentTop10: number;
  /** Share of the most talented tenth who end among the richest tenth. */
  readonly talentTop10InWealthTop10: number;
  /** Share of the most talented tenth who end with less than they started with. */
  readonly talentTop10BelowStart: number;
  /** Share of all money held by the richest tenth, year by year from year 0. */
  readonly top10ByYear: readonly number[];
  readonly followed: FollowedSummary | null;
}

export const WEALTH_DEFAULTS: Omit<WealthConfig, 'seed'> = {
  people: 1000,
  startWealth: 1000,
  years: 40,
  roundsPerYear: 12,
  stake: 0.2,
  talentEdge: 0,
  wagePerYear: 0,
  taxRate: 0,
};

const TENTH = 0.1;
const HUNDREDTH = 0.01;
/** Talent of somebody more talented than 9 in 10 people (the 90th percentile of a standard normal). */
export const TALENT_90TH = 1.2816;
const TALENT_EDGES = [0.01, 0.02, 0.05, 0.1] as const;
const FOLLOWED_EDGES = [0, 0.02, 0.05] as const;
const WAGES = [100, 1000] as const;
const TAX_RATES = [0.005, 0.01, 0.02, 0.05, 0.1] as const;
const MAIN_EDGE = 0.02;
const MAIN_TAX = 0.02;
const LONG_YEARS = 400;

type Patch = Partial<Omit<WealthConfig, 'seed'>>;

const scenario = (id: string, title: string, patch: Patch): WealthScenario => ({
  id,
  title,
  config: { ...WEALTH_DEFAULTS, ...patch },
});

const percentLabel = (share: number): string => `${Number((share * 100).toFixed(1))}%`;

export const EP004_SCENARIOS: readonly WealthScenario[] = [
  scenario('fair', 'Fair trades only', {}),
  ...TALENT_EDGES.map((edge) => scenario(`talent-${edge}`, `Talent: one step more talent wins ${percentLabel(0.5 + edge)}`, { talentEdge: edge })),
  ...FOLLOWED_EDGES.map((edge) =>
    scenario(`followed-${edge}`, `Followed person (90th percentile), edge ${edge}`, { talentEdge: edge, fixedTalents: [TALENT_90TH] }),
  ),
  ...WAGES.map((wage) => scenario(`wage-${wage}`, `Everybody earns ${wage} a year`, { wagePerYear: wage })),
  ...TAX_RATES.map((rate) => scenario(`tax-${rate}`, `Wealth tax ${percentLabel(rate)} a year, shared equally`, { taxRate: rate })),
  scenario('talent-tax', `Talent edge ${MAIN_EDGE} and wealth tax ${percentLabel(MAIN_TAX)}`, { talentEdge: MAIN_EDGE, taxRate: MAIN_TAX }),
];

/** Far beyond one working life, to see where each town settles. */
export const EP004_LONG: readonly WealthScenario[] = [
  scenario('long-fair', `Fair trades only, ${LONG_YEARS} years`, { years: LONG_YEARS }),
  scenario('long-wage', `Everybody earns 100 a year, ${LONG_YEARS} years`, { years: LONG_YEARS, wagePerYear: 100 }),
  ...TAX_RATES.map((rate) => scenario(`long-tax-${rate}`, `Wealth tax ${percentLabel(rate)}, ${LONG_YEARS} years`, { years: LONG_YEARS, taxRate: rate })),
];

/** One setting changed at a time, to see whether the main findings depend on it. */
const VARIATIONS: readonly (readonly [string, string, Patch])[] = [
  ['base', 'As in the episode', {}],
  ['small-stake', 'A tenth of the poorer side at stake', { stake: 0.1 }],
  ['large-stake', 'Three tenths at stake', { stake: 0.3 }],
  ['weekly', 'A trade every week', { roundsPerYear: 52 }],
  ['small-town', '200 people', { people: 200 }],
  ['large-town', '5,000 people', { people: 5000 }],
  ['two-lives', '80 years', { years: 80 }],
];

export const EP004_ROBUSTNESS: readonly WealthScenario[] = VARIATIONS.flatMap(([id, title, patch]) => [
  scenario(`${id}-fair`, `${title}: fair trades`, patch),
  scenario(`${id}-talent`, `${title}: talent edge ${MAIN_EDGE}`, { talentEdge: MAIN_EDGE, ...patch }),
  scenario(`${id}-tax`, `${title}: wealth tax ${percentLabel(MAIN_TAX)}`, { taxRate: MAIN_TAX, ...patch }),
]);

const mean = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;

const median = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};

const share = (flags: readonly boolean[]): number => mean(flags.map((flag) => (flag ? 1 : 0)));

/**
 * Indexes of the people with the highest values, `fraction` of everybody (at least one).
 * Equal values go to the earlier person; that only happens in settings no scenario uses (a stake or a tax of 1).
 */
function topIndexes(values: readonly number[], fraction: number): ReadonlySet<number> {
  const count = Math.max(1, Math.round(values.length * fraction));
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => b.value - a.value);
  return new Set(order.slice(0, count).map((entry) => entry.index));
}

interface RunFacts {
  readonly belowStart: number;
  readonly underTenth: number;
  readonly richestIsTalented: boolean;
  readonly talentedInWealthTop: number;
  readonly talentedBelowStart: number;
  readonly followedWealth: number;
  readonly followedInTop1: boolean;
  readonly followedInTop10: boolean;
}

function factsOf(result: WealthResult, startWealth: number): RunFacts {
  const { wealth, talents } = result;
  const talented = [...topIndexes(talents, TENTH)];
  const wealthTop10 = topIndexes(wealth, TENTH);
  const richest = wealth.reduce((best, money, index) => (money > (wealth[best] as number) ? index : best), 0);
  const followedWealth = wealth[0] as number;
  return {
    belowStart: share(wealth.map((money) => money < startWealth)),
    underTenth: share(wealth.map((money) => money < startWealth * TENTH)),
    richestIsTalented: talented.includes(richest),
    talentedInWealthTop: share(talented.map((index) => wealthTop10.has(index))),
    talentedBelowStart: share(talented.map((index) => (wealth[index] as number) < startWealth)),
    followedWealth,
    followedInTop1: topIndexes(wealth, HUNDREDTH).has(0),
    followedInTop10: wealthTop10.has(0),
  };
}

export function summarizeWealth(scenarioToRun: WealthScenario, seeds: readonly number[]): WealthSummary {
  const { config } = scenarioToRun;
  const results = seeds.map((seed) => runEconomy({ ...config, seed }));
  const finals = results.map((result) => result.history[result.history.length - 1]!);
  const facts = results.map((result) => factsOf(result, config.startWealth));
  const followedTalent = config.fixedTalents?.[0];
  return {
    id: scenarioToRun.id,
    title: scenarioToRun.title,
    runs: seeds.length,
    gini: mean(finals.map((final) => final.gini)),
    top1Share: mean(finals.map((final) => final.top1Share)),
    top10Share: mean(finals.map((final) => final.top10Share)),
    bottomHalfShare: mean(finals.map((final) => final.bottomHalfShare)),
    richestShare: mean(finals.map((final) => final.richestShare)),
    belowStart: mean(facts.map((fact) => fact.belowStart)),
    underTenth: mean(facts.map((fact) => fact.underTenth)),
    richestFromTalentTop10: share(facts.map((fact) => fact.richestIsTalented)),
    talentTop10InWealthTop10: mean(facts.map((fact) => fact.talentedInWealthTop)),
    talentTop10BelowStart: mean(facts.map((fact) => fact.talentedBelowStart)),
    top10ByYear: Array.from({ length: config.years + 1 }, (_, year) => mean(results.map((result) => result.history[year]?.top10Share ?? 0))),
    followed:
      followedTalent === undefined
        ? null
        : {
            talent: followedTalent,
            inTop1: share(facts.map((fact) => fact.followedInTop1)),
            inTop10: share(facts.map((fact) => fact.followedInTop10)),
            belowStart: share(facts.map((fact) => fact.followedWealth < config.startWealth)),
            medianWealth: median(facts.map((fact) => fact.followedWealth)),
          },
  };
}

const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;

export function wealthMarkdown(summaries: readonly WealthSummary[]): string {
  const header = [
    '| Scenario | Runs | Gini | Top 1% | Top 10% | Bottom 50% | Richest person | Below start | Under a tenth | Richest is talented | Talented below start | Followed in top 10% |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const rows = summaries.map((summary) =>
    [
      '',
      summary.title,
      summary.runs,
      summary.gini.toFixed(2),
      percent(summary.top1Share),
      percent(summary.top10Share),
      percent(summary.bottomHalfShare),
      percent(summary.richestShare),
      percent(summary.belowStart),
      percent(summary.underTenth),
      percent(summary.richestFromTalentTop10),
      percent(summary.talentTop10BelowStart),
      summary.followed === null ? '—' : percent(summary.followed.inTop10),
      '',
    ].join(' | ').trim(),
  );
  return [...header, ...rows].join('\n');
}
