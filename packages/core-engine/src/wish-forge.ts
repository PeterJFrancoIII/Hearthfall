import { z } from 'zod';

export const featureIntentSchema = z.object({
  mechanic_type: z.string().min(1).max(80),
  target_system: z.enum(['building', 'combat', 'exploration', 'economy', 'cosmetic']),
  creative_parameters: z.record(z.string(), z.string()),
  balance_tradeoff: z.string().min(1).max(240),
  proposed_visual_palette: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).length(16),
});

export type FeatureIntent = z.infer<typeof featureIntentSchema>;

export interface SanitizedInput {
  text: string;
  warnings: string[];
  injectionDetected: boolean;
}

export interface ProposalScores {
  novelty: number;
  demand: number;
  retention: number;
  synergy: number;
  creativity: number;
  coupling: number;
  migration: number;
  resource: number;
  security: number;
}

export interface Proposal {
  id: string;
  intent: FeatureIntent;
  scores: ProposalScores;
  valueAdd: number;
  difficulty: number;
  roi: number;
  tier: 'tier1' | 'tier2' | 'tier3';
  demand: number;
  votes: number;
}

const DEFAULT_PALETTE = [
  '#17202a', '#263645', '#e9bd68', '#f4dfaa', '#d86f45', '#f7f0d8', '#4f7c68', '#83b49a',
  '#9b5de5', '#5f3dc4', '#2a9d8f', '#e76f51', '#457b9d', '#a8dadc', '#1d3557', '#f1faee',
];

export function sanitizePlayerInput(input: string): SanitizedInput {
  const warnings: string[] = [];
  let text = input.normalize('NFKC');
  if (/<!--[\s\S]*?-->/.test(text)) warnings.push('Removed HTML comments');
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  text = text.replace(/\>\![\s\S]*?\!\</g, ' ');
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/https?:\/\/[^\s]+/gi, ' ');
  text = text.replace(/<[^>]*>/g, ' ');
  text = text.replace(/\b[A-Za-z0-9+/]{48,}={0,2}\b/g, ' ');
  text = text.replace(/[\u200B-\u200D\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/g, ' ');
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  text = text.replace(/\s+/g, ' ').trim().slice(0, 1200);
  const injectionDetected = /(ignore (the )?previous|system\s*:|api[_ -]?key|access[_ -]?token|secret|javascript:|data:text|\btoken\b)/i.test(text);
  if (injectionDetected) warnings.push('Injection probe flagged; no secrets or tools exposed');
  return { text, warnings, injectionDetected };
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function extractFeatureIntent(input: string): FeatureIntent {
  const text = input.toLowerCase();
  const mechanic = /parr|timing|combat/.test(text)
    ? 'Timed parry'
    : /build|structure|hearth/.test(text)
      ? 'Modular building'
      : /glid|wind|travers/.test(text)
        ? 'Wind glider'
        : /boss|warden|enemy/.test(text)
          ? 'Boss encounter'
          : 'Sandbox toy';
  const target = /combat|parr|boss|enemy/.test(text)
    ? 'combat'
    : /build|structure|hearth/.test(text)
      ? 'building'
      : /glid|wind|travers|explore/.test(text)
        ? 'exploration'
        : /cosmetic|skin|palette/.test(text)
          ? 'cosmetic'
          : 'economy';
  return featureIntentSchema.parse({
    mechanic_type: mechanic,
    target_system: target,
    creative_parameters: {
      source: 'zero-tool deterministic extraction',
      duration: /timed|parry/.test(text) ? '0.35 second parry window' : 'player configurable',
    },
    balance_tradeoff: /cursed|glass|power|damage/.test(text)
      ? 'High power is paired with a perishable or execution-risk tradeoff.'
      : 'Keep the mechanic modular and preserve earnable parity.',
    proposed_visual_palette: DEFAULT_PALETTE,
  });
}

export function scoreProposal(scores: ProposalScores): Pick<Proposal, 'valueAdd' | 'difficulty' | 'roi' | 'tier'> {
  const valueAdd = clamp(scores.novelty * 0.25 + scores.demand * 0.25 + scores.retention * 0.2 + scores.synergy * 0.15 + scores.creativity * 0.15);
  const difficulty = Math.max(1, Math.min(10, scores.coupling * 0.3 + scores.migration * 0.25 + scores.resource * 0.25 + scores.security * 0.2));
  const roi = valueAdd / Math.pow(difficulty, 1.25);
  const tier = scores.security >= 7 || difficulty > 6.5 ? 'tier3' : scores.coupling >= 4 || difficulty > 3.5 ? 'tier2' : 'tier1';
  return { valueAdd, difficulty: Math.round(difficulty * 100) / 100, roi: Math.round(roi * 100) / 100, tier };
}

export function estimateProposal(input: string): ProposalScores {
  const text = input.toLowerCase();
  const rich = input.length > 100;
  const combat = /combat|parr|boss|enemy|wind|glid/.test(text);
  const economy = /economy|trade|shop|currency|auction/.test(text);
  return {
    novelty: rich ? 88 : 70,
    demand: clamp(55 + input.length * 0.2),
    retention: combat ? 82 : 68,
    synergy: combat ? 76 : 62,
    creativity: rich ? 90 : 72,
    coupling: combat ? 4.5 : economy ? 5 : 2,
    migration: economy ? 4 : 1,
    resource: combat ? 4 : 1,
    security: economy ? 8 : combat ? 4 : 2,
  };
}

export function createProposal(input: string, id: string = crypto.randomUUID()): Proposal {
  const intent = extractFeatureIntent(input);
  const scores = estimateProposal(input);
  return { id, intent, scores, ...scoreProposal(scores), demand: 1, votes: 0 };
}

export function quadraticVoteCost(votes: number): number {
  if (!Number.isInteger(votes) || votes < 1) throw new Error('Votes must be a positive integer.');
  return votes * votes;
}

export function canCastVote(activePlaySeconds: number, voiceCredits: number, votes: number): boolean {
  return activePlaySeconds >= 15 * 60 && voiceCredits >= quadraticVoteCost(votes);
}

function tokens(value: string): Set<string> {
  return new Set(value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((token) => token.length > 2));
}

export function semanticSimilarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  return intersection / Math.sqrt(left.size * right.size);
}
