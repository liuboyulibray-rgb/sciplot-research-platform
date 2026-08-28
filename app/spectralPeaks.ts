export type SpectrumPoint = [number, number];
export type PeakPolarity = "positive" | "negative" | "auto";
export type DetectedPeak = {
  x: number;
  y: number;
  height: number;
  prominence: number;
  width: number;
  area: number;
  snr: number;
  confidence: number;
  review: boolean;
  left: number;
  right: number;
  polarity: 1 | -1;
};

const median = (v: number[]) => {
  if (!v.length) return 0;
  const q = [...v].sort((a, b) => a - b),
    m = Math.floor(q.length / 2);
  return q.length % 2 ? q[m] : (q[m - 1] + q[m]) / 2;
};
const mad = (v: number[]) => {
  const m = median(v);
  return median(v.map((x) => Math.abs(x - m)));
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (y: number[], window: number) =>
  y.map((_, i) =>
    median(
      y.slice(
        Math.max(0, i - Math.floor(window / 2)),
        Math.min(y.length, i + Math.floor(window / 2) + 1),
      ),
    ),
  );
export function smoothSpectrum(input: SpectrumPoint[], window = 7): SpectrumPoint[] {
  const points=[...input].filter(p=>p.every(Number.isFinite)).sort((a,b)=>a[0]-b[0]);
  if(points.length<5||window<3)return points;
  const w=Math.min(points.length%2?points.length:points.length-1,Math.max(3,Math.round(window)|1)),m=Math.floor(w/2),den=(2*m+1)*(4*m*m+4*m-3);
  // Quadratic Savitzky–Golay convolution. The j² coefficient is 15;
  // using a window-dependent coefficient breaks unit gain and can invert peaks.
  return points.map(([x],i)=>[x,Array.from({length:w},(_,k)=>{const j=k-m,weight=(3*(3*m*m+3*m-1)-15*j*j)/den,index=Math.max(0,Math.min(points.length-1,i+j));return weight*points[index][1]}).reduce((a,b)=>a+b,0)] as SpectrumPoint);
}
const interpolate = (a: SpectrumPoint, b: SpectrumPoint, y: number) =>
  a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1] || 1e-30);

