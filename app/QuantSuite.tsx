"use client";
import {
  ChangeEvent,
  PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { canvasPng, saveBlob, saveText } from "./download";
import QuantChromatogramPreview, { QuantTrace } from "./QuantChromatogramPreview";
type Row = {
  file: string;
  potential: number;
  code: number;
  concentration: number;
  area: number;
  rt: number;
};

function sampleIdentity(file: string) {
  const voltage = file.match(/(-?\d+(?:\.\d+)?)\s*V/i);
  if (!voltage) return null;
  const explicitTime = file.match(
    /V\s*[-_ ]*\s*(\d+(?:\.\d+)?)\s*(h(?:ours?)?|min(?:utes?)?)/i,
  );
  if (explicitTime) {
    const value = +explicitTime[1],
      minutes = /^h/i.test(explicitTime[2]) ? value * 60 : value;
    return { potential: +voltage[1], code: minutes / 30, minutes };
  }
  // One separator hyphen belongs to the file-name pattern (V-1 => code 1).
  // A second hyphen is the numeric sign (V--1 => code -1).
  const legacyCode = file.match(/V\s*[-_]\s*(-?\d+(?:\.\d+)?)/i);
  if (!legacyCode) return null;
  const code = +legacyCode[1];
  return { potential: +voltage[1], code, minutes: code * 30 };
}
type Analyte = { name: string; rows: Row[] };
type Note = { id: number; text: string; x: number; y: number; show: boolean };
type Meta = { role: string; z: number; show: boolean; order: number };
const F = 96485.33212,
  COLORS = [
    "#1769d2",
    "#ef4444",
    "#20a464",
    "#9b5de5",
    "#e68600",
    "#405675",
    "#00a3a3",
    "#d9468f",
    "#8a6d00",
    "#0f7b6c",
    "#7c4d3a",
    "#5b6ee1",
  ];
const seriesColor = (index: number) =>
  COLORS[index] ?? `hsl(${Math.round((index * 137.508) % 360)} 68% 40%)`;
const HMF_FDCA_METHOD = {
  name: "HMF electrooxidation to FDCA",
  wavelengthNm: 265,
  column: "C18 reversed-phase",
  mobilePhase: "Methanol / 5 mM ammonium formate = 30:70",
  isocratic: true,
  flowMlMin: 0.6,
  columnTempC: 40,
  sampleUl: 100,
  dilutedToUl: 1000,
  injectionUl: 10,
  initialHmfMm: 10,
  reactionVolumeMl: 10,
  electrolyte: "1 M KOH",
  reference: "Hg/HgO (1 M KOH)",
  potentialScale: "RHE",
  potentialMin: 1,
  potentialMax: 1.7,
  potentialStep: 0.1,
  peakOrder: ["HMF", "HMFCA", "DFF", "FFCA", "FDCA"],
  electrons: { HMF: 0, DFF: 2, HMFCA: 2, FFCA: 4, FDCA: 6 },
} as const;
async function readFile(f: File) {
  const b = await f.arrayBuffer(),
    u = new TextDecoder("utf-8").decode(b);
  if ((u.match(/\uFFFD/g) || []).length < 3) return u;
  try {
    return new TextDecoder("gb18030").decode(b);
  } catch {
    return u;
  }
}
function parseAll(text: string): Analyte[] {
  const lines = text.replace(/\r/g, "").split("\n"),
    tab = (v: string) => v.split("\t").map((x) => x.trim()),
    out: Analyte[] = [];
  for (let i = 0; i < lines.length; i++) {
    const n = tab(lines[i]);
    if (n[0].toLowerCase() !== "name" || !n[1]) continue;
    const name = n[1];
    let h = -1;
    for (let j = i + 1; j < lines.length && j < i + 15; j++)
      if (
        lines[j].includes("\u6570\u636e\u6587\u4ef6\u540d") &&
        lines[j].includes("\u6d53\u5ea6")
      ) {
        h = j;
        break;
      }
    if (h < 0) continue;
    const hd = tab(lines[h]),
      fi = hd.indexOf("\u6570\u636e\u6587\u4ef6\u540d"),
      ci = hd.indexOf("\u6d53\u5ea6"),
      ai = hd.indexOf("\u9762\u79ef"),
      ri = hd.indexOf("\u4fdd\u7559\u65f6\u95f4"),
      rows: Row[] = [];
    for (let j = h + 1; j < lines.length; j++) {
      const q = tab(lines[j]);
      if (q[0].toLowerCase() === "name") break;
      const file = q[fi] || "",
        identity = sampleIdentity(file);
      if (!identity) continue;
      const c = Number(q[ci]),
        a = Number(q[ai]),
        rt = Number(q[ri]);
      rows.push({
        file,
        potential: identity.potential,
        code: identity.code,
        concentration: Number.isFinite(c) ? c : 0,
        area: Number.isFinite(a) ? a : 0,
        rt: Number.isFinite(rt) ? rt : 0,
      });
    }
    if (rows.length) out.push({ name, rows });
    i = Math.max(i, h);
  }
  return out;
}
function ChargePreview({
  points,
  times,
}: {
  points: [number, number][];
  times: number[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || points.length < 2) return;
    const W = 900,
      H = 240,
      dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    const L = 132,
      R = 25,
      T = 20,
      B = 48,
      x0 = 0,
      x1 = Math.max(...points.map((p) => p[0]), ...times.map((t) => t * 60)),
      y0 = Math.min(...points.map((p) => p[1])),
      y1 = Math.max(...points.map((p) => p[1])),
      sx = (x: number) => L + (x / (x1 || 1)) * (W - L - R),
      sy = (y: number) => T + ((y1 - y) / (y1 - y0 || 1)) * (H - T - B);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    times
      .filter((t) => t > 0)
      .forEach((t, i) => {
        g.fillStyle = i % 2 ? "rgba(8,124,145,.035)" : "rgba(8,124,145,.07)";
        const a = times[i - 1] ?? 0;
        g.fillRect(sx(a * 60), T, sx(t * 60) - sx(a * 60), H - T - B);
        g.strokeStyle = "#80aeb8";
        g.setLineDash([5, 5]);
        g.beginPath();
        g.moveTo(sx(t * 60), T);
        g.lineTo(sx(t * 60), H - B);
        g.stroke();
      });
    g.setLineDash([]);
    g.strokeStyle = "#1769d2";
    g.lineWidth = 2;
    g.beginPath();
    points.forEach((p, i) =>
      i ? g.lineTo(sx(p[0]), sy(p[1])) : g.moveTo(sx(p[0]), sy(p[1])),
    );
    g.stroke();
    g.strokeStyle = "#111";
    g.lineWidth = 1.5;
    g.strokeRect(L, T, W - L - R, H - T - B);
    g.fillStyle = "#111";
    g.font = "12px Arial";
    Array.from({ length: 5 }, (_, i) => y0 + ((y1 - y0) * i) / 4).forEach(
      (v) => {
        const y = sy(v);
        g.beginPath();
        g.moveTo(L - 6, y);
        g.lineTo(L, y);
        g.stroke();
        g.textAlign = "right";
        g.textBaseline = "middle";
        g.fillText(v.toFixed(6).replace(/\.?0+$/, ""), L - 10, y);
      },
    );
    g.font = "14px Arial";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    times.forEach((t) => g.fillText(t + " min", sx(t * 60), H - 20));
    g.save();
    g.translate(24, T + (H - T - B) / 2);
    g.rotate(-Math.PI / 2);
    g.fillText("Current (A)", 0, 0);
    g.restore();
    g.fillText("Time / integration interval", L + (W - L - R) / 2, H - 2);
  }, [points, times]);
  const clearQuant=()=>{if(!confirm("清空 HPLC 定量工作区全部数据和绘图设置？"))return;setItems([]);setPaste("");setMeta({});setTimes({});setCharges({});setChargeBatch({});setLinkedCurrent({});setChargeCurves({});setReady(false);setMessage("");setNotes([]);setPanelCfg({});setLegendPos({})};
  const saveQuant=async()=>{const project={items,meta,times,charges,chargeBatch,linkedCurrent,chargeCurves,volume,potential,view,metrics,notes,canvasPreset,customW,panelH,quality,combinePercent,panelCfg,legendPos};if(await saveText(JSON.stringify(project,null,2),`HPLC-定量-${Date.now()}.sciplot.json`,"application/json;charset=utf-8","SciPlot project"))localStorage.setItem("sciplot-quant-workspace",JSON.stringify(project))};
  const openQuant=()=>{try{const s=JSON.parse(localStorage.getItem("sciplot-quant-workspace")||"null");if(!s)return;setItems(s.items||[]);setMeta(s.meta||{});setTimes(s.times||{});setCharges(s.charges||{});setChargeBatch(s.chargeBatch||{});setLinkedCurrent(s.linkedCurrent||{});setChargeCurves(s.chargeCurves||{});setVolume(s.volume||10);setPotential(s.potential||0);setView(s.view||"time");setMetrics(s.metrics||{conc:true,fe:false,conv:false,yield:false});setNotes(s.notes||[]);setPanelCfg(s.panelCfg||{});setLegendPos(s.legendPos||{});setReady(!!s.items?.length);setMessage("已恢复保存的定量项目")}catch{setMessage("项目恢复失败")}};
  return (
    <div className="charge-preview">
      <strong>CA 电流–时间与 0–t 积分区间预览</strong>
      <canvas ref={ref} />
    </div>
  );
}
export default function QuantSuite({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<Analyte[]>([]),
    [ignoredCodes, setIgnoredCodes] = useState<number[]>([]),
    [paste, setPaste] = useState(""),
    [meta, setMeta] = useState<Record<string, Meta>>({}),
    [times, setTimes] = useState<Record<string, number>>({}),
    [charges, setCharges] = useState<Record<string, number>>({}),
    [chargeBatch, setChargeBatch] = useState<Record<string, string>>({}),
    [linkedCurrent, setLinkedCurrent] = useState<Record<string, number>>({}),
    [chargeCurves, setChargeCurves] = useState<
      Record<string, [number, number][]>
    >({}),
    [volume, setVolume] = useState(10),
    [potential, setPotential] = useState(0),
    [view, setView] = useState<"time" | "final">("time"),
    [metrics, setMetrics] = useState({
      conc: true,
      fe: false,
      conv: false,
      yield: false,
    }),
    [ready, setReady] = useState(false),
    [message, setMessage] = useState(""),
    [notes, setNotes] = useState<Note[]>([]),
    [noteText, setNoteText] = useState(""),
    [canvasPreset, setCanvasPreset] = useState("1500x650"),
    [customW, setCustomW] = useState(1500),
    [panelH, setPanelH] = useState(650),
    [quality, setQuality] = useState(2),
    [combinePercent, setCombinePercent] = useState(false),
    [applyNotice, setApplyNotice] = useState(""),
    [calibrationCurves, setCalibrationCurves] = useState<Record<string,{name:string;slope:number;intercept:number;r2:number;min:number;max:number;extrapolation:number}>>({}),
    [xMin, setXMin] = useState(""),
    [xMax, setXMax] = useState(""),
    [yMin, setYMin] = useState(""),
    [yMax, setYMax] = useState(""),
    [xTickStep, setXTickStep] = useState(""),
    [yTickStep, setYTickStep] = useState(""),
    [convStyle, setConvStyle] = useState<"bar" | "line" | "point" | "scatter">(
      "bar",
    ),
    [panelCfg, setPanelCfg] = useState<
      Record<
        string,
        {
          xMin: string;
          xMax: string;
          yMin: string;
          yMax: string;
          xTick: string;
          yTick: string;
          style: "bar" | "line" | "point" | "scatter";
          yLabel: string;
          showLegend: boolean;
          hidden: string[];
          legendHidden?: string[];
          legendScale?: number;
          legendColumns?: number;
          legendSymbol?: "line" | "point";
        }
      >
    >({}),
    [legendPos, setLegendPos] = useState<
      Record<string, { x: number; y: number }>
    >({});
  const canvas = useRef<HTMLCanvasElement>(null),
    noteHits = useRef<
      { id: number; x: number; y: number; w: number; h: number }[]
    >([]),
    noteDrag = useRef<number | null>(null),
    legendHits = useRef<
      { metric: string; x: number; y: number; w: number; h: number }[]
    >([]),
    legendDrag = useRef<string | null>(null);
  useEffect(() => {
    globalThis.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    const read=()=>{try{setCalibrationCurves(JSON.parse(localStorage.getItem("hplc-calibration-curves")||"{}"))}catch{setCalibrationCurves({})}};read();globalThis.addEventListener("hplc-calibration-updated",read);return()=>globalThis.removeEventListener("hplc-calibration-updated",read);
  }, []);
  function applyCalibration(){if(!items.length){setMessage("尚无可计算的峰面积。请先上传定量报告，或在下方上传带命名峰表的 LabSolutions 原始 TXT。");return}let changed=0;const next=items.map(a=>{const k=a.name.normalize("NFKC").replace(/[^a-z0-9]/gi,"").toUpperCase(),c=calibrationCurves[k];if(!c||!Number.isFinite(c.slope)||Math.abs(c.slope)<1e-30)return a;return{...a,rows:a.rows.map(r=>{if(!Number.isFinite(r.area))return r;changed++;return{...r,concentration:(r.area-c.intercept)/c.slope}})}});setItems(next);setMessage(changed?`已用标准曲线更新 ${changed} 条峰面积对应浓度，并联动重算转化率、产率、选择性和 FE。`:"没有匹配到可换算的物质。请检查峰名称是否与标准曲线一致，以及报告中是否包含峰面积。")} 
  function ingestRawChromatograms(traces:QuantTrace[]){const grouped=new Map<string,Row[]>(),missing=new Set<string>();for(const t of traces){const identity=sampleIdentity(t.name),potential=identity?.potential??0,code=identity?.code??0;for(const p of t.peaks){const k=p.name.normalize("NFKC").replace(/[^a-z0-9]/gi,"").toUpperCase(),curve=calibrationCurves[k],concentration=curve&&Number.isFinite(curve.slope)&&Math.abs(curve.slope)>1e-30?(p.area-curve.intercept)/curve.slope:NaN;if(!curve)missing.add(p.name);const rows=grouped.get(p.name)||[];rows.push({file:t.name,potential,code,concentration,area:p.area,rt:p.rt});grouped.set(p.name,rows)}}const parsed=[...grouped].map(([name,rows])=>({name,rows}));applyParsed(parsed);const peaks=parsed.reduce((n,a)=>n+a.rows.length,0),matched=parsed.reduce((n,a)=>n+a.rows.filter(r=>Number.isFinite(r.concentration)).length,0);setMessage(!peaks?"原始 TXT 没有命名峰表，无法联动计算；请先在标准曲线工作区完成峰归属。":`已从 ${traces.length} 份原始色谱读取 ${peaks} 个峰，${matched} 个已按标准曲线换算浓度并联动计算。${missing.size?` 缺少标曲：${[...missing].join("、")}。`:""}`)}
  function applyParsed(a: Analyte[]) {
    const merged = new Map<string, Analyte>();
    a.forEach((x) => {
      const key = x.name
          .normalize("NFKC")
          .replaceAll(" ", "")
          .replaceAll(String.fromCharCode(9), "")
          .toUpperCase(),
        prev = merged.get(key),
        rows = [...(prev?.rows || []), ...x.rows],
        unique = [
          ...new Map(
            rows.map((r) => [
              r.file.trim().toLowerCase() + "|" + r.potential + "|" + r.code,
              r,
            ]),
          ).values(),
        ];
      merged.set(key, { name: prev?.name || x.name.trim(), rows: unique });
    });
    a = [...merged.values()];
    setItems(a);
    if (!a.length) {
      setMessage(
        "No analyte sections recognized. Check that the report contains Name, data file name and concentration columns.",
      );
      return;
    }
    setMessage(
      "Recognized and merged " +
        a.length +
        " analyte(s), " +
        a.reduce((n, x) => n + x.rows.length, 0) +
        " unique quantitative records.",
    );
    setMeta(
      Object.fromEntries(
        a.map((x, i) => {
          const n = x.name.toUpperCase(),
            rank: Record<string, number> = {
              HMF: 0,
              HMFCA: 1,
              DFF: 2,
              FFCA: 3,
              FDCA: 4,
            },
            order = rank[n] ?? 10 + i;
          return [
            x.name,
            n === "HMF"
              ? { role: "substrate", z: 0, show: true, order }
              : n === "DFF" || n === "HMFCA"
                ? { role: "intermediate", z: 2, show: true, order }
                : n === "FFCA"
                  ? { role: "intermediate", z: 4, show: true, order }
                  : n === "FDCA"
                    ? { role: "product", z: 6, show: true, order }
                    : { role: "byproduct", z: 2, show: true, order },
          ];
        }),
      ),
    );
    const codes = [...new Set(a.flatMap((x) => x.rows.map((r) => r.code)))];
    setTimes(
      Object.fromEntries(codes.map((c) => [String(c), Math.max(0, c * 30)])),
    );
    setIgnoredCodes([]);
    const ps = [...new Set(a.flatMap((x) => x.rows.map((r) => r.potential)))];
    setPotential(ps[0] || 0);
    setReady(false);
  }
  function load(text: string) {
    applyParsed(parseAll(text));
  }
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const fs = [...(e.target.files || [])],
      all: Analyte[] = [];
    setMessage("Reading file...");
    try {
      for (const f of fs) all.push(...parseAll(await readFile(f)));
      applyParsed(all);
    } catch (err) {
      setItems([]);
      setMessage(
        "Could not read this report: " +
          (err instanceof Error ? err.message : "unknown format"),
      );
    }
  }
  const orderedItems = useMemo(
    () =>
      [...items].sort(
        (a, b) => (meta[a.name]?.order ?? 999) - (meta[b.name]?.order ?? 999),
      ),
    [items, meta],
  );
  function moveAnalyte(name: string, dir: -1 | 1) {
    const list = [...orderedItems],
      i = list.findIndex((a) => a.name === name),
      j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const a = list[i].name,
      b = list[j].name,
      oa = meta[a]?.order ?? i,
      ob = meta[b]?.order ?? j;
    setMeta((m) => ({
      ...m,
      [a]: { ...m[a], order: ob },
      [b]: { ...m[b], order: oa },
    }));
  }
  const potentials = useMemo(
      () =>
        [...new Set(items.flatMap((a) => a.rows.map((r) => r.potential)))].sort(
          (a, b) => a - b,
        ),
      [items],
    ),
    allCodes = useMemo(
      () =>
        [...new Set(items.flatMap((a) => a.rows.map((r) => r.code)))].sort(
          (a, b) => a - b,
        ),
      [items],
    ),
    codes = useMemo(
      () => allCodes.filter((c) => !ignoredCodes.includes(c)),
      [allCodes, ignoredCodes],
    );
  const calc = (a: Analyte, r: Row) => {
    const initial = (x: Analyte, p: number) =>
        x.rows.find(
          (v) => v.potential === p && v.code === 0 && codes.includes(v.code),
        ) ||
        x.rows
          .filter((v) => v.potential === p && codes.includes(v.code))
          .sort(
            (u, v) =>
              (times[String(u.code)] ?? u.code) -
              (times[String(v.code)] ?? v.code),
          )[0],
      a0 = initial(a, r.potential)?.concentration || 0,
      q = charges[String(r.potential) + "|" + String(r.code)] || 0,
      z = meta[a.name]?.z || 0,
      role = meta[a.name]?.role,
      substrate = items.find((x) => meta[x.name]?.role === "substrate"),
      s0 = substrate ? initial(substrate, r.potential)?.concentration || 0 : 0,
      products = items.filter((x) => meta[x.name]?.role !== "substrate"),
      delta = Math.max(0, r.concentration - a0),
      totalDelta = products.reduce((sum, x) => {
        const now =
            x.rows.find((v) => v.potential === r.potential && v.code === r.code)
              ?.concentration || 0,
          base = initial(x, r.potential)?.concentration || 0;
        return sum + Math.max(0, now - base);
      }, 0);
    return {
      time: times[String(r.code)] ?? r.code,
      conversion:
        role === "substrate" && a0
          ? Math.max(0, Math.min(100, ((a0 - r.concentration) / a0) * 100))
          : 0,
      fe:
        role !== "substrate" && q
          ? ((delta * volume * 1e-6 * z * F) / q) * 100
          : 0,
      selectivity:
        role !== "substrate" && totalDelta ? (delta / totalDelta) * 100 : 0,
      yield: role !== "substrate" && s0 ? (delta / s0) * 100 : 0,
    };
  };
  const panels = useMemo(
      () =>
        Object.entries(metrics)
          .filter(([, v]) => v)
          .map(([k]) => k),
      [metrics],
    ),
    drawPanels = useMemo(() => {
      if (!combinePercent) return panels;
      const hasConc = panels.includes("conc"),
        hasPercent = panels.some((k) => k !== "conc");
      return [
        ...(hasConc ? ["conc"] : []),
        ...(hasPercent ? ["combined"] : []),
      ];
    }, [panels, combinePercent]);
  function chargeTimeCodes(time: number) {
    return codes.filter((c) => (times[String(c)] ?? c) === time);
  }
  function setChargeAtTime(p: number, time: number, value: number) {
    setCharges((q) => {
      const n = { ...q };
      chargeTimeCodes(time).forEach((c) => (n[p + "|" + c] = value));
      return n;
    });
  }
  function numericTokens(line: string) {
    return line
      .replaceAll(",", " ")
      .replaceAll(String.fromCharCode(9), " ")
      .split(" ")
      .filter(Boolean)
      .map(Number)
      .filter(Number.isFinite);
  }
  function importChargeGroup(p: number) {
    const text = chargeBatch[String(p)] || "",
      lines = text
        .split(String.fromCharCode(10))
        .map((x) => x.trim())
        .filter(Boolean),
      uniqueTimes = [...new Set(codes.map((c) => times[String(c)] ?? c))].sort(
        (a, b) => a - b,
      );
    let imported = 0;
    lines.forEach((line, i) => {
      if (line.toLowerCase().startsWith("total")) return;
      const nums = numericTokens(line);
      if (!nums.length) return;
      let time: number | undefined, value: number | undefined;
      if (nums.length >= 4) {
        time = nums[2] / 60;
        value = nums[3];
      } else if (nums.length >= 2) {
        time = nums[0];
        value = nums.at(-1);
      } else {
        time = uniqueTimes[i];
        value = nums[0];
      }
      if (
        Number.isFinite(time) &&
        Number.isFinite(value) &&
        chargeTimeCodes(time!).length
      ) {
        setChargeAtTime(p, time!, value!);
        imported++;
      }
    });
    setMessage(
      imported
        ? "已批量导入 " + p + " V 的 " + imported + " 个累计电荷量（0–t）。"
        : "未找到与当前时间点匹配的电荷量；请检查 End 秒数或时间映射。",
    );
  }
  async function importCACharge(p: number, f?: File) {
    if (!f) return;
    const text = await readFile(f),
      lines = text
        .replaceAll(String.fromCharCode(13), "")
        .split(String.fromCharCode(10)),
      tokens = lines.map((line) =>
        line
          .replaceAll(",", " ")
          .replaceAll(String.fromCharCode(9), " ")
          .split(" ")
          .filter(Boolean),
      ),
      hi = tokens.findIndex(
        (ts) =>
          ts.some(
            (x) => x.toLowerCase() === "time" || x.toLowerCase() === "t",
          ) && ts.some((x) => ["im", "i", "current"].includes(x.toLowerCase())),
      );
    let pts: [number, number][] = [];
    if (hi >= 0) {
      const h = tokens[hi].map((x) => x.toLowerCase()),
        ti = h.findIndex((x) => x === "time" || x === "t"),
        ci = h.findIndex((x) => x === "im" || x === "i" || x === "current");
      pts = tokens
        .slice(hi + 1)
        .map((ts) => [Number(ts[ti]), Number(ts[ci])] as [number, number])
        .filter((v) => Number.isFinite(v[0]) && Number.isFinite(v[1]));
    } else
      pts = lines
        .map(numericTokens)
        .filter((v) => v.length >= 2)
        .map((v) => [v[0], v[1]] as [number, number]);
    pts.sort((a, b) => a[0] - b[0]);
    const origin = pts.find((v) => v[0] >= 0)?.[0] ?? pts[0]?.[0] ?? 0;
    pts = pts
      .filter((v) => v[0] >= origin)
      .map((v) => [v[0] - origin, v[1]] as [number, number]);
    setChargeCurves((v) => ({ ...v, [String(p)]: pts }));
    const uniqueTimes = [
        ...new Set(codes.map((c) => times[String(c)] ?? c)),
      ].sort((a, b) => a - b),
      next = { ...charges };
    uniqueTimes.forEach((min) => {
      const end = min * 60;
      let q = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1],
          b = pts[i];
        if (a[0] >= end) break;
        const t2 = Math.min(b[0], end),
          frac = (t2 - a[0]) / (b[0] - a[0] || 1),
          i2 = a[1] + (b[1] - a[1]) * frac;
        q += ((a[1] + i2) / 2) * Math.max(0, t2 - a[0]);
        if (b[0] >= end) break;
      }
      chargeTimeCodes(min).forEach((c) => (next[p + "|" + c] = Math.abs(q)));
    });
    setCharges(next);
    setMessage("已积分并填入 " + p + " V 的计时电流电荷量。");
  }
  function fillCPCharge(p: number) {
    const current = linkedCurrent[String(p)] || 0,
      next = { ...charges };
    [...new Set(codes.map((c) => times[String(c)] ?? c))].forEach((min) =>
      chargeTimeCodes(min).forEach(
        (c) => (next[p + "|" + c] = Math.abs(current) * min * 60),
      ),
    );
    setCharges(next);
    setMessage("已按恒电流自动填入 " + p + " V 的计时电位电荷量。");
  }
  function applySeriesToAll(sourceMetric: string) {
    const hidden = [...(panelCfg[sourceMetric]?.hidden || [])],
      targets = [...new Set([...panels, ...drawPanels])];
    setPanelCfg((o) =>
      Object.fromEntries(
        targets.map((k) => [
          k,
          {
            xMin: o[k]?.xMin ?? xMin,
            xMax: o[k]?.xMax ?? xMax,
            yMin: o[k]?.yMin ?? yMin,
            yMax: o[k]?.yMax ?? yMax,
            xTick: o[k]?.xTick ?? xTickStep,
            yTick: o[k]?.yTick ?? yTickStep,
            style: o[k]?.style ?? (k === "conc" ? "point" : convStyle),
            yLabel: o[k]?.yLabel ?? "",
            showLegend: o[k]?.showLegend ?? true,
            legendScale: o[k]?.legendScale ?? 100,
            legendColumns: o[k]?.legendColumns ?? 0,
            legendSymbol: o[k]?.legendSymbol ?? "line",
            hidden: [...hidden],
          },
        ]),
      ),
    );
    setApplyNotice("已将曲线显示选择应用到全部图");
  }
  const wideRows = useMemo(
    () =>
      potentials.flatMap((p) =>
        codes.map((code) => {
          const cells = orderedItems.map((a) => {
              const row = a.rows.find(
                  (r) => r.potential === p && r.code === code,
                ),
                v = row ? calc(a, row) : null;
              return {
                name: a.name,
                role: meta[a.name]?.role || "",
                concentration: row?.concentration || 0,
                conversion: v?.conversion || 0,
                fe: v?.fe || 0,
                selectivity: v?.selectivity || 0,
                yield: v?.yield || 0,
              };
            }),
            charge = charges[String(p) + "|" + String(code)] || 0,
            totalFe = cells
              .filter((x) => x.role !== "substrate")
              .reduce((q, x) => q + x.fe, 0);
          return {
            potential: p,
            code,
            time: times[String(code)] ?? code,
            cells,
            charge,
            totalFe,
          };
        }),
      ),
    [potentials, codes, orderedItems, meta, times, charges, volume],
  );
  useEffect(() => {
    if (!ready || !canvas.current) return;
    const c = canvas.current,
      W = customW,
      H = Math.max(panelH, drawPanels.length * panelH),
      displayWidth = c.parentElement?.clientWidth || W,
      renderScale = Math.max(
        1,
        quality,
        Math.min(3, ((globalThis.devicePixelRatio || 1) * displayWidth) / W),
      );
    c.width = Math.round(W * renderScale);
    c.height = Math.round(H * renderScale);
    c.dataset.scale = String(renderScale);
    const g = c.getContext("2d")!;
    g.scale(renderScale, renderScale);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    legendHits.current = [];
    const shown = orderedItems.filter((a) => meta[a.name]?.show);
    drawPanels.forEach((metric, pi) => {
      const top = 45 + pi * panelH,
        L = 175,
        R = 55,
        B = 105,
        pw = W - L - R,
        ph = Math.max(260, panelH - 165),
        cfg = panelCfg[metric],
        pXMin = cfg?.xMin ?? xMin,
        pXMax = cfg?.xMax ?? xMax,
        pYMin = cfg?.yMin ?? yMin,
        pYMax = cfg?.yMax ?? yMax,
        pXTick = cfg?.xTick ?? xTickStep,
        pYTick = cfg?.yTick ?? yTickStep,
        metricKeys =
          metric === "combined" ? panels.filter((k) => k !== "conc") : [metric],
        series = metricKeys.flatMap((mk, mi) => {
          const metricItems = (
            mk === "conv"
              ? shown.filter((a) => meta[a.name]?.role === "substrate")
              : mk === "fe" || mk === "yield"
                ? shown.filter((a) => meta[a.name]?.role !== "substrate")
                : shown
          ).filter((a) => !cfg?.hidden?.includes(a.name));
          return metricItems.map((a, si) => {
            let pts: [number, number][] = [];
            if (view === "time")
              pts = a.rows
                .filter(
                  (r) => r.potential === potential && codes.includes(r.code),
                )
                .map((r) => {
                  const v = calc(a, r);
                  return [
                    v.time,
                    mk === "conc"
                      ? r.concentration
                      : mk === "fe"
                        ? v.fe
                        : mk === "yield"
                          ? v.yield
                          : v.conversion,
                  ];
                })
                .sort((x, y) => x[0] - y[0]);
            else
              pts = potentials.map((p) => {
                const rs = a.rows
                    .filter((r) => r.potential === p && codes.includes(r.code))
                    .sort(
                      (x, y) =>
                        (times[String(x.code)] ?? x.code) -
                        (times[String(y.code)] ?? y.code),
                    ),
                  r = rs.at(-1);
                if (!r) return [p, 0];
                const v = calc(a, r);
                return [
                  p,
                  mk === "conc"
                    ? r.concentration
                    : mk === "fe"
                      ? v.fe
                      : mk === "yield"
                        ? v.yield
                        : v.conversion,
                ];
              });
            const metricName =
              mk === "fe"
                ? "FE"
                : mk === "yield"
                  ? "Yield"
                  : mk === "conv"
                    ? "Conversion"
                    : "Concentration";
            return {
              name:
                metric === "combined" ? a.name + " · " + metricName : a.name,
              color: seriesColor(mi * orderedItems.length + si),
              pts,
            };
          });
        });
      const all = series.flatMap((s) => s.pts),
        activeStyle = cfg?.style ?? (metric === "conc" ? "point" : convStyle),
        uniqueX = [...new Set(all.map((p) => p[0]))].sort((a, b) => a - b),
        autoXStep =
          uniqueX.length > 1
            ? Math.min(
                ...uniqueX
                  .slice(1)
                  .map((v, i) => v - uniqueX[i])
                  .filter((v) => v > 0),
              )
            : 0;
      let x0 = all.length ? Math.min(...all.map((p) => p[0])) : 0,
        x1 = all.length ? Math.max(...all.map((p) => p[0])) : 1,
        y0 = Math.min(0, ...all.map((p) => p[1])),
        y1 = Math.max(
          metric === "conv" || metric === "combined" ? 100 : 1,
          ...all.map((p) => p[1]),
        );
      if (x0 === x1) {
        x0 -= 0.5;
        x1 += 0.5;
      } else if (activeStyle === "bar" && autoXStep > 0) {
        x0 -= autoXStep * 0.6;
        x1 += autoXStep * 0.6;
      } else {
        const pad = (x1 - x0) * 0.05;
        x0 -= pad;
        x1 += pad;
      }
      y1 *= metric === "conv" || metric === "combined" ? 1 : 1.12;
      if (pXMin !== "" && Number.isFinite(+pXMin)) x0 = +pXMin;
      if (pXMax !== "" && Number.isFinite(+pXMax)) x1 = +pXMax;
      if (pYMin !== "" && Number.isFinite(+pYMin)) y0 = +pYMin;
      if (pYMax !== "" && Number.isFinite(+pYMax)) y1 = +pYMax;
      const sx = (x: number) => L + ((x - x0) / (x1 - x0)) * pw,
        sy = (y: number) => top + ph - ((y - y0) / (y1 - y0)) * ph;
      g.strokeStyle = "#111";
      g.lineWidth = 3;
      g.strokeRect(L, top, pw, ph);
      g.font = "22px Arial";
      g.fillStyle = "#111";
      const effectiveXTick =
          +pXTick > 0
            ? +pXTick
            : activeStyle === "bar" && view === "time"
              ? autoXStep
              : 0,
        xv =
          activeStyle === "bar" || (+pXTick <= 0 && uniqueX.length <= 15)
            ? uniqueX
            : effectiveXTick > 0
              ? Array.from(
                  {
                    length: Math.min(
                      61,
                      Math.floor((x1 - x0) / effectiveXTick) + 1,
                    ),
                  },
                  (_, i) =>
                    Math.ceil(x0 / effectiveXTick) * effectiveXTick +
                    i * effectiveXTick,
                ).filter((v) => v <= x1)
              : Array.from({ length: 6 }, (_, i) => x0 + ((x1 - x0) * i) / 5),
        yv =
          +pYTick > 0
            ? Array.from(
                { length: Math.min(61, Math.floor((y1 - y0) / +pYTick) + 1) },
                (_, i) => Math.ceil(y0 / +pYTick) * +pYTick + i * +pYTick,
              ).filter((v) => v <= y1)
            : Array.from({ length: 6 }, (_, i) => y0 + ((y1 - y0) * i) / 5);
      xv.forEach((v) => {
        const x = sx(v);
        g.beginPath();
        g.moveTo(x, top + ph);
        g.lineTo(x, top + ph + 10);
        g.stroke();
        g.textAlign = "center";
        g.fillText(v.toFixed(2).replace(/\.00$/, ""), x, top + ph + 35);
      });
      yv.forEach((v) => {
        const y = sy(v);
        g.beginPath();
        g.moveTo(L - 10, y);
        g.lineTo(L, y);
        g.stroke();
        g.textAlign = "right";
        g.fillText(v.toFixed(2).replace(/\.00$/, ""), L - 18, y + 7);
      });
      g.save();
      g.beginPath();
      g.rect(L, top, pw, ph);
      g.clip();
      series.forEach((s, si) => {
        if (activeStyle !== "bar") {
          const st = activeStyle;
          if (st === "line" || st === "point") {
            g.strokeStyle = s.color;
            g.lineWidth = 3;
            g.beginPath();
            s.pts.forEach((p, i) =>
              i ? g.lineTo(sx(p[0]), sy(p[1])) : g.moveTo(sx(p[0]), sy(p[1])),
            );
            g.stroke();
          }
          if (st === "point" || st === "scatter") {
            g.fillStyle = s.color;
            s.pts.forEach((p) => {
              g.beginPath();
              g.arc(sx(p[0]), sy(p[1]), 7, 0, Math.PI * 2);
              g.fill();
              g.strokeStyle = "#fff";
              g.lineWidth = 2;
              g.stroke();
            });
          }
        } else {
          const xs = [...new Set(all.map((p) => p[0]))],
            bw = Math.min(
              46,
              pw / Math.max(1, xs.length * (series.length + 1)),
            );
          g.fillStyle = s.color;
          s.pts.forEach((p) => {
            const present = series.filter((q) =>
                q.pts.some((v) => v[0] === p[0]),
              ),
              li = present.findIndex((q) => q === s),
              x = sx(p[0]) + (li - (present.length - 1) / 2) * bw;
            g.fillRect(
              x - bw * 0.42,
              sy(p[1]),
              bw * 0.84,
              Math.max(0, sy(0) - sy(p[1])),
            );
          });
        }
      });
      const legendSeries = series.filter(
        (s) => !cfg?.legendHidden?.includes(s.name),
      );
      if (cfg?.showLegend !== false && legendSeries.length) {
        const legendScale = Math.max(0.4, Math.min(2.5, (cfg?.legendScale ?? 100) / 100)),
          fontSize = 21 * legendScale,
          rowHeight = 30 * legendScale,
          symbolWidth = 48 * legendScale;
        g.font = `700 ${fontSize}px Arial`;
        const pos = legendPos[metric] || { x: 0.98, y: 0.04 },
          maxRows = Math.max(1, Math.floor((ph - 36) / rowHeight)),
          requestedColumns = Math.max(0, Math.round(cfg?.legendColumns ?? 0)),
          columns = requestedColumns
            ? Math.min(legendSeries.length, requestedColumns)
            : Math.ceil(legendSeries.length / maxRows),
          rows = Math.ceil(legendSeries.length / columns),
          textWidth = Math.max(
            120 * legendScale,
            ...legendSeries.map((s) => g.measureText(s.name).width),
          ),
          columnWidth = textWidth + symbolWidth + 30 * legendScale,
          lw = columns * columnWidth + 20 * legendScale,
          lh = rows * rowHeight + 20 * legendScale,
          lx = Math.max(L + 8, Math.min(L + pw - lw - 8, L + pos.x * pw)),
          ly = Math.max(top + 8, Math.min(top + ph - lh - 8, top + pos.y * ph));
        g.fillStyle = "rgba(255,255,255,.97)";
        g.fillRect(lx - 10, ly - 8, lw, lh);
        g.strokeStyle = "rgba(148,163,184,.45)";
        g.lineWidth = 1;
        g.strokeRect(lx - 10, ly - 8, lw, lh);
        legendSeries.forEach((s, si) => {
          const column = Math.floor(si / rows),
            row = si % rows,
            xx = lx + column * columnWidth,
            yy = ly + 20 * legendScale + row * rowHeight;
          g.strokeStyle = s.color;
          g.fillStyle = s.color;
          g.lineWidth = Math.max(2, 5 * legendScale);
          if (cfg?.legendSymbol === "point") {
            g.beginPath();
            g.arc(xx + symbolWidth / 2, yy - fontSize * 0.32, Math.max(3, 5 * legendScale), 0, Math.PI * 2);
            g.fill();
          } else {
            g.beginPath();
            g.moveTo(xx, yy - fontSize * 0.32);
            g.lineTo(xx + symbolWidth, yy - fontSize * 0.32);
            g.stroke();
          }
          g.fillStyle = s.color;
          g.font = `700 ${fontSize}px Arial`;
          g.textAlign = "left";
          g.fillText(s.name, xx + symbolWidth + 12 * legendScale, yy);
        });
        legendHits.current.push({
          metric,
          x: lx - 10,
          y: ly - 8,
          w: lw,
          h: lh,
        });
      }
      g.restore();
      g.font = "700 25px Arial";
      g.textAlign = "center";
      g.fillText(
        view === "time" ? "Time (min)" : "Potential (V)",
        L + pw / 2,
        top + ph + 70,
      );
      g.save();
      g.translate(45, top + ph / 2);
      g.rotate(-Math.PI / 2);
      g.fillText(
        cfg?.yLabel ||
          (metric === "conc"
            ? "Concentration (mM)"
            : metric === "fe"
              ? "Faradaic efficiency (%)"
              : metric === "yield"
                ? "Yield (%)"
                : metric === "combined"
                  ? "Conversion / Yield / FE (%)"
                  : "Conversion (%)"),
        0,
        0,
      );
      g.restore();
    });
    noteHits.current = [];
    g.font = "700 26px Arial";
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
          y: yy - 26,
          w: w + 10,
          h: 52,
        });
      });
  }, [
    ready,
    items,
    meta,
    times,
    charges,
    volume,
    potential,
    view,
    panels,
    drawPanels,
    potentials,
    notes,
    customW,
    panelH,
    xMin,
    xMax,
    yMin,
    yMax,
    xTickStep,
    yTickStep,
    convStyle,
    panelCfg,
    quality,
    combinePercent,
    legendPos,
  ]);
  function resultsCsv() {
    const heads = [
      "Potential (V)",
      "Reaction time (min)",
      ...orderedItems.flatMap((a) =>
        meta[a.name]?.role === "substrate"
          ? [a.name + " concentration", a.name + " conversion (%)"]
          : [
              a.name + " concentration",
              a.name + " yield (%)",
              a.name + " FE (%)",
              a.name + " selectivity (%)",
            ],
      ),
      "Charge Q (C)",
      "Total FE (%)",
    ];
    return [
      heads.join(","),
      ...wideRows.map((r) =>
        [
          r.potential,
          r.time,
          ...r.cells.flatMap((x) =>
            x.role === "substrate"
              ? [x.concentration, x.conversion]
              : [x.concentration, x.yield, x.fe, x.selectivity],
          ),
          r.charge,
          r.totalFe,
        ].join(","),
      ),
    ].join("\n");
  }
  function copyResults() {
    navigator.clipboard.writeText(resultsCsv());
  }
  async function exportResults() {
    const csv = resultsCsv();
    await saveBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      "HPLC-quant-calculation-results.csv",
      "HPLC calculation results",
    );
  }
  function applyHmfFdcaPreset() {
    setVolume(HMF_FDCA_METHOD.reactionVolumeMl);
    setMeta((m) =>
      Object.fromEntries(
        items.map((a, i) => {
          const n = a.name.trim().toUpperCase(),
            order = HMF_FDCA_METHOD.peakOrder.indexOf(n as any),
            z = (HMF_FDCA_METHOD.electrons as Record<string, number>)[n] ?? 2,
            role =
              n === "HMF"
                ? "substrate"
                : n === "FDCA"
                  ? "product"
                  : ["DFF", "HMFCA", "FFCA"].includes(n)
                    ? "intermediate"
                    : "byproduct";
          return [
            a.name,
            { role, z, show: true, order: order < 0 ? 20 + i : order },
          ];
        }),
      ),
    );
    setMessage(
      "已应用 HMF→FDCA 默认方法：265 nm、C18、10 倍稀释、10 mL 反应液和分物种电子计量。",
    );
  }
  function addNote() {
    const text = noteText.trim();
    if (!text) return;
    setNotes((v) => [
      ...v,
      { id: Date.now(), text, x: 50, y: 12 + v.length * 5, show: true },
    ]);
    setNoteText("");
  }
  function noteDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect(),
      scale = +(c.dataset.scale || 1),
      x = ((e.clientX - r.left) * c.width) / r.width / scale,
      y = ((e.clientY - r.top) * c.height) / r.height / scale;
    legendDrag.current =
      legendHits.current.find(
        (h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h,
      )?.metric ?? null;
    noteDrag.current = legendDrag.current
      ? null
      : (noteHits.current.find(
          (h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h,
        )?.id ?? null);
    if (noteDrag.current !== null || legendDrag.current)
      c.setPointerCapture(e.pointerId);
  }
  function noteMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    if (legendDrag.current) {
      const metric = legendDrag.current,
        pi = Math.max(0, drawPanels.indexOf(metric)),
        panelTop = 45 + pi * panelH,
        L = 175,
        R = 55,
        ph = Math.max(260, panelH - 165),
        x = Math.max(
          0,
          Math.min(
            0.82,
            (((e.clientX - r.left) / r.width) * customW - L) /
              (customW - L - R),
          ),
        ),
        canvasY =
          ((e.clientY - r.top) / r.height) *
          Math.max(panelH, drawPanels.length * panelH),
        y = Math.max(0, Math.min(0.78, (canvasY - panelTop) / ph));
      setLegendPos((v) => ({ ...v, [metric]: { x, y } }));
      return;
    }
    if (noteDrag.current === null) return;
    const id = noteDrag.current,
      x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)),
      y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
    setNotes((v) => v.map((n) => (n.id === id ? { ...n, x, y } : n)));
  }
  async function save() {
    const c = canvas.current;
    if (!c) {
      setMessage("绘图画布尚未生成，请先点击绘图。");
      return;
    }
    try {
      await saveBlob(
        await canvasPng(c),
        "HPLC-quant-analysis.png",
        "HPLC quantitative plot",
      );
    } catch {
      setMessage("图片导出失败，请降低清晰度或画布尺寸后重试。");
    }
  }
  async function exportPanel(metric: string) {
    const c = canvas.current,
      pi = drawPanels.indexOf(metric);
    if (!c || pi < 0) {
      setMessage("请先绘制所选面板。");
      return;
    }
    try {
      const scale = Number(c.dataset.scale) || 1,
        y = Math.round(pi * panelH * scale),
        h = Math.min(Math.round(panelH * scale), c.height - y),
        out = document.createElement("canvas");
      out.width = c.width;
      out.height = h;
      out.getContext("2d")!.drawImage(c, 0, y, c.width, h, 0, 0, c.width, h);
      const label =
        metric === "conc"
          ? "concentration"
          : metric === "fe"
            ? "faradaic-efficiency"
            : metric === "yield"
              ? "yield"
              : metric === "combined"
                ? "conversion-yield-fe"
                : "conversion";
      await saveBlob(
        await canvasPng(out),
        `HPLC-quant-${label}.png`,
        "HPLC quantitative panel",
      );
    } catch {
      setMessage("当前面板导出失败，请降低清晰度或画布尺寸后重试。");
    }
  }
  return (
    <div className="quant-suite">
      <div className="page-title">
        <button aria-label="返回分析方法" onClick={onBack}>←</button>
        <div>
          <strong>HPLC quantitative analysis</strong>
          <span>
            Multi-analyte tables, charge calculation and publication plots
          </span>
        </div>
      </div>
      <div className="workspace-actions workspace-actions-top"><button type="button" onClick={saveQuant}>保存项目</button><button type="button" onClick={openQuant}>打开项目</button><button type="button" className="danger-quiet" onClick={clearQuant}>一键清空</button></div>
      <div className="quant-import">
        <label className="drop-input">
          Quantitation TXT files
          <input type="file" accept=".txt" multiple onChange={upload} />
        </label>
        <span className="or">OR</span>
        <textarea
          rows={6}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder="Paste complete quantitation report"
        />
        <button className="primary" onClick={() => load(paste)}>
          Recognize report
        </button>
        {message && (
          <div className={items.length ? "success" : "note"}>{message}</div>
        )}
      </div>
      <QuantChromatogramPreview onData={ingestRawChromatograms} />
      {!!Object.keys(calibrationCurves).length&&<section className="calibration-link"><div><strong>已接收 {Object.keys(calibrationCurves).length} 条标准曲线</strong><span>{Object.values(calibrationCurves).map(v=>`${v.name} (R² ${v.r2.toFixed(4)})`).join(" · ")}</span></div><button onClick={applyCalibration}>按峰面积换算浓度并联动计算</button></section>}
      {items.length > 0 && (
        <>
          <section className="quant-settings">
            <h3>Calculation parameters</h3>
            <p className="field-help">
              物质顺序默认按底物 → 中间产物 → 产物 → 副产物；HMF
              氧化体系自动采用 HMF → HMFCA → DFF → FFCA →
              FDCA。使用上下箭头可调整，表格、图例和 CSV 将同步更新。
            </p>
            <label>
              Solution volume (mL)
              <input
                type="number"
                value={volume}
                onChange={(e) => setVolume(+e.target.value)}
              />
            </label>
            <table>
              <thead>
                <tr>
                  <th>Analyte</th>
                  <th>Order</th>
                  <th>Role</th>
                  <th>Electrons z</th>
                  <th>Plot</th>
                </tr>
              </thead>
              <tbody>
                {orderedItems.map((a) => (
                  <tr key={a.name}>
                    <td>{a.name}</td>
                    <td>
                      <div className="order-buttons">
                        <button
                          disabled={orderedItems[0]?.name === a.name}
                          onClick={() => moveAnalyte(a.name, -1)}
                        >
                          ↑
                        </button>
                        <button
                          disabled={orderedItems.at(-1)?.name === a.name}
                          onClick={() => moveAnalyte(a.name, 1)}
                        >
                          ↓
                        </button>
                        <span>
                          {orderedItems.findIndex((x) => x.name === a.name) + 1}
                        </span>
                      </div>
                    </td>
                    <td>
                      <select
                        value={meta[a.name]?.role}
                        onChange={(e) =>
                          setMeta((m) => ({
                            ...m,
                            [a.name]: { ...m[a.name], role: e.target.value },
                          }))
                        }
                      >
                        <option value="substrate">Substrate</option>
                        <option value="intermediate">Intermediate</option>
                        <option value="product">Product</option>
                        <option value="byproduct">Byproduct</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        value={meta[a.name]?.z || 0}
                        onChange={(e) =>
                          setMeta((m) => ({
                            ...m,
                            [a.name]: { ...m[a.name], z: +e.target.value },
                          }))
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={meta[a.name]?.show || false}
                        onChange={(e) =>
                          setMeta((m) => ({
                            ...m,
                            [a.name]: { ...m[a.name], show: e.target.checked },
                          }))
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h4>Time mapping</h4>
            <div className="mapping-grid">
              {allCodes.map((c) => (
                <label
                  key={c}
                  className={ignoredCodes.includes(c) ? "ignored-code" : ""}
                >
                  Code {c}
                  <input
                    type="number"
                    value={times[String(c)] ?? c * 30}
                    onChange={(e) =>
                      setTimes((t) => ({ ...t, [String(c)]: +e.target.value }))
                    }
                  />
                  <span>min</span>
                  <span className="code-include">
                    <input
                      type="checkbox"
                      checked={!ignoredCodes.includes(c)}
                      onChange={(e) =>
                        setIgnoredCodes((v) =>
                          e.target.checked
                            ? v.filter((x) => x !== c)
                            : [...v, c],
                        )
                      }
                    />
                    计入计算
                  </span>
                </label>
              ))}
            </div>
            <h4>各电位的总电荷量</h4>
            <p className="field-help">
              同一电位集中设置。批量粘贴支持“每行一个电荷值”、“时间
              电荷”两列，或 Region,Start,End,Charge (C) 导出格式；End
              按秒自动换算为分钟，Total 行自动忽略。
            </p>
            <div className="charge-groups">
              {potentials.map((p) => {
                const uniqueTimes = [
                  ...new Set(codes.map((c) => times[String(c)] ?? c)),
                ].sort((a, b) => a - b);
                return (
                  <section key={p} className="charge-potential-card">
                    <header>
                      <strong>{p} V</strong>
                      <span>{uniqueTimes.length} 个时间点</span>
                    </header>
                    <div className="charge-time-grid">
                      {uniqueTimes.map((t) => {
                        const cs = chargeTimeCodes(t),
                          value = charges[p + "|" + cs[0]] ?? "";
                        return (
                          <label key={t}>
                            <span>{t} min</span>
                            <input
                              type="number"
                              placeholder="Q (C)"
                              value={value}
                              onChange={(e) =>
                                setChargeAtTime(p, t, +e.target.value)
                              }
                            />
                          </label>
                        );
                      })}
                    </div>
                    <div className="charge-batch">
                      <textarea
                        rows={4}
                        value={chargeBatch[String(p)] || ""}
                        onChange={(e) =>
                          setChargeBatch((v) => ({
                            ...v,
                            [String(p)]: e.target.value,
                          }))
                        }
                        placeholder={
                          "批量粘贴，例如：" +
                          String.fromCharCode(10) +
                          "0 0" +
                          String.fromCharCode(10) +
                          "30 69.44" +
                          String.fromCharCode(10) +
                          "60 132.9"
                        }
                      />
                      <button onClick={() => importChargeGroup(p)}>
                        批量导入 {p} V
                      </button>
                    </div>
                    {chargeCurves[String(p)]?.length > 1 && (
                      <ChargePreview
                        points={chargeCurves[String(p)]}
                        times={uniqueTimes}
                      />
                    )}
                    <div className="charge-link">
                      <label className="ca-import">
                        计时电流 CA 自动积分
                        <input
                          type="file"
                          accept=".txt,.csv,.dta"
                          onChange={(e) =>
                            importCACharge(p, e.target.files?.[0])
                          }
                        />
                      </label>
                      <label>
                        计时电位 CP 恒电流 / A
                        <input
                          type="number"
                          step="any"
                          value={linkedCurrent[String(p)] ?? ""}
                          onChange={(e) =>
                            setLinkedCurrent((v) => ({
                              ...v,
                              [String(p)]: +e.target.value,
                            }))
                          }
                        />
                      </label>
                      <button onClick={() => fillCPCharge(p)}>
                        按 Q = |I| × t 自动填写
                      </button>
                    </div>
                  </section>
                );
              })}
            </div>
            <div className="formula-box">
              <code>Conversion (%) = (Cₛ,₀ − Cₛ,ₜ) / Cₛ,₀ × 100%</code>
              <code>FEᵢ (%) = zᵢF(Cᵢ,ₜ − Cᵢ,₀)V / Q₀→ₜ × 100%</code>
              <code>Selectivityᵢ (%) = ΔCᵢ / ΣΔCproducts × 100%</code>
              <code>Yieldᵢ (%) = (Cᵢ,ₜ − Cᵢ,₀) / Cₛ,₀ × 100%</code>
            </div>
          </section>
          <details className="settings-disclosure data-preview-disclosure">
            <summary>查看各物质逐条识别与计算明细</summary>
            <section className="analyte-previews">
            {orderedItems.map((a) => (
              <article key={a.name}>
                <h3>
                  {a.name} <span>{meta[a.name]?.role}</span>
                </h3>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>File</th>
                        <th>Potential</th>
                        <th>Time</th>
                        <th>Concentration</th>
                        <th>Conversion %</th>
                        <th>FE %</th>
                        <th>Selectivity %</th>
                        <th>Yield %</th>
                        <th>Charge C</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.rows
                        .filter((r) => codes.includes(r.code))
                        .map((r, i) => {
                          const v = calc(a, r);
                          return (
                            <tr key={i}>
                              <td>{r.file}</td>
                              <td>{r.potential}</td>
                              <td>{v.time}</td>
                              <td>{r.concentration}</td>
                              <td>{v.conversion.toFixed(2)}</td>
                              <td>{v.fe.toFixed(2)}</td>
                              <td>{v.selectivity.toFixed(2)}</td>
                              <td>{v.yield.toFixed(2)}</td>
                              <td>
                                {charges[`${r.potential}|${r.code}`] || 0}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </article>
            ))}
            </section>
          </details>
          <section className="quant-plot-controls">
            <label>
              Comparison
              <select
                value={view}
                onChange={(e) => setView(e.target.value as "time" | "final")}
              >
                <option value="time">Same potential / change with time</option>
                <option value="final">Final time / compare potentials</option>
              </select>
            </label>
            {view === "time" && (
              <label>
                Potential
                <select
                  value={potential}
                  onChange={(e) => setPotential(+e.target.value)}
                >
                  {potentials.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
            )}
            <details className="settings-disclosure">
              <summary>画布、坐标与全局样式</summary>
              <div className="quant-figure-settings">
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
              <label>
                Canvas preset
                <select
                  value={canvasPreset}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCanvasPreset(v);
                    const [w, h] = v.split("x").map(Number);
                    if (w && h) {
                      setCustomW(w);
                      setPanelH(h);
                    }
                  }}
                >
                  <option value="1200x900">4:3（常用）</option>
                  <option value="1800x1200">3:2（双栏）</option>
                  <option value="1600x900">16:9（宽图）</option>
                  <option value="1200x1200">1:1（方图）</option>
                  <option value="1500x650">宽幅 30:13</option>
                  <option value="custom">自定义</option>
                </select>
              </label>
              <label>
                Width (px)
                <input
                  type="number"
                  min="600"
                  value={customW}
                  onChange={(e) => {
                    setCanvasPreset("custom");
                    setCustomW(+e.target.value);
                  }}
                />
              </label>
              <label>
                Panel height (px)
                <input
                  type="number"
                  min="400"
                  value={panelH}
                  onChange={(e) => {
                    setCanvasPreset("custom");
                    setPanelH(+e.target.value);
                  }}
                />
              </label>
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
              <label>
                Conversion chart
                <select
                  value={convStyle}
                  onChange={(e) =>
                    setConvStyle(
                      e.target.value as "bar" | "line" | "point" | "scatter",
                    )
                  }
                >
                  <option value="bar">Bar chart</option>
                  <option value="line">Line chart</option>
                  <option value="point">Point-line chart</option>
                </select>
              </label>
              <button
                onClick={() =>
                  setPanelCfg(
                    Object.fromEntries(
                      drawPanels.map((k) => [
                        k,
                        {
                          xMin,
                          xMax,
                          yMin,
                          yMax,
                          xTick: xTickStep,
                          yTick: yTickStep,
                          style: k === "conc" ? "point" : convStyle,
                          yLabel: "",
                          showLegend: true,
                          legendScale: 100,
                          legendColumns: 0,
                          legendSymbol: "line",
                          hidden: [],
                        },
                      ]),
                    ),
                  )
                }
              >
                Apply to all panels
              </button>
              <button
                onClick={() => {
                  setXMin("");
                  setXMax("");
                  setYMin("");
                  setYMax("");
                  setXTickStep("");
                  setYTickStep("");
                  setPanelCfg({});
                }}
              >
                Reset axes
              </button>
              </div>
            </details>
            {panels.length > 0 && (
              <details className="settings-disclosure">
                <summary>各面板独立设置与图例</summary>
                <div className="panel-setting-list">
                {drawPanels.map((metric) => {
                  const d = panelCfg[metric] || {
                    xMin,
                    xMax,
                    yMin,
                    yMax,
                    xTick: xTickStep,
                    yTick: yTickStep,
                    style: metric === "conc" ? "point" : convStyle,
                    yLabel: "",
                    showLegend: true,
                    legendScale: 100,
                    legendColumns: 0,
                    legendSymbol: "line" as const,
                    hidden: [],
                  };
                  const set = (v: Partial<typeof d>) =>
                    setPanelCfg((o) => ({ ...o, [metric]: { ...d, ...v } }));
                  return (
                    <section key={metric}>
                      <header className="panel-setting-head">
                        <strong>
                          {metric === "conc"
                            ? "Concentration"
                            : metric === "fe"
                              ? "Faradaic efficiency"
                              : metric === "yield"
                                ? "Yield"
                                : metric === "combined"
                                  ? "Combined conversion / yield / FE"
                                  : "Conversion"}{" "}
                          panel
                        </strong>
                        <button
                          type="button"
                          disabled={!ready}
                          onClick={() => exportPanel(metric)}
                        >
                          导出此图
                        </button>
                      </header>
                      <div className="panel-series">
                        <span>Series</span>
                        {orderedItems.map((a) => (
                          <label key={a.name}>
                            <input
                              type="checkbox"
                              checked={!d.hidden.includes(a.name)}
                              onChange={(e) =>
                                set({
                                  hidden: e.target.checked
                                    ? d.hidden.filter((x) => x !== a.name)
                                    : [...d.hidden, a.name],
                                })
                              }
                            />
                            {a.name}
                          </label>
                        ))}
                        <button onClick={() => applySeriesToAll(metric)}>
                          Apply series to all panels
                        </button>
                        {applyNotice && (
                          <small className="apply-notice">{applyNotice}</small>
                        )}
                      </div>
                      <div>
                        <label>
                          X min
                          <input
                            value={d.xMin}
                            onChange={(e) => set({ xMin: e.target.value })}
                            placeholder="Auto"
                          />
                        </label>
                        <label>
                          X max
                          <input
                            value={d.xMax}
                            onChange={(e) => set({ xMax: e.target.value })}
                            placeholder="Auto"
                          />
                        </label>
                        <label>
                          Y min
                          <input
                            value={d.yMin}
                            onChange={(e) => set({ yMin: e.target.value })}
                            placeholder="Auto"
                          />
                        </label>
                        <label>
                          Y max
                          <input
                            value={d.yMax}
                            onChange={(e) => set({ yMax: e.target.value })}
                            placeholder="Auto"
                          />
                        </label>
                        <label>
                          X interval
                          <input
                            value={d.xTick}
                            onChange={(e) => set({ xTick: e.target.value })}
                            placeholder="Auto"
                          />
                        </label>
                        <label>
                          Y interval
                          <input
                            value={d.yTick}
                            onChange={(e) => set({ yTick: e.target.value })}
                            placeholder="Auto"
                          />
                        </label>
                        <label>
                          Y label
                          <input
                            value={d.yLabel}
                            onChange={(e) => set({ yLabel: e.target.value })}
                            placeholder="Automatic"
                          />
                        </label>
                        <label className="legend-check">
                          <input
                            type="checkbox"
                            checked={d.showLegend}
                            onChange={(e) =>
                              set({ showLegend: e.target.checked })
                            }
                          />{" "}
                          Show legend
                        </label>
                        {d.showLegend && (
                          <div className="legend-layout-controls">
                            <label>
                              图例缩放 (%)
                              <input
                                type="number"
                                min="40"
                                max="250"
                                value={d.legendScale ?? 100}
                                onChange={(e) =>
                                  set({ legendScale: +e.target.value })
                                }
                              />
                            </label>
                            <label>
                              横向列数
                              <input
                                type="number"
                                min="0"
                                max="12"
                                value={d.legendColumns ?? 0}
                                onChange={(e) =>
                                  set({ legendColumns: +e.target.value })
                                }
                              />
                              <small>0 = 自动；设置 m 列后形成 m × n 排列</small>
                            </label>
                            <label>
                              图例符号
                              <select
                                value={d.legendSymbol ?? "line"}
                                onChange={(e) =>
                                  set({
                                    legendSymbol: e.target.value as
                                      | "line"
                                      | "point",
                                  })
                                }
                              >
                                <option value="line">线段</option>
                                <option value="point">单点</option>
                              </select>
                            </label>
                          </div>
                        )}
                        <div className="legend-item-controls">
                          <span>单独显示图例标签</span>
                          {(metric === "combined"
                            ? panels
                                .filter((k) => k !== "conc")
                                .flatMap((k) =>
                                  orderedItems
                                    .filter((a) =>
                                      k === "conv"
                                        ? meta[a.name]?.role === "substrate"
                                        : meta[a.name]?.role !== "substrate",
                                    )
                                    .map(
                                      (a) =>
                                        a.name +
                                        " · " +
                                        (k === "fe"
                                          ? "FE"
                                          : k === "yield"
                                            ? "Yield"
                                            : "Conversion"),
                                    ),
                                )
                            : orderedItems.map((a) => a.name)
                          ).map((name) => (
                            <label key={name}>
                              <input
                                type="checkbox"
                                checked={!d.legendHidden?.includes(name)}
                                onChange={(e) =>
                                  set({
                                    legendHidden: e.target.checked
                                      ? (d.legendHidden || []).filter(
                                          (x) => x !== name,
                                        )
                                      : [...(d.legendHidden || []), name],
                                  })
                                }
                              />
                              {name}
                            </label>
                          ))}
                        </div>
                        <label>
                          Chart
                          <select
                            value={d.style}
                            onChange={(e) =>
                              set({
                                style: e.target.value as
                                  | "bar"
                                  | "line"
                                  | "point",
                              })
                            }
                          >
                            <option value="scatter">Scatter</option>
                            <option value="line">Line</option>
                            <option value="point">Point-line</option>
                            <option value="bar">Bar</option>
                          </select>
                        </label>
                      </div>
                    </section>
                  );
                })}
                </div>
              </details>
            )}
            <label className="combine-toggle">
              <input
                type="checkbox"
                checked={combinePercent}
                onChange={(e) => setCombinePercent(e.target.checked)}
              />{" "}
              将转化率、产率和 FE 组合到同一坐标图
            </label>
            <div className="metric-checks">
              {Object.keys(metrics).map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={metrics[k as keyof typeof metrics]}
                    onChange={(e) =>
                      setMetrics((m) => ({ ...m, [k]: e.target.checked }))
                    }
                  />
                  {k === "conc"
                    ? "Concentration"
                    : k === "fe"
                      ? "Faradaic efficiency"
                      : k === "yield"
                        ? "Yield"
                        : "Conversion"}
                </label>
              ))}
            </div>
            <button className="primary" onClick={() => setReady(true)}>
              Plot selected panels
            </button>
            <button onClick={save} disabled={!ready}>
              Export PNG
            </button>
            <div className="quant-note-editor">
              <input
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addNote();
                  }
                }}
                placeholder="Annotation text; press Enter"
              />
              <button onClick={addNote}>Add text</button>
              {notes.map((n) => (
                <div key={n.id}>
                  <input
                    value={n.text}
                    onChange={(e) =>
                      setNotes((v) =>
                        v.map((x) =>
                          x.id === n.id ? { ...x, text: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <input
                    type="number"
                    value={n.x.toFixed(1)}
                    onChange={(e) =>
                      setNotes((v) =>
                        v.map((x) =>
                          x.id === n.id ? { ...x, x: +e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <input
                    type="number"
                    value={n.y.toFixed(1)}
                    onChange={(e) =>
                      setNotes((v) =>
                        v.map((x) =>
                          x.id === n.id ? { ...x, y: +e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <label>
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
          </section>
          {ready && (
            <>
              <div className="quant-canvas">
                <div className="plot-quickbar quant-quickbar">
                  <strong>图旁快捷控制</strong>
                  <label>
                    对比方式
                    <select
                      value={view}
                      onChange={(e) =>
                        setView(e.target.value as "time" | "final")
                      }
                    >
                      <option value="time">同一电位随时间</option>
                      <option value="final">最终时刻比较电位</option>
                    </select>
                  </label>
                  {view === "time" && (
                    <label>
                      电位
                      <select
                        value={potential}
                        onChange={(e) => setPotential(+e.target.value)}
                      >
                        {potentials.map((p) => (
                          <option key={p} value={p}>
                            {p} V
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="quick-check">
                    <input
                      type="checkbox"
                      checked={combinePercent}
                      onChange={(e) => setCombinePercent(e.target.checked)}
                    />
                    百分比指标同图
                  </label>
                  <span>指标</span>
                  {Object.keys(metrics).map((k) => (
                    <label className="quick-check" key={k}>
                      <input
                        type="checkbox"
                        checked={metrics[k as keyof typeof metrics]}
                        onChange={(e) =>
                          setMetrics((m) => ({ ...m, [k]: e.target.checked }))
                        }
                      />
                      {k === "conc"
                        ? "浓度"
                        : k === "fe"
                          ? "FE"
                          : k === "yield"
                            ? "产率"
                            : "转化率"}
                    </label>
                  ))}
                  <span>曲线</span>
                  {orderedItems.map((a) => (
                    <button
                      key={a.name}
                      className={meta[a.name]?.show ? "on" : "off"}
                      onClick={() =>
                        setMeta((m) => ({
                          ...m,
                          [a.name]: { ...m[a.name], show: !m[a.name]?.show },
                        }))
                      }
                    >
                      {a.name}
                    </button>
                  ))}
                  <button
                    onClick={() =>
                      setMeta((m) =>
                        Object.fromEntries(
                          Object.entries(m).map(([k, v]) => [
                            k,
                            { ...v, show: true },
                          ]),
                        ),
                      )
                    }
                  >
                    全部显示
                  </button>
                </div>
                <canvas
                  ref={canvas}
                  onPointerDown={noteDown}
                  onPointerMove={noteMove}
                  onPointerUp={() => {
                    noteDrag.current = null;
                    legendDrag.current = null;
                  }}
                />
              </div>
              <section className="calculation-results">
                <div className="result-head">
                  <div>
                    <h3>Calculation results</h3>
                    <p>
                      All recognized values and calculated conversion / FE
                      results.
                    </p>
                  </div>
                  <div>
                    <button onClick={copyResults}>Copy results</button>
                    <button className="primary" onClick={exportResults}>
                      Export CSV
                    </button>
                  </div>
                </div>
                <div className="table-scroll wide-results">
                  <table>
                    <thead>
                      <tr>
                        <th rowSpan={2}>Potential / V</th>
                        <th rowSpan={2}>Reaction time / min</th>
                        {orderedItems.map((a) => (
                          <th
                            key={a.name}
                            colSpan={meta[a.name]?.role === "substrate" ? 2 : 4}
                          >
                            {a.name}
                          </th>
                        ))}
                        <th rowSpan={2}>Charge Q / C</th>
                        <th rowSpan={2}>Total FE / %</th>
                      </tr>
                      <tr>
                        {orderedItems.flatMap((a) =>
                          meta[a.name]?.role === "substrate"
                            ? [
                                <th key={a.name + "-c"}>Concentration</th>,
                                <th key={a.name + "-x"}>Conversion</th>,
                              ]
                            : [
                                <th key={a.name + "-c"}>Concentration</th>,
                                <th key={a.name + "-y"}>Yield</th>,
                                <th key={a.name + "-f"}>FE</th>,
                                <th key={a.name + "-s"}>Selectivity</th>,
                              ],
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {wideRows.map((r) => (
                        <tr key={r.potential + "-" + r.code}>
                          <td>{r.potential}</td>
                          <td>{r.time}</td>
                          {r.cells.flatMap((x) =>
                            x.role === "substrate"
                              ? [
                                  <td key={x.name + "c"}>
                                    {x.concentration.toFixed(3)}
                                  </td>,
                                  <td key={x.name + "x"}>
                                    {x.conversion.toFixed(2)}%
                                  </td>,
                                ]
                              : [
                                  <td key={x.name + "c"}>
                                    {x.concentration.toFixed(3)}
                                  </td>,
                                  <td key={x.name + "y"}>
                                    {x.yield.toFixed(2)}%
                                  </td>,
                                  <td key={x.name + "f"}>
                                    {x.fe.toFixed(2)}%
                                  </td>,
                                  <td key={x.name + "s"}>
                                    {x.selectivity.toFixed(2)}%
                                  </td>,
                                ],
                          )}
                          <td>{r.charge.toFixed(3)}</td>
                          <td>{r.totalFe.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
