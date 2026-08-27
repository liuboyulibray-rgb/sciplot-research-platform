export type XY = [number, number];
export type BaselineKind = "linear" | "als" | "segmented";
export type PeakModel = "gaussian" | "emg";
export type PeakFit = {
  name: string;
  rt: number;
  area: number;
  height: number;
  width: number;
  model: PeakModel;
  rmse: number;
  r2: number;
  confidence: number;
  review: boolean;
};
export const HMF_PEAK_ORDER = ["FDCA", "HMFCA", "FFCA", "HMF", "DFF"] as const;

const EPS = 1e-12,
  clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const median = (a: number[]) => {
  if (!a.length) return 0;
  const q = [...a].sort((x, y) => x - y),
    m = Math.floor(q.length / 2);
  return q.length % 2 ? q[m] : (q[m - 1] + q[m]) / 2;
};
const mad = (a: number[]) => {
  const m = median(a);
  return median(a.map((v) => Math.abs(v - m)));
};
const rmse = (a: number[], b: number[]) =>
  Math.sqrt(
    a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / Math.max(1, a.length),
  );
const trap = (p: XY[]) =>
  p
    .slice(1)
    .reduce((s, v, i) => s + ((v[0] - p[i][0]) * (v[1] + p[i][1])) / 2, 0);
function normalize(points: XY[]): XY[] {
  const q = points
      .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .sort((a, b) => a[0] - b[0]),
    out: XY[] = [];
  for (let i = 0; i < q.length; ) {
    let j = i + 1,
      s = q[i][1];
    while (j < q.length && Math.abs(q[j][0] - q[i][0]) < EPS) {
      s += q[j][1];
      j++;
    }
    out.push([q[i][0], s / (j - i)]);
    i = j;
  }
  return out;
}
function smooth(y: number[], passes = 2) {
  let z = [...y];
  for (let k = 0; k < passes; k++)
    z = z.map((v, i) =>
      i < 2 || i > z.length - 3
        ? v
        : (z[i - 2] + 4 * z[i - 1] + 6 * v + 4 * z[i + 1] + z[i + 2]) / 16,
    );
  return z;
}

export function baselineLinear(p: XY[]): number[] {
  if (!p.length) return [];
  const n = Math.max(2, Math.ceil(p.length * 0.08)),
    a = median(p.slice(0, n).map((v) => v[1])),
    b = median(p.slice(-n).map((v) => v[1])),
    x0 = p[0][0],
    dx = p.at(-1)![0] - x0 || 1;
  return p.map((v) => a + ((b - a) * (v[0] - x0)) / dx);
}
export function baselineSegmented(p: XY[]): number[] {
  if (p.length < 9) return baselineLinear(p);
  const step = Math.max(5, Math.floor(p.length / 16)),
    anchors: XY[] = [];
  for (let i = 0; i < p.length; i += step) {
    const q = p.slice(i, Math.min(p.length, i + step)),
      ys = q.map((v) => v[1]),
      low = ys.filter((v) => v <= median(ys));
    anchors.push([q[Math.floor(q.length / 2)][0], median(low)]);
  }
  const ay = smooth(
    anchors.map((a) => a[1]),
    2,
  );
  anchors.forEach((a, i) => (a[1] = ay[i]));
  return p.map(([x]) => {
    let j = anchors.findIndex((a) => a[0] >= x);
    if (j <= 0) return anchors[0][1];
    if (j < 0) return anchors.at(-1)![1];
    const a = anchors[j - 1],
      b = anchors[j],
      t = (x - a[0]) / (b[0] - a[0] || 1);
    return a[1] + t * (b[1] - a[1]);
  });
}
export function baselineAls(p: XY[], iterations = 30, lambda = 0.86): number[] {
  if (p.length < 9) return baselineLinear(p);
  const y = p.map((v) => v[1]);
  let z = baselineSegmented(p);
  for (let k = 0; k < iterations; k++) {
    const next = [...z];
    for (let i = 2; i < z.length - 2; i++) {
      const local = (z[i - 2] + 4 * z[i - 1] + 4 * z[i + 1] + z[i + 2]) / 10,
        w = y[i] > z[i] ? 0.015 : 1;
      next[i] = (w * y[i] + lambda * local) / (w + lambda);
    }
    z = next;
  }
  return smooth(z, 1);
}
export function chooseBaseline(p: XY[]) {
  const c: { kind: BaselineKind; values: number[] }[] = [
      { kind: "linear", values: baselineLinear(p) },
      { kind: "als", values: baselineAls(p) },
      { kind: "segmented", values: baselineSegmented(p) },
    ],
    scale = Math.max(EPS, mad(p.map((v) => v[1]))),
    score = (b: number[]) => {
      const r = p.map((v, i) => v[1] - b[i]),
        neg = r.filter((v) => v < 0),
        rough = b
          .slice(2)
          .reduce((s, v, i) => s + (v - 2 * b[i + 1] + b[i]) ** 2, 0);
      return (
        Math.sqrt(
          neg.reduce((s, v) => s + v * v, 0) / Math.max(1, neg.length),
        ) /
          scale +
        (Math.sqrt(rough / Math.max(1, p.length)) / scale) * 0.18 +
        Math.abs(neg.length / p.length - 0.42) * 0.35
      );
    };
  return c.sort((a, b) => score(a.values) - score(b.values))[0];
}

