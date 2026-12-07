import { createRng, type Rng } from './rng';
import {
  STRATEGIES,
  type GenerationRecord,
  type SimulationResult,
  type Strategy,
  type StrategyCounts,
  type WorldConfig,
} from './types';

const NO_PARTNER = -1;
const WATCHFUL: ReadonlySet<Strategy> = new Set<Strategy>(['retaliator', 'judge', 'leaver']);

/** Per-agent working state for one generation. Local to runGeneration. */
interface AgentState {
  partner: number;
  /** Whether the current partner helped last tick; null with a new partner. */
  partnerHelpedLast: boolean | null;
  hasGoodReputation: boolean;
  income: number;
}

interface GenerationOutcome {
  readonly incomes: readonly number[];
  readonly helpRate: number;
}

export function validateConfig(config: WorldConfig): void {
  const probabilities: ReadonlyArray<[string, number]> = [
    ['noise', config.noise],
    ['pairStickiness', config.pairStickiness],
    ['mutationRate', config.mutationRate],
  ];
  for (const [name, value] of probabilities) {
    if (!(value >= 0 && value <= 1)) throw new Error(`${name} must be between 0 and 1, got ${value}`);
  }
  const positives: ReadonlyArray<[string, number]> = [
    ['capacity', config.capacity],
    ['ticksPerGeneration', config.ticksPerGeneration],
    ['livingCost', config.livingCost],
    ['generations', config.generations],
  ];
  for (const [name, value] of positives) {
    if (!(value > 0)) throw new Error(`${name} must be positive, got ${value}`);
  }
  const nonNegatives: ReadonlyArray<[string, number]> = [
    ['benefit', config.benefit],
    ['cost', config.cost],
    ['vigilanceCost', config.vigilanceCost],
    ['lyingCost', config.lyingCost],
  ];
  for (const [name, value] of nonNegatives) {
    if (!(value >= 0)) throw new Error(`${name} must not be negative, got ${value}`);
  }
  for (const [name, value] of [['generations', config.generations], ['capacity', config.capacity], ['ticksPerGeneration', config.ticksPerGeneration]] as const) {
    if (!Number.isInteger(value)) throw new Error(`${name} must be an integer, got ${value}`);
  }
  if (config.mutationRate > 0 && config.mutationPool.length === 0) {
    throw new Error('mutationPool must not be empty when mutationRate is positive');
  }
}

export function countStrategies(population: readonly Strategy[]): StrategyCounts {
  const counts: Record<Strategy, number> = { kind: 0, cheat: 0, retaliator: 0, judge: 0, liar: 0, leaver: 0 };
  for (const strategy of population) counts[strategy] += 1;
  return counts;
}

export function buildPopulation(counts: Partial<StrategyCounts>): Strategy[] {
  return STRATEGIES.flatMap((strategy) => Array<Strategy>(counts[strategy] ?? 0).fill(strategy));
}

function wantsToHelp(strategy: Strategy, self: AgentState, partner: AgentState): boolean {
  switch (strategy) {
    case 'kind':
    case 'leaver':
      return true;
    case 'cheat':
    case 'liar':
      return false;
    case 'retaliator':
      return self.partnerHelpedLast ?? true;
    case 'judge':
      return partner.hasGoodReputation;
  }
}

/** Reputation after acting. Refusing someone with a bad reputation is not held against you. */
function nextReputation(strategy: Strategy, helped: boolean, self: AgentState, partnerWasGood: boolean): boolean {
  if (strategy === 'liar') return true;
  if (helped) return true;
  return partnerWasGood ? false : self.hasGoodReputation;
}

function unpair(agents: AgentState[], index: number): void {
  const agent = agents[index] as AgentState;
  const other = agents[agent.partner];
  if (other) {
    other.partner = NO_PARTNER;
    other.partnerHelpedLast = null;
  }
  agent.partner = NO_PARTNER;
  agent.partnerHelpedLast = null;
}

function rematch(agents: AgentState[], config: WorldConfig, rng: Rng): void {
  agents.forEach((agent, index) => {
    if (agent.partner > index && !rng.chance(config.pairStickiness)) unpair(agents, index);
  });
  const free = rng.shuffle(agents.flatMap((agent, index) => (agent.partner === NO_PARTNER ? [index] : [])));
  for (let k = 0; k + 1 < free.length; k += 2) {
    const a = free[k] as number;
    const b = free[k + 1] as number;
    (agents[a] as AgentState).partner = b;
    (agents[b] as AgentState).partner = a;
  }
}

