import { OUTBREAK_DEFAULTS } from './experiments';
import { buildShip, sectionOf, SHIP_LENGTH, STANDARD_SECTIONS, type ShipOptions } from './ship';
import { BEHAVIORS, type Behavior, type OutbreakConfig, type OutbreakState } from './types';
import { traceOutbreak } from './world';

/** What the ship does about its doors once the first zombie is on board. */
export type DoorOrder =
  | { readonly kind: 'open' }
  /** Shut every door `days` after the alarm. */
  | { readonly kind: 'shut'; readonly days: number }
  /** As 'shut', and until then the runners in the section of the alarm head for its doors. */
  | { readonly kind: 'evacuate'; readonly days: number };

export interface VoyageScenario {
  readonly id: string;
  readonly title: string;
  readonly sections: number;
  readonly runs: number;
  readonly config: Omit<OutbreakConfig, 'seed'>;
}

/** One voyage, reduced to what the episode counts. */
export interface VoyageRecord {
  readonly seed: number;
  readonly aboard: number;
  readonly survivors: number;
  readonly survivorsByPlan: Readonly<Record<Behavior, number>>;
  readonly endDay: number;
  /** Healthy people in the section of the first passenger, the moment before that passenger turned. */
  readonly startPeople: number;
  /** How many of them were healthy at the end. */
  readonly startSurvivors: number;
  /** How many of them were healthy and outside that section when the doors shut. 0 if the doors never shut. */
  readonly gotOut: number;
  /** Zombies and bitten people outside that section when the doors shut. 0 if the doors never shut. */
  readonly carriersOut: number;
}

export interface VoyageSummary {
  readonly id: string;
  readonly title: string;
  readonly runs: number;
  readonly aboard: number;
  /** Healthy at the end, over everybody aboard in all runs. */
  readonly survival: number;
  readonly survivalByPlan: Readonly<Record<Behavior, number | null>>;
  /** Runs that ended with nobody healthy. */
  readonly lostRuns: number;
  /** Runs in which the first zombie bit nobody. */
  readonly quietRuns: number;
  readonly meanEndDay: number;
  /** Share of the people in the section of the alarm who were healthy at the end. */
  readonly startSurvival: number;
  readonly meanStartPeople: number;
  readonly meanGotOut: number;
  readonly meanCarriersOut: number;
  /** Survivors of every run, smallest first. */
  readonly survivorCounts: readonly number[];
}

export const TICKS_PER_DAY = OUTBREAK_DEFAULTS.ticksPerDay;
export const ABOARD = 400;
/** People on holiday: half run from what they see, half stay where they are. */
export const PASSENGERS = { run: ABOARD / 2, hide: ABOARD / 2 } as const;
const MAIN_RUNS = 300;
const HEADLINE_RUNS = 1000;
const ROBUSTNESS_RUNS = 60;

type Patch = Partial<Omit<OutbreakConfig, 'seed'>>;

const doorPatch = (order: DoorOrder): Patch => {
  if (order.kind === 'open') return {};
  const doorsShutAfter = Math.round(order.days * TICKS_PER_DAY);
  return order.kind === 'shut' ? { doorsShutAfter } : { doorsShutAfter, evacuate: true };
};

const orderId = (order: DoorOrder): string => (order.kind === 'open' ? 'open' : `${order.kind}-${order.days}`);
const orderTitle = (order: DoorOrder): string => {
  if (order.kind === 'open') return 'doors stay open';
  const when = order.days === 0 ? 'at the alarm' : `${order.days} days after the alarm`;
  return order.kind === 'shut' ? `doors shut ${when}` : `evacuate, doors shut ${when}`;
};

export function voyageConfig(order: DoorOrder, patch: Patch = {}, ship: ShipOptions = {}): Omit<OutbreakConfig, 'seed'> {
  const built = buildShip(ship);
  return {
    ...OUTBREAK_DEFAULTS,
    size: SHIP_LENGTH,
    buildings: built.buildings,
    doors: built.doors,
    wallsBlockSight: true,
    humans: PASSENGERS,
    initialZombies: 0,
    initialBitten: 1,
    incubationTicks: TICKS_PER_DAY,
    ...doorPatch(order),
    ...patch,
  };
}

interface Variant {
  readonly id: string;
  readonly title: string;
  readonly patch?: Patch;
  readonly ship?: ShipOptions;
}

const voyage = (variant: Variant, order: DoorOrder, runs: number): VoyageScenario => ({
  id: `${variant.id}-${orderId(order)}`,
  title: `${variant.title}: ${orderTitle(order)}`,
  sections: variant.ship?.sections ?? STANDARD_SECTIONS,
  runs,
  config: voyageConfig(order, variant.patch, variant.ship),
});

