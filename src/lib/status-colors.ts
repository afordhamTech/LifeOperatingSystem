// Score → color/label scale shared by StatusRing and the domain pages.

export function getStatusColor(score: number): string {
  if (score <= 0) return "#8c8478";
  if (score >= 8) return "#6a9a74";
  if (score >= 6.5) return "#c39a4e";
  if (score >= 4.5) return "#6b87ae";
  return "#c97a73";
}

export function getStatusLabel(score: number): string {
  if (score <= 0) return "No Data";
  if (score >= 8) return "Good";
  if (score >= 6.5) return "Caution";
  if (score >= 4.5) return "Needs Attention";
  return "Critical";
}