export function detectSpectrumPeaks(
  input: SpectrumPoint[],
  options: {
    polarity?: PeakPolarity;
    maxPeaks?: number;
    minDistance?: number;
    minSnr?: number;
    smoothingWindow?: number;
  } = {},
): {
  peaks: DetectedPeak[];
  noise: number;
  baseline: number;
  polarity: 1 | -1;
} {
  const points = input
    .filter((p) => p.every(Number.isFinite))
    .sort((a, b) => a[0] - b[0]);
  if (points.length < 5)
    return { peaks: [], noise: 0, baseline: 0, polarity: 1 };
  const w = Math.max(
      3,
      (options.smoothingWindow ??
        Math.min(11, Math.max(3, Math.floor(points.length / 80) * 2 + 1))) | 1,
    ),
    ys = smoothSpectrum(points, w).map((p) => p[1]),
    edge = Math.max(3, Math.ceil(points.length * 0.08)),
    edgeYs = [...ys.slice(0, edge), ...ys.slice(-edge)],
    baseline = median(edgeYs),
    noise = Math.max(
      1e-30,
      (1.4826 * mad(ys.slice(1).map((v, i) => v - ys[i]))) / Math.sqrt(2),
    ),
    maxDev = Math.max(...ys.map((v) => v - baseline)),
    minDev = Math.max(...ys.map((v) => baseline - v)),
    polarity: 1 | -1 =
      options.polarity === "negative"
        ? -1
        : options.polarity === "positive"
          ? 1
          : maxDev >= minDev
            ? 1
            : -1,
    signal = ys.map((v) => polarity * (v - baseline)),
    minSnr = options.minSnr ?? 4,
    minDistance =
      options.minDistance ??
      Math.max((points.at(-1)![0] - points[0][0]) * 0.005, 0),
    raw = signal
      .slice(1, -1)
      .map((v, i) => ({ i: i + 1, v }))
      .filter(
        (q) =>
          q.v >= signal[q.i - 1] &&
          q.v > signal[q.i + 1] &&
          q.v >= noise * minSnr,
      )
      .map((q) => {
        const span = Math.max(4, Math.floor(points.length * 0.03)),
          lo = Math.max(0, q.i - span),
          hi = Math.min(points.length - 1, q.i + span),
          floor = Math.max(
            Math.min(...signal.slice(lo, q.i + 1)),
            Math.min(...signal.slice(q.i, hi + 1)),
          );
        return { ...q, prominence: q.v - floor };
      })
      .filter((q) => q.prominence >= noise * minSnr)
      .sort((a, b) => b.prominence - a.prominence),
    selected: typeof raw = [];
  for (const q of raw)
    if (
      !selected.some(
        (v) => Math.abs(points[v.i][0] - points[q.i][0]) < minDistance,
      )
    )
      selected.push(q);
  // Keep the strongest candidates first, then order only that retained set by X.
  // Sorting all candidates by X before slicing incorrectly favored early noise.
  const retained = selected
    .slice(0, options.maxPeaks ?? 30)
    .sort((a, b) => a.i - b.i);
  const peaks = retained.map((q, k) => {
    const prev = retained[k - 1]?.i ?? 0,
      next = retained[k + 1]?.i ?? points.length - 1,
      threshold = Math.max(noise * 1.5, q.v * 0.02);
    let li = q.i,
      ri = q.i;
    while (
      li > prev &&
      signal[li - 1] <= signal[li] &&
      signal[li - 1] > threshold
    )
      li--;
    while (
      ri < next &&
      signal[ri + 1] <= signal[ri] &&
      signal[ri + 1] > threshold
    )
      ri++;
    const half = q.v / 2;
    let lx = points[li][0],
      rx = points[ri][0];
    for (let i = q.i; i > li; i--)
      if ((signal[i] - half) * (signal[i - 1] - half) <= 0) {
        lx = interpolate(
          [points[i][0], signal[i]],
          [points[i - 1][0], signal[i - 1]],
          half,
        );
        break;
      }
    for (let i = q.i; i < ri; i++)
      if ((signal[i] - half) * (signal[i + 1] - half) <= 0) {
        rx = interpolate(
          [points[i][0], signal[i]],
          [points[i + 1][0], signal[i + 1]],
          half,
        );
        break;
      }
    let area = 0;
    for (let i = li + 1; i <= ri; i++)
      area +=
        ((points[i][0] - points[i - 1][0]) *
          (Math.max(0, signal[i]) + Math.max(0, signal[i - 1]))) /
        2;
    const snr = q.v / noise,
      boundary = li === prev || ri === next,
      confidence = Math.round(
        clamp(
          25 +
            Math.min(40, Math.log10(Math.max(1, snr)) * 25) +
            Math.min(25, (q.prominence / Math.max(q.v, 1e-30)) * 25) +
            (ri - li >= 6 ? 10 : 0) -
            (boundary ? 15 : 0),
          0,
          100,
        ),
      );
    const denom=signal[q.i-1]-2*signal[q.i]+signal[q.i+1],dx=(points[q.i+1][0]-points[q.i-1][0])/2,offset=Math.abs(denom)>1e-30?Math.max(-.5,Math.min(.5,.5*(signal[q.i-1]-signal[q.i+1])/denom)):0,refinedX=points[q.i][0]+offset*dx,refinedY=points[q.i][1]-0.25*(signal[q.i-1]-signal[q.i+1])*offset*polarity;
    return {
      x: refinedX,
      y: refinedY,
      height: q.v,
      prominence: q.prominence,
      width: Math.max(0, rx - lx),
      area: Math.abs(area),
      snr,
      confidence,
      review: snr < 8 || ri - li < 4 || boundary,
      left: points[li][0],
      right: points[ri][0],
      polarity,
    };
  });
  return { peaks, noise, baseline, polarity };
}