const OPEN: DoorOrder = { kind: 'open' };
const SHUT_AT_ALARM: DoorOrder = { kind: 'shut', days: 0 };
export const EP005_EVACUATION_DAYS = 2;
const EVACUATE: DoorOrder = { kind: 'evacuate', days: EP005_EVACUATION_DAYS };
const LATE_EVACUATION: DoorOrder = { kind: 'evacuate', days: 7 };

export const EP005_SHUT_DAYS = [1, 3, 7, 14, 21, 30, 45] as const;
export const EP005_EVACUATE_DAYS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 7, 10, 14] as const;
export const EP005_CREW = [40, 80] as const;
export const EP005_SECTION_COUNTS = [2, 10] as const;

const HOLIDAY: Variant = { id: 'holiday', title: 'Passengers only' };
const crewShip = (crew: number): Variant => ({
  id: `crew-${crew}`,
  title: `${crew} crew who fight`,
  patch: { humans: { run: (ABOARD - crew) / 2, hide: (ABOARD - crew) / 2, fight: crew } },
});
const cutShip = (sections: number): Variant => ({
  id: `sections-${sections}`,
  title: `${sections} sections`,
  ship: { sections },
});

export const EP005_SCENARIOS: readonly VoyageScenario[] = [
  voyage(HOLIDAY, OPEN, HEADLINE_RUNS),
  voyage(HOLIDAY, SHUT_AT_ALARM, HEADLINE_RUNS),
  ...EP005_SHUT_DAYS.map((days) => voyage(HOLIDAY, { kind: 'shut', days }, MAIN_RUNS)),
  ...EP005_EVACUATE_DAYS.map((days) => voyage(HOLIDAY, { kind: 'evacuate', days }, MAIN_RUNS)),
  ...EP005_CREW.flatMap((crew) => [OPEN, SHUT_AT_ALARM, EVACUATE].map((order) => voyage(crewShip(crew), order, MAIN_RUNS))),
  ...EP005_SECTION_COUNTS.flatMap((sections) =>
    [SHUT_AT_ALARM, EVACUATE].map((order) => voyage(cutShip(sections), order, MAIN_RUNS)),
  ),
];

const DEFAULTS = OUTBREAK_DEFAULTS;

/** One setting changed at a time, to see whether the findings depend on it. */
const VARIATIONS: readonly Variant[] = [
  { id: 'all-run', title: 'Everybody runs', patch: { humans: { run: ABOARD } } },
  { id: 'slow-bite', title: 'Bites take 3 days to show', patch: { incubationTicks: 3 * TICKS_PER_DAY } },
  { id: 'quick-bite', title: 'Bites show at once', patch: { incubationTicks: 0 } },
  { id: 'slow-humans', title: 'People as fast as zombies', patch: { humanSpeed: DEFAULTS.zombieSpeed } },
  { id: 'fast-humans', title: 'People 1.5x as fast', patch: { humanSpeed: 1.5 } },
  { id: 'short-sight', title: 'Everybody sees half as far', patch: { humanSight: 6, zombieSight: 6 } },
  { id: 'long-sight', title: 'Everybody sees twice as far', patch: { humanSight: 24, zombieSight: 24 } },
  { id: 'see-through', title: 'Walls do not block sight', patch: { wallsBlockSight: false } },
  { id: 'tough', title: 'Passengers win 20% alone', patch: { killChance: { ...DEFAULTS.killChance, run: 0.2, hide: 0.2 } } },
  { id: 'crowded', title: '800 aboard', patch: { humans: { run: ABOARD, hide: ABOARD } } },
  { id: 'half-empty', title: '200 aboard', patch: { humans: { run: ABOARD / 4, hide: ABOARD / 4 } } },
  { id: 'wide-doors', title: 'Doors twice as wide', ship: { doorWidth: 16 } },
  { id: 'narrow-doors', title: 'Doors half as wide', ship: { doorWidth: 4 } },
  { id: 'bare', title: 'No cabins, galley or pool', ship: { fittings: false } },
];

export const EP005_ROBUSTNESS: readonly VoyageScenario[] = VARIATIONS.flatMap((variant) =>
  [OPEN, SHUT_AT_ALARM, EVACUATE, LATE_EVACUATION].map((order) => voyage(variant, order, ROBUSTNESS_RUNS)),
);

const healthyIds = (state: OutbreakState): ReadonlySet<number> =>
  new Set(state.humans.filter((human) => human.bittenAt === null).map((human) => human.id));