/** Plays one encounter for every pair. Returns [encounters, helps given]. */
function playTick(population: readonly Strategy[], agents: AgentState[], config: WorldConfig, rng: Rng): [number, number] {
  let encounters = 0;
  let helps = 0;
  const leaving: number[] = [];

  agents.forEach((self, i) => {
    const j = self.partner;
    if (j <= i) return;
    const other = agents[j] as AgentState;
    const strategyI = population[i] as Strategy;
    const strategyJ = population[j] as Strategy;

    const helpedI = wantsToHelp(strategyI, self, other) && !rng.chance(config.noise);
    const helpedJ = wantsToHelp(strategyJ, other, self) && !rng.chance(config.noise);

    if (helpedI) {
      self.income -= config.cost;
      other.income += config.benefit;
    }
    if (helpedJ) {
      other.income -= config.cost;
      self.income += config.benefit;
    }

    const wasGoodI = self.hasGoodReputation;
    const wasGoodJ = other.hasGoodReputation;
    self.hasGoodReputation = nextReputation(strategyI, helpedI, self, wasGoodJ);
    other.hasGoodReputation = nextReputation(strategyJ, helpedJ, other, wasGoodI);
    self.partnerHelpedLast = helpedJ;
    other.partnerHelpedLast = helpedI;

    if ((strategyI === 'leaver' && !helpedJ) || (strategyJ === 'leaver' && !helpedI)) leaving.push(i);

    encounters += 2;
    helps += (helpedI ? 1 : 0) + (helpedJ ? 1 : 0);
  });

  for (const index of leaving) unpair(agents, index);
  return [encounters, helps];
}

function upkeep(strategy: Strategy, config: WorldConfig): number {
  if (WATCHFUL.has(strategy)) return config.vigilanceCost;
  return strategy === 'liar' ? config.lyingCost : 0;
}

function runGeneration(population: readonly Strategy[], config: WorldConfig, rng: Rng): GenerationOutcome {
  const agents: AgentState[] = population.map(() => ({
    partner: NO_PARTNER,
    partnerHelpedLast: null,
    hasGoodReputation: true,
    income: 0,
  }));

  let encounters = 0;
  let helps = 0;
  for (let tick = 0; tick < config.ticksPerGeneration; tick += 1) {
    rematch(agents, config, rng);
    const [met, helped] = playTick(population, agents, config, rng);
    encounters += met;
    helps += helped;
  }

  const incomes = agents.map(
    (agent, index) => agent.income - upkeep(population[index] as Strategy, config) * config.ticksPerGeneration,
  );
  return { incomes, helpRate: encounters === 0 ? 0 : helps / encounters };
}

function reproduce(population: readonly Strategy[], incomes: readonly number[], config: WorldConfig, rng: Rng): Strategy[] {
  const expected = incomes.map((income) => Math.max(0, income / config.ticksPerGeneration) / config.livingCost);
  const total = expected.reduce((sum, value) => sum + value, 0);
  const scale = total > config.capacity ? config.capacity / total : 1;

  return population.flatMap((strategy, index) => {
    const offspring = rng.poisson((expected[index] as number) * scale);
    return Array.from({ length: offspring }, () =>
      rng.chance(config.mutationRate)
        ? (config.mutationPool[rng.int(config.mutationPool.length)] as Strategy)
        : strategy,
    );
  });
}

function withNewcomers(population: readonly Strategy[], generation: number, config: WorldConfig): Strategy[] {
  const newcomers = config.introductions
    .filter((introduction) => introduction.generation === generation)
    .flatMap((introduction) => Array<Strategy>(introduction.count).fill(introduction.strategy));
  return [...population, ...newcomers];
}

export function runSimulation(config: WorldConfig): SimulationResult {
  validateConfig(config);
  const rng = createRng(config.seed);
  const history: GenerationRecord[] = [];
  let population: Strategy[] = buildPopulation(config.initial);
  let extinctAt: number | null = null;

  for (let generation = 0; generation < config.generations; generation += 1) {
    population = rng.shuffle(withNewcomers(population, generation, config));
    const outcome = runGeneration(population, config, rng);
    history.push({
      generation,
      population: population.length,
      counts: countStrategies(population),
      helpRate: outcome.helpRate,
    });
    population = reproduce(population, outcome.incomes, config, rng);
    if (population.length > 0) {
      extinctAt = null;
      continue;
    }
    extinctAt = extinctAt ?? generation + 1;
    if (!config.introductions.some((introduction) => introduction.generation > generation)) {
      history.push({ generation: generation + 1, population: 0, counts: countStrategies([]), helpRate: 0 });
      break;
    }
  }

  return { config, history, extinctAt };
}
