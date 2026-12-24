/** Short, such as "950", "12k" or "1.2m". */
export function formatCount(count: number): string {
  return new Intl.NumberFormat("en", { notation: "compact" }).format(count).toLowerCase();
}
