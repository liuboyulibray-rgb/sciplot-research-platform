import { SpectrumPoint } from "./spectralPeaks";

export type LabPeak = { name: string; rt: number; left: number; right: number; area: number; height: number };
export type LabSolutionsData = { points: SpectrumPoint[]; peaks: LabPeak[]; channel: string; wavelength: string };
const num = (v?: string) => { const n = Number(v); return Number.isFinite(n) ? n : NaN };

/** Reads only the named A-Ch1 tables, so acquisition metadata cannot become false data points. */
export function parseLabSolutions(text: string): LabSolutionsData {
  const lines = text.replace(/\r/g, "").split("\n"), peaks: LabPeak[] = [];
  const ps = lines.findIndex(l => l.trim() === "[Peak Table(Detector A-Ch1)]");
  if (ps >= 0) {
    const hi = lines.findIndex((l, i) => i > ps && l.startsWith("Peak#\t"));
    if (hi >= 0) {
      const h = lines[hi].split("\t").map(v => v.trim()), col = (n: string) => h.indexOf(n);
      for (let i = hi + 1; i < lines.length && !lines[i].startsWith("["); i++) {
        if (!/^\d+\t/.test(lines[i])) continue;
        const r = lines[i].split("\t").map(v => v.trim()), p: LabPeak = { name: r[col("Name")], rt: num(r[col("R.Time")]), left: num(r[col("I.Time")]), right: num(r[col("F.Time")]), area: num(r[col("Area")]), height: num(r[col("Height")]) };
        if (p.name && [p.rt,p.left,p.right,p.area,p.height].every(Number.isFinite)) peaks.push(p);
      }
    }
  }
  const cs = lines.findIndex(l => l.trim() === "[LC Chromatogram(Detector A-Ch1)]"), points: SpectrumPoint[] = [];
  let wavelength = "", multiplier = 1, dataStart = -1;
  if (cs >= 0) {
    for (let i = cs + 1; i < lines.length && !lines[i].startsWith("["); i++) {
      const c = lines[i].split("\t").map(v => v.trim());
      if (/wavelength/i.test(c[0] || "")) wavelength = c.slice(1).join(" ");
      if (/intensity multiplier/i.test(c[0] || "")) multiplier = num(c[1]) || 1;
      if (/R\.Time/i.test(c[0] || "") && /Intensity/i.test(c[1] || "")) { dataStart = i + 1; break }
    }
    for (let i = dataStart; i >= 0 && i < lines.length && !lines[i].startsWith("["); i++) {
      const c = lines[i].trim().split(/[\t,; ]+/), x = num(c[0]), y = num(c[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) points.push([x, y * multiplier]);
    }
  }
  return { points, peaks, channel: "Detector A-Ch1", wavelength };
}

export function integrateBaseline(points: SpectrumPoint[], left: number, right: number) {
  const clean = points.filter(p => p.every(Number.isFinite)).sort((a,b) => a[0]-b[0]);
  if (clean.length < 2 || right <= left) return { area: 0, rt: NaN };
  const at = (x:number) => {
    const j = clean.findIndex(p => p[0] >= x);
    if (j <= 0) return clean[0][1];
    if (j < 0) return clean.at(-1)![1];
    const a=clean[j-1], b=clean[j], t=(x-a[0])/(b[0]-a[0]||1);
    return a[1]+t*(b[1]-a[1]);
  };
  const p = [[left,at(left)],...clean.filter(([x])=>x>left&&x<right),[right,at(right)]] as SpectrumPoint[];
  const [x0,y0]=p[0],[x1,y1]=p.at(-1)!;
  const q=p.map(([x,y])=>[x,Math.max(0,y-(y0+(y1-y0)*(x-x0)/(x1-x0||1)))] as SpectrumPoint);
  let area=0; for(let i=1;i<q.length;i++) area+=(q[i][0]-q[i-1][0])*(q[i][1]+q[i-1][1])/2;
  const i=q.reduce((best,v,k)=>v[1]>q[best][1]?k:best,0), apex=q[i];
  let rt=apex[0];
  if(i>0&&i<q.length-1){
    const a=q[i-1],b=q[i],c=q[i+1],uniform=Math.abs((b[0]-a[0])-(c[0]-b[0]))<=(c[0]-a[0])*.05,den=a[1]-2*b[1]+c[1];
    if(uniform&&den<0)rt=Math.max(a[0],Math.min(c[0],b[0]+.5*(a[1]-c[1])/den*(b[0]-a[0])));
  }
  return { area, rt };
}
