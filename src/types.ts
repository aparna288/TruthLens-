export type TruthLensLabel = 'Real' | 'Fake' | 'Suspicious';

export interface TruthLensResult {
  label: TruthLensLabel;
  credibilityScore: number;
  sourceReliability: number;
  reasoning: string[];
  summary: string;
  sourceHint: string;
  /** True when result came from the RAG backend, false for local heuristic fallback */
  isRAG?: boolean;
}