function gaussian(x: number, c: number, s: number, h: number) {
  return h * Math.exp(-0.5 * ((x - c) / Math.max(EPS, s)) ** 2);
}
function emgApprox(x: number, c: number, s: number, h: number, tau: number) {
  return (
    gaussian(x, c, s, h) +
    (x > c ? h * Math.exp(-(x - c) / Math.max(EPS, tau)) * 0.32 : 0)
  );
}
function crossing(p: XY[], from: number, d: -1 | 1, level: number) {
  for (let i = from; d < 0 ? i > 0 : i < p.length - 1; i += d) {
    const a = p[i],
      b = p[i + d];
    if ((a[1] - level) * (b[1] - level) <= 0 && a[1] !== b[1])
      return a[0] + ((level - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
  }
  return p[d < 0 ? 0 : p.length - 1]?.[0];
}
function refinedApex(p: XY[], i: number) {
  if (i <= 0 || i >= p.length - 1) return p[i][0];
  const [x1, y1] = p[i - 1],
    [x2, y2] = p[i],
    [x3, y3] = p[i + 1],
    den = y1 - 2 * y2 + y3,
    uniform = Math.abs(x2 - x1 - (x3 - x2)) <= (x3 - x1) * 0.05;
  return uniform && den < 0
    ? clamp(x2 + ((0.5 * (y1 - y3)) / den) * (x2 - x1), x1, x3)
    : x2;
}

export function analyzeStandardMix(
  points: XY[],
  names: readonly string[] = HMF_PEAK_ORDER,
  tolerance = 0.2,
) {
  const clean = normalize(points);
  if (clean.length < 5)
    return {
      baseline: "linear" as BaselineKind,
      baselineValues: [],
      corrected: [] as XY[],
      peaks: [] as PeakFit[],
      missing: [...names],
      review: true,
      noise: 0,
    };
  const base = chooseBaseline(clean),
    raw = clean.map((p, i) => [p[0], p[1] - base.values[i]] as XY),
    sy = smooth(
      raw.map((p) => p[1]),
      2,
    ),
    corrected = raw.map((p) => [p[0], Math.max(0, p[1])] as XY),
    diff = sy.slice(1).map((v, i) => v - sy[i]),
    noise = Math.max(EPS, (mad(diff) * 1.4826) / Math.sqrt(2)),
    range = Math.max(EPS, ...sy) - Math.min(0, ...sy),
    threshold = Math.max(noise * 4, range * 0.006),
    dt = (clean.at(-1)![0] - clean[0][0]) / Math.max(1, clean.length - 1),
    span = Math.max(3, Math.round(tolerance / Math.max(EPS, dt)));
  const candidates = sy
      .slice(1, -1)
      .map((y, i) => ({ i: i + 1, y }))
      .filter((v) => v.y >= sy[v.i - 1] && v.y > sy[v.i + 1])
      .map((v) => {
        const lo = Math.max(0, v.i - span),
          hi = Math.min(clean.length - 1, v.i + span),
          floor = Math.max(
            Math.min(...sy.slice(lo, v.i + 1)),
            Math.min(...sy.slice(v.i, hi + 1)),
          );
        return { ...v, prominence: v.y - floor };
      })
      .filter((v) => v.prominence > threshold)
      .sort((a, b) => b.prominence - a.prominence),
    picked: typeof candidates = [];
  for (const v of candidates)
    if (
      !picked.some(
        (q) =>
          Math.abs(clean[q.i][0] - clean[v.i][0]) <
          Math.max(tolerance * 0.35, dt * 3),
      )
    )
      picked.push(v);
  picked.sort((a, b) => clean[a.i][0] - clean[b.i][0]);
  const selected = picked.slice(0, names.length);
  const peaks: PeakFit[] = selected.map((v, k) => {
    const previous = selected[k - 1]?.i ?? 0,
      next = selected[k + 1]?.i ?? clean.length - 1;
    let left = v.i,
      right = v.i;
    while (left > previous && sy[left - 1] <= sy[left]) left--;
    while (right < next && sy[right + 1] <= sy[right]) right++;
    const maxSpan = tolerance * 1.5,
      c0 = clean[v.i][0];
    while (left < v.i && c0 - clean[left][0] > maxSpan) left++;
    while (right > v.i && clean[right][0] - c0 > maxSpan) right--;
    const window = corrected.slice(left, right + 1),
      h = Math.max(0, raw[v.i][1]),
      c = refinedApex(raw, v.i),
      half = h / 2,
      lx = crossing(raw, v.i, -1, half) ?? clean[left][0],
      rx = crossing(raw, v.i, 1, half) ?? clean[right][0],
      width = Math.max(EPS, rx - lx),
      s = width / 2.35482,
      tau = Math.max(s, width * 0.8),
      obs = window.map((p) => p[1]),
      gy = window.map((p) => gaussian(p[0], c, s, h)),
      ey = window.map((p) => emgApprox(p[0], c, s, h, tau)),
      gr = rmse(obs, gy),
      er = rmse(obs, ey),
      model: PeakModel = er < gr * 0.97 ? "emg" : "gaussian",
      fit = model === "emg" ? ey : gy,
      mean = obs.reduce((a, b) => a + b, 0) / Math.max(1, obs.length),
      sst = obs.reduce((a, b) => a + (b - mean) ** 2, 0),
      sse = obs.reduce((a, b, i) => a + (b - fit[i]) ** 2, 0),
      r2 = sst > EPS ? 1 - sse / sst : 0,
      area = Math.max(0, trap(window)),
      snr = h / noise,
      boundaryLimited = left === previous || right === next,
      confidence = Math.round(
        clamp(
          25 +
            Math.min(35, Math.log10(Math.max(1, snr)) * 22) +
            clamp(r2, 0, 1) * 30 +
            (window.length >= 7 ? 10 : 0) -
            (boundaryLimited ? 12 : 0),
          0,
          100,
        ),
      ),
      review =
        window.length < 5 ||
        snr < 8 ||
        r2 < 0.88 ||
        area <= 0 ||
        width > tolerance * 2 ||
        boundaryLimited;
    return {
      name: names[k] || `Peak ${k + 1}`,
      rt: c,
      area,
      height: h,
      width,
      model,
      rmse: model === "emg" ? er : gr,
      r2,
      confidence,
      review,
    };
  });
  return {
    baseline: base.kind,
    baselineValues: base.values,
    corrected,
    peaks,
    missing: names.slice(peaks.length),
    review: peaks.some((p) => p.review) || peaks.length !== names.length,
    noise,
  };
}
