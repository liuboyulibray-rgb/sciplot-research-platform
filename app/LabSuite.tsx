"use client";
import {
  ChangeEvent,
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import QuantSuite from "./QuantSuite";
import CvHplcFeAnalyzer from "./CvHplcFeAnalyzer";
import StandardMixAnalyzer from "./StandardMixAnalyzer";
import InverseFitCalculator from "./InverseFitCalculator";
import { canvasPng, saveBlob } from "./download";
import { METHOD_INFO, REFERENCE_INFO } from "./methodInfo";
import { detectSpectrumPeaks, smoothSpectrum } from "./spectralPeaks";
import {inspectSeries} from "./scientificQuality";
type P = [number, number];
type Note = { id: number; text: string; x: number; y: number; show: boolean };
type MarkerLine = { id:number; axis:"x"|"y"; value:number; style:"solid"|"dashed"|"dotted"; color:string; label:string };
type MetaItem = { label: string; value: string };
type T = { headers: string[]; rows: number[][] };
type Dataset = T & { name: string; meta?: MetaItem[] };
type PdfCard = { id:number; name:string; rows:Array<{no:number;h:number;k:number;l:number;d:number;theta:number;intensity:number}>; color:string; hidden?:boolean; stashed?:boolean };
type PeakSymbol = { id:number; x:number; y:number; symbol:string; color:string; label:string };
type Region = { a: number; b: number };
type ChemicalRun = { text:string; level:"normal"|"sub"|"sup" };
const chemicalRuns=(value:string):ChemicalRun[]=>{
  const runs:ChemicalRun[]=[];let last=0;const re=/([_^])\{([^}]*)\}/g;let match:RegExpExecArray|null;
  while((match=re.exec(value))){if(match.index>last)runs.push({text:value.slice(last,match.index),level:"normal"});runs.push({text:match[2],level:match[1]==="_"?"sub":"sup"});last=re.lastIndex}
  if(last<value.length)runs.push({text:value.slice(last),level:"normal"});return runs.length?runs:[{text:value,level:"normal"}];
};
const measureChemicalText=(g:CanvasRenderingContext2D,value:string,size:number,family:string,weight=700)=>chemicalRuns(value).reduce((width,run)=>{g.font=`${weight} ${run.level==="normal"?size:size*.68}px ${family}`;return width+g.measureText(run.text).width},0);
const drawChemicalText=(g:CanvasRenderingContext2D,value:string,x:number,y:number,size:number,family:string,align:"left"|"right"="left",weight=700)=>{
  const runs=chemicalRuns(value),width=measureChemicalText(g,value,size,family,weight);let cursor=align==="right"?x-width:x;
  runs.forEach(run=>{const runSize=run.level==="normal"?size:size*.68;g.font=`${weight} ${runSize}px ${family}`;g.textAlign="left";g.textBaseline="middle";const dy=run.level==="sub"?size*.28:run.level==="sup"?-size*.34:0;g.fillText(run.text,cursor,y+dy);cursor+=g.measureText(run.text).width});return width;
};
const isPotentialHeader = (h: string) =>
  /(potential|voltage|\bvf\b|\bewe\b|\be\s*\()/i.test(h);
const electrochemicalColumns = (d: T, fallbackX: number, fallbackY: number) => {
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const hs = d.headers.map(norm),
    find = (tests: RegExp[]) =>
      hs.findIndex((h) => tests.some((t) => t.test(h))),
    x = find([/^vf(?:vvsref)?$/, /(^|[^a-z])ewe/, /potential/, /voltage/]),
    y = find([/^im(?:a)?$/, /^current(?:a)?$/, /^i(?:a)?$/, /current/]);
  return [x >= 0 ? x : fallbackX, y >= 0 ? y : fallbackY] as const;
};
const mathTransform = (v: number, k: string) =>
  k === "log10"
    ? v > 0
      ? Math.log10(v)
      : NaN
    : k === "ln"
      ? v > 0
        ? Math.log(v)
        : NaN
      : k === "pow10"
        ? Math.pow(10, v)
        : v;
const F = 96485.33212,
  REF: Record<string, number> = {
    raw: 0,
    she: 0,
    agcl3: 0.21,
    agclsat: 0.197,
    sce: 0.244,
    hghgo: 0.098,
  },
  REF_LABEL: Record<string, string> = {
    raw: "",
    she: "SHE",
    agcl3: "Ag/AgCl",
    agclsat: "Ag/AgCl",
    sce: "SCE",
    hghgo: "Hg/HgO",
    rhe: "RHE",
  },
  COLORS = [
    "#1769d2",
    "#ef4444",
    "#20a464",
    "#a66bd5",
    "#e68310",
    "#475569",
    "#0891b2",
    "#db2777",
    "#65a30d",
    "#7c3aed",
    "#b45309",
    "#0f766e",
  ];
const XAS_PRESETS = [
  ["Ti", "K", 4966],
  ["V", "K", 5465],
  ["Cr", "K", 5989],
  ["Mn", "K", 6539],
  ["Fe", "K", 7112],
  ["Co", "K", 7709],
  ["Ni", "K", 8333],
  ["Cu", "K", 8979],
  ["Zn", "K", 9659],
  ["Mo", "K", 20000],
  ["Ru", "K", 22117],
  ["Rh", "K", 23220],
  ["Pd", "K", 24350],
  ["Ag", "K", 25514],
  ["W", "L3", 10207],
  ["Pt", "L3", 11564],
  ["Au", "L3", 11919],
] as const;
const MODES = [
  [
    "hplc",
    "HPLC Chromatogram",
    "Wavelength extraction, grouped overlays and curve editing",
  ],
  ["xrd", "XRD / PDF Card", "Diffraction and reference peak matching"],
  [
    "xps",
    "XPS Spectrum",
    "Automatic binding-energy axes, normalization and background subtraction",
  ],
  [
    "xas",
    "XAS / XANES / EXAFS",
    "Normalize XANES, inspect derivatives, chi(k) and Fourier-transform magnitude",
  ],
  [
    "nmr1d",
    "NMR 1D (¹H / ¹³C / others)",
    "Chemical-shift spectra, overlays, peak labels and reversed ppm axis",
  ],
  [
    "nmr2d",
    "NMR 2D (COSY / HSQC / HMBC)",
    "F2/F1 correlation maps from three-column or matrix data",
  ],
  ["quant", "HPLC Quantitation", "Concentration trends over time or potential"],
  ["ca", "Chronoamperometry", "Current-time integration and charge"],
  ["cp", "Chronopotentiometry", "Potential-time with constant-current charge"],
  ["cv", "Cyclic Voltammetry", "Potential-current cycles"],
  ["lsv", "Linear Sweep", "Potential-current polarization"],
  ["nyquist", "EIS Nyquist", "Real versus negative imaginary impedance"],
  ["bode", "Bode Phase", "Log-frequency phase plot"],
  ["calc", "Conversion & FE", "HPLC and electrochemical charge calculation"],
  ["tafel", "Tafel Plot", "Overpotential versus logarithmic current density"],
  ["cdl", "Cdl / ECSA", "Non-faradaic CV scan-rate analysis"],
  ["eqcm", "EQCM", "Frequency, mass and charge coupling analysis"],
  [
    "dems",
    "DEMS / EC-MS",
    "Potential/time-resolved mass-spectrometric ion currents",
  ],
  ["cottrell", "Cottrell Analysis", "Current versus inverse square-root time"],
  [
    "calibration",
    "Calibration Curve",
    "Standards, regression and quantitative response",
  ],
  [
    "kinetics",
    "Reaction Kinetics",
    "Concentration, conversion or rate versus time",
  ],
  ["uvvis", "UV-Vis Spectrum", "Absorbance or transmittance versus wavelength"],
  ["raman", "Raman Spectrum", "Intensity versus Raman shift"],
  ["ftir", "FTIR Spectrum", "Transmittance or absorbance versus wavenumber"],
  ["thermal", "TGA / DSC", "Mass change or heat flow versus temperature"],
  ["general", "General XY Plot", "Flexible two-dimensional plotting for arbitrary X and Y data"],
] as const;
function MethodGlyph({id}:{id:string}){const spectrum=["xrd","xps","xas","nmr1d","nmr2d","uvvis","raman","ftir","thermal"].includes(id),electro=["ca","cp","cv","lsv","nyquist","bode","tafel","cdl","eqcm","dems","cottrell"].includes(id),quant=["quant","calibration","calc","kinetics"].includes(id);return <svg className="method-glyph" viewBox="0 0 24 24" aria-hidden="true">{spectrum?<><path d="M3 19h18M4 17l3-7 3 5 3-11 3 13 3-8 2 8"/></>:electro?<><path d="M3 12c2.2-7 4.5 7 6.7 0s4.5-7 6.8 0 3.4 4 4.5 0"/><path d="M3 19h18"/></>:quant?<><path d="M4 20V11h4v9M10 20V6h4v14M16 20v-6h4v6"/></>:id==="general"?<><path d="M4 20V4M4 20h16"/><path d="m7 16 4-5 3 2 6-7"/></>:<><path d="M3 18h18M4 15c3 0 3-9 6-9s3 9 6 9 2-5 5-5"/></>}</svg>}
const MODE_GROUPS:Record<string,string[]>={common:["hplc","xrd","xps","cv","lsv","quant","calibration","general"],all:MODES.map(m=>m[0]),chrom:["hplc","quant","calibration"],spectrum:["xrd","xps","xas","nmr1d","nmr2d","uvvis","raman","ftir","thermal"],electro:["ca","cp","cv","lsv","nyquist","bode","tafel","cdl","eqcm","dems","cottrell"],calculation:["calc","kinetics","general"]};
const HOME_ZH: Record<string, [string, string]> = {
  hplc: ["HPLC 色谱图", "波长提取、同类曲线叠加与逐条编辑"],
  quant: ["HPLC 定量分析", "浓度、转化率、产率与法拉第效率"],
  ca: ["计时电流法", "电流—时间曲线、积分与电荷量"],
  cp: ["计时电位法", "电位—时间曲线与恒电流电荷"],
  cv: ["循环伏安法", "电位—电流循环与圈数筛选"],
  lsv: ["线性扫描伏安法", "电位—电流极化曲线"],
  nyquist: ["EIS 奈奎斯特图", "阻抗实部与负虚部"],
  bode: ["Bode 相位图", "对数频率—相位/模值"],
  calc: ["转化率与法拉第效率", "联动 HPLC 与电化学电荷计算"],
  xrd: ["XRD / PDF 卡片", "衍射峰与参考卡片匹配"],
  xps: ["XPS 光电子能谱", "结合能轴、归一化与背景扣除"],
  xas: ["XAS / XANES / EXAFS", "近边归一化、χ(k) 与傅里叶变换"],
  nmr1d: ["一维核磁", "氢谱、碳谱及其他核磁谱"],
  nmr2d: ["二维核磁", "COSY、HSQC 与 HMBC 相关谱"],
  tafel: ["Tafel 斜率", "上传 LSV 自动生成 Tafel 图并拟合斜率"],
  cdl: ["Cdl / ECSA", "不同扫速非法拉第 CV 自动计算双电层电容"],
  cottrell: ["Cottrell 分析", "电流与时间平方根倒数"],
  calibration: ["校准曲线", "标准品回归与定量响应"],
  kinetics: ["反应动力学", "浓度、转化率或速率随时间变化"],
  uvvis: ["紫外—可见光谱", "吸光度或透过率与波长"],
  raman: ["拉曼光谱", "强度与拉曼位移"],
  ftir: ["红外光谱", "透过率或吸光度与波数"],
  thermal: ["热重 / 差示扫描量热", "质量或热流与温度"],
  general: ["通用 XY 绘图", "任意 XY 数据、曲线叠加与科研图编辑"],
};
const DAILY_QUOTES = [
  "把复杂的问题拆成可验证的小步骤。 / Turn complexity into testable steps.",
  "可靠的数据，是漂亮图形的起点。 / Reliable data comes before beautiful plots.",
  "今天的严谨，会成为明天的答案。 / Today's rigor becomes tomorrow's answer.",
  "保持好奇，也保持证据意识。 / Stay curious and evidence-minded.",
  "每一次复核，都让结论更可信。 / Every review strengthens the conclusion.",
  "清晰地表达，是科研的一部分。 / Clarity is part of science.",
  "慢一点核对，快一点进步。 / Verify carefully, progress steadily.",
];
function parseQuant(text: string): T | null {
  const lines = text.replace(/\r/g, "").split("\n"),
    tab = (v: string) => v.split("\t").map((x) => x.trim()),
    nameLine = lines.map(tab).find((r) => r[0].toLowerCase() === "name"),
    analyte = nameLine?.[1] || "Analyte",
    hi = lines.findIndex(
      (l) =>
        l.includes("\u6570\u636e\u6587\u4ef6\u540d") &&
        l.includes("\u6d53\u5ea6"),
    );
  if (hi < 0) return null;
  const h = tab(lines[hi]),
    fi = h.indexOf("\u6570\u636e\u6587\u4ef6\u540d"),
    ci = h.indexOf("\u6d53\u5ea6"),
    ai = h.indexOf("\u9762\u79ef"),
    ri = h.indexOf("\u4fdd\u7559\u65f6\u95f4"),
    rows: number[][] = [];
  for (const line of lines.slice(hi + 1)) {
    const r = tab(line),
      file = r[fi] || "",
      m = file.match(/(\d+(?:\.\d+)?)V[-_](-?\d+(?:\.\d+)?)/i),
      c = Number(r[ci]);
    if (!m) continue;
    const area = Number(r[ai]),
      rt = Number(r[ri]);
    rows.push([
      Number(m[2]),
      Number(m[1]),
      Number.isFinite(c) ? c : 0,
      Number.isFinite(area) ? area : 0,
      Number.isFinite(rt) ? rt : 0,
    ]);
  }
  return rows.length
    ? {
        headers: [
          "Time",
          "Potential",
          analyte + " Concentration",
          "Area",
          "Retention Time",
        ],
        rows,
      }
    : null;
}
function initialRoles(t: T) {
  const c = t.headers.findIndex((h) => h.includes("Concentration"));
  return Object.fromEntries(
    t.headers.map((_, i) => [
      i,
      i === 0 ? "x1" : c >= 0 ? (i === c ? "y1" : "ignore") : "y1",
    ]),
  );
}
function initialYs(t: T) {
  const c = t.headers.findIndex((h) => h.includes("Concentration"));
  return c >= 0 ? [c] : t.headers.map((_, i) => i).filter((i) => i > 0);
}
function parseGamry(text: string): T | null {
  const lines = text.replace(/\r/g, "").split("\n"),
    known = new Set([
      "pt",
      "t",
      "vf",
      "im",
      "vu",
      "sig",
      "ach",
      "ierange",
      "over",
      "cycle",
      "temp",
      "freq",
      "zreal",
      "zimag",
      "zmod",
      "zphz",
      "zre",
      "zim",
      "realz",
      "imagz",
      "phase",
      "modulus",
    ]),
    cells = (v: string) => v.split("\t").map((x) => x.trim()),
    num = (v: string) => {
      const q = (v || "").trim();
      if (!q) return NaN;
      const z = /^[+-]?\d+,\d+(?:e[+-]?\d+)?$/i.test(q)
        ? q.replace(",", ".")
        : q.replace(/,/g, "");
      const n = Number(z);
      return Number.isFinite(n) ? n : NaN;
    },
    groups = new Map<string, { headers: string[]; rows: number[][] }>();
  for (let hi = 0; hi < lines.length; hi++) {
    const headerCells = cells(lines[hi]),
      positions = headerCells
        .map((v, j) => (known.has(v.toLowerCase()) ? j : -1))
        .filter((j) => j >= 0);
    if (positions.length < 2) continue;
    const names = positions.map((j) => headerCells[j]),
      unitCells = cells(lines[hi + 1] || ""),
      selectedUnits = positions.map((j) => unitCells[j] || ""),
      unitRow =
        selectedUnits.filter(Boolean).length >= names.length * 0.6 &&
        selectedUnits.filter((v) => Number.isFinite(num(v))).length < 2,
      start = hi + (unitRow ? 2 : 1),
      rows: number[][] = [];
    let i = start;
    for (; i < lines.length; i++) {
      const c = cells(lines[i]);
      if (c.filter((v) => known.has(v.toLowerCase())).length >= 2) break;
      const row = positions.map((j) => num(c[j] || "")),
        finite = row.filter(Number.isFinite).length;
      if (finite >= Math.max(2, names.length * 0.7)) rows.push(row);
      else if (rows.length) break;
    }
    if (rows.length) {
      const keep = names
          .map((_, j) => j)
          .filter(
            (j) =>
              rows.filter((r) => Number.isFinite(r[j])).length >=
              rows.length * 0.8,
          ),
        base = keep.map((j) => names[j].toLowerCase()),
        key = base.join("|"),
        headers = keep.map(
          (j) =>
            names[j] +
            (unitRow && selectedUnits[j] ? " (" + selectedUnits[j] + ")" : ""),
        ),
        clean = rows
          .map((r) => keep.map((j) => r[j]))
          .filter((r) => r.every(Number.isFinite)),
        g = groups.get(key);
      if (g) g.rows.push(...clean);
      else groups.set(key, { headers, rows: clean });
    }
    hi = Math.max(hi, i - 1);
  }
  const score = (g: { headers: string[]; rows: number[][] }) => {
    const h = g.headers.join(" ").toLowerCase(),
      eis =
        (/freq/.test(h) ? 1 : 0) +
        (/zreal|zre|realz/.test(h) ? 1 : 0) +
        (/zimag|imagz|zim/.test(h) ? 1 : 0) +
        (/zmod|zphz|phase/.test(h) ? 1 : 0);
    return eis * 1000000 + g.rows.length;
  };
  const all = [...groups.values()].sort((a, b) => score(b) - score(a));
  return all[0] || null;
}
function parse(text: string): T {
  const gamry = parseGamry(text);
  if (gamry) return gamry;
  const special = parseQuant(text);
  if (special) return special;
  const lines = text
      .replace(/\r/g, "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    split = (v: string) => {
      const sep = v.includes("\t")
        ? /\t+/
        : v.includes(",")
          ? /,+/
          : v.includes(";")
            ? /;+/
            : /\s+/;
      return v
        .split(sep)
        .map((x) => x.trim())
        .filter(Boolean);
    },
    numeric = (v: string) => {
      const n = Number(v.replace(/,/g, ""));
      return Number.isFinite(n) ? n : NaN;
    };
  let best: { start: number; end: number; cols: number; score: number } | null =
    null;
  for (let i = 0; i < lines.length; i++) {
    const c = split(lines[i]),
      n = c.filter((v) => Number.isFinite(numeric(v))).length;
    if (n < 2) continue;
    let end = i + 1,
      score = n;
    while (end < lines.length) {
      const q = split(lines[end]),
        m = q.filter((v) => Number.isFinite(numeric(v))).length;
      if (m < 2) break;
      score += m;
      end++;
    }
    if (!best || score > best.score)
      best = { start: i, end, cols: c.length, score };
    i = end - 1;
  }
  if (!best) return { headers: [], rows: [] };
  const raw = lines.slice(best.start, best.end).map(split),
    width = Math.max(...raw.map((r) => r.length)),
    keep = Array.from({ length: width }, (_, j) => j).filter(
      (j) =>
        raw.filter((r) => Number.isFinite(numeric(r[j] || ""))).length >=
        Math.max(2, raw.length * 0.6),
    ),
    prev = best.start > 0 ? split(lines[best.start - 1]) : [],
    headers = keep.map((j, k) =>
      prev.length >= width && !Number.isFinite(numeric(prev[j] || ""))
        ? prev[j]
        : "Column " + (k + 1),
    ),
    rows = raw
      .map((r) => keep.map((j) => numeric(r[j] || "")))
      .filter((r) => r.length > 1 && r.every(Number.isFinite));
  return { headers, rows };
}

function parsePdfCard(text:string, name:string, index=0):PdfCard|null {
  const rows=text.replace(/\r/g,"").split("\n").map(line=>line.trim()).filter(Boolean).map(line=>(line.match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g)||[]).map(Number)).filter(v=>v.length>=7).map(v=>({no:v[0],h:v[1],k:v[2],l:v[3],d:v[4],theta:v[5],intensity:v[6]})).filter(r=>Number.isFinite(r.theta)&&Number.isFinite(r.intensity));
  if(!rows.length)return null;
  return {id:Date.now()+index,name:name.replace(/\.(txt|csv|dat)$/i,"")||`PDF 卡片 ${index+1}`,rows,color:COLORS[(index+1)%COLORS.length]};
}
async function readTextFile(f: File) {
  const b = await f.arrayBuffer(),
    u = new TextDecoder("utf-8").decode(b);
  if ((u.match(/\uFFFD/g) || []).length < 3) return u;
  try {
    return new TextDecoder("gb18030").decode(b);
  } catch {
    return u;
  }
}
function parseBrukerRaw(
  buffer: ArrayBuffer,
): (T & { meta: MetaItem[] }) | null {
  const b = new Uint8Array(buffer),
    dec = new TextDecoder("ascii"),
    str = (o: number, n: number) =>
      dec
        .decode(b.slice(o, o + n))
        .replace(/\0/g, "")
        .trim(),
    id = str(0, 8);
  if (id !== "RAW1.01" || b.length < 1016) return null;
  const v = new DataView(buffer),
    ranges = v.getInt32(12, true);
  if (ranges < 1 || ranges > 1000) return null;
  let pos = 712;
  const rows: number[][] = [],
    meta: MetaItem[] = [
      { label: "Format", value: "Bruker RAW1.01" },
      { label: "Measurement date", value: str(16, 10) },
      { label: "Measurement time", value: str(26, 10) },
      { label: "User", value: str(36, 72) },
      { label: "Site", value: str(108, 218) },
      { label: "Sample", value: str(326, 60) },
      { label: "Comment", value: str(386, 160) },
      { label: "Anode", value: str(608, 4) },
      { label: "Kα average (Å)", value: String(v.getFloat64(616, true)) },
      { label: "Kα1 (Å)", value: String(v.getFloat64(624, true)) },
      { label: "Kα2 (Å)", value: String(v.getFloat64(632, true)) },
      { label: "Ranges", value: String(ranges) },
    ].filter((x) => x.value && x.value !== "0");
  try {
    for (let range = 0; range < ranges; range++) {
      if (pos + 304 > b.length) return null;
      const header = v.getInt32(pos, true),
        steps = v.getInt32(pos + 4, true),
        startTheta = v.getFloat64(pos + 8, true),
        start = v.getFloat64(pos + 16, true),
        step = v.getFloat64(pos + 176, true),
        sec = v.getFloat32(pos + 192, true),
        rpm = v.getFloat32(pos + 208, true),
        voltage = v.getUint32(pos + 224, true),
        current = v.getUint32(pos + 228, true),
        lambda = v.getFloat64(pos + 240, true),
        extra = v.getInt32(pos + 256, true);
      if (
        header < 304 ||
        header > 65536 ||
        steps < 1 ||
        steps > 10000000 ||
        !Number.isFinite(start) ||
        !Number.isFinite(step)
      )
        return null;
      if (range === 0)
        meta.push(
          { label: "Start θ (°)", value: String(startTheta) },
          { label: "Start 2θ (°)", value: String(start) },
          { label: "Step size (°)", value: String(step) },
          { label: "Points", value: String(steps) },
          { label: "Time per step (s)", value: String(sec) },
          { label: "Rotation speed (rpm)", value: String(rpm) },
          { label: "Generator voltage (kV)", value: String(voltage) },
          { label: "Generator current (mA)", value: String(current) },
          { label: "Used wavelength (Å)", value: String(lambda) },
        );
      const dataStart = pos + header + Math.max(0, extra);
      if (dataStart + steps * 4 > b.length) return null;
      for (let i = 0; i < steps; i++) {
        const y = v.getFloat32(dataStart + i * 4, true);
        if (Number.isFinite(y)) rows.push([start + i * step, y]);
      }
      pos = dataStart + steps * 4;
    }
  } catch {
    return null;
  }
  return rows.length
    ? {
        headers: ["2 Theta (degree)", "Intensity (counts)"],
        rows,
        meta: meta.filter(
          (x) => x.value && !/^(0|NaN|undefined)$/.test(x.value),
        ),
      }
    : null;
}
function plainNumberText(value: string) {
  return value
    .split(";")
    .map((part) => {
      const q = part.trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?$/i.test(q)) return q;
      const n = Number(q);
      return Number.isFinite(n)
        ? n.toLocaleString("en-US", {
            useGrouping: false,
            maximumFractionDigits: 15,
          })
        : q;
    })
    .filter(Boolean)
    .join("; ");
}
function gamryMetadata(text: string): MetaItem[] {
  const stop = /^(CURVE|ZCURVE|OCVCURVE|TABLE)\b/i,
    skip = /^(PT|T|VF|IM|FREQ|ZREAL|ZIMAG|ZMOD|ZPHZ)$/i,
    out: MetaItem[] = [];
  for (const line of text.replace(/\r/g, "").split("\n").slice(0, 300)) {
    const c = line
        .split("\t")
        .map((x) => x.trim())
        .filter(Boolean),
      key = c[0] || "",
      type = (c[1] || "").toUpperCase();
    if (stop.test(key)) break;
    if (c.length < 3 || skip.test(key)) continue;
    let value = "";
    if (type === "TWOPARAM")
      value = c
        .slice(2)
        .filter((x) => /^(T|F|[-+]?\d*\.?\d+(?:E[-+]?\d+)?)$/i.test(x))
        .join("; ");
    else value = c[2] || "";
    if (
      !value ||
      /^(LABEL|QUANT|IQUANT|POTEN|TOGGLE|SELECTOR|DROPDOWN|TWOPARAM)$/i.test(
        value,
      )
    )
      continue;
    value = plainNumberText(value);
    const description = (c.at(-1) || "").replaceAll("&", "").trim(),
      label =
        description && description !== value && description !== type
          ? key + " — " + description
          : key;
    if (!out.some((x) => x.label === label)) out.push({ label, value });
  }
  return out.slice(0, 60);
}
function xpsProcess(p: P[], kind: string) {
  const a = [...p].sort((u, v) => u[0] - v[0]);
  if (!a.length || kind === "raw") return a;
  const max = Math.max(...a.map((v) => v[1])),
    min = Math.min(...a.map((v) => v[1]));
  if (kind === "normalize")
    return a.map((v) => [v[0], (v[1] - min) / (max - min || 1)] as P);
  let bg = a.map(
    (v, i) =>
      a[0][1] + ((a.at(-1)![1] - a[0][1]) * i) / Math.max(1, a.length - 1),
  );
  if (kind === "shirley")
    for (let z = 0; z < 30; z++) {
      const q = a.map((v, i) => Math.max(0, v[1] - bg[i])),
        total = q.reduce((n, v) => n + v, 0) || 1;
      let tail = total;
      bg = q.map((v, i) => {
        if (i) tail -= q[i - 1];
        return a.at(-1)![1] + ((a[0][1] - a.at(-1)![1]) * tail) / total;
      });
    }
  return a.map((v, i) => [v[0], v[1] - bg[i]] as P);
}
function cvCycleIds(rows: number[][], x: number) {
  if (!rows.length) return [];
  const ids = Array(rows.length).fill(1);
  let turns = 0,
    last = 0,
    cycle = 1;
  for (let i = 1; i < rows.length; i++) {
    const d = rows[i][x] - rows[i - 1][x],
      dir = Math.abs(d) < 1e-12 ? last : Math.sign(d);
    if (last && dir && dir !== last) {
      turns++;
      if (turns > 0 && turns % 2 === 0) cycle++;
    }
    ids[i] = cycle;
    if (dir) last = dir;
  }
  return ids;
}
function integrate(p: P[], a: number, b: number) {
  const lo = Math.min(a, b),
    hi = Math.max(a, b),
    s = [...p]
      .filter((v) => v.every(Number.isFinite))
      .sort((u, v) => u[0] - v[0]),
    at = (x: number) => {
      const j = s.findIndex((v) => v[0] >= x);
      if (j <= 0) return s[0]?.[1] ?? NaN;
      if (j < 0) return s.at(-1)?.[1] ?? NaN;
      const l = s[j - 1],
        r = s[j],
        t = (x - l[0]) / (r[0] - l[0] || 1);
      return l[1] + t * (r[1] - l[1]);
    },
    inside = s.filter((v) => v[0] > lo && v[0] < hi),
    q: P[] = [[lo, at(lo)], ...inside, [hi, at(hi)]].filter((v) =>
      v.every(Number.isFinite),
    ) as P[];
  if (q.length < 2) return NaN;
  const area = q
    .slice(1)
    .reduce((sum, v, i) => sum + (q[i][1] + v[1]) * 0.5 * (v[0] - q[i][0]), 0);
  return a <= b ? area : -area;
}
function linfit(p: P[]) {
  if (p.length < 2) return [0, p[0]?.[1] || 0];
  const n = p.length,
    sx = p.reduce((q, v) => q + v[0], 0),
    sy = p.reduce((q, v) => q + v[1], 0),
    sxx = p.reduce((q, v) => q + v[0] * v[0], 0),
    sxy = p.reduce((q, v) => q + v[0] * v[1], 0),
    d = n * sxx - sx * sx || 1,
    m = (n * sxy - sx * sy) / d;
  return [m, (sy - m * sx) / n];
}
function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y),
    n = s.length;
  return n
    ? s.length % 2
      ? s[(n - 1) / 2]
      : (s[n / 2 - 1] + s[n / 2]) / 2
    : 0;
}
function fitStats(p: P[]) {
  p = p.filter((v) => v.every(Number.isFinite));
  const [m, b] = linfit(p),
    n = p.length,
    mean = p.reduce((q, v) => q + v[1], 0) / Math.max(1, n),
    xm = p.reduce((q, v) => q + v[0], 0) / Math.max(1, n),
    ssTot = p.reduce((q, v) => q + (v[1] - mean) ** 2, 0),
    ssRes = p.reduce((q, v) => q + (v[1] - (m * v[0] + b)) ** 2, 0),
    valid = n >= 3 && new Set(p.map((v) => v[0])).size >= 2 && ssTot > 0,
    r2 = valid ? 1 - ssRes / ssTot : NaN,
    dof = n - 2,
    rmse = valid ? Math.sqrt(ssRes / dof) : NaN,
    sxx = p.reduce((q, v) => q + (v[0] - xm) ** 2, 0),
    slopeSE = valid && sxx > 0 ? Math.sqrt(ssRes / dof / sxx) : NaN,
    t95 =
      n >= 30
        ? 1.96
        : n >= 15
          ? 2.145
          : n >= 10
            ? 2.262
            : n >= 5
              ? 2.776
              : 4.303;
  return {
    m: valid ? m : NaN,
    b: valid ? b : NaN,
    r2,
    adjustedR2: valid ? 1 - ((1 - r2) * (n - 1)) / (n - 2) : NaN,
    rmse,
    slopeSE,
    ci95: t95 * slopeSE,
    valid,
    n,
  };
}
function robustLinearPoints(input: P[]) {
  let p = [...input];
  for (let pass = 0; pass < 3 && p.length >= 10; pass++) {
    const f = fitStats(p),
      res = p.map((v) => v[1] - (f.m * v[0] + f.b)),
      med = median(res),
      mad = median(res.map((v) => Math.abs(v - med))),
      sigma = 1.4826 * mad;
    if (!sigma || !Number.isFinite(sigma)) break;
    const next = p.filter((_, i) => Math.abs(res[i] - med) <= 3.5 * sigma);
    if (next.length < 8 || next.length === p.length) break;
    p = next;
  }
  return p;
}
function bestLinearRegion(raw: P[], minSpan = 0.3) {
  const ordered = raw
    .filter((p) => p.every(Number.isFinite))
    .sort((a, b) => a[0] - b[0]);
  if (ordered.length < 8) return [];
  const stride = Math.max(1, Math.ceil(ordered.length / 600)),
    sample = ordered.filter((_, i) => i % stride === 0);
  const search = (preferred: boolean) => {
    let best: P[] = [],
      bestScore = -Infinity;
    for (let i = 0; i < sample.length - 7; i++)
      for (let j = i + 7; j < sample.length; j++) {
        const span = sample[j][0] - sample[i][0];
        if (span < minSpan) continue;
        if (preferred && span < 0.4) continue;
        if (span > (preferred ? 0.7 : 1.0)) break;
        const part = robustLinearPoints(sample.slice(i, j + 1));
        if (part.length < 8) continue;
        const f = fitStats(part);
        if (!Number.isFinite(f.m) || f.m <= 0.01 || f.m > 0.8) continue;
        const mid = Math.floor(part.length / 2),
          f1 = fitStats(part.slice(0, Math.max(4, mid))),
          f2 = fitStats(part.slice(Math.max(0, mid - 1)));
        const stability =
            Math.abs(f1.m - f2.m) / Math.max(Math.abs(f.m), 1e-12),
          relative = f.rmse / (Math.abs(f.m) * span + 1e-12);
        const score =
          f.adjustedR2 * 100 -
          relative * 0.8 -
          stability * 0.3 -
          Math.abs(span - 0.55) * 0.02 +
          Math.log(part.length) * 0.001;
        if (stability < 0.45 && score > bestScore) {
          bestScore = score;
          best = part;
        }
      }
    return best;
  };
  const preferred = search(true);
  if (preferred.length) return preferred;
  const fallback = search(false);
  return fallback.length ? fallback : [];
}
function inferredScanRate(name: string, index: number) {
  const m =
    name.match(/(?:^|[^0-9])(\d+(?:\.\d+)?)\s*(?:mV\s*[/_-]?\s*s|mVs|mVps)/i) ||
    name.match(/(?:scan|rate|扫速)[^0-9]*(\d+(?:\.\d+)?)/i);
  return m
    ? Number(m[1])
    : [5, 10, 20, 30, 40, 50, 60, 80, 100][index] || 10 * (index + 1);
}
export default function LabSuite({
  onSelectHplc,
}: {
  onSelectHplc?: () => void;
}) {
  const [homeLanguage, setHomeLanguage] = useState<"mixed" | "zh" | "en">(
      "mixed",
    ),
    [homeOrder, setHomeOrder] = useState<string[]>(() =>
      MODES.map((m) => m[0]),
    ),
    [homeClock, setHomeClock] = useState(""),
    [homeFilter,setHomeFilter]=useState("common"),
    [categoryLanding,setCategoryLanding]=useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("scientific-method-order") || "[]",
      );
      if (Array.isArray(saved) && saved.length)
        setHomeOrder([
          ...saved.filter((id: string) => MODES.some((m) => m[0] === id)),
          ...MODES.map((m) => m[0]).filter((id) => !saved.includes(id)),
        ]);
    } catch {}
    const update = () =>
      setHomeClock(
        new Intl.DateTimeFormat(homeLanguage === "en" ? "en-US" : "zh-CN", {
          dateStyle: "full",
          timeStyle: "medium",
        }).format(new Date()),
      );
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [homeLanguage]);
  const orderedModes = homeOrder
    .map((id) => MODES.find((m) => m[0] === id))
    .filter(Boolean) as unknown as typeof MODES;
  const moveHomeMode = (id: string, delta: number) =>
    setHomeOrder((order) => {
      const next = [...order],
        i = next.indexOf(id),
        j = Math.max(0, Math.min(next.length - 1, i + delta));
      if (i < 0 || i === j) return order;
      [next[i], next[j]] = [next[j], next[i]];
      try {
        localStorage.setItem("scientific-method-order", JSON.stringify(next));
      } catch {}
      return next;
    });
  const [step, setStep] = useState(1),
    [mode, setMode] = useState("xrd"),
    [importError, setImportError] = useState(""),
    [data, setData] = useState<T | null>(null),
    [datasets, setDatasets] = useState<Dataset[]>([]),
    [paste, setPaste] = useState(""),
    [xCol, setXCol] = useState(0),
    [yCol, setYCol] = useState(1),
    [yCols, setYCols] = useState<number[]>([1]),
    [colRoles, setColRoles] = useState<Record<number, string>>({}),
    [colNames, setColNames] = useState<Record<number, string>>({}),
    [zCol, setZCol] = useState(2),
    [reference, setReference] = useState<T | null>(null),
    [pdfCards,setPdfCards]=useState<PdfCard[]>([]),
    [pdfStickMode,setPdfStickMode]=useState<"intensity"|"uniform">("intensity"),
    [pdfLayout,setPdfLayout]=useState<"separate"|"shared">("separate"),
    [pdfCardGap,setPdfCardGap]=useState(46),
    [showPdfCards,setShowPdfCards]=useState(true),
    [pdfStickWidth,setPdfStickWidth]=useState(2),
    [pdfLabelMode,setPdfLabelMode]=useState<"plot"|"legend"|"hidden">("plot"),
    [pdfLabelPositions,setPdfLabelPositions]=useState<Record<number,{x:number;y:number}>>({}),
    [pdfPasteCount,setPdfPasteCount]=useState(1),
    [pdfPasteBlocks,setPdfPasteBlocks]=useState<Array<{name:string;text:string}>>([{name:"PDF 卡片 1",text:""}]),
    [pdfPasteError,setPdfPasteError]=useState(""),
    [peakSymbols,setPeakSymbols]=useState<PeakSymbol[]>([]),
    [peakSymbolX,setPeakSymbolX]=useState(""),
    [peakSymbolY,setPeakSymbolY]=useState(20),
    [peakSymbolGlyph,setPeakSymbolGlyph]=useState("★"),
    [peakSymbolColor,setPeakSymbolColor]=useState("#1769d2"),
    [tol, setTol] = useState(0.2);
  useEffect(() => {
    globalThis.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }, [step, mode]);
  useEffect(()=>{
    const open=(value:string)=>{
      if(value==="home"){setCategoryLanding(false);setHomeFilter("common");setStep(1);return}
      if(value==="settings"){setStep(4);return}
      if(value.startsWith("category:")){const group=value.slice(9);if(MODE_GROUPS[group]){setHomeFilter(group);setCategoryLanding(true);setStep(1)}return}
      if(value==="hplc"){onSelectHplc?.();return}
      if(MODES.some(m=>m[0]===value)){setMode(value);setCategoryLanding(false);setStep(2)}
    };
    const listener=(e:Event)=>open(String((e as CustomEvent).detail||""));
    globalThis.addEventListener("sciplot-open",listener);
    const initial=new URLSearchParams(globalThis.location.search).get("open");if(initial)open(initial);
    return()=>globalThis.removeEventListener("sciplot-open",listener);
  },[onSelectHplc]);
  const [t0, setT0] = useState(0),
    [t1, setT1] = useState(10),
    [regions, setRegions] = useState<Region[]>([]),
    [constantI, setConstantI] = useState(0),
    [chargeInput, setChargeInput] = useState(0);
  const [equilibriumPotential, setEquilibriumPotential] = useState(1.23),
    [electrodeArea, setElectrodeArea] = useState(1),
    [tafelInputMode, setTafelInputMode] = useState("eta-j"),
    [tafelCurrentFactor, setTafelCurrentFactor] = useState(1),
    [tafelResistance, setTafelResistance] = useState(0),
    [tafelMin, setTafelMin] = useState(""),
    [tafelMax, setTafelMax] = useState(""),
    [scanRates, setScanRates] = useState<Record<string, number>>({}),
    [cdlPotential, setCdlPotential] = useState(0),
    [cdlView, setCdlView] = useState("fit"),
    [specificCapacitance, setSpecificCapacitance] = useState(0.04),
    [eqcmCf, setEqcmCf] = useState(56.6),
    [eqcmView, setEqcmView] = useState("massArea"),
    [demsBaseline, setDemsBaseline] = useState(5),
    [demsSmooth, setDemsSmooth] = useState(1),
    [demsNormalize, setDemsNormalize] = useState(false);
  const [cvCycles, setCvCycles] = useState<number[]>([]),
    [cvCyclesByFile, setCvCyclesByFile] = useState<Record<string, number[]>>(
      {},
    ),
    [eisBodeView, setEisBodeView] = useState("phase"),
    [xpsProcessMode, setXpsProcessMode] = useState("raw"),
    [xasSignal, setXasSignal] = useState("auto"),
    [xasElement, setXasElement] = useState("auto"),
    [xasEdge, setXasEdge] = useState("K"),
    [xasE0, setXasE0] = useState(0),
    [xasPreStart, setXasPreStart] = useState(-150),
    [xasPreEnd, setXasPreEnd] = useState(-30),
    [xasPostStart, setXasPostStart] = useState(100),
    [xasPostEnd, setXasPostEnd] = useState(500),
    [xasView, setXasView] = useState("norm"),
    [kWeight, setKWeight] = useState(2),
    [xasKMin, setXasKMin] = useState(2),
    [xasKMax, setXasKMax] = useState(12),
    [xasRMax, setXasRMax] = useState(6),
    [xasWindow, setXasWindow] = useState("hann");
  const [volume, setVolume] = useState(10),
    [electrons, setElectrons] = useState(2),
    [roles, setRoles] = useState({
      substrate: 2,
      intermediate: 3,
      byproduct: 4,
      product: 5,
    }),
    [trend, setTrend] = useState("time"),
    [ready, setReady] = useState(false);
  const [manual, setManual] = useState({
      time: 0,
      potential: 0,
      substrate: 0,
      intermediate: 0,
      byproduct: 0,
      product: 0,
    }),
    [seriesRanges, setSeriesRanges] = useState<
      Record<string, { xMin: string; xMax: string; yMin: string; yMax: string }>
    >({}),
    [legendNames, setLegendNames] = useState<Record<string, string>>({}),
    [legendLabelHidden, setLegendLabelHidden] = useState<string[]>([]),
    [showInlineLabels, setShowInlineLabels] = useState(false),
    [inlineLabelY, setInlineLabelY] = useState(0),
    [inlineLabelOffsets, setInlineLabelOffsets] = useState<Record<string, number>>({}),
    [seriesYOffsets,setSeriesYOffsets]=useState<Record<string,number>>({}),
    [seriesYScales,setSeriesYScales]=useState<Record<string,number>>({}),
    [xrdStackEnabled,setXrdStackEnabled]=useState(true),
    [xrdStackGap,setXrdStackGap]=useState(28),
    [plotSidebarWidth,setPlotSidebarWidth]=useState(360),
    [moveSeries,setMoveSeries]=useState(""),
    [chartStyle, setChartStyle] = useState("line"),
    [journalTemplate, setJournalTemplate] = useState("default"),
    [size, setSize] = useState("1200x900"),
    [quality, setQuality] = useState(2),
    [quickHidden, setQuickHidden] = useState<string[]>([]),
    [legendCols, setLegendCols] = useState(1),
    [legendScale, setLegendScale] = useState(100),
    [showLegend, setShowLegend] = useState(true),
    [showYTicks, setShowYTicks] = useState(true),
    [showYTickMarks, setShowYTickMarks] = useState(true),
    [normalize3dY, setNormalize3dY] = useState(true),
    [yStretch3d, setYStretch3d] = useState(100),
    [panelColumns, setPanelColumns] = useState(1),
    [stackSpacing, setStackSpacing] = useState(50),
    [zAxisMode, setZAxisMode] = useState("name"),
    [zAxisLabel, setZAxisLabel] = useState("Sample / condition"),
    [zStart, setZStart] = useState(0),
    [zStep, setZStep] = useState(1),
    [reverseSeries, setReverseSeries] = useState(false),
    [seriesSort, setSeriesSort] = useState("import"),
    [manualSeriesOrder, setManualSeriesOrder] = useState<string[]>([]),
    [legendX, setLegendX] = useState(68),
    [legendY, setLegendY] = useState(8),
    [font, setFont] = useState("Arial"),
    [tick, setTick] = useState(16),
    [title, setTitle] = useState(18),
    [line, setLine] = useState(3),
    [frame, setFrame] = useState(3),
    [xAxisLabel, setXAxisLabel] = useState(""),
    [yAxisLabel, setYAxisLabel] = useState(""),
    [xFactor, setXFactor] = useState(1),
    [yFactor, setYFactor] = useState(1),
    [xTransform, setXTransform] = useState("none"),
    [yTransform, setYTransform] = useState("none"),
    [xMin, setXMin] = useState(""),
    [xMax, setXMax] = useState(""),
    [yMin, setYMin] = useState(""),
    [yMax, setYMax] = useState(""),
    [xTickStep, setXTickStep] = useState(""),
    [yTickStep, setYTickStep] = useState(""),
    [markerLines,setMarkerLines]=useState<MarkerLine[]>([]),
    [markerAxis,setMarkerAxis]=useState<"x"|"y">("x"),
    [markerValue,setMarkerValue]=useState(""),
    [markerStyle,setMarkerStyle]=useState<MarkerLine["style"]>("dashed"),
    [markerColor,setMarkerColor]=useState("#d97706"),
    [markerLabel,setMarkerLabel]=useState(""),
    [exportOpen,setExportOpen]=useState(false),
    [exportFormats,setExportFormats]=useState<string[]>(["png"]),
    [sourceRef, setSourceRef] = useState("hghgo"),
    [targetRef, setTargetRef] = useState("rhe"),
    [ph, setPh] = useState(14),
    [notes, setNotes] = useState<Note[]>([]),
    [noteText, setNoteText] = useState("");
  const electrochemicalModes = [
    "cv",
    "lsv",
    "tafel",
    "cdl",
    "ca",
    "cp",
    "nyquist",
    "bode",
    "cottrell",
    "eqcm",
    "dems",
  ];
  const [analysisThreshold, setAnalysisThreshold] = useState(10),
    [analysisX, setAnalysisX] = useState(""),
    [showAnalysisMarks, setShowAnalysisMarks] = useState(true),
    [assistClean, setAssistClean] = useState(false),
    [outlierSigma, setOutlierSigma] = useState(4.5),
    [cleanWindow, setCleanWindow] = useState(7),
    [spectrumSmoothing, setSpectrumSmoothing] = useState(false),
    [spectrumSmoothWindow, setSpectrumSmoothWindow] = useState(7),
    [baselineMode,setBaselineMode]=useState<"none"|"minimum"|"linear">("none"),
    [normalizationMode,setNormalizationMode]=useState<"none"|"max"|"area"|"rangeMax"|"rangeArea">("none"),
    [normalizationRange,setNormalizationRange]=useState({min:"",max:""}),
    [resampleStep,setResampleStep]=useState(1),
    [peakSnr, setPeakSnr] = useState(4),
    [normalizeStackedY, setNormalizeStackedY] = useState(true),
    [reactionSystem, setReactionSystem] = useState("general"),
    [readPoint, setReadPoint] = useState<{
      series: string;
      x: number;
      y: number;
      originalY?: number;
    } | null>(null),
    [zoomBox, setZoomBox] = useState<{
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    } | null>(null);
  useEffect(()=>{const saved=Number(localStorage.getItem("sciplot-plot-sidebar-width"));if(Number.isFinite(saved)&&saved>=280)setPlotSidebarWidth(Math.min(600,saved))},[]);
  useEffect(()=>{localStorage.setItem("sciplot-plot-sidebar-width",String(plotSidebarWidth))},[plotSidebarWidth]);
  const refOffset = (r: string) => (r === "rhe" ? -0.0591 * ph : (REF[r] ?? 0)),
    refShift =
      electrochemicalModes.includes(mode) && sourceRef !== "raw"
        ? refOffset(sourceRef) - refOffset(targetRef)
        : 0;
  const canvas = useRef<HTMLCanvasElement>(null),
    plotMap = useRef<{
      x0: number;
      x1: number;
      y0: number;
      y1: number;
      L: number;
      T: number;
      pw: number;
      ph: number;
      log: boolean;
      scale: number;
    } | null>(null),
    noteHits = useRef<
      { id: number; x: number; y: number; w: number; h: number }[]
    >([]),
    noteDrag = useRef<number | null>(null),
    legendHit = useRef<{ x: number; y: number; w: number; h: number } | null>(
      null,
    ),
    legendDrag = useRef(false),
    pdfLabelHits=useRef<Array<{id:number;x:number;y:number;w:number;h:number}>>([]),
    pdfLabelDrag=useRef<number|null>(null),
    sidebarResize=useRef<{x:number;width:number}|null>(null),
    curveDrag=useRef<{y:number;offset:number}|null>(null),
    points = useMemo<P[]>(
      () => data?.rows.map((r) => [r[xCol], r[yCol]]) || [],
      [data, xCol, yCol],
    );
  const editorState=useMemo(()=>({notes,markerLines,seriesYOffsets,legendNames,legendLabelHidden,legendX,legendY,xMin,xMax,yMin,yMax,xAxisLabel,yAxisLabel,chartStyle,journalTemplate,size,quality,font,tick,title,line,frame}),[notes,markerLines,seriesYOffsets,legendNames,legendLabelHidden,legendX,legendY,xMin,xMax,yMin,yMax,xAxisLabel,yAxisLabel,chartStyle,journalTemplate,size,quality,font,tick,title,line,frame]);
  const undoStack=useRef<any[]>([]),redoStack=useRef<any[]>([]),editorApplying=useRef(false),initialEditor=useRef<any>(null);
  const applyEditor=(s:any)=>{editorApplying.current=true;setNotes(s.notes||[]);setMarkerLines(s.markerLines||[]);setSeriesYOffsets(s.seriesYOffsets||{});setLegendNames(s.legendNames||{});setLegendLabelHidden(s.legendLabelHidden||[]);setLegendX(s.legendX??68);setLegendY(s.legendY??8);setXMin(s.xMin||"");setXMax(s.xMax||"");setYMin(s.yMin||"");setYMax(s.yMax||"");setXAxisLabel(s.xAxisLabel||"");setYAxisLabel(s.yAxisLabel||"");setChartStyle(s.chartStyle||"line");setJournalTemplate(s.journalTemplate||"default");setSize(s.size||"1200x900");setQuality(s.quality||2);setFont(s.font||"Arial");setTick(s.tick||16);setTitle(s.title||18);setLine(s.line||3);setFrame(s.frame||3);queueMicrotask(()=>{editorApplying.current=false})};
  useEffect(()=>{if(!initialEditor.current)initialEditor.current=editorState;if(editorApplying.current)return;const last=undoStack.current.at(-1);if(JSON.stringify(last)!==JSON.stringify(editorState)){undoStack.current.push(editorState);if(undoStack.current.length>60)undoStack.current.shift();redoStack.current=[]}},[editorState]);
  useEffect(()=>{const snapshot=(e:Event)=>{const q=data?inspectSeries(data.rows,xCol,yCol):null;(e as CustomEvent).detail?.respond?.({name:datasets[0]?.name||data?.headers?.[0]||"科研分析项目",mode,step,data,datasets,xCol,yCol,yCols,colRoles,colNames,zCol,reference,pdfCards,peakSymbols,tol,editor:editorState,quality:q,plotImage:canvas.current?.toDataURL("image/png"),sourceFiles:datasets.map(d=>d.name),parameters:{analysisThreshold,outlierSigma,cleanWindow,spectrumSmoothWindow,peakSnr,xFactor,yFactor,xTransform,yTransform,sourceRef,targetRef,ph,chartStyle,journalTemplate,size,quality,pdfStickMode,pdfLayout,pdfCardGap,showPdfCards,pdfStickWidth}})};
    const restore=(e:Event)=>{const s=(e as CustomEvent).detail||{};if(s.mode)setMode(s.mode);if(s.step)setStep(s.step);if(s.data)setData(s.data);if(s.datasets)setDatasets(s.datasets);if(Number.isInteger(s.xCol))setXCol(s.xCol);if(Number.isInteger(s.yCol))setYCol(s.yCol);if(s.yCols)setYCols(s.yCols);if(s.colRoles)setColRoles(s.colRoles);if(s.colNames)setColNames(s.colNames);if(Number.isInteger(s.zCol))setZCol(s.zCol);if(s.reference)setReference(s.reference);if(s.pdfCards)setPdfCards(s.pdfCards);if(s.peakSymbols)setPeakSymbols(s.peakSymbols);if(Number.isFinite(s.tol))setTol(s.tol);if(s.editor)applyEditor(s.editor);const p=s.parameters||{};if(Number.isFinite(p.analysisThreshold))setAnalysisThreshold(p.analysisThreshold);if(Number.isFinite(p.outlierSigma))setOutlierSigma(p.outlierSigma);if(Number.isFinite(p.cleanWindow))setCleanWindow(p.cleanWindow);if(Number.isFinite(p.spectrumSmoothWindow))setSpectrumSmoothWindow(p.spectrumSmoothWindow);if(Number.isFinite(p.peakSnr))setPeakSnr(p.peakSnr);if(p.pdfStickMode)setPdfStickMode(p.pdfStickMode);if(p.pdfLayout)setPdfLayout(p.pdfLayout);if(Number.isFinite(p.pdfCardGap))setPdfCardGap(p.pdfCardGap);if(typeof p.showPdfCards==="boolean")setShowPdfCards(p.showPdfCards);if(Number.isFinite(p.pdfStickWidth))setPdfStickWidth(p.pdfStickWidth)};
    const undo=()=>{if(undoStack.current.length<2)return;const current=undoStack.current.pop();redoStack.current.push(current);applyEditor(undoStack.current.at(-1))};const redo=()=>{const next=redoStack.current.pop();if(!next)return;undoStack.current.push(next);applyEditor(next)};const reset=()=>{if(initialEditor.current)applyEditor(initialEditor.current)};
    addEventListener("sciplot-project-snapshot-request",snapshot);addEventListener("sciplot-project-restore",restore);addEventListener("sciplot-undo",undo);addEventListener("sciplot-redo",redo);addEventListener("sciplot-reset-editor",reset);return()=>{removeEventListener("sciplot-project-snapshot-request",snapshot);removeEventListener("sciplot-project-restore",restore);removeEventListener("sciplot-undo",undo);removeEventListener("sciplot-redo",redo);removeEventListener("sciplot-reset-editor",reset)}},[data,datasets,mode,step,xCol,yCol,yCols,colRoles,colNames,zCol,reference,pdfCards,peakSymbols,tol,editorState,analysisThreshold,outlierSigma,cleanWindow,spectrumSmoothWindow,peakSnr,xFactor,yFactor,xTransform,yTransform,sourceRef,targetRef,ph,chartStyle,journalTemplate,size,quality,pdfStickMode,pdfLayout,pdfCardGap,showPdfCards,pdfStickWidth]);
  const cvCycleCount = useMemo(
    () =>
      mode === "cv" && data ? Math.max(1, ...cvCycleIds(data.rows, xCol)) : 0,
    [mode, data, xCol],
  );
  const charge = useMemo(() => {
    if (mode === "ca")
      return (regions.length ? regions : [{ a: t0, b: t1 }]).reduce(
        (q, r) => q + Math.abs(integrate(points, r.a, r.b)),
        0,
      );
    if (mode === "cp")
      return (regions.length ? regions : [{ a: t0, b: t1 }]).reduce(
        (q, r) => q + Math.abs(constantI * (r.b - r.a)),
        0,
      );
    return chargeInput;
  }, [mode, regions, t0, t1, points, constantI, chargeInput]);
  const calcRows = useMemo(() => {
    if (!data) return [];
    const c0 = data.rows[0]?.[roles.substrate],
      p0 = data.rows[0]?.[roles.product];
    return data.rows.map((r) => {
      const substrate = r[roles.substrate],
        intermediate = r[roles.intermediate],
        byproduct = r[roles.byproduct],
        product = r[roles.product],
        validC =
          Number.isFinite(c0) &&
          c0 > 0 &&
          [substrate, intermediate, byproduct, product].every(
            (v) => Number.isFinite(v) && v >= 0,
          ),
        validFe =
          validC &&
          Number.isFinite(charge) &&
          charge > 0 &&
          volume > 0 &&
          electrons > 0;
      return {
        x: r[trend === "time" ? 0 : 1] || 0,
        time: r[0],
        potential: r[1],
        substrate,
        intermediate,
        byproduct,
        product,
        conversion: validC ? ((c0 - substrate) / c0) * 100 : NaN,
        yield: validC ? ((product - p0) / c0) * 100 : NaN,
        fe: validFe
          ? (((((product - p0) * volume) / 1000) * electrons * F) / charge) *
            100
          : NaN,
        valid: validC && validFe,
        warning: !validC
          ? "浓度或初始底物无效"
          : !validFe
            ? "电荷、体积或电子数无效"
            : "",
      };
    });
  }, [data, roles, trend, charge, volume, electrons]);
  function applyXasPreset(symbol: string) {
    const p = XAS_PRESETS.find((v) => v[0] === symbol);
    setXasElement(symbol);
    if (!p) {
      setXasE0(0);
      return;
    }
    setXasEdge(p[1]);
    setXasE0(p[2]);
    setXasPreStart(-150);
    setXasPreEnd(-30);
    setXasPostStart(100);
    setXasPostEnd(500);
    setKWeight(2);
  }
  function detectXasElement(name: string) {
    const base = name.replace(/\.[^.]+$/, "");
    const found = XAS_PRESETS.find((v) =>
      new RegExp("(^|[^A-Za-z])" + v[0] + "([^A-Za-z]|$)", "i").test(base),
    );
    if (found) applyXasPreset(found[0]);
  }
  function configureColumns(t: T) {
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
    const find = (ks: string[], d: number) => {
      const i = t.headers.findIndex((h) => ks.some((k) => norm(h).includes(k)));
      return i < 0 ? Math.min(d, Math.max(0, t.headers.length - 1)) : i;
    };
    let xi = 0,
      yi = Math.min(1, t.headers.length - 1),
      zi = Math.min(2, t.headers.length - 1);
    const signalWords: Record<string, string[]> = {
      xrd: ["intensity", "counts", "cps"],
      quant: ["concentration", "area", "height"],
      ca: ["im", "current"],
      cp: ["vf", "potential", "ewe"],
      cv: ["im", "current"],
      lsv: ["im", "current"],
      nyquist: ["zimag", "zim", "imagz", "zdoubleprime"],
      bode: ["zphz", "phase", "zmod", "modulus", "zreal", "zre"],
      xas: ["mutrans", "mufluor", "normalizedmu", "mu", "absorption"],
      xps: ["intensity", "cps", "counts", "signal"],
      calibration: ["response", "area", "intensity"],
      kinetics: ["concentration", "conversion"],
      uvvis: ["absorbance", "intensity"],
      raman: ["intensity", "counts"],
      ftir: ["transmittance", "absorbance", "intensity"],
      thermal: ["mass", "weight", "heatflow", "dsc"],
    };
    if (mode === "cv" || mode === "lsv" || mode === "tafel" || mode === "cdl") {
      xi = find(["vf", "potential", "ewe", "voltage"], 0);
      yi = find(["im", "current"], 1);
    } else if (mode === "eqcm") {
      xi = find(["time", "potential", "voltage"], 0);
      yi = find(["frequency", "deltaf", "df", "mass"], 1);
      zi = find(["charge", "current"], 2);
    } else if (mode === "dems") {
      xi = find(["time", "potential", "voltage"], 0);
      yi = find(["ioncurrent", "mz", "mass", "signal", "intensity"], 1);
    } else if (mode === "ca") {
      xi = find(["time", "ts"], 0);
      yi = find(["im", "current"], 1);
    } else if (mode === "cp") {
      xi = find(["time", "ts"], 0);
      yi = find(["vf", "potential", "ewe"], 1);
    } else if (mode === "nyquist") {
      xi = find(["zreal", "zre", "realz", "zprime"], 0);
      yi = find(["zimag", "zim", "imagz", "zdoubleprime"], 1);
    } else if (mode === "bode") {
      xi = find(["frequency", "freq", "hz"], 0);
      yi = find(["zphz", "phase", "zmod", "modulus", "zreal", "zre"], 1);
      zi = find(["zphz", "phase", "zimag", "zim", "imagz"], 2);
    } else if (mode === "xas") {
      xi = find(["energy", "energyev", "monoenergy"], 0);
      yi = find(signalWords.xas, 1);
    } else if (mode === "xps") {
      xi = find(["bindingenergy", "binding", "beev", "energy"], 0);
      yi = find(signalWords.xps, 1);
    } else if (mode === "xrd") {
      xi = find(["2theta", "twotheta", "angle"], 0);
      yi = find(signalWords.xrd, 1);
    } else if (mode === "uvvis") {
      xi = find(["wavelength", "lambda", "nm"], 0);
      yi = find(signalWords.uvvis, 1);
    } else if (mode === "raman" || mode === "ftir") {
      xi = find(["ramanshift", "wavenumber", "cm1"], 0);
      yi = find(signalWords[mode], 1);
    } else if (mode === "thermal") {
      xi = find(["temperature", "tempc"], 0);
      yi = find(signalWords.thermal, 1);
    } else if (mode === "quant" || mode === "kinetics") {
      xi = find(["time", "potential", "voltage"], 0);
      yi = find(signalWords[mode] || ["concentration"], 1);
    } else {
      xi = find(
        ["time", "frequency", "freq", "potential", "2theta", "concentration"],
        0,
      );
      yi = find(
        signalWords[mode] || ["current", "potential", "intensity", "response"],
        1,
      );
      zi = find(["zimag", "phase"], 2);
    }
    const multiModes = [
      "cv",
      "lsv",
      "tafel",
      "cdl",
      "eqcm",
      "dems",
      "xrd",
      "quant",
      "calibration",
      "kinetics",
      "uvvis",
      "raman",
      "ftir",
      "thermal",
    ];
    let ys = [yi];
    if (multiModes.includes(mode)) {
      const words = signalWords[mode] || [];
      const named = t.headers
        .map((h, i) => ({ i, n: norm(h) }))
        .filter((v) => v.i !== xi && words.some((k) => v.n.includes(k)))
        .map((v) => v.i);
      ys = named.length
        ? named
        : t.headers
            .map((_, i) => i)
            .filter(
              (i) =>
                i !== xi &&
                !/(index|point|cycle|scan|segment|time|frequency|potential|voltage|energy|theta|wavelength|temperature)/.test(
                  norm(t.headers[i]),
                ),
            );
      if (!ys.length) ys = [yi];
    }
    setXCol(xi);
    setYCol(ys[0]);
    setYCols(ys);
    setZCol(zi);
    setColRoles(
      Object.fromEntries(
        t.headers.map((_, i) => [
          i,
          i === xi ? "x1" : ys.includes(i) ? "y1" : "ignore",
        ]),
      ),
    );
  }
  function pairedElectrochemicalTables(text: string) {
    const lines = text
        .replace(/\r/g, "")
        .split("\n")
        .filter((v) => v.trim()),
      cells = (v: string) => v.split("\t"),
      headerIndex = lines.findIndex((v) => {
        const c = cells(v);
        return (
          c.length >= 4 &&
          c.filter((x) =>
            /(vf|potential|ewe|voltage|eta|overpotential|current|\bim\b|\bj\b)/i.test(
              x,
            ),
          ).length >= 2
        );
      });
    if (headerIndex < 0) return [] as Dataset[];
    const headers = cells(lines[headerIndex]),
      nameCells = headerIndex > 0 ? cells(lines[headerIndex - 1]) : [],
      pairs: Dataset[] = [];
    for (let c = 0; c + 1 < headers.length; c += 2) {
      const rows = lines
        .slice(headerIndex + 1)
        .map((line) => cells(line))
        .map((v) => [Number(v[c]), Number(v[c + 1])])
        .filter((r) => r.every(Number.isFinite));
      if (rows.length < 5) continue;
      const rawName = (nameCells[c] || nameCells[c + 1] || "")
          .replace(/^CURVE\s*\(|\)\s*$/gi, "")
          .trim(),
        curveName = rawName || "Curve " + (pairs.length + 1);
      pairs.push({
        name: curveName,
        headers: [
          headers[c]?.trim() || "Potential (V)",
          headers[c + 1]?.trim() || "Current (A)",
        ],
        rows,
      });
    }
    return pairs;
  }
  function accept(text: string, name = "Pasted data") {
    const paired = electrochemicalModes.includes(mode)
      ? pairedElectrochemicalTables(text)
      : [];
    const t = paired[0] || parse(text),
      loaded = paired.length > 1 ? paired : [{ ...t, name }],
      headerText = t.headers.join(" ").toLowerCase(),
      looksLikeEI =
        /(vf|potential|ewe|voltage)/.test(headerText) &&
        /(\bim\b|current)/.test(headerText);
    setData(t);
    setDatasets(loaded);
    if (mode === "tafel" && (paired.length || looksLikeEI))
      setTafelInputMode("lsv");
    setColNames(
      Object.fromEntries(
        t.headers.map((h, i) => [i, h || "Column " + (i + 1)]),
      ),
    );
    configureColumns(t);
    setReady(false);
    const xs = loaded.flatMap((d) => d.rows.map((r) => r[0]));
    if (xs.length) {
      setT0(Math.min(...xs));
      setT1(Math.max(...xs));
    }
  }
  async function file(e: ChangeEvent<HTMLInputElement>) {
    const fs = [...(e.target.files || [])];
    if (!fs.length) return;
    if (mode === "tafel" && fs.some((f) => /\.dta$/i.test(f.name)))
      setTafelInputMode("lsv");
    setImportError("");
    const ds: Dataset[] = [];
    for (const f of fs) {
      if (mode === "xas") detectXasElement(f.name);
      const bruker = /\.raw$/i.test(f.name)
        ? parseBrukerRaw(await f.arrayBuffer())
        : null;
      if (bruker) {
        ds.push({ ...bruker, name: f.name.replace(/\.raw$/i, "") });
        continue;
      }
      const text = await readTextFile(f),
        binary =
          (text.match(/\u0000/g) || []).length >
          Math.max(4, text.length * 0.01);
      if (binary) continue;
      const t = parse(text),
        meta = /\.dta$/i.test(f.name) ? gamryMetadata(text) : [];
      if (t.rows.length)
        ds.push({
          ...t,
          name: f.name.replace(/\.(txt|csv|dta|raw)$/i, ""),
          meta,
        });
    }
    if (ds.length) {
      setData(ds[0]);
      setDatasets(ds);
      setColNames(
        Object.fromEntries(
          ds[0].headers.map((h, i) => [i, h || "Column " + (i + 1)]),
        ),
      );
      configureColumns(ds[0]);
      setReady(false);
      const xs = ds.flatMap((d) => d.rows.map((r) => r[0]));
      setT0(Math.min(...xs));
      setT1(Math.max(...xs));
    } else
      setImportError(
        "未识别到可绘制数据。当前支持 Bruker RAW1.01；其他厂商或版本请先导出为 ASCII/TXT/CSV。",
      );
  }
  async function refFile(e: ChangeEvent<HTMLInputElement>) {
    const files=Array.from(e.target.files||[]);
    const cards=(await Promise.all(files.map(async(f,i)=>parsePdfCard(await readTextFile(f),f.name,i)))).filter(Boolean) as PdfCard[];
    if(cards.length){addPdfCards(cards);setReference(null)}
  }
  const pdfSignature=(card:PdfCard)=>card.rows.map(r=>`${r.theta.toFixed(5)}:${r.intensity.toFixed(3)}`).join("|");
  const addPdfCards=(cards:PdfCard[])=>setPdfCards(current=>{const seen=new Set(current.map(pdfSignature));const unique=cards.filter(card=>{const key=pdfSignature(card);if(seen.has(key))return false;seen.add(key);return true});return [...current,...unique]});
  function addManual() {
    const headers = [
        "Time",
        "Potential",
        "Substrate",
        "Intermediate",
        "Byproduct",
        "Product",
      ],
      row = [
        manual.time,
        manual.potential,
        manual.substrate,
        manual.intermediate,
        manual.byproduct,
        manual.product,
      ];
    setData((d) => ({ headers, rows: [...(d?.rows || []), row] }));
    setRoles({ substrate: 2, intermediate: 3, byproduct: 4, product: 5 });
    setReady(false);
  }
  const tafelAnalysis = useMemo(
    () =>
      datasets.map((d) => {
        const [datasetX, datasetY] =
          tafelInputMode === "lsv"
            ? electrochemicalColumns(d, xCol, yCol)
            : [xCol, yCol];
        const sourceRows = d.rows
            .map((r, index) => {
              const a = r[datasetX],
                b = r[datasetY];
              if (tafelInputMode === "eta-j") {
                const eta = a,
                  jRaw = b * tafelCurrentFactor,
                  j = Math.abs(jRaw),
                  logJ = j > 0 ? Math.log10(j) : NaN;
                return {
                  index: index + 1,
                  potentialRaw: NaN,
                  currentRaw: b,
                  current: jRaw,
                  potential: NaN,
                  j,
                  logJ,
                  eta,
                };
              }
              const potentialRaw = a,
                currentRaw = b,
                current = currentRaw * tafelCurrentFactor,
                potential = potentialRaw + refShift - current * tafelResistance,
                j = Math.abs(current) / Math.max(electrodeArea, 1e-30),
                logJ = j > 0 ? Math.log10(j) : NaN,
                etaRaw = potential - equilibriumPotential,
                eta = Math.abs(etaRaw);
              return {
                index: index + 1,
                potentialRaw,
                currentRaw,
                current,
                potential,
                j,
                logJ,
                eta,
              };
            })
            .filter(
              (v) =>
                [v.currentRaw, v.current, v.j, v.logJ, v.eta].every(
                  Number.isFinite,
                ) && v.j > 0,
            ),
          ordered = sourceRows.filter((v) => v.eta >= 0),
          raw = ordered.map((v) => [v.logJ, v.eta] as P),
          lo = tafelMin === "" ? -Infinity : +tafelMin,
          hi = tafelMax === "" ? Infinity : +tafelMax,
          selected =
            tafelMin === "" && tafelMax === ""
              ? bestLinearRegion(raw)
              : robustLinearPoints(raw.filter((p) => p[0] >= lo && p[0] <= hi)),
          fitPoints = selected,
          fit = fitStats(fitPoints),
          fitLo = fitPoints.length
            ? Math.min(...fitPoints.map((p) => p[0]))
            : NaN,
          fitHi = fitPoints.length
            ? Math.max(...fitPoints.map((p) => p[0]))
            : NaN,
          rows = sourceRows.map((v) => ({
            ...v,
            inFit:
              Number.isFinite(fitLo) &&
              v.logJ >= fitLo &&
              v.logJ <= fitHi &&
              Math.abs(v.eta - (fit.m * v.logJ + fit.b)) <=
                Math.max(fit.rmse * 4, 1e-10),
          })),
          sorted = [...raw].sort((a, b) => a[0] - b[0]),
          derivatives = sorted.map((p, i, a) => {
            const l = a[Math.max(0, i - 1)],
              r = a[Math.min(a.length - 1, i + 1)],
              first = (r[1] - l[1]) / (r[0] - l[0] || 1e-12),
              ll = a[Math.max(0, i - 2)],
              rr = a[Math.min(a.length - 1, i + 2)],
              firstL = (p[1] - ll[1]) / (p[0] - ll[0] || 1e-12),
              firstR = (rr[1] - p[1]) / (rr[0] - p[0] || 1e-12),
              second = (firstR - firstL) / ((rr[0] - ll[0]) / 2 || 1e-12);
            return {
              logJ: p[0],
              eta: p[1],
              first,
              second,
              inFit: p[0] >= fitLo && p[0] <= fitHi,
            };
          }),
          span = fitHi - fitLo,
          warning =
            fitPoints.length < 8
              ? "有效拟合点不足"
              : span < 0.3
                ? "log|j| 跨度不足 0.30 decade，不能可靠计算 Tafel 斜率"
                : span < 0.4 || span > 0.7
                  ? "拟合跨度不在优选的 0.40–0.70 decade，请复核"
                  : fit.r2 < 0.98
                    ? "线性度偏低，请手动检查拟合区"
                    : Math.abs(fit.m) * 1000 < 10 ||
                        Math.abs(fit.m) * 1000 > 800
                      ? "斜率超出常见范围，请核对单位和 η 定义"
                      : "";
        return {
          name: d.name,
          raw,
          fitPoints,
          fit,
          rows,
          slopeMvDec: Math.abs(fit.m) * 1000,
          slopeSeMvDec: fit.slopeSE * 1000,
          ci95MvDec: fit.ci95 * 1000,
          fitLo,
          fitHi,
          span,
          warning,
          derivatives,
        };
      }),
    [
      datasets,
      xCol,
      yCol,
      electrodeArea,
      equilibriumPotential,
      refShift,
      tafelInputMode,
      tafelCurrentFactor,
      tafelResistance,
      tafelMin,
      tafelMax,
    ],
  );
  const cdlAnalysis = useMemo(() => {
    const samples = datasets
        .map((d, i) => {
          const rate = scanRates[d.name] ?? inferredScanRate(d.name, i),
            rows = d.rows;
          const forward: P[] = [];
          const reverse: P[] = [];
          for (let k = 1; k < rows.length; k++) {
            const p: [number, number] = [
                rows[k][xCol] + refShift,
                rows[k][yCol] / Math.max(electrodeArea, 1e-30),
              ],
              dir = Math.sign(rows[k][xCol] - rows[k - 1][xCol]);
            (dir >= 0 ? forward : reverse).push(p);
          }
          const branchCurrent = (a: P[]) => {
              const near = [...a]
                .sort(
                  (u, v) =>
                    Math.abs(u[0] - cdlPotential) -
                    Math.abs(v[0] - cdlPotential),
                )
                .slice(0, Math.min(5, a.length));
              return (
                near.reduce((q, p) => q + p[1], 0) / Math.max(1, near.length)
              );
            },
            jf = branchCurrent(forward),
            jr = branchCurrent(reverse),
            jcap = Math.abs(jf - jr) / 2;
          return {
            name: d.name,
            rateMv: rate,
            rateV: rate / 1000,
            jf,
            jr,
            jcap,
          };
        })
        .filter((v) => Number.isFinite(v.rateV) && v.rateV > 0),
      fit = fitStats(samples.map((v) => [v.rateV, v.jcap] as P));
    return {
      samples,
      fit,
      cdl: Math.abs(fit.m),
      ecsa: Math.abs(fit.m) / Math.max(specificCapacitance, 1e-30),
    };
  }, [
    datasets,
    xCol,
    yCol,
    electrodeArea,
    scanRates,
    cdlPotential,
    specificCapacitance,
    refShift,
  ]);
  const eqcmAnalysis = useMemo(
    () =>
      datasets.map((d) => {
        const base = d.rows[0]?.[yCol] || 0,
          rows = d.rows
            .map((r) => {
              const df = r[yCol] - base,
                massArea = -df / Math.max(eqcmCf, 1e-30),
                mass = massArea * electrodeArea,
                charge = r[zCol];
              return {
                x: r[xCol],
                frequency: r[yCol],
                df,
                massArea,
                mass,
                charge,
              };
            })
            .filter((r) =>
              [r.x, r.frequency, r.df, r.massArea, r.mass].every(
                Number.isFinite,
              ),
            );
        return { name: d.name, rows, final: rows.at(-1) };
      }),
    [datasets, xCol, yCol, zCol, eqcmCf, electrodeArea],
  );
  const demsAnalysis = useMemo(() => {
    const cols = yCols.length ? yCols : [yCol];
    return datasets.flatMap((d) =>
      cols
        .filter((c) => c !== xCol)
        .map((c) => {
          const raw = d.rows
              .map((r) => [r[xCol], r[c]] as P)
              .filter((p) => p.every(Number.isFinite)),
            n = Math.max(
              1,
              Math.round(
                (raw.length * Math.max(0, Math.min(25, demsBaseline))) / 100,
              ),
            ),
            baseline =
              raw.slice(0, n).reduce((q, p) => q + p[1], 0) / Math.max(1, n),
            corrected = raw.map((p, i, a) => {
              const lo = Math.max(0, i - Math.floor(demsSmooth / 2)),
                hi = Math.min(a.length, i + Math.ceil(demsSmooth / 2)),
                v =
                  a.slice(lo, hi).reduce((q, z) => q + z[1] - baseline, 0) /
                  Math.max(1, hi - lo);
              return [
                p[0],
                demsNormalize
                  ? v /
                    Math.max(...a.map((z) => Math.abs(z[1] - baseline)), 1e-30)
                  : v,
              ] as P;
            }),
            area = Math.abs(
              integrate(
                corrected,
                corrected[0]?.[0] ?? 0,
                corrected.at(-1)?.[0] ?? 0,
              ),
            ),
            peak = corrected.reduce(
              (a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a),
              corrected[0] || [0, 0],
            );
          return {
            name:
              d.name +
              " · " +
              (colNames[c] || d.headers[c] || "m/z channel " + c),
            p: corrected,
            baseline,
            area,
            peak,
          };
        }),
    );
  }, [
    datasets,
    xCol,
    yCol,
    yCols,
    colNames,
    demsBaseline,
    demsSmooth,
    demsNormalize,
  ]);
  const plotSeries = useMemo(() => {
    if (mode === "eqcm")
      return eqcmAnalysis.map((a, i) => ({
        name:
          a.name +
          " · " +
          (eqcmView === "frequency"
            ? "Frequency"
            : eqcmView === "df"
              ? "Δf"
              : "Δm/A"),
        color: COLORS[i % COLORS.length],
        p: a.rows.map(
          (r) =>
            [
              r.x,
              eqcmView === "frequency"
                ? r.frequency
                : eqcmView === "df"
                  ? r.df
                  : r.massArea,
            ] as P,
        ),
      }));
    if (mode === "dems")
      return demsAnalysis.map((a, i) => ({
        name: a.name,
        color: COLORS[i % COLORS.length],
        p: a.p,
      }));
    if (mode === "tafel")
      return tafelAnalysis.flatMap((a, i) => [
        {
          name: a.name + " · LSV→Tafel",
          color: COLORS[(i * 2) % COLORS.length],
          p: a.raw,
        },
        {
          name: a.name + " · fit",
          color: COLORS[(i * 2 + 1) % COLORS.length],
          p: a.fitPoints.length
            ? [a.fitPoints[0], a.fitPoints.at(-1)!].map(
                (p) => [p[0], a.fit.m * p[0] + a.fit.b] as P,
              )
            : [],
        },
      ]);
    if (mode === "cdl") {
      if (cdlView === "cv")
        return datasets.map((d, i) => ({
          name:
            d.name +
            " · " +
            (scanRates[d.name] ?? inferredScanRate(d.name, i)) +
            " mV s⁻¹",
          color: COLORS[i % COLORS.length],
          p: d.rows.map(
            (r) => [r[xCol], r[yCol] / Math.max(electrodeArea, 1e-30)] as P,
          ),
        }));
      const pts = cdlAnalysis.samples.map((v) => [v.rateV, v.jcap] as P),
        linePts = pts.length
          ? [pts[0], pts.at(-1)!].map(
              (p) => [p[0], cdlAnalysis.fit.m * p[0] + cdlAnalysis.fit.b] as P,
            )
          : [];
      return [
        { name: "Δj / 2", color: COLORS[0], p: pts },
        { name: "Linear fit", color: COLORS[1], p: linePts },
      ];
    }
    if (mode === "xps" && data)
      return [
        {
          name: colNames[yCol] || data.headers[yCol] || "XPS",
          color: COLORS[0],
          p: xpsProcess(
            data.rows
              .map((r) => [r[xCol], r[yCol]] as P)
              .filter((p) => p.every(Number.isFinite)),
            xpsProcessMode,
          ),
        },
      ];
    if (mode === "xas" && data) {
      const nh = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
      const find = (ks: string[]) =>
          data.headers.findIndex((h) =>
            ks.some((k) => nh(h) === k || nh(h).includes(k)),
          ),
        ei = find(["energy", "energyev", "monoenergy"]),
        mi = find(["mutrans", "mufluor", "normalizedmu", "mu", "absorption"]),
        i0 = find(["i0", "incident"]),
        it = find(["it", "itrans", "transmission"]),
        iff = find(["if", "ifluor", "fluorescence"]),
        kind =
          xasSignal === "auto"
            ? mi >= 0
              ? "mu"
              : i0 >= 0 && it >= 0
                ? "transmission"
                : i0 >= 0 && iff >= 0
                  ? "fluorescence"
                  : "manual"
            : xasSignal;
      const raw = data.rows
        .map((r) => {
          const e = r[ei >= 0 ? ei : xCol],
            mu =
              kind === "transmission" && i0 >= 0 && it >= 0
                ? Math.log(Math.max(r[i0], 1e-30) / Math.max(r[it], 1e-30))
                : kind === "fluorescence" && i0 >= 0 && iff >= 0
                  ? r[iff] / Math.max(r[i0], 1e-30)
                  : r[mi >= 0 && kind === "mu" ? mi : yCol];
          return [e, mu] as P;
        })
        .filter((p) => p.every(Number.isFinite))
        .sort((a, b) => a[0] - b[0]);
      if (!raw.length) return [];
      let e0 = xasE0;
      if (!e0 && raw.length > 2) {
        let best = raw[1][0],
          dm = -Infinity;
        for (let i = 1; i < raw.length - 1; i++) {
          const d =
            (raw[i + 1][1] - raw[i - 1][1]) /
            (raw[i + 1][0] - raw[i - 1][0] || 1);
          if (d > dm) {
            dm = d;
            best = raw[i][0];
          }
        }
        e0 = best;
      }
      const pre = raw.filter(
          (p) => p[0] >= e0 + xasPreStart && p[0] <= e0 + xasPreEnd,
        ),
        post = raw.filter(
          (p) => p[0] >= e0 + xasPostStart && p[0] <= e0 + xasPostEnd,
        ),
        [pm, pb] = linfit(pre),
        [qm, qb] = linfit(post),
        step = qm * e0 + qb - (pm * e0 + pb) || 1,
        norm = raw.map((p) => [p[0], (p[1] - (pm * p[0] + pb)) / step] as P);
      if (xasView === "derivative")
        return [
          {
            name: "dMu/dE",
            color: COLORS[0],
            p: norm
              .slice(1, -1)
              .map(
                (p, i) =>
                  [
                    p[0],
                    (norm[i + 2][1] - norm[i][1]) /
                      (norm[i + 2][0] - norm[i][0] || 1),
                  ] as P,
              ),
          },
        ];
      const kpAll = norm
          .filter((p) => p[0] > e0)
          .map((p, j, a) => {
            const k = Math.sqrt(Math.max(0, (p[0] - e0) / 3.80998)),
              win = 9,
              lo = Math.max(0, j - win),
              hi = Math.min(a.length, j + win + 1),
              bg = a.slice(lo, hi).reduce((q, v) => q + v[1], 0) / (hi - lo);
            return [k, (p[1] - bg) * Math.pow(k, kWeight)] as P;
          }),
        kp = kpAll.filter((p) => p[0] >= xasKMin && p[0] <= xasKMax);
      if (xasView === "k")
        return [{ name: "k^" + kWeight + " chi(k)", color: COLORS[0], p: kp }];
      if (xasView === "r") {
        const rs: Array<P> = [];
        for (let r = 0; r <= xasRMax; r += 0.04) {
          let re = 0,
            im = 0;
          for (let i = 1; i < kp.length; i++) {
            const dk = kp[i][0] - kp[i - 1][0],
              w =
                xasWindow === "none"
                  ? 1
                  : xasWindow === "hamming"
                    ? 0.54 -
                      0.46 *
                        Math.cos((2 * Math.PI * i) / Math.max(1, kp.length - 1))
                    : 0.5 *
                      (1 -
                        Math.cos(
                          (2 * Math.PI * i) / Math.max(1, kp.length - 1),
                        ));
            re += kp[i][1] * w * Math.cos(2 * kp[i][0] * r) * dk;
            im += kp[i][1] * w * Math.sin(2 * kp[i][0] * r) * dk;
          }
          rs.push([r, Math.hypot(re, im)]);
        }
        return [{ name: "|chi(R)|", color: COLORS[0], p: rs }];
      }
      return [{ name: "Normalized Mu(E)", color: COLORS[0], p: norm }];
    }
    if (mode === "calc")
      return ready
        ? [
            {
              name: "Conversion",
              color: "#f87171",
              p: calcRows.map((r) => [r.x, r.conversion] as P),
            },
            {
              name: "Yield",
              color: "#60a5fa",
              p: calcRows.map((r) => [r.x, r.yield] as P),
            },
            {
              name: "Faradaic efficiency",
              color: "#f6b968",
              p: calcRows.map((r) => [r.x, r.fe] as P),
            },
          ]
        : [];
    const multi = datasets.length
      ? datasets
      : ([data ? { ...data, name: "Experimental" } : null].filter(
          Boolean,
        ) as Dataset[]);
    const pairs = Object.entries(colRoles)
      .filter(([, r]) => r.startsWith("y"))
      .map(([yk, r]) => {
        const n = r.slice(1),
          xk = Object.entries(colRoles).find(([, xr]) => xr === "x" + n)?.[0];
        return { x: xk === undefined ? -1 : +xk, y: +yk, n };
      })
      .filter((p) => p.x >= 0);
    if (
      multi.length === 1 &&
      pairs.length &&
      mode !== "bode" &&
      mode !== "nyquist" &&
      mode !== "xrd"
    ) {
      const ids = mode === "cv" && data ? cvCycleIds(data.rows, xCol) : [];
      return pairs.map((pair, i) => ({
        name: colNames[pair.y] || data?.headers[pair.y] || "Y" + pair.n,
        color: COLORS[i % COLORS.length],
        p:
          data?.rows
            .filter(
              (_, j) =>
                mode !== "cv" || !cvCycles.length || cvCycles.includes(ids[j]),
            )
            .map(
              (r) =>
                [
                  r[pair.x] +
                    (isPotentialHeader(data.headers[pair.x] || "")
                      ? refShift
                      : 0),
                  r[pair.y] +
                    (mode === "cp" &&
                    isPotentialHeader(data.headers[pair.y] || "")
                      ? refShift
                      : 0),
                ] as P,
            ) || [],
      }));
    }
    const out = multi.map((d, i) => {
      const cycleIds = mode === "cv" ? cvCycleIds(d.rows, xCol) : [],
        selectedCycles = cvCyclesByFile[d.name] ?? cvCycles,
        kept = d.rows.filter(
          (_, j) =>
            mode !== "cv" ||
            !selectedCycles.length ||
            selectedCycles.includes(cycleIds[j]),
        );
      let p = kept.map(
        (r) =>
          [
            r[xCol] + (isPotentialHeader(d.headers[xCol] || "") ? refShift : 0),
            r[yCol] +
              (mode === "cp" && isPotentialHeader(d.headers[yCol] || "")
                ? refShift
                : 0),
          ] as P,
      );
      if (mode === "nyquist") {
        const avg =
            kept.reduce((q, r) => q + (r[yCol] || 0), 0) /
            Math.max(1, kept.length),
          sign = avg < 0 ? -1 : 1;
        p = kept.map((r) => [r[xCol], sign * r[yCol]] as P);
      }
      if (mode === "bode") {
        const phaseIndex = d.headers.findIndex((h) => /zphz|phase/i.test(h)),
          modIndex = d.headers.findIndex((h) => /zmod|modulus/i.test(h)),
          imagIndex = d.headers.findIndex((h) =>
            /zimag|imagz|(^|[^a-z])zim([^a-z]|$)/i.test(h),
          );
        if (eisBodeView === "magnitude")
          p =
            modIndex >= 0
              ? kept.map((r) => [r[xCol], Math.abs(r[modIndex] || 0)] as P)
              : kept.map(
                  (r) =>
                    [
                      r[xCol],
                      Math.hypot(
                        r[yCol] || 0,
                        r[imagIndex >= 0 ? imagIndex : zCol] || 0,
                      ),
                    ] as P,
                );
        else
          p =
            phaseIndex >= 0
              ? kept.map((r) => [r[xCol], -(r[phaseIndex] || 0)] as P)
              : kept.map(
                  (r) =>
                    [
                      r[xCol],
                      (-Math.atan2(
                        r[imagIndex >= 0 ? imagIndex : zCol] || 0,
                        r[yCol] || 0,
                      ) *
                        180) /
                        Math.PI,
                    ] as P,
                );
      }
      return { name: d.name, color: COLORS[i % COLORS.length], p };
    });
    if (mode === "xrd" && reference)
      out.push({
        name: "PDF reference",
        color: COLORS[1],
        p: reference.rows.map((r) => [r[0], r[1]]),
      });
    return out;
  }, [
    mode,
    points,
    data,
    datasets,
    eisBodeView,
    xpsProcessMode,
    xCol,
    yCol,
    yCols,
    colRoles,
    colNames,
    zCol,
    reference,
    ready,
    calcRows,
    refShift,
    cvCycles,
    cvCyclesByFile,
    xasSignal,
    xasE0,
    xasPreStart,
    xasPreEnd,
    xasPostStart,
    xasPostEnd,
    xasView,
    kWeight,
    xasKMin,
    xasKMax,
    xasRMax,
    xasWindow,
    tafelAnalysis,
    cdlAnalysis,
    cdlView,
    scanRates,
    electrodeArea,
    eqcmAnalysis,
    eqcmView,
    demsAnalysis,
  ]);
  const labelVisible = (s: any) => {
    const sourceName = String(s.sourceName ?? "");
    const displayName = String(s.name ?? "");
    const i = plotSeries.findIndex(
      (a) => a.name === sourceName || a.name === displayName,
    );
    return !legendLabelHidden.some(
      (h) =>
        h === sourceName ||
        h === displayName ||
        h === i + ":" + sourceName ||
        h === i + ":" + displayName,
    );
  };
  const rangedSeries = useMemo(() => {
    const allRawY=plotSeries.flatMap(s=>s.p.map(p=>p[1])).filter(Number.isFinite),
      rawSpan=Math.max(1e-12,(Math.max(...allRawY)-Math.min(...allRawY))||1),
      autoStep=mode==="xrd"&&xrdStackEnabled&&plotSeries.length>1?rawSpan*xrdStackGap/100:0;
    const out = plotSeries
      .map((a, i) => {
        const k = i + ":" + a.name,
          r = seriesRanges[k],
          raw = a.p
            .map(
              (p) =>
                [
                  mathTransform(p[0] * xFactor, xTransform),
                  mathTransform(p[1] * yFactor, yTransform),
                ] as P,
            )
            .filter((p) => p.every(Number.isFinite)),
          w = Math.max(3, Math.min(31, Math.round(cleanWindow / 2) * 2 + 1)),
          flags = raw.map((p, j) => {
            const local = raw
                .slice(
                  Math.max(0, j - Math.floor(w / 2)),
                  Math.min(raw.length, j + Math.floor(w / 2) + 1),
                )
                .map((v) => v[1])
                .sort((u, v) => u - v),
              med = local[Math.floor(local.length / 2)] ?? p[1],
              dev = local.map((v) => Math.abs(v - med)).sort((u, v) => u - v),
              mad = dev[Math.floor(dev.length / 2)] ?? 0,
              limit = Math.max(
                outlierSigma * 1.4826 * mad,
                Math.abs(med) * 1e-12,
                1e-30,
              );
            return { bad: Math.abs(p[1] - med) > limit && local.length >= 5 };
          }),
          cleanedRaw = assistClean ? raw.filter((_, j) => !flags[j].bad) : raw,
          spectrumMode = ["hplc","xrd","xps","raman","ftir","uvvis","nmr1d","thermal","general"].includes(mode),
          smoothed = spectrumMode && spectrumSmoothing ? smoothSpectrum(cleanedRaw, spectrumSmoothWindow) : cleanedRaw,
          sampled=smoothed.filter((_,j)=>j%Math.max(1,resampleStep)===0),
          baselineAdjusted=baselineMode==="minimum"&&sampled.length?(()=>{const mn=Math.min(...sampled.map(p=>p[1]));return sampled.map(p=>[p[0],p[1]-mn] as P)})():baselineMode==="linear"&&sampled.length>1?(()=>{const a=sampled[0],b=sampled.at(-1)!;return sampled.map(p=>[p[0],p[1]-(a[1]+(b[1]-a[1])*(p[0]-a[0])/(b[0]-a[0]||1))] as P)})():sampled,
          normSubset=normalizationMode.startsWith("range")?baselineAdjusted.filter(p=>(normalizationRange.min===""||p[0]>=+normalizationRange.min)&&(normalizationRange.max===""||p[0]<=+normalizationRange.max)):baselineAdjusted,
          processed0=(normalizationMode==="max"||normalizationMode==="rangeMax")&&normSubset.length?(()=>{const mx=Math.max(...normSubset.map(p=>Math.abs(p[1])))||1;return baselineAdjusted.map(p=>[p[0],p[1]/mx] as P)})():(normalizationMode==="area"||normalizationMode==="rangeArea")&&normSubset.length>1?(()=>{let area=0;for(let j=1;j<normSubset.length;j++)area+=Math.abs((normSubset[j][1]+normSubset[j-1][1])*(normSubset[j][0]-normSubset[j-1][0])/2);area=area||1;return baselineAdjusted.map(p=>[p[0],p[1]/area] as P)})():baselineAdjusted,
          scale=seriesYScales[a.name]??1,
          base=processed0.length?processed0.map(p=>p[1]).sort((u,v)=>u-v)[Math.floor(processed0.length*.12)]:0,
          displayOffset=(plotSeries.length-1-i)*autoStep+(seriesYOffsets[a.name]||0),
          processed=processed0.map(p=>[p[0],base+(p[1]-base)*scale+displayOffset] as P),
          scaled = {
            ...a,
            name: legendNames[k]?.trim() || a.name,
            sourceName: a.name,
            p: processed,
            rawP: raw,
            displayOffset,
            outlierCount: flags.filter((v) => v.bad).length,
          };
        if (!r) return scaled;
        return {
          ...scaled,
          p: scaled.p.filter(
            (p) =>
              (r.xMin === "" || p[0] >= +r.xMin) &&
              (r.xMax === "" || p[0] <= +r.xMax) &&
              (r.yMin === "" || p[1] >= +r.yMin) &&
              (r.yMax === "" || p[1] <= +r.yMax),
          ),
        };
      })
      .filter((a) => !quickHidden.includes(a.sourceName));
    const nums = (v: string) =>
        (String(v).match(/\d+(?:\.\d+)?/g) || []).map(Number),
      naturalNum = (a: string, b: string) => {
        const x = nums(a),
          y = nums(b),
          n = Math.max(x.length, y.length);
        for (let i = 0; i < n; i++) {
          const d =
            (x[i] ?? Number.NEGATIVE_INFINITY) -
            (y[i] ?? Number.NEGATIVE_INFINITY);
          if (d) return d;
        }
        return a.localeCompare(b);
      },
      manualIndex = (v: string) => {
        const i = manualSeriesOrder.indexOf(v);
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
    let sorted =
      seriesSort === "numberAsc"
        ? [...out].sort((a, b) => naturalNum(a.sourceName, b.sourceName))
        : seriesSort === "numberDesc"
          ? [...out].sort((a, b) => naturalNum(b.sourceName, a.sourceName))
          : seriesSort === "manual"
            ? [...out].sort(
                (a, b) => manualIndex(a.sourceName) - manualIndex(b.sourceName),
              )
            : out;
    return reverseSeries ? [...sorted].reverse() : sorted;
  }, [
    plotSeries,
    seriesRanges,seriesYOffsets,seriesYScales,xrdStackEnabled,xrdStackGap,
    legendNames,
    quickHidden,
    xFactor,
    yFactor,
    xTransform,
    yTransform,
    reverseSeries,
    seriesSort,
    manualSeriesOrder,
    assistClean,
    outlierSigma,
    cleanWindow,
    spectrumSmoothing,
    baselineMode,normalizationMode,normalizationRange,resampleStep,
    spectrumSmoothWindow,
  ]);
  const readingAnalysis = useMemo(
    () =>
      rangedSeries.map((series) => {
        const raw = series.p.filter((p) => p.every(Number.isFinite));
        if (!raw.length)
          return {
            name: series.name,
            color: series.color,
            quality: "无数据",
            confidence: 0,
          };
        const peakDetection = detectSpectrumPeaks(raw, {
            polarity: ["hplc", "xrd", "xps", "raman", "uvvis", "nmr1d"].includes(mode)
              ? "positive"
              : "auto",
            maxPeaks: 20,
            minSnr: peakSnr,
            minDistance: raw.length>2
              ? Math.max(
                  Math.abs(raw.at(-1)![0]-raw[0][0]) /
                    Math.max(1,raw.length-1) * (mode==="xrd"?5:5),
                  mode === "xrd" ? 0.12 : 0,
                )
              : undefined,
            // rangedSeries already contains the requested SG smoothing. A
            // 3-point quadratic pass is identity and avoids shifting an apex twice.
            smoothingWindow: 3,
          }),
          detectedPeaks = peakDetection.peaks,
          win = Math.max(
            1,
            Math.min(11, Math.floor(raw.length / 40) * 2 + 1),
          ),
          smooth = raw.map((p, i) => {
            const ys = raw
              .slice(
                Math.max(0, i - Math.floor(win / 2)),
                Math.min(raw.length, i + Math.floor(win / 2) + 1),
              )
              .map((v) => v[1])
              .sort((a, b) => a - b);
            return [p[0], ys[Math.floor(ys.length / 2)]] as P;
          }),
          ordered = [...smooth].sort((a, b) => a[0] - b[0]),
          edge = Math.max(3, Math.ceil(smooth.length * 0.08)),
          edgeYs = [...smooth.slice(0, edge), ...smooth.slice(-edge)]
            .map((p) => p[1])
            .sort((a, b) => a - b),
          baseline = edgeYs[Math.floor(edgeYs.length / 2)] ?? 0,
          residual = edgeYs
            .map((v) => Math.abs(v - baseline))
            .sort((a, b) => a - b),
          noise = (residual[Math.floor(residual.length * 0.75)] ?? 0) * 1.4826,
          max = smooth.reduce((a, b) => (b[1] > a[1] ? b : a)),
          min = smooth.reduce((a, b) => (b[1] < a[1] ? b : a)),
          span = max[1] - min[1],
          polarity =
            Math.abs(max[1] - baseline) >= Math.abs(min[1] - baseline) ? 1 : -1,
          peak = polarity > 0 ? max : min,
          amplitude = Math.abs(peak[1] - baseline),
          threshold10 = (amplitude * analysisThreshold) / 100,
          threshold3s = noise * 3,
          threshold = Math.max(threshold10, threshold3s),
          peakIndex = smooth.indexOf(peak),
          branch = peakIndex > 0 ? smooth.slice(0, peakIndex + 1) : smooth,
          findOnset = (level: number) => {
            const target = baseline + polarity * level;
            for (let i = 1; i < branch.length; i++) {
              const a = branch[i - 1],
                b = branch[i],
                da = polarity * (a[1] - target),
                db = polarity * (b[1] - target);
              if ((da <= 0 && db >= 0) || (da >= 0 && db <= 0)) {
                const t = (target - a[1]) / (b[1] - a[1] || 1);
                if (t >= 0 && t <= 1)
                  return [a[0] + t * (b[0] - a[0]), target] as P;
              }
            }
            const candidates = branch.filter(
              (p) => polarity * (p[1] - baseline) >= level,
            );
            return candidates.length
              ? candidates.reduce((a, b) =>
                  Math.abs(polarity * (b[1] - baseline) - level) <
                  Math.abs(polarity * (a[1] - baseline) - level)
                    ? b
                    : a,
                )
              : undefined;
          },
          onset10 = findOnset(threshold10),
          onset3s = findOnset(threshold3s),
          onset = findOnset(threshold),
          area = raw
            .slice(1)
            .reduce(
              (q, p, i) =>
                q +
                ((p[0] - raw[i][0]) *
                  (p[1] - baseline + (raw[i][1] - baseline))) /
                  2,
              0,
            ),
          tx =
            analysisX !== "" && Number.isFinite(+analysisX) ? +analysisX : null;
        let read: P | undefined;
        if (tx !== null) {
          const hi = ordered.findIndex((p) => p[0] >= tx);
          if (hi <= 0) read = ordered[0];
          else if (hi < ordered.length) {
            const a = ordered[hi - 1],
              b = ordered[hi],
              t = (tx - a[0]) / (b[0] - a[0] || 1);
            read = [tx, a[1] + t * (b[1] - a[1])];
          } else read = ordered.at(-1);
        }
        const halfTarget = baseline + (peak[1] - baseline) / 2,
          half = ordered.reduce((a, b) =>
            Math.abs(b[1] - halfTarget) < Math.abs(a[1] - halfTarget) ? b : a,
          ),
          snr =
            Math.abs(peak[1] - baseline) /
            Math.max(noise, Math.abs(span) * 1e-9, 1e-30),
          confidence = Math.round(
            Math.max(
              0,
              Math.min(
                100,
                (raw.length >= 20 ? 35 : raw.length * 1.75) +
                  (snr >= 10 ? 40 : snr * 4) +
                  (onset ? 15 : 0) +
                  (win > 1 ? 10 : 5),
              ),
            ),
          ),
          quality = confidence >= 80 ? "高" : confidence >= 55 ? "中" : "低",
          ea = max[0],
          ec = min[0],
          ehalf = (ea + ec) / 2,
          delta = Math.abs(ea - ec),
          tau =
            mode === "bode"
              ? 1 / (2 * Math.PI * Math.max(peak[0], 1e-30))
              : null;
        return {
          name: series.name,
          color: series.color,
          points: raw.length,
          outlierCount: (series as any).outlierCount || 0,
          smoothing: win,
          noise,
          snr,
          confidence,
          quality,
          maxX: max[0],
          maxY: max[1],
          minX: min[0],
          minY: min[1],
          peakX: peak[0],
          peakY: peak[1],
          baseline,
          onsetX: onset?.[0],
          onsetY: onset?.[1],
          onset10X: onset10?.[0],
          onset3sX: onset3s?.[0],
          threshold10,
          threshold3s,
          area,
          readX: read?.[0],
          readY: read?.[1],
          ea,
          ia: max[1],
          ec,
          ic: min[1],
          ehalf,
          delta,
          halfX: half[0],
          halfY: half[1],
          tau,
          detectedPeaks,
        };
      }),
    [rangedSeries, analysisThreshold, analysisX, mode, peakSnr, spectrumSmoothing, spectrumSmoothWindow],
  );
  const readingCsv = useMemo(
    () =>
      [
        "Curve,Points,Quality,Confidence %,SNR,Noise,Baseline,Peak X,Peak Y,Max X,Max Y,Min X,Min Y,Threshold onset X,Threshold onset Y,Baseline-corrected integral,Read X,Interpolated Y,E1/2 estimate,Delta Ep estimate,Tau estimate (s)",
        ...readingAnalysis.map((r: any) =>
          [
            r.name,
            r.points,
            r.quality,
            r.confidence,
            r.snr,
            r.noise,
            r.baseline,
            r.peakX,
            r.peakY,
            r.maxX,
            r.maxY,
            r.minX,
            r.minY,
            r.onsetX,
            r.onsetY,
            r.area,
            r.readX,
            r.readY,
            r.ehalf,
            r.delta,
            r.tau,
          ]
            .map((v) => v ?? "")
            .join(","),
        ),
      ].join("\n"),
    [readingAnalysis],
  );
  const editableAutoPeaks = useMemo(() => {
    const tolerance = mode === "xrd" ? 0.12 : Math.max(1e-12, ((+xMax || 1) - (+xMin || 0)) * 0.002);
    const peaks = readingAnalysis.flatMap((r: any) =>
      (r.detectedPeaks || []).map((p: any) => ({
        x: p.x,
        weight: Math.max(p.prominence || p.height || 1, 1e-30),
      })),
    ).filter((p: any) => Number.isFinite(p.x)).sort((a: any,b: any)=>a.x-b.x);
    const merged: Array<{x:number;weight:number}> = [];
    peaks.forEach((p:any)=>{const last=merged.at(-1);if(last&&Math.abs(last.x-p.x)<=tolerance){const w=last.weight+p.weight;last.x=(last.x*last.weight+p.x*p.weight)/w;last.weight=w}else merged.push({...p})});
    return merged.sort((a,b)=>b.weight-a.weight).slice(0,12).sort((a,b)=>a.x-b.x);
  },[readingAnalysis,mode,xMin,xMax]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const [W, H] = size.split("x").map(Number),
      displayWidth = c.parentElement?.clientWidth || W,
      renderScale = Math.max(
        1,
        quality,
        Math.min(3, ((globalThis.devicePixelRatio || 1) * displayWidth) / W),
      );
    c.width = Math.round(W * renderScale);
    c.height = Math.round(H * renderScale);
    const g = c.getContext("2d")!;
    g.scale(renderScale, renderScale);
    const bodeAutoLog = mode === "bode" && xTransform === "none",
      all = rangedSeries.flatMap((s) => s.p),
      scaleSeries = rangedSeries.flatMap((s) => {
        const offset = s.displayOffset || 0;
        return s.p.map((p) => [p[0], p[1] - offset] as P);
      }),
      ySamples = [
        ...all.map((p) => p[1]),
        ...(yMin !== "" ? [+yMin] : []),
        ...(yMax !== "" ? [+yMax] : []),
      ].filter(Number.isFinite),
      axisText = (v: number) =>
        Math.abs(v) > 999
          ? Math.round(v).toString()
          : v.toFixed(2).replace(/\.00$/, ""),
      maxYChars = Math.max(1, ...ySamples.map((v) => axisText(v).length)),
      tickPx = (tick * W) / 900,
      titlePx = (title * W) / 900,
      maxTickWidth = maxYChars * tickPx * 0.62,
      L = Math.max(
        135,
        Math.min(W * 0.28, Math.ceil(58 + titlePx + maxTickWidth)),
      ),
      R = ["waterfall", "waterfallFill"].includes(chartStyle)
        ? Math.max(170, W * 0.16)
        : 45,
      T = 45,
      B = 115,
      pw = W - L - R,
      ph = H - T - B,
      visiblePdfCardCount=pdfCards.filter(card=>!card.hidden&&!card.stashed).length,
      pdfReserve = mode==="xrd"&&showPdfCards&&visiblePdfCardCount
        ? Math.min(ph*.42,visiblePdfCardCount===1?Math.max(42,pdfCardGap):visiblePdfCardCount*Math.max(20,pdfCardGap)+24)
        : 0,
      dataPh = Math.max(ph*.5,ph-pdfReserve);
    let x0 = Math.min(
        ...all.map((p) =>
          bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0],
        ),
      ),
      x1 = Math.max(
        ...all.map((p) =>
          bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0],
        ),
      ),
      y0 = Math.min(...scaleSeries.map((p) => p[1])),
      y1 = Math.max(...scaleSeries.map((p) => p[1]));
    if (!all.length) {
      x0 = 0;
      x1 = 10;
      y0 = 0;
      y1 = 1;
    } else if (x0 === x1) {
      x0 -= 0.5;
      x1 += 0.5;
    } else {
      const xp = (x1 - x0) * 0.05;
      x0 -= xp;
      x1 += xp;
    }
    const yp = (y1 - y0) * 0.08 || 1;
    y0 -= yp;
    y1 += yp;
    if (xMin !== "" && Number.isFinite(+xMin)) x0 = +xMin;
    if (xMax !== "" && Number.isFinite(+xMax)) x1 = +xMax;
    if (yMin !== "" && Number.isFinite(+yMin)) y0 = +yMin;
    if (yMax !== "" && Number.isFinite(+yMax)) y1 = +yMax;
    const sx = (v: number) =>
        mode === "xps"
          ? L + ((x1 - v) / (x1 - x0 || 1)) * pw
          : L + ((v - x0) / (x1 - x0 || 1)) * pw,
      sy = (v: number) => T + dataPh - ((v - y0) / (y1 - y0 || 1)) * dataPh;
    plotMap.current = {
      x0,
      x1,
      y0,
      y1,
      L,
      T,
      pw,
      ph:dataPh,
      log: bodeAutoLog,
      scale: renderScale,
    };
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "#000";
    g.fillStyle = "#000";
    g.font = `${(tick * W) / 900}px ${font}`;
    const dataXs = [
        ...new Set(
          all.map((p) =>
            bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0],
          ),
        ),
      ].sort((a, b) => a - b),
      xs =
        +xTickStep > 0
          ? Array.from(
              { length: Math.min(51, Math.floor((x1 - x0) / +xTickStep) + 1) },
              (_, i) =>
                Math.ceil(x0 / +xTickStep) * +xTickStep + i * +xTickStep,
            ).filter((v) => v <= x1)
          : dataXs.length <= 15
            ? dataXs
            : Array.from({ length: 6 }, (_, i) => x0 + ((x1 - x0) * i) / 5),
      ys =
        +yTickStep > 0
          ? Array.from(
              { length: Math.min(51, Math.floor((y1 - y0) / +yTickStep) + 1) },
              (_, i) =>
                Math.ceil(y0 / +yTickStep) * +yTickStep + i * +yTickStep,
            ).filter((v) => v <= y1)
          : Array.from({ length: 6 }, (_, i) => y0 + ((y1 - y0) * i) / 5);
    g.lineWidth = frame;
    if (!["waterfall", "waterfallFill"].includes(chartStyle))
      xs.forEach((xv) => {
        const xx = sx(xv);
        g.beginPath();
        g.moveTo(xx, T + ph);
        g.lineTo(xx, T + ph + 12);
        g.stroke();
        g.textAlign = "center";
        g.textBaseline = "top";
        g.fillText(
          bodeAutoLog
            ? "10^" + xv.toFixed(0)
            : xv.toFixed(2).replace(/\.00$/, ""),
          xx,
          T + ph + 18,
        );
      });
    if (
      chartStyle !== "panel" &&
      !["waterfall", "waterfallFill"].includes(chartStyle)
    )
      ys.forEach((yv) => {
        const yy = sy(yv);
        if (showYTickMarks) {
          g.beginPath();
          g.moveTo(L - 12, yy);
          g.lineTo(L, yy);
          g.stroke();
        }
        g.textAlign = "right";
        g.textBaseline = "middle";
        if (showYTicks)
          g.fillText(
            Math.abs(yv) > 999
              ? Math.round(yv).toString()
              : yv.toFixed(2).replace(/\.00$/, ""),
            L - 18,
            yy,
          );
      });
    if (!["waterfall", "waterfallFill"].includes(chartStyle))
      g.strokeRect(L, T, pw, ph);
    g.save();
    g.beginPath();
    g.rect(
      chartStyle === "panel" ? 0 : L,
      T,
      chartStyle === "panel" ? L + pw : pw,
      ph,
    );
    g.clip();
    if ((mode === "ca" || mode === "cp") && all.length) {
      g.fillStyle = "rgba(23,105,210,.14)";
      (regions.length ? regions : [{ a: t0, b: t1 }]).forEach((r) =>
        g.fillRect(sx(r.a), T, Math.max(0, sx(r.b) - sx(r.a)), ph),
      );
    }
    rangedSeries.forEach((s, si) => {
      const is3d = chartStyle === "waterfall" || chartStyle === "waterfallFill",
        wf = is3d || chartStyle === "stacked",
        n = Math.max(1, rangedSeries.length),
        level = n <= 1 ? 0 : si / (n - 1),
        depthX = pw * 0.16,
        safeDepth = is3d
          ? Math.min(
              ph * 0.72,
              Math.max(
                (ph * stackSpacing) / 100,
                (n - 1) * Math.max(18, ((tick * W) / 1050) * 1.55),
              ),
            )
          : (ph * stackSpacing) / 100,
        depthY = safeDepth,
        ridgeH = is3d
          ? Math.min(
              ph * 0.42,
              Math.max(48, (ph * 0.25 * yStretch3d) / 100),
              Math.max(48, ph - depthY - ph * 0.08),
            )
          : ph * 0.42,
        localVals = s.p.map((p) => p[1]).filter(Number.isFinite),
        localMin = localVals.length ? Math.min(...localVals) : y0,
        localMax = localVals.length ? Math.max(...localVals) : y1,
        localPad = (localMax - localMin) * 0.04 || 1,
        normalizeLayer =
          (chartStyle === "stacked" && normalizeStackedY) ||
          (is3d && normalize3dY),
        xoff = is3d ? level * depthX : 0,
        base = wf ? T + ph - level * depthY : sy(y0 <= 0 && y1 >= 0 ? 0 : y0),
        px = (v: number) => (is3d ? L + (sx(v) - L) * 0.84 + xoff : sx(v)),
        py = (v: number) =>
          wf
            ? base -
              ((v - (normalizeLayer ? localMin - localPad : y0)) /
                ((normalizeLayer
                  ? localMax + localPad - (localMin - localPad)
                  : y1 - y0) || 1)) *
                ridgeH
            : sy(v);
      g.strokeStyle = s.color;
      g.lineWidth = line;
      if (chartStyle === "panel") {
        const rows = n,
          ch = ph / rows,
          cy = T + si * ch,
          vals = s.p.map((p) => p[1]).filter(Number.isFinite),
          raw0 = vals.length ? Math.min(...vals) : 0,
          raw1 = vals.length ? Math.max(...vals) : 1,
          pad = (raw1 - raw0) * 0.08 || 1,
          ly0 = raw0 - pad,
          ly1 = raw1 + pad,
          ix0 = L,
          ix1 = L + pw,
          tickFontPx = Math.max(11, (tick * W) / 1050),
          tickSafeInset = Math.min(ch * 0.18, Math.max(14, tickFontPx * 0.9)),
          iy0 = cy + tickSafeInset,
          iy1 = cy + ch - tickSafeInset,
          lpy = (v: number) =>
            iy1 - ((v - ly0) / (ly1 - ly0 || 1)) * (iy1 - iy0),
          lpx = (v: number) => sx(v),
          localTicks = Array.from(
            { length: 4 },
            (_, i) => ly0 + ((ly1 - ly0) * i) / 3,
          );
        // Stacked panels share one outer frame and one global X axis; only horizontal separators divide panels.
        if (si === 0) {
          g.strokeStyle = "#111";
          g.lineWidth = Math.max(1, frame * 0.55);
          for (let k = 1; k < rows; k++) {
            const yy = T + k * ch;
            g.beginPath();
            g.moveTo(L, yy);
            g.lineTo(L + pw, yy);
            g.stroke();
          }
        }
        g.font = `${tickFontPx}px ${font}`;
        localTicks.forEach((yv) => {
          const yy = lpy(yv);
          if (showYTickMarks) {
            g.beginPath();
            g.moveTo(ix0 - 7, yy);
            g.lineTo(ix0, yy);
            g.stroke();
          }
          if (showYTicks) {
            g.fillStyle = "#000";
            g.textAlign = "right";
            g.textBaseline = "middle";
            g.fillText(axisText(yv), ix0 - 11, yy);
          }
        });
        g.save();
        g.beginPath();
        g.rect(ix0, cy, ix1 - ix0, ch);
        g.clip();
        g.strokeStyle = s.color;
        g.lineWidth = line;
        g.beginPath();
        s.p.forEach((p, i) => {
          const xv = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0];
          i ? g.lineTo(lpx(xv), lpy(p[1])) : g.moveTo(lpx(xv), lpy(p[1]));
        });
        g.stroke();
        g.restore();
        g.fillStyle = s.color;
        const panelLabelFont = Math.max(12, (tick * W) / 1000),
          panelLabelShift =
            inlineLabelY + (inlineLabelOffsets[s.sourceName || s.name] || 0);
        g.font = `700 ${panelLabelFont}px ${font}`;
        g.textAlign = "right";
        g.textBaseline = "top";
        if (showInlineLabels && labelVisible(s))
          g.fillText(
            s.name,
            ix1 - 4,
            Math.max(
              cy + 4,
              Math.min(cy + ch - panelLabelFont - 4, cy + 4 + panelLabelShift),
            ),
          );
        return;
      }
      if (mode === "xrd" && s.name === "PDF reference") {
        s.p.forEach((p) => {
          g.beginPath();
          g.moveTo(px(p[0]), base);
          g.lineTo(px(p[0]), py(p[1]));
          g.stroke();
        });
        return;
      }
      if (
        chartStyle === "bar" ||
        chartStyle === "groupedBar" ||
        (chartStyle === "barLine" && si === 0)
      ) {
        const grouped = chartStyle === "groupedBar",
          bw = Math.max(
            2,
            Math.min(
              34,
              (pw / Math.max(1, s.p.length)) *
                (grouped ? 0.62 / Math.max(1, n) : 0.65),
            ),
          ),
          offset = grouped ? (si - (n - 1) / 2) * bw : 0;
        g.fillStyle = s.color;
        s.p.forEach((p) => {
          const xv = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0],
            xx = px(xv) + offset,
            yy = py(p[1]);
          g.fillRect(xx - bw / 2, Math.min(yy, base), bw, Math.abs(base - yy));
        });
      } else if (wf) {
        const pts = s.p.map(
          (p) =>
            [
              px(bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0]),
              py(p[1]),
            ] as P,
        );
        if (chartStyle === "waterfallFill" && pts.length) {
          g.save();
          g.globalAlpha = 0.58;
          g.fillStyle = s.color;
          g.beginPath();
          g.moveTo(pts[0][0], base);
          pts.forEach((p, i) =>
            i ? g.lineTo(p[0], p[1]) : g.lineTo(p[0], p[1]),
          );
          g.lineTo(pts[pts.length - 1][0], base);
          g.closePath();
          g.fill();
          g.restore();
        }
        g.beginPath();
        pts.forEach((p, i) =>
          i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]),
        );
        g.stroke();
        g.fillStyle = s.color;
        const inlineFont = Math.max(12, (tick * W) / 1050),
          inlineShift =
            inlineLabelY + (inlineLabelOffsets[s.sourceName || s.name] || 0),
          inlineY = Math.max(
            T + inlineFont / 2 + 4,
            Math.min(T + ph - inlineFont / 2 - 4, base + inlineShift),
          );
        g.font = `700 ${inlineFont}px ${font}`;
        g.textAlign = "left";
        g.textBaseline = "middle";
        if (showInlineLabels && labelVisible(s)) {
          const chemicalWidth=measureChemicalText(g,s.name,inlineFont,font);
          drawChemicalText(
            g,s.name,
            Math.min(
              L + pw - chemicalWidth - 12,
              px(
                bodeAutoLog
                  ? Math.log10(Math.max(s.p[s.p.length - 1]?.[0] || 1, 1e-30))
                  : s.p[s.p.length - 1]?.[0] || x1,
              ) + 8,
            ),
            inlineY,inlineFont,font,
          );
        }
      } else {
        if (chartStyle === "area") {
          g.save();
          g.globalAlpha = 0.22;
          g.fillStyle = s.color;
          g.beginPath();
          s.p.forEach((p, i) => {
            const xx = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0];
            i
              ? g.lineTo(px(xx), py(p[1]))
              : (g.moveTo(px(xx), base), g.lineTo(px(xx), py(p[1])));
          });
          if (s.p.length) {
            const last = s.p[s.p.length - 1],
              lx = bodeAutoLog ? Math.log10(Math.max(last[0], 1e-30)) : last[0];
            g.lineTo(px(lx), base);
          }
          g.closePath();
          g.fill();
          g.restore();
        }
        if (chartStyle === "step") {
          g.beginPath();
          s.p.forEach((p, i) => {
            const xx = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0];
            if (!i) g.moveTo(px(xx), py(p[1]));
            else {
              const prev = s.p[i - 1],
                pv = bodeAutoLog
                  ? Math.log10(Math.max(prev[0], 1e-30))
                  : prev[0];
              g.lineTo(px(xx), py(prev[1]));
              g.lineTo(px(xx), py(p[1]));
            }
          });
          g.stroke();
        }
        if (chartStyle === "stem") {
          g.fillStyle = s.color;
          s.p.forEach((p) => {
            const xx = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0];
            g.beginPath();
            g.moveTo(px(xx), base);
            g.lineTo(px(xx), py(p[1]));
            g.stroke();
            g.beginPath();
            g.arc(px(xx), py(p[1]), Math.max(3, line * 1.5), 0, Math.PI * 2);
            g.fill();
          });
        }
        if (
          chartStyle === "line" ||
          chartStyle === "point" ||
          chartStyle === "barLine" ||
          chartStyle === "area"
        ) {
          g.beginPath();
          s.p.forEach((p, i) => {
            const xx = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0];
            i ? g.lineTo(px(xx), py(p[1])) : g.moveTo(px(xx), py(p[1]));
          });
          g.stroke();
        }
        if (chartStyle === "scatter" || chartStyle === "point") {
          g.fillStyle = s.color;
          s.p.forEach((p) => {
            const xx = bodeAutoLog ? Math.log10(Math.max(p[0], 1e-30)) : p[0];
            g.beginPath();
            g.arc(px(xx), py(p[1]), Math.max(3, line * 1.7), 0, Math.PI * 2);
            g.fill();
          });
        }
        if (showInlineLabels && labelVisible(s) && s.p.length) {
          const inlineFont = Math.max(12, (tick * W) / 1050),
            inlineShift =
              inlineLabelY +
              (inlineLabelOffsets[s.sourceName || s.name] || 0),
            last = s.p[s.p.length - 1],
            lastX = bodeAutoLog
              ? Math.log10(Math.max(last[0], 1e-30))
              : last[0],
            labelWidth = (() => {
              g.font = `700 ${inlineFont}px ${font}`;
              return measureChemicalText(g,s.name,inlineFont,font);
            })(),
            inlineX = Math.max(
              L + 8,
              Math.min(L + pw - labelWidth - 10, px(lastX) + 8),
            ),
            inlineY = Math.max(
              T + inlineFont / 2 + 5,
              Math.min(T + ph - inlineFont / 2 - 5, py(last[1]) + inlineShift),
            );
          g.save();
          g.globalAlpha = 0.88;
          g.fillStyle = "#fff";
          g.fillRect(
            inlineX - 4,
            inlineY - inlineFont / 2 - 3,
            labelWidth + 8,
            inlineFont + 6,
          );
          g.globalAlpha = 1;
          g.fillStyle = s.color;
          g.textAlign = "left";
          g.textBaseline = "middle";
          drawChemicalText(g,s.name,inlineX,inlineY,inlineFont,font);
          g.restore();
        }
      }
    });
    const visiblePdfCards=pdfCards.filter(card=>!card.hidden&&!card.stashed);
    if(mode==="xrd"&&showPdfCards&&visiblePdfCards.length&&!['waterfall','waterfallFill','panel'].includes(chartStyle)){
      g.save();
      pdfLabelHits.current=[];
      const gap=Math.max(20,Math.min(80,pdfCardGap)),singleCard=visiblePdfCards.length===1,bottom=singleCard?T+ph:T+ph-10,maxStick=Math.max(18,gap*.72);
      g.font=`700 ${Math.max(11,(tick*W)/1080)}px ${font}`;
      visiblePdfCards.forEach((card,ci)=>{
        const row=pdfLayout==="shared"?0:visiblePdfCards.length-1-ci,baseline=bottom-row*gap;
        g.strokeStyle=card.color;g.fillStyle=card.color;g.lineWidth=pdfStickWidth;
        card.rows.forEach(peak=>{const xx=sx(peak.theta);if(xx<L||xx>L+pw)return;const ratio=pdfStickMode==="uniform"?1:Math.max(.08,Math.min(1,peak.intensity/100));g.beginPath();g.moveTo(xx,baseline);g.lineTo(xx,baseline-maxStick*ratio);g.stroke()});
        if(!singleCard&&(pdfLayout==="separate"||ci===visiblePdfCards.length-1)){g.globalAlpha=.45;g.beginPath();g.moveTo(L,baseline);g.lineTo(L+pw,baseline);g.stroke();g.globalAlpha=1}
        if(pdfLabelMode==="plot"){
          const maxLabelW=Math.min(220,pw*.32),labelText=g.measureText(card.name).width>maxLabelW?card.name.slice(0,Math.max(5,Math.floor(maxLabelW/Math.max(7,tick*.6))-1))+"…":card.name,
            saved=pdfLabelPositions[card.id],tx=saved?L+pw*saved.x/100:L+pw-12,ty=saved?T+ph*saved.y/100:baseline-maxStick-12,
            labelW=measureChemicalText(g,labelText,Math.max(11,(tick*W)/1080),font);
          g.globalAlpha=.9;g.fillStyle="#fff";g.fillRect(tx-labelW-7,ty-15,labelW+11,21);g.globalAlpha=1;
          g.fillStyle=card.color;drawChemicalText(g,labelText,tx,ty-4,Math.max(11,(tick*W)/1080),font,"right");
          pdfLabelHits.current.push({id:card.id,x:tx-labelW-9,y:ty-17,w:labelW+14,h:24});
        }
      });
      g.restore();
    }
    if(mode==="xrd"&&peakSymbols.length&&!['waterfall','waterfallFill','panel'].includes(chartStyle)){
      g.save();g.textAlign="center";g.textBaseline="middle";g.font=`700 ${Math.max(16,(title*W)/900)}px ${font}`;
      const placed:Array<{x:number;y:number}>=[];
      peakSymbols.forEach(mark=>{const xx=sx(mark.x);let yy=T+ph*Math.max(0,Math.min(100,mark.y))/100;if(xx<L||xx>L+pw)return;const curveYs=rangedSeries.filter(s=>!s.sourceName?.startsWith("PDF reference")).map(s=>s.p.reduce((best,p)=>Math.abs(p[0]-mark.x)<Math.abs(best[0]-mark.x)?p:best,s.p[0]||[mark.x,y0])).map(p=>sy(p[1])).filter(Number.isFinite);for(let guard=0;guard<8;guard++){const hitCurve=curveYs.find(cy=>Math.abs(cy-yy)<24),hitSymbol=placed.find(p=>Math.abs(p.x-xx)<24&&Math.abs(p.y-yy)<26);if(!hitCurve&&!hitSymbol)break;yy=Math.max(T+18,Math.min(hitCurve??hitSymbol!.y,yy)-28)}placed.push({x:xx,y:yy});g.fillStyle=mark.color;g.strokeStyle="#fff";g.lineWidth=4;g.strokeText(mark.symbol,xx,yy);g.fillText(mark.symbol,xx,yy);if(mark.label){g.font=`700 ${Math.max(10,(tick*W)/1050)}px ${font}`;g.strokeText(mark.label,xx,yy-18);g.fillText(mark.label,xx,yy-18);g.font=`700 ${Math.max(16,(title*W)/900)}px ${font}`}});g.restore();
    }
    g.restore();
    if(markerLines.length&&!["waterfall","waterfallFill","panel"].includes(chartStyle)){
      g.save();g.lineWidth=Math.max(1.2,frame*.48);g.font=`700 ${Math.max(11,(tick*W)/1080)}px ${font}`;
      markerLines.forEach(m=>{const pos=m.axis==="x"?sx(m.value):sy(m.value);if(!Number.isFinite(pos))return;if(m.axis==="x"&&(pos<L||pos>L+pw)||m.axis==="y"&&(pos<T||pos>T+ph))return;g.setLineDash(m.style==="dashed"?[9,6]:m.style==="dotted"?[2,5]:[]);g.strokeStyle=m.color;g.fillStyle=m.color;g.beginPath();if(m.axis==="x"){g.moveTo(pos,T);g.lineTo(pos,T+ph)}else{g.moveTo(L,pos);g.lineTo(L+pw,pos)}g.stroke();g.setLineDash([]);g.textAlign=m.axis==="x"?"left":"right";g.textBaseline="top";const label=m.label.trim()||`${m.axis.toUpperCase()} = ${axisText(m.value)}`;g.fillText(label,m.axis==="x"?Math.min(pos+5,L+pw-150):L+pw-5,m.axis==="x"?T+ph-22:Math.max(T+4,pos+4))});g.restore();
    }
    if (
      showAnalysisMarks &&
      !["waterfall", "waterfallFill", "panel"].includes(chartStyle)
    ) {
      g.save();
      g.setLineDash([8, 6]);
      g.lineWidth = Math.max(1.2, frame * 0.45);
      g.font = `700 ${Math.max(11, (tick * W) / 1080)}px ${font}`;
      const spectrumModeForMarks = [
            "hplc",
            "xrd",
            "xps",
            "raman",
            "ftir",
            "uvvis",
            "nmr1d",
            "thermal",
            "general",
            "calibration",
          ].includes(mode);
      if (spectrumModeForMarks) {
        const mergeTolerance = mode === "xrd" ? 0.12 : Math.max(1e-12, (x1 - x0) * 0.002),
          candidates = readingAnalysis
            .flatMap((r: any) =>
              (r.detectedPeaks || []).map((p: any) => ({
                x: p.x,
                weight: Math.max(p.prominence || p.height || 1, 1e-30),
              })),
            )
            .filter((p: any) => Number.isFinite(p.x))
            .sort((a: any, b: any) => a.x - b.x),
          clusters: Array<{ x: number; weight: number; count: number }> = [];
        candidates.forEach((p: any) => {
          const last = clusters.at(-1);
          if (last && Math.abs(p.x - last.x) <= mergeTolerance) {
            const weight = last.weight + p.weight;
            last.x = (last.x * last.weight + p.x * p.weight) / weight;
            last.weight = weight;
            last.count += 1;
          } else clusters.push({ x: p.x, weight: p.weight, count: 1 });
        });
        clusters
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 8)
          .sort((a, b) => a.x - b.x)
          .forEach((p, i) => {
            const xx = sx(p.x);
            g.strokeStyle = "#087c91";
            g.beginPath();
            g.moveTo(xx, T);
            g.lineTo(xx, T + ph);
            g.stroke();
            g.fillStyle = "#087c91";
            g.textAlign = "left";
            g.textBaseline = "top";
            g.fillText(
              `P${i + 1} ${axisText(p.x)}${p.count > 1 ? ` ×${p.count}` : ""}`,
              Math.min(xx + 5, L + pw - 150),
              T + 8 + (i % 3) * Math.max(18, (tick * W) / 900 * 1.25),
            );
          });
      } else readingAnalysis.forEach((r: any) => {
        const marks = mode === "cv"
            ? [
                [r.ea, "Ea"],
                [r.ec, "Ec"],
              ]
            : mode === "lsv"
              ? [
                  [r.onsetX, "Onset"],
                  [r.halfX, "Half"],
                ]
              : mode === "bode"
                ? [[r.peakX, "Peak"]]
                : [
                    [r.peakX, "Peak"],
                [r.onsetX, "Onset"],
              ];
        marks.forEach(([x, label]) => {
          if (!Number.isFinite(x)) return;
          const xx = sx(x);
          g.strokeStyle = r.color || "#087c91";
          g.beginPath();
          g.moveTo(xx, T);
          g.lineTo(xx, T + ph);
          g.stroke();
          g.fillStyle = r.color || "#087c91";
          g.textAlign = "left";
          g.textBaseline = "top";
          g.fillText(
            label + " " + axisText(x),
            Math.min(xx + 5, L + pw - 120),
            T + 8,
          );
        });
      });
      g.restore();
    }
    if (
      (chartStyle === "waterfall" || chartStyle === "waterfallFill") &&
      rangedSeries.length
    ) {
      const n3 = Math.max(1, rangedSeries.length),
        dx = pw * 0.16,
        dy = Math.min(
          ph * 0.72,
          Math.max(
            (ph * stackSpacing) / 100,
            (n3 - 1) * Math.max(18, ((tick * W) / 1050) * 1.55),
          ),
        ),
        ridgeH3 = Math.min(
          ph * 0.42,
          Math.max(48, (ph * 0.25 * yStretch3d) / 100),
          Math.max(48, ph - dy - ph * 0.08),
        ),
        frontW = pw * 0.84,
        gridN = 5;
      g.save();
      g.strokeStyle = "rgba(35,55,65,.22)";
      g.lineWidth = Math.max(1, frame * 0.28);
      rangedSeries.forEach((s, i) => {
        const lv = n3 <= 1 ? 0 : i / (n3 - 1),
          gx = lv * dx,
          gy = lv * dy,
          yz = T + ph - gy;
        g.beginPath();
        g.moveTo(L + gx, yz);
        g.lineTo(L + frontW + gx, yz);
        g.stroke();
      });
      for (let k = 0; k <= gridN; k++) {
        const fx = k / gridN,
          gx = L + fx * frontW;
        g.beginPath();
        g.moveTo(gx, T + ph);
        g.lineTo(gx + dx, T + ph - dy);
        g.stroke();
      }
      for (let k = 1; k <= 4; k++) {
        const yy = T + ph - (k * ridgeH3) / 4;
        g.beginPath();
        g.moveTo(L, yy);
        g.lineTo(L + dx, yy - dy);
        g.lineTo(L + frontW + dx, yy - dy);
        g.stroke();
      }
      g.strokeStyle = "#111";
      g.lineWidth = Math.max(1.5, frame * 0.7);
      g.beginPath();
      g.moveTo(L, T + ph);
      g.lineTo(L, T + ph - ridgeH3);
      g.moveTo(L, T + ph - ridgeH3);
      g.lineTo(L + dx, T + ph - dy - ridgeH3);
      g.lineTo(L + frontW + dx, T + ph - dy - ridgeH3);
      g.moveTo(L, T + ph);
      g.lineTo(L + dx, T + ph - dy);
      g.lineTo(L + frontW + dx, T + ph - dy);
      g.moveTo(L + frontW, T + ph);
      g.lineTo(L + frontW + dx, T + ph - dy);
      g.moveTo(L, T + ph);
      g.lineTo(L + frontW, T + ph);
      g.moveTo(L + frontW + dx, T + ph - dy);
      g.lineTo(L + frontW + dx, T + ph - dy - ridgeH3);
      g.stroke();
      const zAngle = Math.atan2(-dy, dx),
        zLen = Math.hypot(dx, dy),
        znx = dy / zLen,
        zny = dx / zLen;
      g.font = `700 ${Math.max(11, (tick * W) / 1080)}px ${font}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      rangedSeries.forEach((s, i) => {
        const rawLv = n3 <= 1 ? 0.5 : i / (n3 - 1),
          lv = n3 <= 1 ? 0.5 : 0.07 + rawLv * 0.86,
          zx = L + frontW + lv * dx,
          zy = T + ph - lv * dy,
          label = zAxisMode === "value" ? axisText(zStart + i * zStep) : s.name;
        g.beginPath();
        g.moveTo(zx - 5 * znx, zy - 5 * zny);
        g.lineTo(zx + 5 * znx, zy + 5 * zny);
        g.stroke();
        if (labelVisible(s)) {
          g.save();
          g.translate(zx + 12 * znx, zy + 12 * zny);
          g.rotate(zAngle);
          g.fillStyle = s.color;
          g.fillText(label, 0, 0);
          g.restore();
        }
      });
      g.fillStyle = "#000";
      g.font = `${Math.max(11, (tick * W) / 1080)}px ${font}`;
      xs.forEach((xv) => {
        const fx = (xv - x0) / (x1 - x0 || 1),
          xx = L + fx * frontW;
        g.beginPath();
        g.moveTo(xx, T + ph);
        g.lineTo(xx, T + ph + 9);
        g.stroke();
        g.textAlign = "center";
        g.textBaseline = "top";
        g.fillText(bodeAutoLog ? axisText(xv) : axisText(xv), xx, T + ph + 13);
      });
      if (showYTicks || showYTickMarks)
        ys.forEach((yv) => {
          const fy = (yv - y0) / (y1 - y0 || 1),
            yy = T + ph - fy * ridgeH3;
          if (showYTickMarks) {
            g.beginPath();
            g.moveTo(L - 8, yy);
            g.lineTo(L, yy);
            g.stroke();
          }
          if (showYTicks) {
            g.textAlign = "right";
            g.textBaseline = "middle";
            g.fillText(axisText(yv), L - 12, yy);
          }
        });
      g.fillStyle = "#000";
      g.font = `700 ${(title * W) / 900}px ${font}`;
      g.textAlign = "center";
      g.textBaseline = "bottom";
      g.save();
      const zTitleT = 0.55,
        zmx = L + frontW + dx * zTitleT + 58 * znx,
        zmy = T + ph - dy * zTitleT + 58 * zny;
      g.translate(zmx, zmy);
      g.rotate(zAngle);
      g.fillText(zAxisLabel, 0, 0);
      g.restore();
      g.restore();
    }
    if (
      showLegend &&
      (rangedSeries.length || (mode==="xrd"&&pdfLabelMode==="legend"&&showPdfCards&&visiblePdfCards.length)) &&
      chartStyle !== "panel" &&
      !["waterfall", "waterfallFill"].includes(chartStyle)
    ) {
      const legendItems=[...rangedSeries.filter(labelVisible).map(s=>({name:s.name,color:s.color,pdf:false})),...(mode==="xrd"&&pdfLabelMode==="legend"&&showPdfCards?visiblePdfCards.map(c=>({name:c.name,color:c.color,pdf:true})):[])],
        scale = legendScale / 100,
        rows = Math.ceil(legendItems.length / legendCols),
        boxW = Math.min(pw * 0.48, legendCols * 240 * scale + 20),
        boxH = rows * 42 * scale + 24,
        baseX = Math.max(
          L + 10,
          Math.min(L + pw - boxW - 10, L + (pw * legendX) / 100),
        ),
        baseY = Math.max(
          T + 10,
          Math.min(T + ph - boxH - 10, T + (ph * legendY) / 100),
        );
      legendHit.current = { x: baseX, y: baseY, w: boxW, h: boxH };
      g.fillStyle = "rgba(255,255,255,.96)";
      g.fillRect(baseX, baseY, boxW, boxH);
      legendItems.forEach((s, i) => {
        const col = i % legendCols,
          row = Math.floor(i / legendCols),
          xx = baseX + 12 + (col * (boxW - 24)) / legendCols,
          yy = baseY + 18 + row * 42 * scale;
        g.strokeStyle = s.color;
        g.lineWidth = line;
        g.beginPath();g.moveTo(xx,yy);g.lineTo(xx+60*scale,yy);
        g.stroke();
        if(s.pdf){for(let k=0;k<4;k++){const px0=xx+(10+k*14)*scale;g.beginPath();g.moveTo(px0,yy);g.lineTo(px0,yy-10*scale);g.stroke()}}
        g.fillStyle = "#000";
        const legendFont=((tick * W) / 900) * scale;
        g.font = `700 ${legendFont}px ${font}`;
        g.textAlign = "left";
        g.textBaseline = "middle";
        drawChemicalText(g,s.name,xx+72*scale,yy,legendFont,font);
      });
    }
    const labs: any = {
        hplc: ["Retention Time (min)", "Intensity (mV)"],
        nmr1d: ["Chemical Shift (ppm)", "Intensity (a.u.)"],
        nmr2d: ["F2 Chemical Shift (ppm)", "F1 Chemical Shift (ppm)"],
        xps: ["Binding Energy (eV)", "Intensity (a.u.)"],
        xrd: ["2\u03b8 (\u00b0)", "Intensity (a.u.)"],
        quant: ["Time (min)", "Concentration (mM)"],
        ca: ["Time (s)", "Current (A)"],
        cp: ["Time (s)", "Potential (V)"],
        cv: ["Potential (V)", "Current (A)"],
        lsv: ["Potential (V)", "Current (A)"],
        nyquist: ["Z' (\u03a9)", "-Z'' (\u03a9)"],
        bode: [
          "log\u2081\u2080(Frequency / Hz)",
          eisBodeView === "magnitude"
            ? "|Z| (\u03a9)"
            : "-Phase angle (\u00b0)",
        ],
        calc: [
          trend === "time" ? "Time (min)" : "Potential (V)",
          "Conversion / FE (%)",
        ],
        xas:
          xasView === "k"
            ? ["k (\u00c5\u207b\u00b9)", "k^" + kWeight + " \u03c7(k)"]
            : xasView === "r"
              ? ["R (\u00c5)", "|\u03c7(R)|"]
              : [
                  "Energy (eV)",
                  xasView === "derivative"
                    ? "d\u03bc/dE"
                    : "Normalized \u03bc(E)",
                ],
        tafel: [
          "log\u2081\u2080(|j| / A cm\u207b\u00b2)",
          "Overpotential, \u03b7 (V)",
        ],
        cdl:
          cdlView === "cv"
            ? [
                "Potential (V vs. " + (REF_LABEL[targetRef] || targetRef) + ")",
                "Current density, j (A cm\u207b\u00b2)",
              ]
            : ["Scan rate (V s\u207b\u00b9)", "\u0394j/2 (A cm\u207b\u00b2)"],
        eqcm: [
          "Time / Potential",
          eqcmView === "frequency"
            ? "Frequency (Hz)"
            : eqcmView === "df"
              ? "\u0394f (Hz)"
              : "\u0394m/A (\u03bcg cm\u207b\u00b2)",
        ],
        dems: ["Time / Potential", "Ion-current signal (a.u.)"],
        cottrell: [
          "t\u207b\u00b9\u2044\u00b2 (s\u207b\u00b9\u2044\u00b2)",
          "Current (A)",
        ],
        calibration: ["Concentration", "Response"],
        kinetics: ["Time", "Concentration / Conversion"],
        uvvis: ["Wavelength, \u03bb (nm)", "Absorbance (a.u.)"],
        raman: ["Raman shift (cm\u207b\u00b9)", "Intensity (a.u.)"],
        ftir: ["Wavenumber (cm\u207b\u00b9)", "Transmittance / Absorbance"],
        thermal: ["Temperature (\u00b0C)", "Mass / Heat flow"],
      },
      lab = labs[mode] || ["X", "Y"],
      derivedX = mode === "tafel" || (mode === "cdl" && cdlView !== "cv"),
      finalX =
        xAxisLabel ||
        (derivedX
          ? lab[0]
          : data && isPotentialHeader(data.headers[xCol] || "")
            ? "Potential (V vs. " + (REF_LABEL[targetRef] || targetRef) + ")"
            : lab[0]),
      finalY =
        yAxisLabel ||
        (mode === "cp" && data && isPotentialHeader(data.headers[yCol] || "")
          ? "Potential (V vs. " + (REF_LABEL[targetRef] || targetRef) + ")"
          : lab[1]);
    g.fillStyle = "#000";
    g.font = `700 ${(title * W) / 900}px ${font}`;
    g.textAlign = "center";
    g.fillText(
      finalX,
      L +
        (["waterfall", "waterfallFill"].includes(chartStyle) ? pw * 0.84 : pw) /
          2,
      Math.min(H - 18, T + ph + 72),
    );
    g.save();
    g.translate(
      Math.max(
        22,
        showYTicks
          ? L - maxTickWidth - titlePx - 34
          : L - titlePx - (showYTickMarks ? 22 : 12),
      ),
      T +
        ph -
        (["waterfall", "waterfallFill"].includes(chartStyle)
          ? Math.min(
              ph * 0.42,
              Math.max(48, (ph * 0.25 * yStretch3d) / 100),
              Math.max(
                48,
                ph -
                  Math.min(
                    ph * 0.72,
                    Math.max(
                      (ph * stackSpacing) / 100,
                      (Math.max(1, rangedSeries.length) - 1) *
                        Math.max(18, ((tick * W) / 1050) * 1.55),
                    ),
                  ) -
                  ph * 0.08,
              ),
            )
          : ph) /
          2,
    );
    g.rotate(-Math.PI / 2);
    g.fillText(finalY, 0, 0);
    g.restore();
    noteHits.current = [];
    g.font = "700 " + (title * W) / 900 + "px " + font;
    g.textAlign = "left";
    g.textBaseline = "middle";
    notes
      .filter((n) => n.show)
      .forEach((n) => {
        const xx = (W * n.x) / 100,
          yy = (H * n.y) / 100,
          w = g.measureText(n.text).width;
        g.fillStyle = "#000";
        g.fillText(n.text, xx, yy);
        noteHits.current.push({
          id: n.id,
          x: xx - 5,
          y: yy - title,
          w: w + 10,
          h: title * 2,
        });
      });
    if (zoomBox) {
      g.save();
      g.fillStyle = "rgba(8,124,145,.12)";
      g.strokeStyle = "#087c91";
      g.lineWidth = 2;
      g.setLineDash([8, 6]);
      g.fillRect(
        zoomBox.x0,
        zoomBox.y0,
        zoomBox.x1 - zoomBox.x0,
        zoomBox.y1 - zoomBox.y0,
      );
      g.strokeRect(
        zoomBox.x0,
        zoomBox.y0,
        zoomBox.x1 - zoomBox.x0,
        zoomBox.y1 - zoomBox.y0,
      );
      g.restore();
    }
  }, [
    rangedSeries,
    size,
    mode,
    regions,
    t0,
    t1,
    legendCols,
    font,
    tick,
    title,
    line,
    frame,
    chartStyle,
    showLegend,
    legendX,
    legendY,
    legendScale,
    showYTicks,
    showYTickMarks,
    normalize3dY,
    normalizeStackedY,
    yStretch3d,
    panelColumns,
    stackSpacing,
    zAxisMode,
    zAxisLabel,
    zStart,
    zStep,
    trend,
    xAxisLabel,
    yAxisLabel,
    xMin,
    xMax,
    yMin,
    yMax,
    xTickStep,
    yTickStep,
    targetRef,
    notes,
    zoomBox,
    quality,
    cdlView,
    eqcmView,
    legendNames,
    legendLabelHidden,
    showInlineLabels,
    inlineLabelY,
    inlineLabelOffsets,
    readingAnalysis,
    showAnalysisMarks,
    markerLines,
    pdfCards,
    pdfStickMode,
    pdfLayout,
    pdfCardGap,
    showPdfCards,
    pdfStickWidth,
    pdfLabelMode,
    pdfLabelPositions,
    peakSymbols,
  ]);
  const resultCsv = useMemo(() => {
    if (mode === "eqcm")
      return [
        "Curve,X,Frequency (Hz),Delta f (Hz),Delta m/A (ug cm^-2),Delta m (ug),Charge/Current",
        ...eqcmAnalysis.flatMap((a) =>
          a.rows.map((r) => [
            a.name,
            r.x,
            r.frequency,
            r.df,
            r.massArea,
            r.mass,
            Number.isFinite(r.charge) ? r.charge : "",
          ]),
        ),
      ].join("\\n");
    if (mode === "dems")
      return [
        "Channel,X,Baseline-corrected signal",
        ...demsAnalysis.flatMap((a) => a.p.map((p) => [a.name, p[0], p[1]])),
        "",
        "Summary,Baseline,Peak X,Peak signal,Absolute integral",
        ...demsAnalysis.map((a) => [
          a.name,
          a.baseline,
          a.peak[0],
          a.peak[1],
          a.area,
        ]),
      ]
        .map((r) => (Array.isArray(r) ? r.join(",") : r))
        .join("\\n");
    if (mode === "tafel")
      return [
        "Curve,Row,E raw (V),I raw,I (A),E corrected (V),j (A cm^-2),log10|j|,Overpotential (V),Used in fit",
        ...tafelAnalysis.flatMap((a) =>
          a.rows.map((r) =>
            [
              a.name,
              r.index,
              r.potentialRaw,
              r.currentRaw,
              r.current,
              r.potential,
              r.j,
              r.logJ,
              r.eta,
              r.inFit ? "yes" : "no",
            ].join(","),
          ),
        ),
        "",
        "Fit summary,Tafel slope (mV dec^-1),95% CI (mV dec^-1),Intercept (V),R2,Adjusted R2,RMSE (V),Slope SE (V dec^-1),Points,Fit logj min,Fit logj max",
        ...tafelAnalysis.map((a) =>
          [
            a.name,
            a.slopeMvDec,
            a.ci95MvDec,
            a.fit.b,
            a.fit.r2,
            a.fit.adjustedR2,
            a.fit.rmse,
            a.fit.slopeSE,
            a.fitPoints.length,
            a.fitLo,
            a.fitHi,
          ].join(","),
        ),
      ].join("\n");
    if (mode === "cdl")
      return [
        "Scan rate (mV s^-1),Forward j,Reverse j,Delta j / 2",
        ...cdlAnalysis.samples.map((v) =>
          [v.rateMv, v.jf, v.jr, v.jcap].join(","),
        ),
        "Cdl (F cm^-2)," + cdlAnalysis.cdl,
        "R2," + cdlAnalysis.fit.r2,
        "ECSA (cm2)," + cdlAnalysis.ecsa,
      ].join("\n");
    if (mode === "ca" || mode === "cp") {
      const rs = regions.length ? regions : [{ a: t0, b: t1 }];
      return [
        "Region,Start,End,Charge (C)",
        ...rs.map(
          (r, i) =>
            i +
            1 +
            "," +
            r.a +
            "," +
            r.b +
            "," +
            (mode === "ca"
              ? Math.abs(integrate(points, r.a, r.b))
              : Math.abs(constantI * (r.b - r.a))),
        ),
        "Total,,," + charge,
      ].join("\n");
    }
    if (mode === "calc")
      return [
        "Time,Potential,Substrate,Intermediate,Byproduct,Product,Conversion (%),Yield (%),FE (%)",
        ...calcRows.map((r) =>
          [
            r.time,
            r.potential,
            r.substrate,
            r.intermediate,
            r.byproduct,
            r.product,
            r.conversion,
            r.yield,
            r.fe,
          ].join(","),
        ),
      ].join("\n");
    return "";
  }, [
    mode,
    regions,
    t0,
    t1,
    points,
    constantI,
    charge,
    calcRows,
    tafelAnalysis,
    cdlAnalysis,
    eqcmAnalysis,
    demsAnalysis,
  ]);
  function applyJournalTemplate(v: string) {
    setJournalTemplate(v);
    const p: Record<string, [string, string, number, number, number, number]> =
      {
        default: ["1200x900", "Arial", 16, 18, 3, 3],
        "nature-single": ["1051x900", "Arial", 7, 7, 1, 1],
        "nature-double": ["2161x1400", "Arial", 7, 7, 1, 1],
        "acs-single": ["1000x750", "Arial", 7, 8, 1, 1],
        "acs-double": ["2100x1400", "Arial", 7, 8, 1, 1],
        "elsevier-single": ["1063x850", "Arial", 8, 9, 1.2, 1.2],
        "elsevier-double": ["2244x1500", "Arial", 8, 9, 1.2, 1.2],
        "wiley-single": ["945x760", "Arial", 8, 9, 1.2, 1.2],
        "wiley-double": ["1996x1400", "Arial", 8, 9, 1.2, 1.2],
        "rsc-single": ["984x780", "Arial", 8, 9, 1.2, 1.2],
        "rsc-double": ["2031x1400", "Arial", 8, 9, 1.2, 1.2],
      };
    const q = p[v] || p.default;
    setSize(q[0]);
    setFont(q[1]);
    setTick(q[2]);
    setTitle(q[3]);
    setLine(q[4]);
    setFrame(q[5]);
  }
  function copyResults() {
    if (resultCsv) navigator.clipboard.writeText(resultCsv);
  }
  async function exportResults() {
    if (!resultCsv) return;
    await saveBlob(
      new Blob(["\uFEFF" + resultCsv], { type: "text/csv;charset=utf-8" }),
      mode + "-calculation-results.csv",
      "Calculation results",
    );
  }
  function addNote() {
    const text = noteText.trim();
    if (!text) return;
    setNotes((v) => [
      ...v,
      { id: Date.now(), text, x: 50, y: 20 + v.length * 6, show: true },
    ]);
    setNoteText("");
  }
  function noteDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect(),
      scale = plotMap.current?.scale || 1,
      x = ((e.clientX - r.left) * c.width) / r.width / scale,
      y = ((e.clientY - r.top) * c.height) / r.height / scale;
    noteDrag.current =
      noteHits.current.find(
        (h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h,
      )?.id ?? null;
    if (noteDrag.current !== null) c.setPointerCapture(e.pointerId);
  }
  function noteMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (noteDrag.current === null) return;
    const c = e.currentTarget,
      r = c.getBoundingClientRect(),
      x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)),
      y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)),
      id = noteDrag.current;
    setNotes((v) => v.map((n) => (n.id === id ? { ...n, x, y } : n)));
  }
  function canvasXY(e: ReactPointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect();
    return {
      x:
        ((e.clientX - r.left) * c.width) /
        r.width /
        (plotMap.current?.scale || 1),
      y:
        ((e.clientY - r.top) * c.height) /
        r.height /
        (plotMap.current?.scale || 1),
    };
  }
  function plotDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const p = canvasXY(e),
      h = legendHit.current;
    const pdfHit=pdfLabelHits.current.find(a=>p.x>=a.x&&p.x<=a.x+a.w&&p.y>=a.y&&p.y<=a.y+a.h);
    if(pdfHit){pdfLabelDrag.current=pdfHit.id;e.currentTarget.setPointerCapture(e.pointerId);return}
    if (
      showLegend &&
      h &&
      p.x >= h.x &&
      p.x <= h.x + h.w &&
      p.y >= h.y &&
      p.y <= h.y + h.h
    ) {
      legendDrag.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    noteDown(e);
    if (noteDrag.current !== null) return;
    if(moveSeries){curveDrag.current={y:p.y,offset:seriesYOffsets[moveSeries]||0};e.currentTarget.setPointerCapture(e.pointerId);return}
    if (noteDrag.current === null) {
      setZoomBox({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }
  function plotMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if(pdfLabelDrag.current!==null){const p=canvasXY(e),m=plotMap.current;if(m){const id=pdfLabelDrag.current;setPdfLabelPositions(v=>({...v,[id]:{x:Math.max(0,Math.min(100,(p.x-m.L)/m.pw*100)),y:Math.max(0,Math.min(100,(p.y-m.T)/m.ph*100))}}))}return}
    if(curveDrag.current&&moveSeries){const p=canvasXY(e),m=plotMap.current;if(m)setSeriesYOffsets(v=>({...v,[moveSeries]:curveDrag.current!.offset-(p.y-curveDrag.current!.y)/m.ph*(m.y1-m.y0)}));return}
    if (legendDrag.current) {
      const p = canvasXY(e),
        m = plotMap.current,
        h = legendHit.current;
      if (m && h) {
        setLegendX(
          Math.max(0, Math.min(100, ((p.x - m.L - h.w / 2) / m.pw) * 100)),
        );
        setLegendY(
          Math.max(0, Math.min(100, ((p.y - m.T - h.h / 2) / m.ph) * 100)),
        );
      }
      return;
    }
    if (noteDrag.current !== null) {
      noteMove(e);
      return;
    }
    if (zoomBox) {
      const p = canvasXY(e);
      setZoomBox((v) => (v ? { ...v, x1: p.x, y1: p.y } : v));
    }
  }
  function plotUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if(pdfLabelDrag.current!==null){pdfLabelDrag.current=null;return}
    if(curveDrag.current){curveDrag.current=null;return}
    if (legendDrag.current) {
      legendDrag.current = false;
      return;
    }
    if (noteDrag.current !== null) {
      noteDrag.current = null;
      return;
    }
    const b = zoomBox,
      m = plotMap.current;
    setZoomBox(null);
    if (!b || !m || Math.abs(b.x1 - b.x0) < 12 || Math.abs(b.y1 - b.y0) < 12)
      return;
    const xa = Math.max(m.L, Math.min(m.L + m.pw, Math.min(b.x0, b.x1))),
      xb = Math.max(m.L, Math.min(m.L + m.pw, Math.max(b.x0, b.x1))),
      ya = Math.max(m.T, Math.min(m.T + m.ph, Math.min(b.y0, b.y1))),
      yb = Math.max(m.T, Math.min(m.T + m.ph, Math.max(b.y0, b.y1))),
      vx0 = m.x0 + ((xa - m.L) / m.pw) * (m.x1 - m.x0),
      vx1 = m.x0 + ((xb - m.L) / m.pw) * (m.x1 - m.x0),
      vy1 = m.y1 - ((ya - m.T) / m.ph) * (m.y1 - m.y0),
      vy0 = m.y1 - ((yb - m.T) / m.ph) * (m.y1 - m.y0);
    setXMin(String(vx0));
    setXMax(String(vx1));
    setYMin(String(vy0));
    setYMax(String(vy1));
  }
  function readPlotPoint(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (noteDrag.current !== null) return;
    const m = plotMap.current,
      c = e.currentTarget;
    if (!m) return;
    const r = c.getBoundingClientRect(),
      px = ((e.clientX - r.left) * c.width) / r.width / m.scale,
      py = ((e.clientY - r.top) * c.height) / r.height / m.scale;
    let best: { series: string; x: number; y: number; originalY?:number; d: number } | null = null;
    rangedSeries.forEach((a) =>
      a.p.forEach((p) => {
        const xv = m.log ? Math.log10(Math.max(p[0], 1e-30)) : p[0],
          xx = m.L + ((xv - m.x0) / (m.x1 - m.x0 || 1)) * m.pw,
          yy = m.T + m.ph - ((p[1] - m.y0) / (m.y1 - m.y0 || 1)) * m.ph,
          d = Math.hypot(xx - px, yy - py);
        if (!best || d < best.d){const original=plotSeries.find(s=>s.name===a.sourceName)?.p.reduce((q,v)=>Math.abs(v[0]-p[0])<Math.abs(q[0]-p[0])?v:q,[p[0],p[1]] as P);best = { series: a.name, x: p[0], y: p[1], originalY:original?.[1], d }};
      }),
    );
    if (best && best.d < 45)
      setReadPoint({ series: best.series, x: best.x, y: best.y, originalY:best.originalY });
  }
  function resetZoom() {
    setXMin("");
    setXMax("");
    setYMin("");
    setYMax("");
  }
  function clearWorkspace(){
    if(!globalThis.confirm("清空当前方法的全部数据、参考卡片和绘图编辑？"))return;
    setData(null);setDatasets([]);setReference(null);setPdfCards([]);setPeakSymbols([]);setNotes([]);setMarkerLines([]);setSeriesYOffsets({});setSeriesYScales({});setPdfLabelPositions({});setQuickHidden([]);setReadPoint(null);setReady(false);setStep(2);
  }
  function save() { setExportOpen(true); }
  async function runMultiExport() {
    if (exportFormats.includes("png") && canvas.current)
      await saveBlob(await canvasPng(canvas.current), `${mode}-plot.png`, "Scientific plot");
    if (exportFormats.includes("csv")) await exportPlotData("csv");
    if (exportFormats.includes("txt")) await exportPlotData("txt");
    setExportOpen(false);
  }
  async function exportPlotData(format: "csv" | "txt") {
    const sep = format === "csv" ? "," : "\t",
      quote = (v: unknown) => {
        const s = String(v ?? "");
        return format === "csv"
          ? `"${s.replaceAll('"', '""')}"`
          : s.replaceAll("\t", " ");
      },
      lines = [
        ["Curve", "X", "Y"].join(sep),
        ...rangedSeries.flatMap((s) =>
          s.p.map((p) => [quote(s.name), p[0], p[1]].join(sep)),
        ),
      ],
      mime =
        format === "csv"
          ? "text/csv;charset=utf-8"
          : "text/plain;charset=utf-8";
    await saveBlob(
      new Blob(["\uFEFF" + lines.join("\r\n")], { type: mime }),
      `${mode}-processed-plot-data.${format}`,
      "Processed plot data",
    );
  }
  if (mode === "quant" && step > 1)
    return (
      <section className="lab-suite wizard quant-workspace">
        <QuantSuite onBack={() => setStep(1)} />
        <CvHplcFeAnalyzer />
      </section>
    );
  const select = (label: string, value: number, set: (v: number) => void) => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(+e.target.value)}>
        {data?.headers.map((h, i) => (
          <option value={i} key={i}>
            {h || `Column ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
  const pdfPlotControls=pdfCards.length?<section className="pdf-card-controls plot-pdf-controls">
    <header><strong>PDF 卡片绘图</strong><span>所有调整即时显示在右侧图谱并随导出保存。化学式可用 Ni_&#123;3&#125;S_&#123;2&#125;、Fe^&#123;3+&#125; 输入上下角标。</span></header>
    <label className="inline-check"><input type="checkbox" checked={showPdfCards} onChange={e=>setShowPdfCards(e.target.checked)}/> 显示 PDF 卡片</label>
    <label>卡片名称<select value={pdfLabelMode} onChange={e=>setPdfLabelMode(e.target.value as "plot"|"legend"|"hidden")}><option value="plot">显示在图旁（可拖动）</option><option value="legend">与图例一起显示</option><option value="hidden">隐藏名称</option></select></label>
    {pdfLabelMode==="plot"&&<button type="button" onClick={()=>setPdfLabelPositions({})}>重置卡片名称位置</button>}
    <label>卡片排列<select value={pdfLayout} onChange={e=>setPdfLayout(e.target.value as "separate"|"shared")}><option value="separate">平面错位（默认、不重叠）</option><option value="shared">共用基线彩色叠加</option></select></label>
    <label>峰棒高度<select value={pdfStickMode} onChange={e=>setPdfStickMode(e.target.value as "intensity"|"uniform")}><option value="intensity">按 I [%] 比例</option><option value="uniform">统一短线高度</option></select></label>
    <label>峰棒粗细 <strong>{pdfStickWidth.toFixed(1)}px</strong><input type="range" min="1" max="8" step=".5" value={pdfStickWidth} onChange={e=>setPdfStickWidth(+e.target.value)}/></label>
    {pdfLayout==="separate"&&<label>错位间距 <strong>{pdfCardGap}px</strong><input type="range" min="20" max="80" value={pdfCardGap} onChange={e=>setPdfCardGap(+e.target.value)}/></label>}
    <div className="pdf-card-list">{pdfCards.filter(card=>!card.stashed).map(card=><article className={card.hidden?"is-hidden":""} key={card.id}><input aria-label="卡片颜色" type="color" value={card.color} onChange={e=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,color:e.target.value}:x))}/><input aria-label="卡片名称" value={card.name} onChange={e=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,name:e.target.value}:x))}/><span>{card.rows.length} 峰</span><button className="pdf-visibility-toggle" type="button" aria-pressed={!card.hidden} onClick={()=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,hidden:!x.hidden}:x))}>{card.hidden?"显示":"隐藏"}</button><button className="pdf-stash-toggle" type="button" onClick={()=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,stashed:true}:x))}>暂存</button><button type="button" onClick={()=>setPdfCards(v=>v.filter(x=>x.id!==card.id))}>删除</button></article>)}</div>
    {pdfCards.some(card=>card.stashed)&&<details className="pdf-stash" open><summary>暂存区（{pdfCards.filter(card=>card.stashed).length}）</summary><p>暂存卡片不参与绘图和导出，可随时取回。</p><div className="pdf-card-list">{pdfCards.filter(card=>card.stashed).map(card=><article className="is-stashed" key={card.id}><input aria-label="卡片颜色" type="color" value={card.color} onChange={e=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,color:e.target.value}:x))}/><input aria-label="卡片名称" value={card.name} onChange={e=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,name:e.target.value}:x))}/><span>{card.rows.length} 峰</span><button className="pdf-stash-toggle" type="button" onClick={()=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,stashed:false}:x))}>取回</button><button type="button" onClick={()=>setPdfCards(v=>v.filter(x=>x.id!==card.id))}>删除</button></article>)}</div></details>}
    <section className="peak-symbol-editor"><header><strong>峰位置标记符号</strong><span>自动避让曲线，也可手动修改位置。</span></header><div className="peak-symbol-add"><label>符号<select value={peakSymbolGlyph} onChange={e=>setPeakSymbolGlyph(e.target.value)}>{["★","◆","●","▼","▲","✦"].map(x=><option key={x}>{x}</option>)}</select></label><label>2θ<input type="number" step="any" value={peakSymbolX} onChange={e=>setPeakSymbolX(e.target.value)}/></label><label>纵向 %<input type="number" min="0" max="100" value={peakSymbolY} onChange={e=>setPeakSymbolY(+e.target.value)}/></label><label>颜色<input type="color" value={peakSymbolColor} onChange={e=>setPeakSymbolColor(e.target.value)}/></label><button type="button" onClick={()=>{const x=Number(peakSymbolX);if(!Number.isFinite(x))return;setPeakSymbols(v=>[...v,{id:Date.now(),x,y:peakSymbolY,symbol:peakSymbolGlyph,color:peakSymbolColor,label:""}]);setPeakSymbolX("")}}>添加</button></div>{!!peakSymbols.length&&<div className="peak-symbol-list">{peakSymbols.map(mark=><article key={mark.id}><select value={mark.symbol} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,symbol:e.target.value}:x))}>{["★","◆","●","▼","▲","✦"].map(x=><option key={x}>{x}</option>)}</select><input aria-label="2θ 位置" type="number" step="any" value={mark.x} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,x:+e.target.value}:x))}/><input aria-label="纵向位置" type="number" min="0" max="100" value={mark.y} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,y:+e.target.value}:x))}/><input aria-label="标记标签" value={mark.label} placeholder="标签" onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,label:e.target.value}:x))}/><input aria-label="符号颜色" type="color" value={mark.color} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,color:e.target.value}:x))}/><button type="button" onClick={()=>setPeakSymbols(v=>v.filter(x=>x.id!==mark.id))}>删除</button></article>)}</div>}</section>
  </section>:null;
  return (
    <section className={`lab-suite wizard step-${step}`}>
      <div className="wizard-head">
        <div>
          <p className="eyebrow">SCIENTIFIC PLOT WORKFLOW</p>
          <h2>
            {homeLanguage === "en"
              ? "Scientific Plotting Platform"
              : "科研绘图平台"}
          </h2>
          <p>
            {homeLanguage === "en"
              ? "Choose a method, import data, process and export publication-ready figures."
              : homeLanguage === "zh"
                ? "先选择分析类型，再导入数据、处理并导出科研图。"
                : "先选择分析类型，再导入数据、处理并导出科研图。 Choose, process and export."}
          </p>
        </div>
        <div className="stepper">
          {[
            [1, "Type"],
            [2, "Data & calculation"],
            [3, "Plot & export"],
          ].map(([n, l]) => (
            <button
              key={n}
              className={step === n ? "active" : step > Number(n) ? "done" : ""}
              onClick={() => setStep(Number(n))}
            >
              <span>{n}</span>
              {l}
            </button>
          ))}
        </div>
      </div>
      {step === 1 && (
        <>
          {categoryLanding ? <section className={`category-landing category-${homeFilter}`}><div><span>SCIENTIFIC ANALYSIS CENTER</span><h2>{homeFilter==="spectrum"?"光谱与 XRD 分析":homeFilter==="electro"?"电化学分析":homeFilter==="chrom"?"定量与标准曲线":"科研计算工具"}</h2><p>{homeFilter==="spectrum"?"从衍射峰、能谱到吸收谱，集中完成匹配、校正与结构解读。":homeFilter==="electro"?"覆盖伏安、极化、阻抗与时间响应，快速进入对应实验分析流程。":homeFilter==="chrom"?"完成色谱定量、标准曲线、转化率与法拉第效率计算。":"选择适合当前数据的科研计算工具。"}</p><div className="category-flow"><b>推荐流程</b><span>① 导入与识别</span><span>② 参数复核</span><span>③ 质量检查</span><span>④ 绘图与追溯导出</span></div></div><aside><strong>{MODE_GROUPS[homeFilter]?.length||0} 个方法</strong><span>选择下方方法开始导入数据</span></aside></section> : <><section className="dashboard-welcome"><div><h3>科研概览</h3><p>选择分析方法，导入数据并完成计算、绘图与导出。</p></div><div className="dashboard-time"><strong>{homeClock}</strong><span>所有数据均在本地浏览器中处理</span></div></section>
          <div className="overview-layout">
            <section className="dashboard-stats">
              {[["CSV · TXT · RAW","数据导入","自动识别列与实验数据","#3478f6"],["峰识别与拟合","智能分析","基线、积分、匹配与结果建议","#18a875"],["PNG · CSV · TXT","结果导出","适合绘图、复核与数据归档","#8b5cf6"],["标线 · 文本 · XY","图谱编辑","读数、拖动、曲线偏移与标注","#f59e0b"]].map(([value,label,detail,color])=><button key={label} style={{"--metric-color":color} as CSSProperties} onClick={()=>{if(label==="智能分析")setHomeFilter("all");else {setMode(label==="数据导入"?"hplc":"general");setStep(2)}}}><div className="metric-head"><span>{label}</span><i>↗</i></div><strong>{value}</strong><small>{detail}</small></button>)}
            </section>
            <aside className="quick-panel"><header><strong>快捷入口</strong><span>常用</span></header>{[["HPLC 色谱分析","hplc","#3478f6"],["XRD 峰匹配","xrd","#8b5cf6"],["循环伏安分析","cv","#18a875"],["标准曲线","calibration","#f59e0b"]].map(([label,id,color])=><button key={id} onClick={()=>{if(id==="hplc"){onSelectHplc?.();return}setMode(id);setStep(2);setData(null);setReference(null);setReady(false)}}><i style={{background:color}}><MethodGlyph id={id}/></i><span>{label}</span><b>›</b></button>)}</aside>
          </div></>}
          <div className="method-section-head"><div><span>ANALYSIS MODULES</span><h3>{categoryLanding?"选择该分类的分析方法":homeFilter==="common"?"常用分析":"选择分析方法"}</h3></div>{!categoryLanding&&<div className="method-filters">{[["common","常用"],["chrom","HPLC / 定量"],["spectrum","光谱 / XRD"],["electro","电化学"],["calculation","计算工具"],["all","全部"]].map(([id,label])=><button key={id} className={homeFilter===id?"active":""} onClick={()=>{setCategoryLanding(false);setHomeFilter(id)}}>{label}</button>)}</div>}</div>
          <div className="method-grid redesigned-grid">
            {orderedModes.filter(([id])=>MODE_GROUPS[homeFilter]?.includes(id)).map(([id, name, desc]) => {
              const zh = HOME_ZH[id];
              return (
                <article className={`method-card mode-${id}`} key={id}>
                  <button
                    className="method-open"
                    onClick={() => {
                      if (id === "hplc") {
                        onSelectHplc?.();
                        return;
                      }
                      setMode(id);
                      setStep(2);
                      setData(null);
                      setReference(null);
                      setReady(false);
                    }}
                  >
                    <i className="method-icon"><MethodGlyph id={id}/></i>
                    <strong>
                      {homeLanguage === "zh" ? zh?.[0] || name : name}
                    </strong>
                    <small>
                      {homeLanguage === "zh"
                        ? zh?.[1] || desc
                        : homeLanguage === "mixed" && zh
                          ? zh[1] + " / " + desc
                          : desc}
                    </small>
                    <span>
                      {homeLanguage === "en"
                        ? "Start analysis →"
                        : "开始分析 →"}
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        </>
      )}
      {step === 4 && (
        <div className="settings-page">
          <div className="page-title">
            <button aria-label="返回首页" onClick={() => setStep(1)}>←</button>
            <div>
              <strong>平台设置</strong>
              <span>语言、方法顺序与帮助入口</span>
            </div>
          </div>
          <section className="platform-settings settings-secondary">
            <div className="settings-heading">
              <div>
                <p className="eyebrow">PLATFORM SETTINGS</p>
                <h3>
                  {homeLanguage === "en" ? "Platform settings" : "平台设置"}
                </h3>
                <p>
                  {homeLanguage === "en"
                    ? "Language, method order and help links are collected here."
                    : "语言、方法顺序和帮助入口统一集中在这里。"}
                </p>
              </div>
              <div className="settings-links">
                <a href="/guide">详细使用说明</a>
                <a href="/updates">版本更新记录</a>
              </div>
            </div>
            <div className="settings-controls">
              <label>
                语言 / Language
                <select
                  value={homeLanguage}
                  onChange={(e) =>
                    setHomeLanguage(e.target.value as "mixed" | "zh" | "en")
                  }
                >
                  <option value="mixed">中英混合</option>
                  <option value="zh">纯中文</option>
                  <option value="en">English</option>
                </select>
              </label>
              <button
                onClick={() => {
                  const d = MODES.map((m) => m[0]);
                  setHomeOrder([...d]);
                  localStorage.setItem(
                    "scientific-method-order",
                    JSON.stringify(d),
                  );
                }}
              >
                恢复常用顺序
              </button>
            </div>
            <div className="order-settings">
              <strong>自定义方法顺序</strong>
              <p>拖动卡片或使用上移/下移调整首页顺序，设置会自动保存在当前浏览器。</p>
              <div>
                {orderedModes.map(([id, name], index) => (
                  <article key={id} draggable onDragStart={e=>e.dataTransfer.setData("text/sciplot-mode",id)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const from=e.dataTransfer.getData("text/sciplot-mode");if(!from||from===id)return;setHomeOrder(order=>{const next=order.filter(x=>x!==from),at=next.indexOf(id);next.splice(at,0,from);localStorage.setItem("scientific-method-order",JSON.stringify(next));return next})}}>
                    <i className="drag-grip" aria-hidden>⋮⋮</i>
                    <span>{index + 1}</span>
                    <strong>
                      {homeLanguage === "zh" ? HOME_ZH[id]?.[0] || name : name}
                    </strong>
                    <button
                      disabled={index === 0}
                      onClick={() => moveHomeMode(id, -1)}
                      title="上移"
                    >
                      ↑
                    </button>
                    <button
                      disabled={index === orderedModes.length - 1}
                      onClick={() => moveHomeMode(id, 1)}
                      title="下移"
                    >
                      ↓
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
      {step === 2 && (
        <div className="data-page">
          <div className="page-title">
            <button aria-label="返回分析方法" onClick={() => setStep(1)}>←</button>
            <div>
              <strong>{MODES.find((m) => m[0] === mode)?.[1]}</strong>
              <span>Import or enter data</span>
            </div>
          </div>
          <div className="page-actions page-actions-top">
            <button onClick={() => setStep(1)}>&larr; 更换分析方法</button>
            <button type="button" onClick={()=>globalThis.dispatchEvent(new CustomEvent("sciplot-project-center",{detail:"open"}))}>打开项目文件</button>
            <button
              className="primary"
              disabled={!data?.rows.length}
              onClick={() => {
                setReady(true);
                setStep(3);
              }}
            >
              继续绘图 &rarr;
            </button>
          </div>
          <div className="data-grid">
            <section className="input-card">
              <h3>Import data</h3>
              <label className="drop-input">
                TXT / CSV / Gamry DTA / RAW file
                <input
                  type="file"
                  accept=".txt,.csv,.dta,.raw"
                  multiple
                  onChange={file}
                />
              </label>
              <span className="or">OR</span>
              <label>
                Paste tabular data
                <textarea
                  rows={9}
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                  placeholder="Time    Potential    Current\n0       1.50         0.012"
                />
              </label>
              <button
                className="primary"
                onClick={() => accept(paste)}
                disabled={!paste.trim()}
              >
                Read pasted data
              </button>
              {importError && <div className="import-error">{importError}</div>}
              {data && (
                <div className="success">
                  Loaded {datasets.length} file(s),{" "}
                  {datasets.reduce((n, d) => n + d.rows.length, 0)} rows
                  <details className="loaded-files"><summary>查看已导入文件</summary>{datasets.map((d,i)=><div key={i}><span>{d.name}</span><b>{d.rows.length} 行</b></div>)}</details>
                  <button type="button" className="danger-quiet" onClick={()=>{setData(null);setDatasets([]);setPaste("");setReady(false);setImportError("")}}>清空实验数据</button>
                </div>
              )}
              {datasets.some((d) => d.meta?.length) && (
                <details className="metadata-card" open>
                  <summary>Original acquisition parameters</summary>
                  {datasets.map((d) =>
                    d.meta?.length ? (
                      <section key={d.name}>
                        <strong>{d.name}</strong>
                        <dl>
                          {d.meta.map((m, i) => (
                            <div key={i}>
                              <dt>{m.label}</dt>
                              <dd>{m.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    ) : null,
                  )}
                </details>
              )}
              {datasets.length > 1 && (
                <div className="legend-editor">
                  <strong>Legend names</strong>
                  {datasets.map((d, i) => (
                    <label key={i}>
                      Curve {i + 1}
                      <input
                        value={d.name}
                        onChange={(e) =>
                          setDatasets((ds) =>
                            ds.map((x, j) =>
                              j === i ? { ...x, name: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </section>
            <section className="param-card">
              <h3>Columns & parameters</h3>
              {data && (
                <>
                  <div className="column-role-table">
                    <div className="role-head">
                      <span>Column</span>
                      <span>Detected sample</span>
                      <span>Use as</span>
                    </div>
                    {data.headers.map((h, i) => (
                      <div className="role-row" key={i}>
                        <strong>{h || "Column " + (i + 1)}</strong>
                        <code>{data.rows[0]?.[i] ?? "-"}</code>
                        <select
                          aria-label={"Role for " + (h || "Column " + (i + 1))}
                          value={colRoles[i] || "ignore"}
                          onChange={(e) => {
                            const role = e.target.value;
                            setColRoles((v) => ({ ...v, [i]: role }));
                            if (role.startsWith("y")) {
                              setYCol(i);
                              setYCols((v) => [...new Set([...v, i])]);
                            } else setYCols((v) => v.filter((j) => j !== i));
                            if (role.startsWith("x")) setXCol(i);
                          }}
                        >
                          <option value="ignore">Do not plot</option>
                          {Array.from(
                            { length: Math.ceil(data.headers.length / 2) },
                            (_, n) => (
                              <option key={"x" + (n + 1)} value={"x" + (n + 1)}>
                                {"X" + (n + 1)}
                              </option>
                            ),
                          )}
                          {Array.from(
                            { length: Math.ceil(data.headers.length / 2) },
                            (_, n) => (
                              <option key={"y" + (n + 1)} value={"y" + (n + 1)}>
                                {"Y" + (n + 1)}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                    ))}
                  </div>
                  {mode === "bode" &&
                    select("Imaginary Z column", zCol, setZCol)}
                  {mode === "cv" && datasets.length > 1 && (
                    <fieldset>
                      <legend>Each file CV cycles</legend>
                      {datasets.map((d, di) => {
                        const count = Math.max(1, ...cvCycleIds(d.rows, xCol)),
                          selected = cvCyclesByFile[d.name] || [];
                        return (
                          <div className="cv-file-cycles" key={d.name}>
                            <strong>{d.name}</strong>
                            <label>
                              <input
                                type="checkbox"
                                checked={!selected.length}
                                onChange={() =>
                                  setCvCyclesByFile((v) => ({
                                    ...v,
                                    [d.name]: [],
                                  }))
                                }
                              />{" "}
                              All
                            </label>
                            {Array.from({ length: count }, (_, i) => i + 1).map(
                              (n) => (
                                <label key={n}>
                                  <input
                                    type="checkbox"
                                    checked={selected.includes(n)}
                                    onChange={(e) =>
                                      setCvCyclesByFile((v) => ({
                                        ...v,
                                        [d.name]: e.target.checked
                                          ? [
                                              ...new Set([
                                                ...(v[d.name] || []),
                                                n,
                                              ]),
                                            ]
                                          : (v[d.name] || []).filter(
                                              (x) => x !== n,
                                            ),
                                      }))
                                    }
                                  />{" "}
                                  {n}
                                </label>
                              ),
                            )}
                          </div>
                        );
                      })}
                    </fieldset>
                  )}
                  {mode === "cv" && cvCycleCount > 0 && (
                    <fieldset>
                      <legend>CV cycles</legend>
                      <label className="legend-toggle">
                        <input
                          type="checkbox"
                          checked={!cvCycles.length}
                          onChange={() => setCvCycles([])}
                        />{" "}
                        Show all cycles
                      </label>
                      <div className="metric-checks">
                        {Array.from(
                          { length: cvCycleCount },
                          (_, i) => i + 1,
                        ).map((n) => (
                          <label key={n}>
                            <input
                              type="checkbox"
                              checked={cvCycles.includes(n)}
                              onChange={(e) =>
                                setCvCycles((v) =>
                                  e.target.checked
                                    ? [...new Set([...v, n])]
                                    : v.filter((x) => x !== n),
                                )
                              }
                            />{" "}
                            Cycle {n}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {mode === "tafel" && (
                    <>
                      <fieldset className="analysis-wizard">
                        <legend>LSV → Tafel 分步分析</legend>
                        <div className="workflow-steps">
                          <span className="done">1 读取 η 与 j</span>
                          <span className="active">2 计算 lg|j|</span>
                          <span>3 绘制 η–lg|j| 并拟合</span>
                        </div>
                        <p className="field-help">
                          原始 η–j 数据：X 列选择 η，Y 列选择 j；系统逐行计算
                          lg|j|。只有上传 LSV 时才选择“由 E–I 换算”。
                        </p>
                        <div className="two">
                          <label>
                            输入数据类型
                            <select
                              value={tafelInputMode}
                              onChange={(e) =>
                                setTafelInputMode(e.target.value)
                              }
                            >
                              <option value="eta-j">原始 η–j（推荐）</option>
                              <option value="lsv">LSV：由 E–I 换算 η–j</option>
                            </select>
                          </label>
                          <label>
                            源电流单位
                            <select
                              value={tafelCurrentFactor}
                              onChange={(e) =>
                                setTafelCurrentFactor(+e.target.value)
                              }
                            >
                              <option value="1">A</option>
                              <option value="0.001">mA → A</option>
                              <option value="0.000001">μA → A</option>
                            </select>
                          </label>
                          {tafelInputMode === "lsv" && (
                            <>
                              <label>
                                电极几何面积 A (cm²)
                                <input
                                  type="number"
                                  min="0.000001"
                                  step="any"
                                  value={electrodeArea}
                                  onChange={(e) =>
                                    setElectrodeArea(+e.target.value || 1)
                                  }
                                />
                              </label>
                              <label>
                                平衡电位 Eeq (V)
                                <input
                                  type="number"
                                  step="any"
                                  value={equilibriumPotential}
                                  onChange={(e) =>
                                    setEquilibriumPotential(+e.target.value)
                                  }
                                />
                              </label>
                              <label>
                                未补偿电阻 Ru (Ω)
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={tafelResistance}
                                  onChange={(e) =>
                                    setTafelResistance(
                                      Math.max(0, +e.target.value || 0),
                                    )
                                  }
                                />
                              </label>
                            </>
                          )}
                          <label>
                            拟合 lg|j| 最小值
                            <input
                              type="number"
                              step="any"
                              value={tafelMin}
                              onChange={(e) => setTafelMin(e.target.value)}
                              placeholder="自动选择"
                            />
                          </label>
                          <label>
                            拟合 lg|j| 最大值
                            <input
                              type="number"
                              step="any"
                              value={tafelMax}
                              onChange={(e) => setTafelMax(e.target.value)}
                              placeholder="自动选择"
                            />
                          </label>
                        </div>
                        <div className="formula">
                          {tafelInputMode === "eta-j" ? (
                            <>
                              步骤 1：读取 η 与 j<br />
                              步骤 2：lg|j| = log₁₀(|j|)
                              <br />
                              步骤 3：η = a + b·lg|j|，Tafel 斜率 = |b| × 1000
                              mV dec⁻¹
                            </>
                          ) : (
                            <>
                              I (A) = I源 × 单位倍率；j = |I| / A<br />
                              E校正 = E换算 − I × Ru；η = |E校正 − Eeq|
                              <br />
                              lg|j| = log₁₀(|j|)；η = a + b·lg|j|
                            </>
                          )}
                        </div>
                        <div className="wizard-results">
                          {tafelAnalysis.map((a) => (
                            <article key={a.name}>
                              <strong>{a.name}</strong>
                              <span>
                                Tafel slope: {a.slopeMvDec.toFixed(2)} ±{" "}
                                {a.ci95MvDec.toFixed(2)} mV dec⁻¹ (95% CI)
                              </span>
                              <span>
                                R² = {a.fit.r2.toFixed(5)} · adjusted R² ={" "}
                                {a.fit.adjustedR2.toFixed(5)}
                              </span>
                              <span>
                                RMSE = {a.fit.rmse.toPrecision(4)} V · n ={" "}
                                {a.fitPoints.length}
                              </span>
                              <span>
                                拟合区：
                                {Number.isFinite(a.fitLo)
                                  ? a.fitLo.toFixed(4)
                                  : "-"}{" "}
                                至{" "}
                                {Number.isFinite(a.fitHi)
                                  ? a.fitHi.toFixed(4)
                                  : "-"}
                              </span>
                              {a.warning && (
                                <span className="method-warning">
                                  ⚠ {a.warning}
                                </span>
                              )}
                            </article>
                          ))}
                        </div>
                        <p className="method-warning">
                          自动拟合会搜索连续线性区并使用 MAD
                          残差筛除明显离群点，同时报告置信区间、调整 R² 与
                          RMSE。请仍排除传质平台、非法拉第电流、气泡及不可靠的
                          iR 区域。
                        </p>
                      </fieldset>
                      <section className="tafel-conversion-preview">
                        <div className="result-head">
                          <div>
                            <h3>log₁₀|j| 换算数据表</h3>
                            <p>
                              蓝色行属于当前拟合区；修改单位、面积、Eeq、Ru
                              或拟合范围后会立即重新计算。
                            </p>
                          </div>
                        </div>
                        {tafelAnalysis.map((a) => (
                          <details key={a.name} open>
                            <summary>
                              {a.name} · {a.rows.length} 个有效点
                            </summary>
                            <div className="table-scroll">
                              <table>
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>E 原始 (V)</th>
                                    <th>I 原始</th>
                                    <th>I (A)</th>
                                    <th>E 校正 (V)</th>
                                    <th>j (A cm⁻²)</th>
                                    <th>log₁₀|j|</th>
                                    <th>η (V)</th>
                                    <th>用于拟合</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {a.rows.map((r) => (
                                    <tr
                                      key={r.index}
                                      className={r.inFit ? "fit-row" : ""}
                                    >
                                      <td>{r.index}</td>
                                      <td>{r.potentialRaw.toPrecision(8)}</td>
                                      <td>{r.currentRaw.toPrecision(8)}</td>
                                      <td>{r.current.toPrecision(8)}</td>
                                      <td>{r.potential.toPrecision(8)}</td>
                                      <td>{r.j.toPrecision(8)}</td>
                                      <td>{r.logJ.toFixed(8)}</td>
                                      <td>{r.eta.toPrecision(8)}</td>
                                      <td>{r.inFit ? "是" : "否"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <h4>导数定位塔菲尔区</h4>
                            <p className="field-help">
                              一阶导数接近恒定且二阶导数接近 0
                              的连续区段作为候选区；蓝色行是最终参与拟合的区段。
                            </p>
                            <div className="table-scroll">
                              <table>
                                <thead>
                                  <tr>
                                    <th>lg|j|</th>
                                    <th>η (V)</th>
                                    <th>dη/dlg|j|</th>
                                    <th>d²η/d(lg|j|)²</th>
                                    <th>塔菲尔区</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {a.derivatives.map((v, i) => (
                                    <tr
                                      key={i}
                                      className={v.inFit ? "fit-row" : ""}
                                    >
                                      <td>{v.logJ.toFixed(7)}</td>
                                      <td>{v.eta.toPrecision(7)}</td>
                                      <td>{v.first.toPrecision(7)}</td>
                                      <td>{v.second.toPrecision(7)}</td>
                                      <td>{v.inFit ? "是" : "否"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        ))}
                      </section>
                    </>
                  )}
                  {mode === "cdl" && (
                    <fieldset className="analysis-wizard">
                      <legend>Cdl / ECSA 自动分析</legend>
                      <p className="field-help">
                        上传同一非法拉第窗口、不同扫速的多条
                        CV。平台在选定电位读取正反向电流，以 Δj/2 对扫速拟合。
                      </p>
                      <div className="two">
                        <label>
                          读取电位 (V)
                          <input
                            type="number"
                            step="any"
                            value={cdlPotential}
                            onChange={(e) => setCdlPotential(+e.target.value)}
                          />
                        </label>
                        <label>
                          电极面积 (cm²)
                          <input
                            type="number"
                            min="0.000001"
                            step="any"
                            value={electrodeArea}
                            onChange={(e) =>
                              setElectrodeArea(+e.target.value || 1)
                            }
                          />
                        </label>
                        <label>
                          比电容 Cs (F cm⁻²)
                          <input
                            type="number"
                            min="0.000001"
                            step="any"
                            value={specificCapacitance}
                            onChange={(e) =>
                              setSpecificCapacitance(+e.target.value || 0.04)
                            }
                          />
                        </label>
                        <label>
                          默认绘图
                          <select
                            value={cdlView}
                            onChange={(e) => setCdlView(e.target.value)}
                          >
                            <option value="fit">Δj/2–扫速拟合</option>
                            <option value="cv">不同扫速 CV 叠加</option>
                          </select>
                        </label>
                      </div>
                      <div className="scan-rate-grid">
                        {datasets.map((d, i) => (
                          <label key={d.name}>
                            {d.name}
                            <input
                              type="number"
                              min="0.001"
                              step="any"
                              value={
                                scanRates[d.name] ?? inferredScanRate(d.name, i)
                              }
                              onChange={(e) =>
                                setScanRates((v) => ({
                                  ...v,
                                  [d.name]: +e.target.value,
                                }))
                              }
                            />
                            <span>mV s⁻¹</span>
                          </label>
                        ))}
                      </div>
                      <div className="formula result-emphasis">
                        <strong>
                          Cdl = {(cdlAnalysis.cdl * 1000).toFixed(3)} mF cm⁻²
                        </strong>
                        <span>R² = {cdlAnalysis.fit.r2.toFixed(5)}</span>
                        <span>
                          ECSA ≈ {cdlAnalysis.ecsa.toFixed(3)} cm²（使用所填
                          Cs）
                        </span>
                      </div>
                      <p className="method-warning">
                        窗口内应无氧化还原峰；各扫速须使用相同电位范围、稳定后的循环和一致测试条件。
                      </p>
                    </fieldset>
                  )}
                  {mode === "eqcm" && (
                    <fieldset className="analysis-wizard">
                      <legend>EQCM 自动分析</legend>
                      <p className="field-help">
                        选择时间或电位为 X、频率变化为 Y。平台以首点为基线，按
                        Sauerbrey 关系换算单位面积质量变化。
                      </p>
                      <div className="two">
                        <label>
                          晶体灵敏度 Cƒ (Hz μg⁻¹ cm²)
                          <input
                            type="number"
                            min="0.000001"
                            step="any"
                            value={eqcmCf}
                            onChange={(e) => setEqcmCf(+e.target.value || 56.6)}
                          />
                        </label>
                        <label>
                          电极有效面积 (cm²)
                          <input
                            type="number"
                            min="0.000001"
                            step="any"
                            value={electrodeArea}
                            onChange={(e) =>
                              setElectrodeArea(+e.target.value || 1)
                            }
                          />
                        </label>
                        <label>
                          绘图量
                          <select
                            value={eqcmView}
                            onChange={(e) => setEqcmView(e.target.value)}
                          >
                            <option value="massArea">Δm/A (μg cm⁻²)</option>
                            <option value="df">Δf (Hz)</option>
                            <option value="frequency">原始频率 (Hz)</option>
                          </select>
                        </label>
                        {select("可选电荷/电流列", zCol, setZCol)}
                      </div>
                      <div className="formula">
                        Δm/A = −Δf / Cƒ
                        <br />
                        Δm = (Δm/A) × A
                      </div>
                      <div className="wizard-results">
                        {eqcmAnalysis.map((a) => (
                          <article key={a.name}>
                            <strong>{a.name}</strong>
                            <span>
                              最终 Δf = {a.final?.df.toPrecision(6) ?? "-"} Hz
                            </span>
                            <span>
                              最终 Δm/A ={" "}
                              {a.final?.massArea.toPrecision(6) ?? "-"} μg cm⁻²
                            </span>
                            <span>
                              最终 Δm = {a.final?.mass.toPrecision(6) ?? "-"} μg
                            </span>
                          </article>
                        ))}
                      </div>
                      <p className="method-warning">
                        Sauerbrey
                        方程仅适用于刚性、薄且均匀耦合的膜；黏弹性、液体黏度/密度变化会引入偏差。
                      </p>
                    </fieldset>
                  )}
                  {mode === "dems" && (
                    <fieldset className="analysis-wizard">
                      <legend>DEMS / EC-MS 自动分析</legend>
                      <p className="field-help">
                        X 选择时间或电位；将一个或多个离子电流/m/z 信号列设为
                        Y。平台自动基线扣除、平滑、峰值定位和信号积分。
                      </p>
                      <div className="two">
                        <label>
                          基线使用前段数据 (%)
                          <input
                            type="number"
                            min="0"
                            max="25"
                            step="1"
                            value={demsBaseline}
                            onChange={(e) => setDemsBaseline(+e.target.value)}
                          />
                        </label>
                        <label>
                          移动平均窗口 (点)
                          <input
                            type="number"
                            min="1"
                            step="2"
                            value={demsSmooth}
                            onChange={(e) =>
                              setDemsSmooth(
                                Math.max(1, Math.round(+e.target.value) || 1),
                              )
                            }
                          />
                        </label>
                        <label className="legend-toggle">
                          <input
                            type="checkbox"
                            checked={demsNormalize}
                            onChange={(e) => setDemsNormalize(e.target.checked)}
                          />{" "}
                          各通道归一化
                        </label>
                      </div>
                      <div className="formula">
                        I校正 = I离子 − I基线
                        <br />
                        峰面积 = ∫ I校正 dx
                      </div>
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>通道</th>
                              <th>基线</th>
                              <th>峰位置 X</th>
                              <th>峰值</th>
                              <th>|积分面积|</th>
                            </tr>
                          </thead>
                          <tbody>
                            {demsAnalysis.map((a) => (
                              <tr key={a.name}>
                                <td>{a.name}</td>
                                <td>{a.baseline.toPrecision(6)}</td>
                                <td>{a.peak[0].toPrecision(6)}</td>
                                <td>{a.peak[1].toPrecision(6)}</td>
                                <td>{a.area.toPrecision(6)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="method-warning">
                        定量前需使用相应物种的校准因子，并检查碎片峰重叠、传输延迟、载气背景及采样响应时间。
                      </p>
                    </fieldset>
                  )}
                  <div className="role-summary">
                    <strong>Paired plotting:</strong> One X group can be shared
                    by multiple Y columns.{" "}
                    {Array.from(
                      { length: Math.ceil(data.headers.length / 2) },
                      (_, n) => {
                        const x = Object.entries(colRoles).find(
                            ([, r]) => r === "x" + (n + 1),
                          )?.[0],
                          y = Object.entries(colRoles).find(
                            ([, r]) => r === "y" + (n + 1),
                          )?.[0];
                        return x !== undefined && y !== undefined ? (
                          <span key={n}>
                            {" "}
                            X{n + 1} ({data.headers[+x]}) → Y{n + 1} (
                            {data.headers[+y]}){" "}
                          </span>
                        ) : null;
                      },
                    )}
                  </div>
                  {Object.entries(colRoles).filter(([, r]) => r.startsWith("y"))
                    .length > 0 && (
                    <div className="legend-editor column-legends">
                      <strong>Edit legend text</strong>
                      {Object.entries(colRoles)
                        .filter(([, r]) => r.startsWith("y"))
                        .map(([i, r]) => (
                          <label key={i}>
                            {r.toUpperCase()}
                            <input
                              value={
                                colNames[+i] ||
                                data.headers[+i] ||
                                "Column " + (+i + 1)
                              }
                              onChange={(e) =>
                                setColNames((v) => ({
                                  ...v,
                                  [+i]: e.target.value,
                                }))
                              }
                            />
                          </label>
                        ))}
                    </div>
                  )}
                </>
              )}
              {(mode === "nyquist" || mode === "bode") && (
                <>
                  <div className="formula-box">
                    <strong>Automatic Gamry EIS processing</strong>
                    <code>
                      {mode === "nyquist"
                        ? "X: Zreal; Y: -Zimag. The sign is detected automatically."
                        : "X: Frequency on a logarithmic scale; Y is read directly when available or calculated from Zreal and Zimag."}
                    </code>
                  </div>
                  {mode === "bode" && (
                    <label>
                      Bode plot
                      <select
                        value={eisBodeView}
                        onChange={(e) => setEisBodeView(e.target.value)}
                      >
                        <option value="phase">Phase angle</option>
                        <option value="magnitude">
                          Impedance magnitude |Z|
                        </option>
                      </select>
                    </label>
                  )}
                  {data && (
                    <div className="success">
                      Detected columns: {data.headers.join(" / ")}
                    </div>
                  )}
                </>
              )}
              {mode === "xps" && (
                <>
                  <div className="formula-box">
                    <strong>XPS automatic plotting</strong>
                    <code>
                      Binding Energy is selected as X, intensity/CPS as Y, and
                      the X axis is reversed automatically.
                    </code>
                  </div>
                  <label>
                    Quick processing
                    <select
                      value={xpsProcessMode}
                      onChange={(e) => setXpsProcessMode(e.target.value)}
                    >
                      <option value="raw">Raw spectrum</option>
                      <option value="normalize">Normalize to 0-1</option>
                      <option value="linear">Subtract linear background</option>
                      <option value="shirley">
                        Subtract Shirley background
                      </option>
                    </select>
                  </label>
                  <p className="note">
                    Use quick background subtraction for inspection. Verify
                    charge correction, peak constraints, sensitivity factors and
                    final fitting with dedicated XPS software before
                    publication.
                  </p>
                </>
              )}
              {mode === "xas" && (
                <>
                  <div className="formula-box">
                    <strong>XAS guided processing</strong>
                    <code>
                      Choose the absorbing element to fill the reference edge
                      energy and recommended quick-processing windows
                      automatically.
                    </code>
                  </div>
                  <div className="two">
                    <label>
                      XAS signal type
                      <select
                        value={xasSignal}
                        onChange={(e) => setXasSignal(e.target.value)}
                      >
                        <option value="auto">
                          Automatic from column names
                        </option>
                        <option value="mu">Use existing mu column</option>
                        <option value="transmission">
                          Transmission: ln(I0/It)
                        </option>
                        <option value="fluorescence">
                          Fluorescence: If/I0
                        </option>
                        <option value="manual">Use selected X/Y columns</option>
                      </select>
                    </label>
                    <label>
                      Automatic axes
                      <input
                        value="X: Energy (eV) / Y: normalized mu(E)"
                        readOnly
                      />
                    </label>
                  </div>
                  <div className="two">
                    <label>
                      Absorbing element
                      <select
                        value={xasElement}
                        onChange={(e) => applyXasPreset(e.target.value)}
                      >
                        <option value="auto">Auto derivative / unknown</option>
                        {XAS_PRESETS.map((p) => (
                          <option key={p[0]} value={p[0]}>
                            {p[0]} ({p[1]} edge)
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Selected edge
                      <input
                        value={
                          xasElement === "auto"
                            ? "Automatically detected"
                            : xasElement + " " + xasEdge + " edge"
                        }
                        readOnly
                      />
                    </label>
                  </div>
                  <label>
                    View
                    <select
                      value={xasView}
                      onChange={(e) => setXasView(e.target.value)}
                    >
                      <option value="norm">
                        1. Energy space: Normalized XANES
                      </option>
                      <option value="derivative">
                        First derivative dMu/dE
                      </option>
                      <option value="k">
                        2. k-space: EXAFS k-weighted chi(k)
                      </option>
                      <option value="r">
                        3. R-space: Fourier magnitude |chi(R)|
                      </option>
                    </select>
                  </label>
                  <div className="two">
                    <label>
                      Reference E0 (eV, editable)
                      <input
                        type="number"
                        value={xasE0}
                        onChange={(e) => setXasE0(+e.target.value)}
                      />
                    </label>
                    <label>
                      k weight
                      <input
                        type="number"
                        min="0"
                        max="3"
                        value={kWeight}
                        onChange={(e) => setKWeight(+e.target.value)}
                      />
                    </label>
                    <label>
                      k min (Å⁻¹)
                      <input
                        type="number"
                        step=".5"
                        value={xasKMin}
                        onChange={(e) => setXasKMin(+e.target.value)}
                      />
                    </label>
                    <label>
                      k max (Å⁻¹)
                      <input
                        type="number"
                        step=".5"
                        value={xasKMax}
                        onChange={(e) => setXasKMax(+e.target.value)}
                      />
                    </label>
                    <label>
                      R max (Å)
                      <input
                        type="number"
                        step=".5"
                        value={xasRMax}
                        onChange={(e) => setXasRMax(+e.target.value)}
                      />
                    </label>
                    <label>
                      FT window
                      <select
                        value={xasWindow}
                        onChange={(e) => setXasWindow(e.target.value)}
                      >
                        <option value="hann">Hann</option>
                        <option value="hamming">Hamming</option>
                        <option value="none">None</option>
                      </select>
                    </label>
                    <label>
                      Pre-edge start, delta E
                      <input
                        type="number"
                        value={xasPreStart}
                        onChange={(e) => setXasPreStart(+e.target.value)}
                      />
                    </label>
                    <label>
                      Pre-edge end, delta E
                      <input
                        type="number"
                        value={xasPreEnd}
                        onChange={(e) => setXasPreEnd(+e.target.value)}
                      />
                    </label>
                    <label>
                      Post-edge start, delta E
                      <input
                        type="number"
                        value={xasPostStart}
                        onChange={(e) => setXasPostStart(+e.target.value)}
                      />
                    </label>
                    <label>
                      Post-edge end, delta E
                      <input
                        type="number"
                        value={xasPostEnd}
                        onChange={(e) => setXasPostEnd(+e.target.value)}
                      />
                    </label>
                  </div>
                  <p className="note">
                    Preset E0 is a neutral-element reference value; the
                    derivative maximum is used when Auto is selected. Chemical
                    state can shift the observed edge, so adjust E0 after
                    inspecting dMu/dE. Confirm publication-grade background
                    subtraction and fitting in Athena or Larch.
                  </p>
                </>
              )}
              {mode === "xrd" && (
                <>
                  <label className="drop-input">
                    PDF 卡片峰表（支持多选）
                    <input type="file" multiple accept=".txt,.csv,.dat" onChange={refFile} />
                  </label>
                  <p className="note">支持 No. / h / k / l / d [Å] / 2Theta [deg] / I [%] 格式。导入后自动绘制论文常用的底部参考峰棒图。</p>
                  <section className="pdf-paste-card">
                    <header><strong>或直接粘贴 PDF 卡片数据</strong><span>先选择数量，再分别粘贴；相同峰表会自动去重</span></header>
                    {pdfPasteBlocks.length>1&&<div className="paste-block-remove"><span>删除粘贴块</span>{pdfPasteBlocks.map((_,i)=><button type="button" key={i} onClick={()=>{setPdfPasteBlocks(v=>v.filter((_,j)=>j!==i));setPdfPasteCount(v=>Math.max(1,v-1))}}>卡片 {i+1} ×</button>)}</div>}
                    <label>本次粘贴数量<select value={pdfPasteCount} onChange={e=>{const count=+e.target.value;setPdfPasteCount(count);setPdfPasteBlocks(v=>Array.from({length:count},(_,i)=>v[i]||{name:`PDF 卡片 ${i+1}`,text:""}))}}>{Array.from({length:8},(_,i)=><option key={i+1} value={i+1}>{i+1} 张</option>)}</select></label>
                    <div className="pdf-paste-grid">{pdfPasteBlocks.map((block,i)=><article key={i}><strong>卡片 {i+1}</strong><input value={block.name} onChange={e=>setPdfPasteBlocks(v=>v.map((x,j)=>j===i?{...x,name:e.target.value}:x))} placeholder="例如 Ni₃S₂ · PDF 44-1418"/><textarea value={block.text} onChange={e=>{setPdfPasteBlocks(v=>v.map((x,j)=>j===i?{...x,text:e.target.value}:x));setPdfPasteError("")}} placeholder={"No. h k l d [A] 2Theta[deg] I [%]\n1 1 1 1 2.01207 45.019 100.0"}/></article>)}</div>
                    {pdfPasteError&&<p className="input-error">{pdfPasteError}</p>}
                    {pdfPasteBlocks.some(b=>b.text.trim())&&<div className="pdf-parse-preview">{pdfPasteBlocks.map((b,i)=>{const c=parsePdfCard(b.text,b.name,i);return <span key={i} className={c?"valid":"invalid"}>卡片 {i+1}：{c?"识别 "+c.rows.length+" 个峰":"尚未识别有效 2θ / I 列"}</span>})}</div>}
                    <button type="button" onClick={()=>{const cards=pdfPasteBlocks.map((b,i)=>parsePdfCard(b.text,b.name,pdfCards.length+i)).filter(Boolean) as PdfCard[];if(cards.length!==pdfPasteBlocks.length){setPdfPasteError("部分卡片没有识别到有效峰表，请确认每行包含 No.、h、k、l、d、2Theta 和 I 共 7 个数字。");return}addPdfCards(cards);setReference(null);setPdfPasteBlocks(v=>v.map((_,i)=>({name:`PDF 卡片 ${i+1}`,text:""})));setPdfPasteError("")}}>解析全部并加入绘图</button>
                  </section>
                  {false&&<section className="pdf-card-controls">
                    <label className="inline-check"><input type="checkbox" checked={showPdfCards} onChange={e=>setShowPdfCards(e.target.checked)}/> 绘图中显示 PDF 卡片</label>
                    <label>卡片排列<select value={pdfLayout} onChange={e=>setPdfLayout(e.target.value as "separate"|"shared")}><option value="separate">独立基线平移对比</option><option value="shared">共用基线彩色叠加</option></select></label>
                    <label>峰棒高度<select value={pdfStickMode} onChange={e=>setPdfStickMode(e.target.value as "intensity"|"uniform")}><option value="intensity">按 I [%] 比例</option><option value="uniform">统一短线高度</option></select></label>
                    <label>峰棒粗细 <strong>{pdfStickWidth.toFixed(1)}px</strong><input type="range" min="1" max="8" step=".5" value={pdfStickWidth} onChange={e=>setPdfStickWidth(+e.target.value)}/></label>
                    {pdfLayout==="separate"&&<label>卡片间距 <strong>{pdfCardGap}px</strong><input type="range" min="20" max="80" value={pdfCardGap} onChange={e=>setPdfCardGap(+e.target.value)}/></label>}
                    <div className="pdf-card-list">{pdfCards.map(card=><article className={card.hidden?"is-hidden":""} key={card.id}><input aria-label="卡片颜色" type="color" value={card.color} onChange={e=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,color:e.target.value}:x))}/><input aria-label="卡片名称" value={card.name} onChange={e=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,name:e.target.value}:x))}/><span>{card.rows.length} 个峰</span><button className="pdf-visibility-toggle" type="button" aria-pressed={!card.hidden} onClick={()=>setPdfCards(v=>v.map(x=>x.id===card.id?{...x,hidden:!x.hidden}:x))}>{card.hidden?"显示":"隐藏"}</button><button type="button" onClick={()=>setPdfCards(v=>v.filter(x=>x.id!==card.id))}>删除</button></article>)}</div>
                    <section className="peak-symbol-editor"><header><strong>峰位置标记符号</strong><span>位置使用 2θ 与图内纵向百分比，可随时修改。</span></header><div className="peak-symbol-add"><label>符号<select value={peakSymbolGlyph} onChange={e=>setPeakSymbolGlyph(e.target.value)}><option>★</option><option>◆</option><option>●</option><option>▼</option><option>▲</option><option>✦</option></select></label><label>2θ 位置<input type="number" step="any" value={peakSymbolX} onChange={e=>setPeakSymbolX(e.target.value)}/></label><label>纵向位置 %<input type="number" min="0" max="100" value={peakSymbolY} onChange={e=>setPeakSymbolY(+e.target.value)}/></label><label>颜色<input type="color" value={peakSymbolColor} onChange={e=>setPeakSymbolColor(e.target.value)}/></label><button type="button" onClick={()=>{const x=Number(peakSymbolX);if(!Number.isFinite(x))return;setPeakSymbols(v=>[...v,{id:Date.now(),x,y:peakSymbolY,symbol:peakSymbolGlyph,color:peakSymbolColor,label:""}]);setPeakSymbolX("")}}>添加符号</button></div>{!!peakSymbols.length&&<div className="peak-symbol-list">{peakSymbols.map(mark=><article key={mark.id}><select value={mark.symbol} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,symbol:e.target.value}:x))}><option>★</option><option>◆</option><option>●</option><option>▼</option><option>▲</option><option>✦</option></select><input aria-label="2θ 位置" type="number" step="any" value={mark.x} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,x:+e.target.value}:x))}/><input aria-label="纵向位置" type="number" min="0" max="100" value={mark.y} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,y:+e.target.value}:x))}/><input aria-label="标记标签" value={mark.label} placeholder="标签（可选）" onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,label:e.target.value}:x))}/><input aria-label="符号颜色" type="color" value={mark.color} onChange={e=>setPeakSymbols(v=>v.map(x=>x.id===mark.id?{...x,color:e.target.value}:x))}/><button type="button" onClick={()=>setPeakSymbols(v=>v.filter(x=>x.id!==mark.id))}>删除</button></article>)}</div>}</section>
                  </section>}
                  <label>
                    2&theta; tolerance (&deg;)
                    <input
                      type="number"
                      step=".05"
                      value={tol}
                      onChange={(e) => setTol(+e.target.value)}
                    />
                  </label>
                  {(reference||pdfCards.length>0) && (
                    <div className="success">
                      已载入 {pdfCards.length||1} 张 PDF 卡片 · {pdfCards.reduce((n,c)=>n+c.rows.length,0)||(reference?.rows.length||0)} 个参考峰
                      <button type="button" className="danger-quiet" onClick={()=>{setPdfCards([]);setReference(null);setPdfPasteError("")}}>清空 PDF 卡片</button>
                    </div>
                  )}
                </>
              )}
              {(mode === "ca" || mode === "cp") && (
                <>
                  <div className="two">
                    <label>
                      Start time
                      <input
                        type="number"
                        value={t0}
                        onChange={(e) => setT0(+e.target.value)}
                      />
                    </label>
                    <label>
                      End time
                      <input
                        type="number"
                        value={t1}
                        onChange={(e) => setT1(+e.target.value)}
                      />
                    </label>
                  </div>
                  {mode === "cp" && (
                    <label>
                      Constant current (A)
                      <input
                        type="number"
                        value={constantI}
                        onChange={(e) => setConstantI(+e.target.value)}
                      />
                    </label>
                  )}
                  <button
                    onClick={() => setRegions((v) => [...v, { a: t0, b: t1 }])}
                  >
                    Add integration region
                  </button>
                  <div className="region-list">
                    {regions.map((r, i) => (
                      <div key={i}>
                        <span>
                          Region {i + 1}: {r.a} - {r.b} s
                        </span>
                        <strong>
                          {(mode === "ca"
                            ? Math.abs(integrate(points, r.a, r.b))
                            : Math.abs(constantI * (r.b - r.a))
                          ).toPrecision(5)}{" "}
                          C
                        </strong>
                        <button
                          onClick={() =>
                            setRegions((v) => v.filter((_, j) => j !== i))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="formula">
                    Q<sub>total</sub> = &Sigma; |&int; I(t)dt| ={" "}
                    <strong>{charge.toPrecision(6)} C</strong>
                  </div>
                </>
              )}
              {mode === "calc" && (
                <>
                  <div className="formula-box">
                    <strong>Conversion (%)</strong>
                    <code>
                      (C0,substrate - Ct,substrate) / C0,substrate x 100
                    </code>
                    <strong>Faradaic efficiency (%)</strong>
                    <code>nproduct x z x F / Qtotal x 100</code>
                  </div>
                  <table className="parameter-table">
                    <thead>
                      <tr>
                        <th>Role</th>
                        <th>Data column</th>
                        <th>Meaning</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Substrate</td>
                        <td>
                          {select("", roles.substrate, (v) =>
                            setRoles((r) => ({ ...r, substrate: v })),
                          )}
                        </td>
                        <td>Initial reactant</td>
                      </tr>
                      <tr>
                        <td>Intermediate</td>
                        <td>
                          {select("", roles.intermediate, (v) =>
                            setRoles((r) => ({ ...r, intermediate: v })),
                          )}
                        </td>
                        <td>Reaction intermediate</td>
                      </tr>
                      <tr>
                        <td>Byproduct</td>
                        <td>
                          {select("", roles.byproduct, (v) =>
                            setRoles((r) => ({ ...r, byproduct: v })),
                          )}
                        </td>
                        <td>Side product</td>
                      </tr>
                      <tr>
                        <td>Product</td>
                        <td>
                          {select("", roles.product, (v) =>
                            setRoles((r) => ({ ...r, product: v })),
                          )}
                        </td>
                        <td>Target product</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="two">
                    <label>
                      Solution volume (mL)
                      <input
                        type="number"
                        value={volume}
                        onChange={(e) => setVolume(+e.target.value)}
                      />
                    </label>
                    <label>
                      Electrons per product
                      <input
                        type="number"
                        value={electrons}
                        onChange={(e) => setElectrons(+e.target.value)}
                      />
                    </label>
                    <label>
                      Total charge (C)
                      <input
                        type="number"
                        value={chargeInput}
                        onChange={(e) => setChargeInput(+e.target.value)}
                      />
                    </label>
                    <label>
                      Trend
                      <select
                        value={trend}
                        onChange={(e) => setTrend(e.target.value)}
                      >
                        <option value="time">
                          Same potential / different times
                        </option>
                        <option value="potential">
                          Same time / different potentials
                        </option>
                      </select>
                    </label>
                  </div>
                  <h3>Manual row</h3>
                  <div className="manual-grid">
                    {Object.entries(manual).map(([k, v]) => (
                      <label key={k}>
                        {k}
                        <input
                          type="number"
                          value={v}
                          onChange={(e) =>
                            setManual((m) => ({ ...m, [k]: +e.target.value }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <button onClick={addManual}>Add row to table</button>
                </>
              )}
            </section>
          </div>
          {data && (
            <section className="preview-table">
              <h3>Data preview</h3>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {data.headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                      {mode === "calc" && (
                        <>
                          <th>Conversion (%)</th>
                          <th>Yield (%)</th>
                          <th>FE (%)</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.slice(0, 50).map((r, i) => (
                      <tr key={i}>
                        {r.map((v, j) => (
                          <td key={j}>{v}</td>
                        ))}
                        {mode === "calc" && (
                          <>
                            <td>{calcRows[i]?.conversion.toFixed(2)}</td>
                            <td>{calcRows[i]?.yield.toFixed(2)}</td>
                            <td>{calcRows[i]?.fe.toFixed(2)}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <details className="method-intro">
            <summary className="method-intro-head">
              <span>ANALYSIS GUIDE</span>
              <h3>{MODES.find((m) => m[0] === mode)?.[1]}：用途与原理</h3>
              <p>展开查看用途、原理、数据要求和科研注意事项</p>
            </summary>
            {METHOD_INFO[mode] && (
              <div className="method-intro-grid">
                <article>
                  <strong>用于什么</strong>
                  <p>{METHOD_INFO[mode].purpose}</p>
                </article>
                <article>
                  <strong>基本原理</strong>
                  <p>{METHOD_INFO[mode].principle}</p>
                </article>
                <article>
                  <strong>数据要求</strong>
                  <p>{METHOD_INFO[mode].data}</p>
                </article>
                <article>
                  <strong>推荐流程</strong>
                  <p>{METHOD_INFO[mode].workflow}</p>
                </article>
                <article className="method-attention">
                  <strong>科研注意事项</strong>
                  <p>{METHOD_INFO[mode].attention}</p>
                </article>
              </div>
            )}
          </details>
        </div>
      )}
      {step === 3 && (
        <div className="plot-page">
          <div className="page-title">
            <button aria-label="返回数据导入" onClick={() => setStep(2)}>←</button>
            <div>
              <strong>Plot preview</strong>
              <span>{MODES.find((m) => m[0] === mode)?.[1]}</span>
            </div>
          </div>
          <div className="plot-layout" style={{"--plot-sidebar-width":`${plotSidebarWidth}px`} as CSSProperties}>
            <aside className="plot-settings-sidebar">
              <div className="plot-sidebar-resizer" role="separator" aria-label="拖动调整设置栏宽度" onPointerDown={e=>{sidebarResize.current={x:e.clientX,width:plotSidebarWidth};e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(sidebarResize.current)setPlotSidebarWidth(Math.max(280,Math.min(600,sidebarResize.current.width+e.clientX-sidebarResize.current.x)))}} onPointerUp={()=>{sidebarResize.current=null}} />
              <button className="primary plot-export-top" onClick={save}>导出 PNG / CSV / TXT</button>
              <button className="project-file-save" type="button" onClick={()=>globalThis.dispatchEvent(new CustomEvent("sciplot-project-center",{detail:"save"}))}>保存项目文件</button>
              <div className="plot-settings-head"><h3>绘图设置</h3><button type="button" className="danger-quiet" onClick={clearWorkspace}>一键清空</button></div>
              <fieldset className="journal-template">
                <legend>期刊绘图模板</legend>
                <label>
                  出版社与版式
                  <select
                    value={journalTemplate}
                    onChange={(e) => applyJournalTemplate(e.target.value)}
                  >
                    <option value="default">平台默认（保留当前样式）</option>
                    <option value="nature-single">Nature 单栏 89 mm</option>
                    <option value="nature-double">Nature 双栏 183 mm</option>
                    <option value="acs-single">ACS 单栏 3.33 in</option>
                    <option value="acs-double">ACS 双栏 7 in</option>
                    <option value="elsevier-single">Elsevier 单栏</option>
                    <option value="elsevier-double">Elsevier 双栏</option>
                    <option value="wiley-single">Wiley 单栏</option>
                    <option value="wiley-double">Wiley 双栏</option>
                    <option value="rsc-single">RSC 单栏</option>
                    <option value="rsc-double">RSC 双栏</option>
                  </select>
                </label>
                <p className="field-help">
                  一键设置画布、字体、字号和线宽；投稿前请再核对具体期刊作者指南。
                </p>
              </fieldset>
              <div className="smart-plot-card">
                <strong>一键科研绘图</strong>
                <span>自动应用 Arial、规范线宽、边框和坐标范围。</span>
                <button
                  className="smart-button"
                  onClick={() => {
                    setFont("Arial");
                    setTick(16);
                    setTitle(18);
                    setLine(3);
                    setFrame(3);
                    setChartStyle(mode === "calc" ? "groupedBar" : "line");
                    setSize("1200x900");
                    setXMin("");
                    setXMax("");
                    setYMin("");
                    setYMax("");
                    setXTickStep("");
                    setYTickStep("");
                    setLegendScale(100);
                    setLegendX(68);
                    setLegendY(8);
                    setShowLegend(true);
                  }}
                >
                  自动优化当前图
                </button>
              </div>
              {mode==="xrd"&&pdfPlotControls}
              {mode==="xrd"&&rangedSeries.length>1&&<fieldset className="xrd-stack-controls"><legend>XRD 曲线错位与峰高</legend><label className="inline-check"><input type="checkbox" checked={xrdStackEnabled} onChange={e=>setXrdStackEnabled(e.target.checked)}/> 默认平面错位显示</label>{xrdStackEnabled&&<label>曲线间距 <strong>{xrdStackGap}%</strong><input type="range" min="5" max="100" value={xrdStackGap} onChange={e=>setXrdStackGap(+e.target.value)}/></label>}<div className="compact-actions"><button type="button" onClick={()=>{setXrdStackEnabled(true);setSeriesYOffsets({});setPdfLabelPositions({})}}>自动整理全部曲线</button><button type="button" onClick={()=>{setSeriesYScales({});setSeriesYOffsets({})}}>恢复原始峰高</button></div><p className="field-help">峰高缩放只改变显示，不改动原始数据；也可在画布中拖动所选曲线。</p><div className="series-height-list">{plotSeries.map(s=><article key={s.name}><span title={s.name}>{s.name}</span><label>峰高<input type="range" min="0.2" max="5" step="0.1" value={seriesYScales[s.name]??1} onChange={e=>setSeriesYScales(v=>({...v,[s.name]:+e.target.value}))}/><b>{(seriesYScales[s.name]??1).toFixed(1)}×</b></label><button type="button" onClick={()=>{setSeriesYScales(v=>({...v,[s.name]:1}));setSeriesYOffsets(v=>({...v,[s.name]:0}))}}>重置</button></article>)}</div></fieldset>}
              <label>
                绘图类型
                <select
                  aria-label="绘图类型"
                  value={chartStyle}
                  onChange={(e) => setChartStyle(e.target.value)}
                >
                  <option value="scatter">散点图</option>
                  <option value="line">折线图</option>
                  <option value="point">点线图</option>
                  <option value="bar">柱状图</option>
                  <option value="area">面积图</option>
                  <option value="step">阶梯图</option>
                  <option value="stem">针状图</option>
                  <option value="groupedBar">定量分组柱状图</option>
                  <option value="barLine">柱状＋折线三指标图</option>
                  <option value="stacked">平面错位对比图</option>
                  <option value="panel">多面板对比图</option>
                  <option value="waterfall">三维堆叠曲线</option>
                  <option value="waterfallFill">三维填充瀑布图</option>
                </select>
              </label>
              <label>
                清晰度
                <select
                  value={quality}
                  onChange={(e) => setQuality(+e.target.value)}
                >
                  <option value="1">标准 1×</option>
                  <option value="2">高清 2×（推荐）</option>
                  <option value="3">超清 3×</option>
                </select>
              </label>
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={showYTicks}
                  onChange={(e) => setShowYTicks(e.target.checked)}
                />{" "}
                显示 Y 轴刻度数字
              </label>
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={showYTickMarks}
                  onChange={(e) => setShowYTickMarks(e.target.checked)}
                />{" "}
                显示 Y 轴短刻度线
              </label>
              {chartStyle === "panel" && (
                <label>
                  每行面板数
                  <select
                    value={panelColumns}
                    onChange={(e) => setPanelColumns(+e.target.value)}
                  >
                    <option value="1">1（纵向堆叠）</option>
                    <option value="2">2（期刊对照，推荐）</option>
                    <option value="3">3（宽画布）</option>
                  </select>
                </label>
              )}
              {chartStyle === "stacked" && (
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={normalizeStackedY}
                    onChange={(e) => setNormalizeStackedY(e.target.checked)}
                  />{" "}
                  各曲线独立归一化后错位
                </label>
              )}
              {["waterfall", "waterfallFill"].includes(chartStyle) && (
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={normalize3dY}
                    onChange={(e) => setNormalize3dY(e.target.checked)}
                  />{" "}
                  各层 Y 轴归一化
                </label>
              )}
              {["waterfall", "waterfallFill"].includes(chartStyle) && (
                <label>
                  三维 Y 轴拉伸（%）
                  <input
                    type="range"
                    min="50"
                    max="160"
                    value={yStretch3d}
                    onChange={(e) => setYStretch3d(+e.target.value)}
                  />
                  <span>{yStretch3d}%</span>
                </label>
              )}
              {["stacked", "waterfall", "waterfallFill"].includes(
                chartStyle,
              ) && (
                <label>
                  错位/堆叠间距（%）
                  <input
                    type="range"
                    min="10"
                    max="90"
                    value={stackSpacing}
                    onChange={(e) => setStackSpacing(+e.target.value)}
                  />
                  <span>{stackSpacing}%</span>
                </label>
              )}
              {["waterfall", "waterfallFill"].includes(chartStyle) && (
                <fieldset>
                  <legend>Z axis / Z 轴</legend>
                  <label>
                    Z coordinate
                    <select
                      value={zAxisMode}
                      onChange={(e) => setZAxisMode(e.target.value)}
                    >
                      <option value="name">Sample / condition names</option>
                      <option value="value">Numeric Z coordinates</option>
                    </select>
                  </label>
                  <label>
                    Z axis title
                    <input
                      value={zAxisLabel}
                      onChange={(e) => setZAxisLabel(e.target.value)}
                      placeholder="Sample / condition"
                    />
                  </label>
                  {zAxisMode === "value" && (
                    <div className="range-grid">
                      <label>
                        Z start
                        <input
                          type="number"
                          value={zStart}
                          onChange={(e) => setZStart(+e.target.value)}
                        />
                      </label>
                      <label>
                        Z step
                        <input
                          type="number"
                          value={zStep}
                          onChange={(e) => setZStep(+e.target.value)}
                        />
                      </label>
                    </div>
                  )}
                  <p className="field-help">
                    Name mode uses each curve name as the Z coordinate; numeric
                    mode uses Z start + index × Z step.
                  </p>
                </fieldset>
              )}
              <label>
                Canvas size
                <select value={size} onChange={(e) => setSize(e.target.value)}>
                  <option value="1200x900">Single column 4:3</option>
                  <option value="1600x900">Wide 16:9</option>
                  <option value="1800x1200">Double column 3:2</option>
                  <option value="1200x1200">Square 1:1</option>
                  <option value="1051x900">Nature single</option>
                  <option value="2161x1400">Nature double</option>
                  <option value="1000x750">ACS single</option>
                  <option value="2100x1400">ACS double</option>
                  <option value="1063x850">Elsevier single</option>
                  <option value="2244x1500">Elsevier double</option>
                  <option value="945x760">Wiley single</option>
                  <option value="1996x1400">Wiley double</option>
                  <option value="984x780">RSC single</option>
                  <option value="2031x1400">RSC double</option>
                </select>
              </label>
              <label>
                Font
                <select value={font} onChange={(e) => setFont(e.target.value)}>
                  <option>Arial</option>
                  <option>Times New Roman</option>
                </select>
              </label>
              <fieldset>
                <legend>坐标轴标题</legend>
                <p className="field-help">
                  每个轴只显示一种标题。可从建议中选择，也可直接输入自定义文字。
                </p>
                <label>
                  X 轴标题
                  <input
                    list="axis-label-options"
                    value={xAxisLabel}
                    onChange={(e) => setXAxisLabel(e.target.value)}
                    placeholder="自动识别"
                  />
                </label>
                <label>
                  Y 轴标题
                  <input
                    list="axis-label-options"
                    value={yAxisLabel}
                    onChange={(e) => setYAxisLabel(e.target.value)}
                    placeholder="自动识别"
                  />
                </label>
                <datalist id="axis-label-options">
                  <option value="Potential (V)" />
                  <option value="E (V)" />
                  <option value="Current (A)" />
                  <option value="I (A)" />
                  <option value="Current density (A cm⁻²)" />
                  <option value="j (A cm⁻²)" />
                  <option value="Time (s)" />
                  <option value="Time (min)" />
                  <option value="Intensity (a.u.)" />
                  <option value="Intensity (mV)" />
                  <option value="Concentration (mM)" />
                  <option value="Frequency (Hz)" />
                  <option value="Binding Energy (eV)" />
                  <option value="Wavelength (nm)" />
                  <option value="Temperature (°C)" />
                  <option value="Chemical Shift (ppm)" />
                  <option value="F2 Chemical Shift (ppm)" />
                  <option value="F1 Chemical Shift (ppm)" />
                </datalist>
              </fieldset>
              <fieldset>
                <legend>数据单位换算</legend>
                <p className="field-help">
                  倍率会同时作用于曲线、坐标刻度和图上读点。换算后请同步选择或修改轴标题单位。
                </p>
                <div className="range-grid">
                  <label>
                    X 数据倍率
                    <select
                      value={xFactor}
                      onChange={(e) => setXFactor(+e.target.value)}
                    >
                      <option value="1">不换算 ×1</option>
                      <option value="1000">V → mV / Ω → mΩ：×1000</option>
                      <option value="0.001">mV → V / Ω → kΩ：×0.001</option>
                      <option value="0.0166666666667">s → min：÷60</option>
                      <option value="60">min → s：×60</option>
                      <option value="1000000">A → μA：×10⁶</option>
                      <option value="0.000001">μA → A：×10⁻⁶</option>
                    </select>
                  </label>
                  <label>
                    X 数学变换
                    <select
                      value={xTransform}
                      onChange={(e) => setXTransform(e.target.value)}
                    >
                      <option value="none">不变换</option>
                      <option value="log10">lg / log₁₀(x)</option>
                      <option value="ln">ln(x)</option>
                      <option value="pow10">10ˣ</option>
                    </select>
                  </label>
                  <label>
                    Y 数据倍率
                    <select
                      value={yFactor}
                      onChange={(e) => setYFactor(+e.target.value)}
                    >
                      <option value="1">不换算 ×1</option>
                      <option value="1000">A → mA / V → mV：×1000</option>
                      <option value="0.001">
                        mA → A / mV → V / Ω → kΩ：×0.001
                      </option>
                      <option value="1000000">A → μA：×10⁶</option>
                      <option value="0.000001">μA → A：×10⁻⁶</option>
                      <option value="0.0166666666667">s → min：÷60</option>
                      <option value="60">min → s：×60</option>
                    </select>
                  </label>
                  <label>
                    Y 数学变换
                    <select
                      value={yTransform}
                      onChange={(e) => setYTransform(e.target.value)}
                    >
                      <option value="none">不变换</option>
                      <option value="log10">lg / log₁₀(y)</option>
                      <option value="ln">ln(y)</option>
                      <option value="pow10">10ʸ</option>
                    </select>
                  </label>
                </div>
                <div className="two">
                  <label>
                    自定义 X 倍率
                    <input
                      type="number"
                      step="any"
                      value={xFactor}
                      onChange={(e) => setXFactor(+e.target.value || 1)}
                    />
                  </label>
                  <label>
                    自定义 Y 倍率
                    <input
                      type="number"
                      step="any"
                      value={yFactor}
                      onChange={(e) => setYFactor(+e.target.value || 1)}
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset>
                <legend>Display range</legend>
                <div className="range-grid">
                  <label>
                    X min
                    <input
                      value={xMin}
                      onChange={(e) => setXMin(e.target.value)}
                      placeholder="Auto"
                    />
                  </label>
                  <label>
                    X max
                    <input
                      value={xMax}
                      onChange={(e) => setXMax(e.target.value)}
                      placeholder="Auto"
                    />
                  </label>
                  <label>
                    Y min
                    <input
                      value={yMin}
                      onChange={(e) => setYMin(e.target.value)}
                      placeholder="Auto"
                    />
                  </label>
                  <label>
                    Y max
                    <input
                      value={yMax}
                      onChange={(e) => setYMax(e.target.value)}
                      placeholder="Auto"
                    />
                  </label>
                  <label>
                    X tick interval
                    <input
                      type="number"
                      min="0"
                      value={xTickStep}
                      onChange={(e) => setXTickStep(e.target.value)}
                      placeholder="Auto"
                    />
                  </label>
                  <label>
                    Y tick interval
                    <input
                      type="number"
                      min="0"
                      value={yTickStep}
                      onChange={(e) => setYTickStep(e.target.value)}
                      placeholder="Auto"
                    />
                  </label>
                </div>
                <button
                  onClick={() => {
                    setXMin("");
                    setXMax("");
                    setYMin("");
                    setYMax("");
                  }}
                >
                  Reset auto range
                </button>
              </fieldset>
              {electrochemicalModes.includes(mode) && (
                <fieldset>
                  <legend>Reference electrode</legend>
                  <label>
                    Source data
                    <select
                      value={sourceRef}
                      onChange={(e) => setSourceRef(e.target.value)}
                    >
                      <option value="raw">No conversion</option>
                      <option value="agcl3">Ag/AgCl (3 M KCl)</option>
                      <option value="agclsat">Ag/AgCl (saturated KCl)</option>
                      <option value="sce">SCE</option>
                      <option value="hghgo">Hg/HgO (1 M KOH)</option>
                      <option value="she">SHE</option>
                      <option value="rhe">RHE</option>
                    </select>
                  </label>
                  <label>
                    Plot versus
                    <select
                      value={targetRef}
                      onChange={(e) => setTargetRef(e.target.value)}
                    >
                      <option value="agcl3">Ag/AgCl (3 M KCl)</option>
                      <option value="agclsat">Ag/AgCl (saturated KCl)</option>
                      <option value="sce">SCE</option>
                      <option value="hghgo">Hg/HgO (1 M KOH)</option>
                      <option value="she">SHE</option>
                      <option value="rhe">RHE</option>
                    </select>
                  </label>
                  <label>
                    Electrolyte pH
                    <input
                      type="number"
                      step=".1"
                      value={ph}
                      onChange={(e) => setPh(+e.target.value)}
                    />
                  </label>
                  <div className="formula">
                    E(target) = E(source) + Eref(source) - Eref(target)
                    <br />
                    Applied shift:{" "}
                    <strong>
                      {refShift >= 0 ? "+" : ""}
                      {refShift.toFixed(4)} V
                    </strong>
                    <br />
                    <small>
                      仅对识别为电位的坐标列应用；时间、频率、电流和阻抗列不会偏移。
                    </small>
                  </div>
                </fieldset>
              )}
              <div className="two">
                <label>
                  Tick size
                  <input
                    type="number"
                    value={tick}
                    onChange={(e) => setTick(+e.target.value)}
                  />
                </label>
                <label>
                  Title size
                  <input
                    type="number"
                    value={title}
                    onChange={(e) => setTitle(+e.target.value)}
                  />
                </label>
                <label>
                  Line width
                  <input
                    type="number"
                    value={line}
                    onChange={(e) => setLine(+e.target.value)}
                  />
                </label>
                <label>
                  Frame width
                  <input
                    type="number"
                    value={frame}
                    onChange={(e) => setFrame(+e.target.value)}
                  />
                </label>
                <label>
                  Legend columns
                  <input
                    type="number"
                    min="1"
                    value={legendCols}
                    onChange={(e) => setLegendCols(+e.target.value)}
                  />
                </label>
              </div>
              <fieldset>
                <legend>单条曲线显示范围（可选）</legend>
                <p className="field-help">
                  默认无需填写；仅在需要截取某条曲线时设置。
                </p>
                <div className="annotation-list">
                  {plotSeries.map((a, i) => {
                    const k = i + ":" + a.name,
                      r = seriesRanges[k] || {
                        xMin: "",
                        xMax: "",
                        yMin: "",
                        yMax: "",
                      };
                    const set = (v: Partial<typeof r>) =>
                      setSeriesRanges((o) => ({ ...o, [k]: { ...r, ...v } }));
                    return (
                      <div key={k} className="curve-range-row">
                        <strong>{a.name}</strong>
                        <label>
                          X min
                          <input
                            value={r.xMin}
                            onChange={(e) => set({ xMin: e.target.value })}
                            placeholder="自动"
                          />
                        </label>
                        <label>
                          X max
                          <input
                            value={r.xMax}
                            onChange={(e) => set({ xMax: e.target.value })}
                            placeholder="自动"
                          />
                        </label>
                        <label>
                          Y min
                          <input
                            value={r.yMin}
                            onChange={(e) => set({ yMin: e.target.value })}
                            placeholder="自动"
                          />
                        </label>
                        <label>
                          Y max
                          <input
                            value={r.yMax}
                            onChange={(e) => set({ yMax: e.target.value })}
                            placeholder="自动"
                          />
                        </label>
                        <button
                          onClick={() =>
                            setSeriesRanges((o) => {
                              const n = { ...o };
                              delete n[k];
                              return n;
                            })
                          }
                        >
                          Reset
                        </button>
                      </div>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend>曲线与图例顺序</legend>
                <label>
                  排序方式
                  <select
                    value={seriesSort}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSeriesSort(v);
                      if (v === "manual" && !manualSeriesOrder.length)
                        setManualSeriesOrder(plotSeries.map((s) => s.name));
                    }}
                  >
                    <option value="import">保持导入顺序</option>
                    <option value="numberAsc">名称数字升序</option>
                    <option value="numberDesc">名称数字降序</option>
                    <option value="manual">手动排序</option>
                  </select>
                </label>
                {seriesSort === "manual" && (
                  <div className="series-order-list">
                    {[...plotSeries]
                      .sort((a, b) => {
                        const ai = manualSeriesOrder.indexOf(a.name),
                          bi = manualSeriesOrder.indexOf(b.name);
                        return (ai < 0 ? 9999 : ai) - (bi < 0 ? 9999 : bi);
                      })
                      .map((a, i, arr) => (
                        <div key={a.name}>
                          <span style={{ color: a.color }}>━</span>
                          <strong>{a.name}</strong>
                          <button
                            disabled={i === 0}
                            onClick={() =>
                              setManualSeriesOrder((v) => {
                                const q = v.length
                                    ? [...v]
                                    : plotSeries.map((s) => s.name),
                                  j = q.indexOf(a.name);
                                if (j > 0) [q[j - 1], q[j]] = [q[j], q[j - 1]];
                                return q;
                              })
                            }
                          >
                            ↑
                          </button>
                          <button
                            disabled={i === arr.length - 1}
                            onClick={() =>
                              setManualSeriesOrder((v) => {
                                const q = v.length
                                    ? [...v]
                                    : plotSeries.map((s) => s.name),
                                  j = q.indexOf(a.name);
                                if (j >= 0 && j < q.length - 1)
                                  [q[j + 1], q[j]] = [q[j], q[j + 1]];
                                return q;
                              })
                            }
                          >
                            ↓
                          </button>
                        </div>
                      ))}
                  </div>
                )}
                <button onClick={() => setReverseSeries((v) => !v)}>
                  {reverseSeries ? "取消整体反转" : "整体顺序反转"}
                </button>
              </fieldset>
              <fieldset>
                <legend>Legend</legend>
                <label className="legend-toggle">
                  <input
                    type="checkbox"
                    checked={showInlineLabels}
                    onChange={(e) => setShowInlineLabels(e.target.checked)}
                  />{" "}
                  显示图内曲线标签
                </label>
                {showInlineLabels && (
                  <div className="legend-name-editor inline-label-editor">
                    <strong>图内标签名称与上下位置</strong>
                    <label>
                      全部标签
                      <select
                        value={inlineLabelY}
                        onChange={(e) => setInlineLabelY(+e.target.value)}
                      >
                        <option value="-80">上移 80 px</option>
                        <option value="-40">上移 40 px</option>
                        <option value="-20">上移 20 px</option>
                        <option value="0">默认位置</option>
                        <option value="20">下移 20 px</option>
                        <option value="40">下移 40 px</option>
                        <option value="80">下移 80 px</option>
                      </select>
                    </label>
                    {plotSeries.map((a, i) => {
                      const k = i + ":" + a.name;
                      return (
                      <label key={"inline:" + a.name}>
                        <input
                          value={legendNames[k] ?? a.name}
                          onChange={(e) =>
                            setLegendNames((v) => ({
                              ...v,
                              [k]: e.target.value,
                            }))
                          }
                          aria-label={"图内标签名称 " + a.name}
                        />
                        <select
                          value={inlineLabelOffsets[a.name] || 0}
                          onChange={(e) =>
                            setInlineLabelOffsets((v) => ({
                              ...v,
                              [a.name]: +e.target.value,
                            }))
                          }
                        >
                          <option value="-80">上移 80 px</option>
                          <option value="-40">上移 40 px</option>
                          <option value="-20">上移 20 px</option>
                          <option value="0">不单独调整</option>
                          <option value="20">下移 20 px</option>
                          <option value="40">下移 40 px</option>
                          <option value="80">下移 80 px</option>
                        </select>
                      </label>
                    )})}
                    <button
                      type="button"
                      onClick={() => {
                        setInlineLabelY(0);
                        setInlineLabelOffsets({});
                      }}
                    >
                      重置标签位置
                    </button>
                  </div>
                )}
                <label className="legend-toggle">
                  <input
                    type="checkbox"
                    checked={showLegend}
                    onChange={(e) => setShowLegend(e.target.checked)}
                  />{" "}
                  Show legend
                </label>
                {showLegend && (
                  <div className="legend-name-editor">
                    <strong>图例文字（可逐项编辑）</strong>
                    {plotSeries.map((a, i) => {
                      const k = i + ":" + a.name;
                      return (
                        <label key={k}>
                          <span style={{ color: a.color }}>━</span>
                          <input
                            type="checkbox"
                            checked={!legendLabelHidden.includes(k)}
                            onChange={(e) =>
                              setLegendLabelHidden((v) =>
                                e.target.checked
                                  ? v.filter((x) => x !== k)
                                  : [...v, k],
                              )
                            }
                            aria-label={"Show label for " + a.name}
                          />
                          <input
                            value={legendNames[k] ?? a.name}
                            onChange={(e) =>
                              setLegendNames((v) => ({
                                ...v,
                                [k]: e.target.value,
                              }))
                            }
                            aria-label={"Legend text for " + a.name}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setLegendNames((v) => {
                                const n = { ...v };
                                delete n[k];
                                return n;
                              })
                            }
                          >
                            恢复
                          </button>
                        </label>
                      );
                    })}
                  </div>
                )}
                {showLegend && (
                  <div className="range-grid">
                    <label>
                      Legend size (%)
                      <input
                        type="number"
                        min="40"
                        max="250"
                        value={legendScale}
                        onChange={(e) => setLegendScale(+e.target.value)}
                      />
                    </label>
                    <label>
                      Position X (%)
                      <input
                        type="number"
                        min="0"
                        max="95"
                        value={legendX}
                        onChange={(e) => setLegendX(+e.target.value)}
                      />
                    </label>
                    <label>
                      Position Y (%)
                      <input
                        type="number"
                        min="0"
                        max="95"
                        value={legendY}
                        onChange={(e) => setLegendY(+e.target.value)}
                      />
                    </label>
                  </div>
                )}
              </fieldset>
              <fieldset>
                <legend>Text annotations</legend>
                <label>
                  New text
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addNote();
                      }
                    }}
                    placeholder="Type and press Enter"
                  />
                </label>
                <button onClick={addNote}>Add annotation</button>
                <div className="annotation-list">
                  {notes.map((n) => (
                    <div key={n.id}>
                      <input
                        className="annotation-text"
                        value={n.text}
                        onChange={(e) =>
                          setNotes((v) =>
                            v.map((x) =>
                              x.id === n.id
                                ? { ...x, text: e.target.value }
                                : x,
                            ),
                          )
                        }
                      />
                      <label>
                        X
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={n.x.toFixed(1)}
                          onChange={(e) =>
                            setNotes((v) =>
                              v.map((x) =>
                                x.id === n.id
                                  ? { ...x, x: +e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <label>
                        Y
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={n.y.toFixed(1)}
                          onChange={(e) =>
                            setNotes((v) =>
                              v.map((x) =>
                                x.id === n.id
                                  ? { ...x, y: +e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </label>
                      <label className="note-show">
                        <input
                          type="checkbox"
                          checked={n.show}
                          onChange={(e) =>
                            setNotes((v) =>
                              v.map((x) =>
                                x.id === n.id
                                  ? { ...x, show: e.target.checked }
                                  : x,
                              ),
                            )
                          }
                        />
                        Show
                      </label>
                      <button
                        onClick={() =>
                          setNotes((v) => v.filter((x) => x.id !== n.id))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                <small>Drag visible text directly on the figure.</small>
              </fieldset>
              {mode === "tafel" && (
                <div className="plot-result-card">
                  <span>自动 Tafel 拟合</span>
                  <strong>
                    {tafelAnalysis[0]?.slopeMvDec.toFixed(2) || "-"} mV dec⁻¹
                  </strong>
                  <small>
                    R² = {tafelAnalysis[0]?.fit.r2.toFixed(5) || "-"}
                  </small>
                </div>
              )}
              {mode === "cdl" && (
                <div className="plot-result-card">
                  <span>双电层电容 Cdl</span>
                  <strong>{(cdlAnalysis.cdl * 1000).toFixed(3)} mF cm⁻²</strong>
                  <small>
                    R² = {cdlAnalysis.fit.r2.toFixed(5)} · ECSA ≈{" "}
                    {cdlAnalysis.ecsa.toFixed(3)} cm²
                  </small>
                </div>
              )}
              {mode === "calibration" && (
                <InverseFitCalculator
                  series={rangedSeries.map((s) => ({ name: s.name, p: s.p }))}
                />
              )}
              {(mode === "ca" || mode === "cp") && (
                <div className="plot-result-card">
                  <span>
                    {mode === "cp"
                      ? "Chronopotentiometry charge"
                      : "Chronoamperometry integrated charge"}
                  </span>
                  <strong>{charge.toPrecision(7)} C</strong>
                  <small>{regions.length || 1} integration region(s)</small>
                </div>
              )}
              {exportOpen && (
                <div className="export-modal-backdrop" role="presentation" onPointerDown={(e)=>{if(e.target===e.currentTarget)setExportOpen(false)}}>
                  <section className="export-modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
                    <header><div><span>EXPORT</span><h3 id="export-title">选择导出内容</h3></div><button type="button" aria-label="关闭" onClick={()=>setExportOpen(false)}>×</button></header>
                    <p>可同时选择多个格式，系统会依次保存。</p>
                    <div className="export-format-list">
                      {[
                        ["png","PNG","高清科研图谱","保留当前画布、标线与文本"],
                        ["csv","CSV","结构化绘图数据","适合表格软件与二次分析"],
                        ["txt","TXT","制表符文本数据","适合科研软件直接导入"],
                      ].map(([value,title,desc,hint])=><label key={value} className={exportFormats.includes(value)?"selected":""}><input type="checkbox" checked={exportFormats.includes(value)} onChange={()=>setExportFormats(v=>v.includes(value)?v.filter(x=>x!==value):[...v,value])}/><strong>{title}</strong><span>{desc}<small>{hint}</small></span></label>)}
                    </div>
                    <footer><button type="button" onClick={()=>setExportOpen(false)}>取消</button><button type="button" className="primary" disabled={!exportFormats.length} onClick={runMultiExport}>导出所选 {exportFormats.length} 项</button></footer>
                  </section>
                </div>
              )}
            </aside>
            <section className="canvas-card">
              <div className="plot-quickbar">
                <strong>快捷显示</strong>
                <span>曲线</span>
                {plotSeries.map((a) => (
                  <button
                    key={a.name}
                    className={quickHidden.includes(a.name) ? "off" : "on"}
                    onClick={() =>
                      setQuickHidden((v) =>
                        v.includes(a.name)
                          ? v.filter((x) => x !== a.name)
                          : [...v, a.name],
                      )
                    }
                  >
                    {a.name}
                  </button>
                ))}
                <button onClick={() => setQuickHidden([])}>全部显示</button>
                <label>
                  图形
                  <select
                    value={chartStyle}
                    onChange={(e) => setChartStyle(e.target.value)}
                  >
                    <option value="line">折线</option>
                    <option value="point">点线</option>
                    <option value="scatter">散点</option>
                    <option value="bar">柱状</option>
                  </select>
                </label>
              </div>
              {rangedSeries.length ? (
                <>
                  <div className="curve-move-toolbar"><label>拖动曲线<select value={moveSeries} onChange={e=>setMoveSeries(e.target.value)}><option value="">关闭（画布拖拽用于缩放）</option>{plotSeries.map(s=><option key={s.name} value={s.name}>{s.name}</option>)}</select></label>{moveSeries&&<><span>在画布上上下拖动所选曲线；文本标注也可直接拖动。</span><button type="button" onClick={()=>setSeriesYOffsets(v=>({...v,[moveSeries]:0}))}>重置此曲线</button></>}</div>
                  <canvas
                    ref={canvas}
                    onDoubleClick={resetZoom}
                    onClick={readPlotPoint}
                    onPointerDown={plotDown}
                    onPointerMove={plotMove}
                    onPointerUp={plotUp}
                  />
                  <div className="plot-interaction">
                    <span>
                      Drag a rectangle: zoom selected area &middot;
                      Double-click: reset &middot; Click near a curve: read
                      point
                    </span>
                    {readPoint && (
                      <strong>
                        {readPoint.series}: X = {readPoint.x.toPrecision(7)}, Y
                        = {readPoint.y.toPrecision(7)}{Number.isFinite(readPoint.originalY)&&Math.abs((readPoint.originalY||0)-readPoint.y)>1e-12?`（原始 Y = ${readPoint.originalY!.toPrecision(7)}）`:""}
                      </strong>
                    )}
                  </div>
                  <section className="reading-assistant reading-assistant-below">
                    <div className="reading-head">
                      <div>
                        <strong>科研辅助读图</strong>
                        <p>
                          标记为算法辅助结果，请结合扫描方向、基线、传质条件与反应机理复核。
                        </p>
                      </div>
                      <label className="inline-check">
                        <input
                          type="checkbox"
                          checked={showAnalysisMarks}
                          onChange={(e) =>
                            setShowAnalysisMarks(e.target.checked)
                          }
                        />{" "}
                        图上显示标记线
                      </label>
                    </div>
                    <section className="marker-editor">
                      <header><div><strong>峰线与自定义标记</strong><span>自动寻峰结果可转为手动标记，再逐条移动、命名或删除。</span></div>{!!editableAutoPeaks.length&&<button type="button" onClick={()=>{setMarkerLines(current=>{const additions=editableAutoPeaks.filter(p=>!current.some(m=>m.axis==="x"&&Math.abs(m.value-p.x)<1e-9)).map((p,i)=>({id:Date.now()+i,axis:"x" as const,value:+p.x.toPrecision(10),style:"dashed" as const,color:"#087c91",label:`P${i+1}`}));return [...current,...additions]});setShowAnalysisMarks(false)}}>载入自动峰线（{editableAutoPeaks.length}）</button>}</header>
                      <div className="marker-inputs"><label>方向<select value={markerAxis} onChange={e=>setMarkerAxis(e.target.value as "x"|"y")}><option value="x">纵线（X）</option><option value="y">横线（Y）</option></select></label><label>{markerAxis.toUpperCase()} 读数<input type="number" step="any" value={markerValue} onChange={e=>setMarkerValue(e.target.value)} placeholder="输入坐标"/></label><label>线型<select value={markerStyle} onChange={e=>setMarkerStyle(e.target.value as MarkerLine["style"])}><option value="solid">实线</option><option value="dashed">虚线</option><option value="dotted">点线</option></select></label><label>颜色<input type="color" value={markerColor} onChange={e=>setMarkerColor(e.target.value)}/></label><label>标签<input value={markerLabel} onChange={e=>setMarkerLabel(e.target.value)} placeholder="可选"/></label><button type="button" onClick={()=>{const value=Number(markerValue);if(!Number.isFinite(value))return;setMarkerLines(v=>[...v,{id:Date.now(),axis:markerAxis,value,style:markerStyle,color:markerColor,label:markerLabel}]);setMarkerValue("");setMarkerLabel("")}}>插入标记线</button></div>
                      {!!markerLines.length&&<div className="marker-list editable">{markerLines.map(m=><article key={m.id}><i style={{background:m.color}}/><select aria-label="方向" value={m.axis} onChange={e=>setMarkerLines(v=>v.map(x=>x.id===m.id?{...x,axis:e.target.value as "x"|"y"}:x))}><option value="x">纵线 X</option><option value="y">横线 Y</option></select><input aria-label="标记坐标" type="number" step="any" value={m.value} onChange={e=>{const value=Number(e.target.value);if(Number.isFinite(value))setMarkerLines(v=>v.map(x=>x.id===m.id?{...x,value}:x))}}/><input aria-label="标记名称" value={m.label} placeholder="标签" onChange={e=>setMarkerLines(v=>v.map(x=>x.id===m.id?{...x,label:e.target.value}:x))}/><select aria-label="线型" value={m.style} onChange={e=>setMarkerLines(v=>v.map(x=>x.id===m.id?{...x,style:e.target.value as MarkerLine["style"]}:x))}><option value="solid">实线</option><option value="dashed">虚线</option><option value="dotted">点线</option></select><input aria-label="颜色" type="color" value={m.color} onChange={e=>setMarkerLines(v=>v.map(x=>x.id===m.id?{...x,color:e.target.value}:x))}/><button type="button" onClick={()=>setMarkerLines(v=>v.filter(x=>x.id!==m.id))}>删除</button></article>)}</div>}
                    </section>
                    <div className="assist-qc">
                      <label className="inline-check">
                        <input
                          type="checkbox"
                          checked={assistClean}
                          onChange={(e) => setAssistClean(e.target.checked)}
                        />{" "}
                        人工确认：绘图时剔除已标记异常点
                      </label>
                      <label>
                        异常阈值（MAD σ）
                        <input
                          type="number"
                          min="2.5"
                          max="10"
                          step="0.5"
                          value={outlierSigma}
                          onChange={(e) => setOutlierSigma(+e.target.value)}
                        />
                      </label>
                      <label>
                        局部窗口
                        <input
                          type="number"
                          min="3"
                          max="31"
                          step="2"
                          value={cleanWindow}
                          onChange={(e) => setCleanWindow(+e.target.value)}
                        />
                      </label>
                      {["hplc","xrd","xps","raman","ftir","uvvis","nmr1d","thermal","general"].includes(mode) && <>
                        <label>基线处理<select value={baselineMode} onChange={e=>setBaselineMode(e.target.value as typeof baselineMode)}><option value="none">不处理（原始基线）</option><option value="minimum">扣除最小值</option><option value="linear">首尾线性基线</option></select></label>
                        <label>归一化<select value={normalizationMode} onChange={e=>setNormalizationMode(e.target.value as typeof normalizationMode)}><option value="none">不归一化</option><option value="max">最大绝对值归一化</option><option value="area">面积归一化</option><option value="rangeMax">指定区间最大值</option><option value="rangeArea">指定区间面积</option></select></label>
                        {normalizationMode.startsWith("range")&&<div className="range-grid"><label>区间起点<input type="number" step="any" value={normalizationRange.min} onChange={e=>setNormalizationRange(v=>({...v,min:e.target.value}))}/></label><label>区间终点<input type="number" step="any" value={normalizationRange.max} onChange={e=>setNormalizationRange(v=>({...v,max:e.target.value}))}/></label></div>}
                        <label>重采样步长 <strong>{resampleStep}</strong><input type="range" min="1" max="20" value={resampleStep} onChange={e=>setResampleStep(+e.target.value)}/></label>
                        <label className="inline-check">
                          <input type="checkbox" checked={spectrumSmoothing} onChange={(e)=>setSpectrumSmoothing(e.target.checked)} />
                          Savitzky–Golay 平滑
                        </label>
                        <label>
                          平滑窗口（点）
                          <input type="number" min="3" max="51" step="2" value={spectrumSmoothWindow} onChange={(e)=>setSpectrumSmoothWindow(Math.max(3,+e.target.value|1))} />
                        </label>
                        <label>
                          峰识别阈值 S/N
                          <input type="number" min="2" max="20" step="0.5" value={peakSnr} onChange={(e)=>setPeakSnr(+e.target.value)} />
                        </label>
                        <button type="button" onClick={()=>{const preset=mode==="xrd"?{w:5,s:3.5}:mode==="uvvis"?{w:11,s:4}:mode==="ftir"?{w:9,s:4}:{w:7,s:4};setSpectrumSmoothing(true);setSpectrumSmoothWindow(preset.w);setPeakSnr(preset.s)}}>应用当前谱图推荐参数</button>
                        <button type="button" onClick={()=>{setBaselineMode("none");setNormalizationMode("none");setResampleStep(1);setSpectrumSmoothing(false);setAssistClean(false);setSeriesYScales({});setSeriesYOffsets({})}}>恢复全部原始显示</button>
                      </>}
                      <label>
                        反应体系
                        <select
                          value={reactionSystem}
                          onChange={(e) => setReactionSystem(e.target.value)}
                        >
                          <option value="general">通用</option>
                          <option value="hmf-oxidation">HMF 氧化 → FDCA</option>
                          <option value="hmf-reduction">HMF 电还原</option>
                          <option value="cyclohexanone-oxime">
                            环己酮 → 环己酮肟
                          </option>
                        </select>
                      </label>
                    </div>
                    <div className="global-quality-gates">
                      <strong>全站计算质量门槛</strong>
                      <span>
                        积分：排序、区间端点插值、至少 2 个有效点；拟合：至少 3
                        个点、非零 X/Y 方差，并报告 R²、调整 R²、RMSE 与 95%
                        斜率区间。
                      </span>
                      <span>
                        定量：初始底物、体积、电荷和电子数必须为正；负浓度、无效分母、FE/产率异常不再静默显示为
                        0。
                      </span>
                      <span>
                        EIS：当前仅做趋势辅助，等效电路解释前仍须通过线性、因果、稳定与
                        Kramers–Kronig
                        一致性检查。XAS：需确认能量校准、边前/边后区间、扫描重复性与去毛刺记录。
                      </span>
                    </div>
                    <div className="reaction-guidance">
                      {reactionSystem === "hmf-oxidation" && (
                        <>
                          <strong>HMF 氧化判读建议</strong>
                          <span>
                            同时追踪 HMF、DFF、HMFCA、FFCA、FDCA；DFF/HMFCA
                            代表两条并行初始路径，FFCA 是共同后续中间体。
                          </span>
                          <span>
                            建议核对转化率、FDCA 产率/选择性、6 e⁻ 理论
                            FE、总碳摩尔数及各物种随时间/电位的连续性；碳平衡下降时警惕腐殖质、吸附或未识别副产物。
                          </span>
                        </>
                      )}
                      {reactionSystem === "hmf-reduction" && (
                        <>
                          <strong>HMF 电还原判读建议</strong>
                          <span>
                            至少同时定量 HMF、BHMF，并按体系检查
                            MFA、MF、DMF、2,5-己二酮等竞争产物。
                          </span>
                          <span>
                            结合电荷与析氢竞争复核电子平衡；阴极电位越负并不必然提高目标选择性，需比较目标产率、FE
                            与总碳平衡。
                          </span>
                        </>
                      )}
                      {reactionSystem === "cyclohexanone-oxime" && (
                        <>
                          <strong>环己酮肟判读建议</strong>
                          <span>
                            明确路线：硝酸盐/亚硝酸盐原位生成 NH₂OH，或两电子
                            ORR 原位生成 H₂O₂ 后氨肟化；不同路线不可混用电子数与
                            FE 定义。
                          </span>
                          <span>
                            同步追踪环己酮、肟、含氮源及 NH₂OH/H₂O₂
                            中间体；检查传质平台、电流密度依赖、底物平衡、N
                            平衡和电子到肟效率。
                          </span>
                        </>
                      )}
                      {reactionSystem === "general" && (
                        <>
                          <strong>通用质量控制</strong>
                          <span>
                            异常点仅在绘图副本中排除，原始数据不改写。建议先查看疑似坏点数量，再对照原始曲线、重复实验与仪器日志决定是否启用。
                          </span>
                        </>
                      )}
                    </div>
                    <div className="reading-controls">
                      <label>
                        起始点阈值（%）
                        <input
                          type="number"
                          min="1"
                          max="90"
                          value={analysisThreshold}
                          onChange={(e) =>
                            setAnalysisThreshold(+e.target.value)
                          }
                        />
                      </label>
                      <label>
                        指定 X 读数
                        <input
                          type="number"
                          step="any"
                          value={analysisX}
                          onChange={(e) => setAnalysisX(e.target.value)}
                          placeholder="可选"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          saveBlob(
                            new Blob(["\uFEFF" + readingCsv], {
                              type: "text/csv;charset=utf-8",
                            }),
                            "curve-reading-analysis.csv",
                            "科研辅助读图结果",
                          )
                        }
                      >
                        导出分析 CSV
                      </button>
                    </div>
                    <div className="reading-results">
                      {readingAnalysis.map((r: any) => (
                        <article key={r.name}>
                          <div className="reading-result-title">
                            <strong style={{ color: r.color }}>{r.name}</strong>
                            <b className={"quality quality-" + r.quality}>
                              可信度 {r.confidence}% · {r.quality}
                            </b>
                          </div>
                          <span>
                            数据点 {r.points} · 疑似坏点 {r.outlierCount ?? 0} ·
                            S/N ≈ {r.snr?.toFixed(2)} · 平滑窗 {r.smoothing}
                          </span>
                          {mode === "cv" && (
                            <>
                              <span>
                                Ea = {r.ea?.toPrecision(6)}；ia ={" "}
                                {r.ia?.toPrecision(6)}
                              </span>
                              <span>
                                Ec = {r.ec?.toPrecision(6)}；ic ={" "}
                                {r.ic?.toPrecision(6)}
                              </span>
                              <span>
                                ΔEp = {r.delta?.toPrecision(6)}；E½ ={" "}
                                {r.ehalf?.toPrecision(6)}
                              </span>
                            </>
                          )}
                          {mode === "lsv" && (
                            <>
                              <span>
                                Eonset（{analysisThreshold}% 幅度）={" "}
                                {r.onset10X?.toPrecision(6) ?? "未检出"}
                              </span>
                              <span>
                                Eonset（3σ 检出）={" "}
                                {r.onset3sX?.toPrecision(6) ?? "未检出"}
                              </span>
                              <span>
                                推荐 Eonset（较严格者）={" "}
                                {r.onsetX?.toPrecision(6) ?? "信号未超过噪声"}
                              </span>
                              <span>
                                E½（幅度中点）= {r.halfX?.toPrecision(6)}
                              </span>
                            </>
                          )}
                          {mode === "bode" && (
                            <>
                              <span>
                                主相角峰：X = {r.maxX?.toPrecision(6)}；Y ={" "}
                                {r.maxY?.toPrecision(6)}
                              </span>
                              <span>τ ≈ {r.tau?.toPrecision(6)} s</span>
                            </>
                          )}
                          <span>
                            稳健峰值：({r.peakX?.toPrecision(5)},{" "}
                            {r.peakY?.toPrecision(5)})
                          </span>
                          {[
                            "hplc",
                            "xrd",
                            "xps",
                            "raman",
                            "ftir",
                            "uvvis",
                            "nmr1d",
                            "thermal",
                            "general",
                            "calibration",
                          ].includes(mode) && r.detectedPeaks?.length > 0 && (
                            <details className="detected-peak-list">
                              <summary>
                                多峰识别结果（{r.detectedPeaks.length} 个）
                              </summary>
                              <div className="table-scroll">
                                <table>
                                  <thead>
                                    <tr>
                                      <th>序号</th>
                                      <th>峰位 X</th>
                                      <th>峰高</th>
                                      <th>半峰宽</th>
                                      <th>峰面积</th>
                                      <th>S/N</th>
                                      <th>可信度</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {r.detectedPeaks.map((p: any, i: number) => (
                                      <tr key={`${p.x}-${i}`}>
                                        <td>{i + 1}</td>
                                        <td>{p.x.toPrecision(7)}</td>
                                        <td>{p.height.toPrecision(6)}</td>
                                        <td>{p.width.toPrecision(6)}</td>
                                        <td>{p.area.toPrecision(7)}</td>
                                        <td>{p.snr.toFixed(2)}</td>
                                        <td>
                                          {p.confidence}%{p.review ? " · 复核" : ""}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </details>
                          )}
                          <span>
                            最大/最小：({r.maxX?.toPrecision(5)},{" "}
                            {r.maxY?.toPrecision(5)}) / (
                            {r.minX?.toPrecision(5)}, {r.minY?.toPrecision(5)})
                          </span>
                          <span>
                            基线 = {r.baseline?.toPrecision(6)}；校正积分 ={" "}
                            {r.area?.toPrecision(7)}
                          </span>
                          <span>
                            阈值起点（{analysisThreshold}% / ≥3σ）={" "}
                            {r.onsetX?.toPrecision(6) ?? "未检出"}
                          </span>
                          {r.readX !== undefined && (
                            <span>
                              指定点：X = {r.readX.toPrecision(6)}；Y ={" "}
                              {r.readY.toPrecision(6)}
                            </span>
                          )}
                        </article>
                      ))}
                    </div>
                  </section>
                </>
              ) : (
                <div className="empty">
                  No plot generated. Return to the data page and complete the
                  required input.
                </div>
              )}
            </section>
          </div>
          {resultCsv && (
            <section className="calculation-results">
              <div className="result-head">
                <div>
                  <h3>Calculation results</h3>
                  <p>
                    Results shown with the plotted figure and available for
                    reuse.
                  </p>
                </div>
                <div>
                  <button onClick={copyResults}>Copy results</button>
                  <button className="primary" onClick={exportResults}>
                    Export CSV
                  </button>
                </div>
              </div>
              {mode === "tafel" && (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Curve</th>
                        <th>Slope (mV dec⁻¹)</th>
                        <th>95% CI</th>
                        <th>R²</th>
                        <th>Adjusted R²</th>
                        <th>RMSE (V)</th>
                        <th>Points</th>
                        <th>log|j| range</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tafelAnalysis.map((a) => (
                        <tr key={a.name}>
                          <td>{a.name}</td>
                          <td>{a.slopeMvDec.toFixed(3)}</td>
                          <td>± {a.ci95MvDec.toFixed(3)}</td>
                          <td>{a.fit.r2.toFixed(6)}</td>
                          <td>{a.fit.adjustedR2.toFixed(6)}</td>
                          <td>{a.fit.rmse.toPrecision(5)}</td>
                          <td>{a.fitPoints.length}</td>
                          <td>
                            {a.fitLo.toFixed(4)} – {a.fitHi.toFixed(4)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {mode === "eqcm" && (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Curve</th>
                        <th>Final Δf (Hz)</th>
                        <th>Final Δm/A (μg cm⁻²)</th>
                        <th>Final Δm (μg)</th>
                        <th>Final X</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eqcmAnalysis.map((a) => (
                        <tr key={a.name}>
                          <td>{a.name}</td>
                          <td>{a.final?.df.toPrecision(7) ?? "-"}</td>
                          <td>{a.final?.massArea.toPrecision(7) ?? "-"}</td>
                          <td>{a.final?.mass.toPrecision(7) ?? "-"}</td>
                          <td>{a.final?.x.toPrecision(7) ?? "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {mode === "dems" && (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th>Baseline</th>
                        <th>Peak X</th>
                        <th>Peak signal</th>
                        <th>|Integrated signal|</th>
                      </tr>
                    </thead>
                    <tbody>
                      {demsAnalysis.map((a) => (
                        <tr key={a.name}>
                          <td>{a.name}</td>
                          <td>{a.baseline.toPrecision(7)}</td>
                          <td>{a.peak[0].toPrecision(7)}</td>
                          <td>{a.peak[1].toPrecision(7)}</td>
                          <td>{a.area.toPrecision(7)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(mode === "ca" || mode === "cp") && (
                <table>
                  <thead>
                    <tr>
                      <th>Region</th>
                      <th>Start</th>
                      <th>End</th>
                      <th>Charge (C)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(regions.length ? regions : [{ a: t0, b: t1 }]).map(
                      (r, i) => (
                        <tr key={i}>
                          <td>{i + 1}</td>
                          <td>{r.a}</td>
                          <td>{r.b}</td>
                          <td>
                            {(mode === "ca"
                              ? Math.abs(integrate(points, r.a, r.b))
                              : Math.abs(constantI * (r.b - r.a))
                            ).toPrecision(7)}
                          </td>
                        </tr>
                      ),
                    )}
                    <tr className="total-row">
                      <td colSpan={3}>Total charge</td>
                      <td>{charge.toPrecision(7)}</td>
                    </tr>
                  </tbody>
                </table>
              )}
              {mode === "calc" && (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Potential</th>
                        <th>Substrate</th>
                        <th>Product</th>
                        <th>Conversion %</th>
                        <th>Yield %</th>
                        <th>FE %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calcRows.map((r, i) => (
                        <tr key={i}>
                          <td>{r.time}</td>
                          <td>{r.potential}</td>
                          <td>{r.substrate}</td>
                          <td>{r.product}</td>
                          <td>{r.conversion.toFixed(3)}</td>
                          <td>{r.yield.toFixed(3)}</td>
                          <td>{r.fe.toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          {REFERENCE_INFO[mode] && (
            <details className="reference-info">
              <summary className="reference-head">
                <span>REFERENCE VALUES</span>
                <h3>{REFERENCE_INFO[mode].title}</h3>
                <p>展开查看绘图参考值与辅助判读信息</p>
              </summary>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {REFERENCE_INFO[mode].headers.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {REFERENCE_INFO[mode].rows.map((row, i) => (
                      <tr key={i}>
                        {row.map((v, j) => (
                          <td key={j}>{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="reference-note">{REFERENCE_INFO[mode].note}</p>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