/** Runs one voyage and counts what happened to the ship and to the section where it began. */
export function recordVoyage(scenario: Pick<VoyageScenario, 'config' | 'sections'>, seed: number): VoyageRecord {
  const states = traceOutbreak({ ...scenario.config, seed });
  const first = states[0]!;
  const last = states[states.length - 1]!;
  const survivors = healthyIds(last);
  const plan = new Map(first.humans.map((human) => [human.id, human.behavior] as const));
  const survivorsOf = (behavior: Behavior): number =>
    [...survivors].filter((id) => plan.get(id) === behavior).length;
  const section = (x: number): number => sectionOf(x, scenario.sections);

  // The moment before the first passenger turns: the last state in which that passenger is still human.
  const firstId = first.humans.find((human) => human.bittenAt !== null)?.id;
  const isFirstCase = (human: { readonly id: number }): boolean => human.id === firstId;
  const stillHuman = states.filter((state) => state.humans.some(isFirstCase));
  const turning = stillHuman[stillHuman.length - 1] ?? first;
  const firstCase = turning.humans.find(isFirstCase);
  const startSection = firstCase ? section(firstCase.x) : null;
  const startPeople = turning.humans
    .filter((human) => human.bittenAt === null && section(human.x) === startSection)
    .map((human) => human.id);
  // Who is where as the doors shut: the state the shutting step starts from.
  const shutIndex = states.findIndex((state) => state.doorsShut);
  const shut = shutIndex > 0 ? states[shutIndex - 1] : undefined;
  const outside = (body: { readonly x: number }): boolean => section(body.x) !== startSection;
  const outAtShut = new Set(
    (shut?.humans ?? []).filter((human) => human.bittenAt === null && outside(human)).map((human) => human.id),
  );
  return {
    seed,
    aboard: first.humans.length,
    survivors: survivors.size,
    survivorsByPlan: {
      run: survivorsOf('run'), hide: survivorsOf('hide'), gather: survivorsOf('gather'), fight: survivorsOf('fight'),
    },
    endDay: Math.floor((states.length - 1) / scenario.config.ticksPerDay),
    startPeople: startPeople.length,
    startSurvivors: startPeople.filter((id) => survivors.has(id)).length,
    gotOut: startPeople.filter((id) => outAtShut.has(id)).length,
    carriersOut: shut
      ? shut.zombies.filter(outside).length + shut.humans.filter((human) => human.bittenAt !== null && outside(human)).length
      : 0,
  };
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]): number => (values.length === 0 ? 0 : sum(values) / values.length);
const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);

export function summarizeVoyages(scenario: VoyageScenario, records: readonly VoyageRecord[]): VoyageSummary {
  const aboard = records[0]?.aboard ?? 0;
  const started = (behavior: Behavior): number => (scenario.config.humans[behavior] ?? 0) * records.length;
  const rate = (behavior: Behavior): number | null =>
    started(behavior) === 0 ? null : sum(records.map((record) => record.survivorsByPlan[behavior])) / started(behavior);
  // The first passenger always turns, so a run where everybody else is healthy is one where nobody else was bitten.
  const isQuiet = (record: VoyageRecord): boolean => record.survivors === record.aboard - 1;
  return {
    id: scenario.id,
    title: scenario.title,
    runs: records.length,
    aboard,
    survival: share(sum(records.map((record) => record.survivors)), sum(records.map((record) => record.aboard))),
    survivalByPlan: { run: rate('run'), hide: rate('hide'), gather: rate('gather'), fight: rate('fight') },
    lostRuns: records.filter((record) => record.survivors === 0).length,
    quietRuns: records.filter(isQuiet).length,
    meanEndDay: mean(records.map((record) => record.endDay)),
    startSurvival: share(sum(records.map((record) => record.startSurvivors)), sum(records.map((record) => record.startPeople))),
    meanStartPeople: mean(records.map((record) => record.startPeople)),
    meanGotOut: mean(records.map((record) => record.gotOut)),
    meanCarriersOut: mean(records.map((record) => record.carriersOut)),
    survivorCounts: records.map((record) => record.survivors).sort((a, b) => a - b),
  };
}

const percent = (value: number | null): string => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

export function voyageMarkdown(summaries: readonly VoyageSummary[]): string {
  const header = [
    '| Scenario | Runs | Survive | Ship lost | Nobody else bitten | Mean end day | In the first section: people | survive | got out | Carriers out |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  const rows = summaries.map((summary) =>
    [
      '',
      summary.title,
      summary.runs,
      percent(summary.survival),
      summary.lostRuns,
      summary.quietRuns,
      summary.meanEndDay.toFixed(1),
      summary.meanStartPeople.toFixed(1),
      percent(summary.startSurvival),
      summary.meanGotOut.toFixed(1),
      summary.meanCarriersOut.toFixed(2),
      '',
    ].join(' | ').trim(),
  );
  return [...header, ...rows].join('\n');
}

export const EP005_PLANS = BEHAVIORS;
