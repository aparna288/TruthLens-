export type TruthLensLabel = 'Real' | 'Fake' | 'Suspicious';

export interface TruthLensResult {
  label: TruthLensLabel;
  credibilityScore: number;
  sourceReliability: number;
  reasoning: string[];
  summary: string;
  sourceHint: string;
}
