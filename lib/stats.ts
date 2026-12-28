/** Small statistics helpers shared by the analytics pages. */

export type Xy = { x: number; y: number };

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total / values.length;
}

/** Sample standard deviation. Null with fewer than two values. */
export function standardDeviation(values: readonly number[]): number | null {
  const average = mean(values);
  if (average === null || values.length < 2) {
    return null;
  }
  let squares = 0;
  for (const value of values) {
    squares += (value - average) ** 2;
  }
  return Math.sqrt(squares / (values.length - 1));
}

export type LinearFit = {
  slope: number;
  intercept: number;
  /** Pearson correlation of x and y. Zero when y does not vary. */
  r: number;
  n: number;
};

/** Least-squares line through the points. Null with fewer than `minPoints` or when x does not vary. */
export function linearFit(points: readonly Xy[], minPoints = 3): LinearFit | null {
  const n = points.length;
  if (n < minPoints) {
    return null;
  }
  let sumX = 0;
  let sumY = 0;
  for (const point of points) {
    sumX += point.x;
    sumY += point.y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const point of points) {
    const dx = point.x - meanX;
    const dy = point.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx < 1e-9) {
    return null;
  }
  const slope = sxy / sxx;
  return {
    slope,
    intercept: meanY - slope * meanX,
    r: syy < 1e-9 ? 0 : sxy / Math.sqrt(sxx * syy),
    n,
  };
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * Piecewise-linear lookup through `[x, y]` anchors sorted by x.
 * Values outside the anchors take the nearest end value.
 */
export function interpolate(anchors: readonly (readonly [number, number])[], x: number): number {
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (x <= first[0]) {
    return first[1];
  }
  if (x >= last[0]) {
    return last[1];
  }
  for (let index = 1; index < anchors.length; index += 1) {
    const [x1, y1] = anchors[index];
    if (x <= x1) {
      const [x0, y0] = anchors[index - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return last[1];
}
