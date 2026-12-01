import Decimal from 'decimal.js';

export interface MatchLine {
  id: string;
  postedAt: string;
  amount: string;
}

export interface MatchMovement {
  id: string;
  movementDate: string;
  amount: string;
}

export interface MatchSuggestion {
  lineId: string;
  movementId: string;
  dayDistance: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

export const DEFAULT_TOLERANCE_DAYS = 3;

function dayDistance(left: string, right: string): number {
  return Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86_400_000;
}

/**
 * Suggests one-to-one pairs between bank lines and book movements with the exact same signed amount
 * and dates within the tolerance window. Closest dates win; ties keep the input order (stable).
 */
export function suggestMatches(
  lines: readonly MatchLine[],
  movements: readonly MatchMovement[],
  toleranceDays = DEFAULT_TOLERANCE_DAYS,
): MatchSuggestion[] {
  const candidates: Array<{ line: MatchLine; movement: MatchMovement; distance: number; order: number }> = [];
  let order = 0;
  for (const line of lines) {
    const amount = new Decimal(line.amount);
    for (const movement of movements) {
      if (!amount.equals(movement.amount)) continue;
      const distance = dayDistance(line.postedAt, movement.movementDate);
      if (distance > toleranceDays) continue;
      candidates.push({ line, movement, distance, order: order++ });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.order - b.order);

  const usedLines = new Set<string>();
  const usedMovements = new Set<string>();
  const suggestions: MatchSuggestion[] = [];
  for (const candidate of candidates) {
    if (usedLines.has(candidate.line.id) || usedMovements.has(candidate.movement.id)) continue;
    usedLines.add(candidate.line.id);
    usedMovements.add(candidate.movement.id);
    suggestions.push({
      lineId: candidate.line.id,
      movementId: candidate.movement.id,
      dayDistance: candidate.distance,
      confidence: candidate.distance === 0 ? 'HIGH' : candidate.distance <= 1 ? 'MEDIUM' : 'LOW',
    });
  }
  return suggestions;
}
