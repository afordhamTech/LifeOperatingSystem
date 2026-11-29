// Daily operating mode derived from the day's reality score, energy, and sleep.

export function deriveDailyOpMode(realityScore: number, energy: number, sleepReadiness: number) {
  if (sleepReadiness > 0 && sleepReadiness < 5) return "Recovery";
  if (realityScore < 5 || energy < 4) return "Triage";
  if (realityScore >= 7 && energy >= 7) return "Attack";
  return "Steady";
}
