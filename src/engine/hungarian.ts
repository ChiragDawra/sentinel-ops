/**
 * Minimum-cost assignment (Hungarian algorithm, O(n³)) for a rectangular
 * cost matrix. Returns, for each row, the column assigned to it or -1.
 * Pairs whose cost is at or above `forbidden` are never returned, so the
 * caller can gate impossible matches by setting them to Infinity.
 */
export function assign(cost: number[][], forbidden = Infinity): number[] {
  const rows = cost.length;
  if (rows === 0) return [];
  const cols = cost[0].length;
  if (cols === 0) return new Array(rows).fill(-1);

  const n = Math.max(rows, cols);
  // Large finite stand-in for forbidden pairs so the algorithm stays numeric.
  let maxFinite = 0;
  for (const row of cost) for (const v of row) if (Number.isFinite(v) && v > maxFinite) maxFinite = v;
  const BIG = (maxFinite + 1) * (n + 1) * 10;

  const a: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < n; j++) {
      if (i < rows && j < cols) {
        const v = cost[i][j];
        row.push(Number.isFinite(v) && v < forbidden ? v : BIG);
      } else {
        row.push(0);
      }
    }
    a.push(row);
  }

  // Classic potentials formulation, 1-indexed.
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0);
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(Infinity);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }

  const result = new Array(rows).fill(-1);
  for (let j = 1; j <= n; j++) {
    const i = p[j] - 1;
    const col = j - 1;
    if (i < rows && col < cols && a[i][col] < BIG) result[i] = col;
  }
  return result;
}
