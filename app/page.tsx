"use client";
import LabSuite from "./LabSuite";
import StandardMixAnalyzer from "./StandardMixAnalyzer";
import HplcCalibrationAnalyzer from "./HplcCalibrationAnalyzer";
import { canvasPng, saveBlob } from "./download";
import {
  CSSProperties,
  ChangeEvent,
  PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
type Point = [number, number];
type Trace = {
  id: string;
  file: string;
  group: string;
  wavelength: number;
  unit: string;
  points: Point[];
};
type Style = {
  visible: boolean;
  name: string;
  color: string;
  labelX: number;
  labelY: number;
  xMin: string;
  xMax: string;
  yMin: string;
  yMax: string;
};
type Bounds = { xMin: number; xMax: number; yMin: number; yMax: number };
const palette = [
    "#087ea4",
    "#e04f5f",
    "#7259c9",
    "#168a64",
    "#dd7b18",
    "#2e64d4",
    "#b23a8a",
    "#65737e",
    "#d62728",
    "#17becf",
    "#8c564b",
    "#bcbd22",
    "#9467bd",
    "#1f77b4",
    "#ff7f0e",
    "#2ca02c",
    "#e377c2",
    "#7f7f7f",
    "#00a6a6",
    "#a05195",
  ],
  empty: Bounds = { xMin: 0, xMax: 10, yMin: 0, yMax: 100 };
function groupName(name: string) {
  const stem = name.replace(/\.txt$/i, "");
  const v = stem.match(/(?:^|[-_ ])(\d+(?:\.\d+)?)\s*V(?:[-_ ]|$)/i);
  if (v) return `${v[1]}V`;
  if (/\bCV\b/i.test(stem)) return "CV";
  if (/\d+(?:\.\d+)?\s*mM/i.test(stem)) return "浓度系列";
  if (/(?:dilution|稀释)/i.test(stem)) return "稀释系列";
  return stem.split(/[-_](?=\d+(?:\.\d+)?\s*(?:h|min)\b)/i)[0] || "其他";
}
function parseText(text: string, file: string): Trace[] {
  const lines = text.replace(/\r/g, "").split("\n"),
    out: Trace[] = [];
  for (let i = 0; i < lines.length; i++) {
    const wm = lines[i].match(/Wavelength\s*\(nm\).*?([0-9.]+)\s*nm/i);
    if (!wm) continue;
    const wavelength = +wm[1];
    let multiplier = 1,
      unit = "mV",
      header = -1;
    for (let j = i; j < Math.min(lines.length, i + 40); j++) {
      const mm = lines[j].match(
        /Intensity Multiplier\s*[\t,: ]+\s*([\d.Ee+-]+)/i,
      );
      if (mm) multiplier = +mm[1] || 1;
      const um = lines[j].match(/Intensity Units?\s*[\t,: ]+\s*([^\t,]+)/i);
      if (um) unit = um[1].trim();
      if (/R\.?Time\s*\(min\).*Intensity/i.test(lines[j])) {
        header = j;
        break;
      }
    }
    if (header < 0) continue;
    const points: Point[] = [];
    for (let j = header + 1; j < lines.length; j++) {
      const s = lines[j].trim();
      if (!s || s.startsWith("[")) break;
      const p = s.split(/[\t,; ]+/).filter(Boolean),
        x = +p[0],
        y = +p[1];
      if (Number.isFinite(x) && Number.isFinite(y))
        points.push([x, y * multiplier]);
    }
    if (points.length)
      out.push({
        id: `${file}-${wavelength}-${out.length}`,
        file,
        group: groupName(file),
        wavelength,
        unit,
        points,
      });
  }
  if (out.length) return out;
  const points: Point[] = [];
  for (const line of lines) {
    const p = line.trim().split(/[\t,; ]+/),
      x = +p[0],
      y = +p[1];
    if (Number.isFinite(x) && Number.isFinite(y)) points.push([x, y]);
  }
  return points.length
    ? [
        {
          id: `${file}-data`,
          file,
          group: groupName(file),
          wavelength: 265,
          unit: "mV",
          points,
        },
      ]
    : [];
}
function autoRange(ts: Trace[], ss: Record<string, Style>): Bounds {
  const ps = ts
    .filter((t) => ss[t.id]?.visible !== false)
    .flatMap((t) => t.points);
  if (!ps.length) return empty;
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const [x, y] of ps) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const xp = Math.max((x1 - x0) * 0.05, Number.EPSILON),
    yp = Math.max((y1 - y0) * 0.08, 1);
  return { xMin: x0 - xp, xMax: x1 + xp, yMin: y0 - yp, yMax: y1 + yp };
}
export default function Page() {
  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  const [showHplc, setShowHplc] = useState(false),
    [showLabels, setShowLabels] = useState(true),
    [labelScale, setLabelScale] = useState(100),
    [traces, setTraces] = useState<Trace[]>([]),
    [styles, setStyles] = useState<Record<string, Style>>({}),
    [wave, setWave] = useState(265),
    [group, setGroup] = useState(""),
    [bounds, setBounds] = useState<Bounds>(empty),
    [font, setFont] = useState("Arial"),
    [tick, setTick] = useState(16),
    [title, setTitle] = useState(18),
    [lineW, setLineW] = useState(3),
    [frameW, setFrameW] = useState(3),
    [plotStyle, setPlotStyle] = useState("line"),
    [plotSize, setPlotSize] = useState("1200x900"),
    [normalization, setNormalization] = useState("none"),
    [showYTickLabels, setShowYTickLabels] = useState(true),
    [showYTickMarks, setShowYTickMarks] = useState(true),
    [xLabel, setXLabel] = useState("Retention Time (min)"),
    [yLabel, setYLabel] = useState("Intensity (mV)"),
    [xFactor, setXFactor] = useState(1),
    [yFactor, setYFactor] = useState(1),
    [hplcSidebarWidth, setHplcSidebarWidth] = useState(360),
    [status, setStatus] = useState("上传 LabSolutions 导出的 TXT 文件开始绘图");
  useEffect(()=>{const switchWorkspace=(e:Event)=>{if(String((e as CustomEvent).detail||"")!=="hplc")setShowHplc(false)};globalThis.addEventListener("sciplot-open",switchWorkspace);return()=>globalThis.removeEventListener("sciplot-open",switchWorkspace)},[]);
  const canvas = useRef<HTMLCanvasElement>(null),
    hplcHistory=useRef<Array<{styles:Record<string,Style>;bounds:Bounds}>>([]),
    hplcRedo=useRef<Array<{styles:Record<string,Style>;bounds:Bounds}>>([]),
    hplcApplying=useRef(false),
    hplcSidebarResize=useRef<{x:number;width:number}|null>(null),
    hplcProjectFile=useRef<HTMLInputElement>(null),
    hits = useRef<{ id: string; x: number; y: number; w: number; h: number }[]>(
      [],
    ),
    drag = useRef<string | null>(null);
  useEffect(() => {
    globalThis.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }, [showHplc]);
  useEffect(()=>{const saved=Number(localStorage.getItem("sciplot-hplc-sidebar-width"));if(Number.isFinite(saved)&&saved>=280)setHplcSidebarWidth(Math.min(640,saved))},[]);
  useEffect(()=>{localStorage.setItem("sciplot-hplc-sidebar-width",String(hplcSidebarWidth))},[hplcSidebarWidth]);
  const waves = useMemo(
      () => [...new Set(traces.map((t) => t.wavelength))].sort((a, b) => a - b),
      [traces],
    ),
    groups = useMemo(
      () => [
        ...new Set(
          traces.filter((t) => t.wavelength === wave).map((t) => t.group),
        ),
      ],
      [traces, wave],
    ),
    active = useMemo(
      () =>
        traces
          .filter((t) => t.wavelength === wave && t.group === group)
          .map((t) => {
            let points = t.points.map(
              (p) => [p[0] * xFactor, p[1] * yFactor] as Point,
            );
            let scale = 1;
            if (normalization === "max" || normalization === "percent")
              scale = Math.max(1e-30, ...points.map((p) => Math.abs(p[1])));
            if (normalization === "area")
              scale = Math.max(
                1e-30,
                points
                  .slice(1)
                  .reduce(
                    (s, p, i) =>
                      s +
                      Math.abs(
                        ((p[0] - points[i][0]) * (p[1] + points[i][1])) / 2,
                      ),
                    0,
                  ),
              );
            if (normalization !== "none")
              points = points.map(
                (p) =>
                  [
                    p[0],
                    (p[1] / scale) * (normalization === "percent" ? 100 : 1),
                  ] as Point,
              );
            return { ...t, points };
          }),
      [traces, wave, group, xFactor, yFactor, normalization],
    );
  useEffect(() => {
    if (waves.length && !waves.includes(wave))
      setWave(waves.includes(265) ? 265 : waves[0]);
  }, [waves, wave]);
  useEffect(() => {
    if (groups.length && !groups.includes(group)) setGroup(groups[0]);
  }, [groups, group]);
  useEffect(() => {
    if (active.length) setBounds(autoRange(active, styles));
  }, [wave, group, active.length, normalization]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const draw = () => {
      const [W, H] = plotSize.split("x").map(Number);
      c.width = W;
      c.height = H;
      c.style.aspectRatio = `${W}/${H}`;
      const q = c.getContext("2d")!;
      const L = 92,
        R = 32,
        T = 30,
        B = 76,
        pw = W - L - R,
        ph = H - T - B,
        sx = (x: number) =>
          L + ((x - bounds.xMin) / (bounds.xMax - bounds.xMin)) * pw,
        sy = (y: number) =>
          T + ph - ((y - bounds.yMin) / (bounds.yMax - bounds.yMin)) * ph;
      q.fillStyle = "#fff";
      q.fillRect(0, 0, W, H);
      q.strokeStyle = "#d9e2ea";
      q.lineWidth = 1;
      q.font = `${tick}px ${font}`;
      q.fillStyle = "#000";
      for (let i = 0; i <= 5; i++) {
        const x = L + (pw * i) / 5,
          y = T + (ph * i) / 5;
        q.strokeStyle = "#000";
        q.lineWidth = Math.max(1.5, frameW * 0.65);
        q.beginPath();
        q.moveTo(x, T + ph);
        q.lineTo(x, T + ph + 8);
        q.stroke();
        if (showYTickMarks) {
          q.beginPath();
          q.moveTo(L - 8, y);
          q.lineTo(L, y);
          q.stroke();
        }
        q.textAlign = "center";
        q.textBaseline = "top";
        q.fillText(
          (bounds.xMin + ((bounds.xMax - bounds.xMin) * i) / 5).toFixed(1),
          x,
          T + ph + 10,
        );
        q.textAlign = "right";
        q.textBaseline = "middle";
        if (showYTickLabels)
          q.fillText(
            String(
              Math.round(bounds.yMax - ((bounds.yMax - bounds.yMin) * i) / 5),
            ),
            L - 12,
            y,
          );
      }
      q.strokeStyle = "#000";
      q.lineWidth = frameW;
      q.strokeRect(L, T, pw, ph);
      hits.current = [];
      q.save();
      q.beginPath();
      q.rect(L, T, pw, ph);
      q.clip();
      active.forEach((t) => {
        const s = styles[t.id];
        if (!s?.visible) return;
        const pts = t.points.filter(
          ([x, y]) =>
            (s.xMin === "" || x >= +s.xMin) &&
            (s.xMax === "" || x <= +s.xMax) &&
            (s.yMin === "" || y >= +s.yMin) &&
            (s.yMax === "" || y <= +s.yMax),
        );
        q.strokeStyle = s.color;
        q.lineWidth = lineW;
        if (plotStyle === "bar") {
          const bw = Math.max(
            2,
            Math.min(24, (pw / Math.max(1, pts.length)) * 0.65),
          );
          q.fillStyle = s.color;
          pts.forEach(([x, y]) => {
            const yy = sy(y),
              base = sy(bounds.yMin <= 0 && bounds.yMax >= 0 ? 0 : bounds.yMin);
            q.fillRect(
              sx(x) - bw / 2,
              Math.min(yy, base),
              bw,
              Math.abs(base - yy),
            );
          });
        } else {
          if (plotStyle === "line" || plotStyle === "point") {
            q.beginPath();
            t.points.forEach(([x, y], i) =>
              i ? q.lineTo(sx(x), sy(y)) : q.moveTo(sx(x), sy(y)),
            );
            q.stroke();
          }
          if (plotStyle === "scatter" || plotStyle === "point") {
            q.fillStyle = s.color;
            t.points.forEach(([x, y]) => {
              q.beginPath();
              q.arc(sx(x), sy(y), Math.max(3, lineW * 1.6), 0, Math.PI * 2);
              q.fill();
            });
          }
        }
      });
      q.restore();
      if (showLabels) {
        const shown = active.filter((t) => styles[t.id]?.visible),
          fs = (Math.max(13, tick - 1) * labelScale) / 100,
          line = 54,
          row = Math.max(30, fs * 1.65),
          pad = 14;
        q.font = `700 ${fs}px ${font}`;
        const maxText = Math.max(
            0,
            ...shown.map((t) => q.measureText(styles[t.id].name).width),
          ),
          boxW = line + maxText + pad * 2 + 10,
          boxH = shown.length * row + pad * 2,
          boxX = L + pw - boxW - 16,
          boxY = T + 16;
        q.fillStyle = "rgba(255,255,255,.96)";
        q.fillRect(boxX, boxY, boxW, boxH);
        shown.forEach((t, i) => {
          const s = styles[t.id],
            x = boxX + pad,
            y = boxY + pad + row * (i + 0.5);
          q.strokeStyle = s.color;
          q.lineWidth = lineW;
          q.lineCap = "round";
          q.beginPath();
          q.moveTo(x, y);
          q.lineTo(x + line, y);
          q.stroke();
          q.fillStyle = "#000";
          q.textAlign = "left";
          q.textBaseline = "middle";
          q.fillText(s.name, x + line + 8, y);
          hits.current.push({
            id: t.id,
            x: boxX,
            y: y - row / 2,
            w: boxW,
            h: row,
          });
        });
      }
      q.fillStyle = "#000";
      q.font = `700 ${title}px ${font}`;
      q.textAlign = "center";
      q.textBaseline = "bottom";
      q.fillText(xLabel, L + pw / 2, H - 10);
      q.save();
      q.translate(24, T + ph / 2);
      q.rotate(-Math.PI / 2);
      q.fillText(yLabel, 0, 0);
      q.restore();
    };
    draw();
    return;
  }, [
    active,
    styles,
    bounds,
    font,
    tick,
    title,
    lineW,
    frameW,
    plotStyle,
    xLabel,
    yLabel,
    showLabels,
    labelScale,
    plotSize,
    showYTickLabels,
    showYTickMarks,
  ]);
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files || [])].filter((f) =>
      /\.(txt|raw)$/i.test(f.name),
    );
    let p: Trace[] = [];
    const failed: string[] = [];
    for (const f of files) {
      try {
        const parsed = parseText(await f.text(), f.name);
        if (parsed.length) p.push(...parsed);
        else failed.push(f.name);
      } catch {
        failed.push(f.name);
      }
    }
    const s: Record<string, Style> = {};
    p.forEach(
      (t, i) =>
        (s[t.id] = {
          visible: true,
          name: t.file.replace(/\.(txt|raw)$/i, ""),
          color: palette[i % palette.length],
          labelX: 0.72,
          labelY: 0.08 + (i % 10) * 0.075,
          xMin: "",
          xMax: "",
          yMin: "",
          yMax: "",
        }),
    );
    setTraces(p);
    setStyles(s);
    const w = p.some((t) => t.wavelength === 265)
      ? 265
      : p[0]?.wavelength || 265;
    setWave(w);
    setGroup(p.find((t) => t.wavelength === w)?.group || "");
    setStatus(
      p.length
        ? `已读取 ${files.length - failed.length} 个文件，提取 ${p.length} 条波段曲线${failed.length ? `；${failed.length} 个文件未识别` : ""}`
        : "没有识别到可绘制数据；二进制 RAW 请先导出为文本格式",
    );
    e.target.value = "";
  }
  const edit = (id: string, p: Partial<Style>) =>
    setStyles((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  function down(e: ReactPointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    drag.current =
      hits.current.find(
        (h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h,
      )?.id || null;
    if (drag.current) e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    edit(drag.current, {
      labelX: Math.max(
        0,
        Math.min(1, (e.clientX - r.left - 92) / (r.width - 124)),
      ),
      labelY: Math.max(0, Math.min(1, (e.clientY - r.top - 30) / 414)),
    });
  }
  async function exportPng() {
    if (!canvas.current) return;
    await saveBlob(
      await canvasPng(canvas.current),
      `HPLC-${group || "plot"}-${wave}nm.png`,
      "HPLC chromatogram",
    );
  }
  const setB = (k: keyof Bounds, v: string) =>
    setBounds((b) => ({ ...b, [k]: +v }));
  useEffect(()=>{if(hplcApplying.current)return;const snap={styles,bounds},last=hplcHistory.current.at(-1);if(JSON.stringify(last)!==JSON.stringify(snap)){hplcHistory.current.push(snap);if(hplcHistory.current.length>50)hplcHistory.current.shift();hplcRedo.current=[]}},[styles,bounds]);
  const restoreHplcEdit=(s:{styles:Record<string,Style>;bounds:Bounds})=>{hplcApplying.current=true;setStyles(s.styles);setBounds(s.bounds);queueMicrotask(()=>{hplcApplying.current=false})};
  const clearHplc=()=>{if(!confirm("清空 HPLC 工作区的全部曲线和设置？"))return;setTraces([]);setStyles({});setBounds(empty);setStatus("上传 LabSolutions 导出的 TXT 文件开始绘图")};
  const hplcSnapshot=()=>({kind:"sciplot-hplc",version:1,savedAt:new Date().toISOString(),traces,styles,wave,group,bounds,font,tick,title,lineW,frameW,plotStyle,plotSize,normalization,showYTickLabels,showYTickMarks,xLabel,yLabel,xFactor,yFactor});
  const applyHplcProject=(s:any)=>{setTraces(s.traces||[]);setStyles(s.styles||{});setWave(s.wave||265);setGroup(s.group||"");setBounds(s.bounds||empty);setFont(s.font||"Arial");setTick(s.tick||16);setTitle(s.title||18);setLineW(s.lineW||3);setFrameW(s.frameW||3);setPlotStyle(s.plotStyle||"line");setPlotSize(s.plotSize||"1200x900");setNormalization(s.normalization||"none");setShowYTickLabels(s.showYTickLabels!==false);setShowYTickMarks(s.showYTickMarks!==false);setXLabel(s.xLabel||"Retention Time (min)");setYLabel(s.yLabel||"Intensity (mV)");setXFactor(s.xFactor||1);setYFactor(s.yFactor||1)};
  const saveHplcProject=async()=>{const snapshot=hplcSnapshot();localStorage.setItem("sciplot-hplc-workspace",JSON.stringify(snapshot));await saveBlob(new Blob([JSON.stringify(snapshot,null,2)],{type:"application/json"}),`HPLC-${group||"project"}-${Date.now()}.sciplot.json`,"SciPlot project")};
  const loadHplcProject=async(e:ChangeEvent<HTMLInputElement>)=>{const f=e.target.files?.[0];if(!f)return;try{const raw=JSON.parse(await f.text());const s=raw.snapshot||raw;if(!Array.isArray(s.traces))throw Error();applyHplcProject(s);setStatus(`已打开项目文件：${f.name}`)}catch{setStatus("无法识别该项目文件，请选择 HPLC .sciplot.json 文件")}e.target.value=""};
  const openHplcProject=()=>{try{const s=JSON.parse(localStorage.getItem("sciplot-hplc-workspace")||"null");if(!s)return;applyHplcProject(s);setStatus("已恢复浏览器中保存的 HPLC 项目")}catch{setStatus("项目恢复失败")}};
  return (
    <main>
      {showHplc && (
        <section className="hplc-toolbox">
          <header>
            <div>
              <p className="eyebrow">ANALYSIS TOOLBOX</p>
              <h2>定量与方法工具</h2>
            </div>
            <span>按需要展开，不影响下方快速绘图</span>
          </header>
          <details>
            <summary>
              <strong>混标保留时间建库与自动积分</strong>
              <span>适合确认目标物出峰顺序和保存 RT 模板</span>
            </summary>
            <StandardMixAnalyzer />
          </details>
          <details>
            <summary>
              <strong>HPLC 标准曲线</strong>
              <span>标准样积分、线性方程、R² 与曲线绘制</span>
            </summary>
            <div className="workspace-actions"><button onClick={()=>dispatchEvent(new CustomEvent("sciplot-calibration-action",{detail:"save"}))}>保存项目</button><button onClick={()=>dispatchEvent(new CustomEvent("sciplot-calibration-action",{detail:"open"}))}>打开项目</button><button className="danger-quiet" onClick={()=>confirm("清空标准曲线工作区？")&&dispatchEvent(new CustomEvent("sciplot-calibration-action",{detail:"clear"}))}>一键清空</button></div>
            <HplcCalibrationAnalyzer />
          </details>
        </section>
      )}
      <div className={showHplc?"suite-host hidden-workspace":"suite-host"}><LabSuite onSelectHplc={() => setShowHplc(true)} /></div>{" "}
      {showHplc && (
        <section id="quick-hplc" className="quick-hplc">
          <div className="quick-heading">
            <div className="quick-page-nav">
              <button
                onClick={() => {
                  setShowHplc(false);
                  globalThis.scrollTo({ top: 0, left: 0, behavior: "smooth" });
                }}
              >
                &larr; 返回分析方法
              </button>
            </div>
            <p className="eyebrow">HPLC CHROMATOGRAM</p>
            <h2>
              {
                "\u0048\u0050\u004c\u0043 \u8272\u8c31\u56fe\u4e13\u7528\u5de5\u4f5c\u533a"
              }
            </h2>
            <p>
              {
                "\u4e0a\u4f20 LabSolutions TXT\uff0c\u81ea\u52a8\u8bc6\u522b\u6ce2\u957f\u3001\u5206\u7ec4\u53e0\u52a0\u5e76\u7f16\u8f91\u66f2\u7ebf\u3002"
              }
            </p>
          </div>
          <label className="hplc-upload">
            <input
              type="file"
              accept=".txt,.raw,text/plain"
              multiple
              onChange={upload}
            />
            <strong>{"\u9009\u62e9 HPLC TXT \u6570\u636e\u6587\u4ef6"}</strong>
            <span>
              {
                "\u652f\u6301\u591a\u9009\uff1b\u8bfb\u53d6\u6210\u529f\u540e\u663e\u793a\u7ed8\u56fe\u548c\u66f2\u7ebf\u7f16\u8f91\u5de5\u4f5c\u533a"
              }
            </span>
          </label>
          <div className="hplc-project-open"><button type="button" onClick={()=>hplcProjectFile.current?.click()}>打开项目文件</button><button type="button" onClick={openHplcProject}>恢复浏览器项目</button><input ref={hplcProjectFile} hidden type="file" accept=".json,.sciplot.json" onChange={loadHplcProject}/><span>选择保存的 .sciplot.json，恢复原始数据、参数和绘图编辑。</span></div>
          <section className="status">{status}</section>
          {traces.length > 0 && (
            <>
              <div className="workspace hplc-plot-layout" style={{"--hplc-settings-width":`${hplcSidebarWidth}px`} as CSSProperties}>
                <aside className="controls plot-settings-sidebar">
                  <div className="plot-sidebar-resizer" role="separator" aria-label="拖动调整设置栏宽度" onPointerDown={e=>{hplcSidebarResize.current={x:e.clientX,width:hplcSidebarWidth};e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(hplcSidebarResize.current)setHplcSidebarWidth(Math.max(280,Math.min(640,hplcSidebarResize.current.width+e.clientX-hplcSidebarResize.current.x)))}} onPointerUp={()=>{hplcSidebarResize.current=null}} />
                  <button className="primary plot-export-top" onClick={exportPng} disabled={!active.length}>导出 PNG</button>
                  <div className="workspace-tool-head"><h2>绘图设置</h2><button type="button" className="danger-quiet" onClick={clearHplc}>一键清空</button></div>
                  <div className="workspace-actions"><button type="button" onClick={saveHplcProject}>保存项目文件</button><button type="button" onClick={()=>{if(hplcHistory.current.length<2)return;const now=hplcHistory.current.pop();if(now)hplcRedo.current.push(now);const prev=hplcHistory.current.at(-1);if(prev)restoreHplcEdit(prev)}}>撤销</button><button type="button" onClick={()=>{const next=hplcRedo.current.pop();if(!next)return;hplcHistory.current.push(next);restoreHplcEdit(next)}}>重做</button></div>
                  <label>
                    波段
                    <select
                      value={wave}
                      onChange={(e) => setWave(+e.target.value)}
                    >
                      {waves.length ? (
                        waves.map((w) => <option key={w}>{w}</option>)
                      ) : (
                        <option>265</option>
                      )}
                    </select>
                  </label>
                  <label>
                    类型
                    <select
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                    >
                      {groups.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <fieldset>
                    <legend>数据单位换算</legend>
                    <div className="two">
                      <label>
                        X 倍率
                        <select
                          value={xFactor}
                          onChange={(e) => setXFactor(+e.target.value)}
                        >
                          <option value="1">×1</option>
                          <option value="1000">×1000（V→mV）</option>
                          <option value="0.001">×0.001（mV→V）</option>
                          <option value="0.0166666666667">÷60（s→min）</option>
                          <option value="60">×60（min→s）</option>
                        </select>
                      </label>
                      <label>
                        Y 倍率
                        <select
                          value={yFactor}
                          onChange={(e) => setYFactor(+e.target.value)}
                        >
                          <option value="1">×1</option>
                          <option value="1000">×1000（A→mA）</option>
                          <option value="1000000">×10⁶（A→μA）</option>
                          <option value="0.001">×0.001（mA→A）</option>
                          <option value="0.000001">×10⁻⁶（μA→A）</option>
                        </select>
                      </label>
                    </div>
                    <button
                      onClick={() => setBounds(autoRange(active, styles))}
                    >
                      按换算后数据更新范围
                    </button>
                  </fieldset>
                  <fieldset>
                    <legend>显示范围</legend>
                    <div className="two">
                      {(["xMin", "xMax", "yMin", "yMax"] as const).map((k) => (
                        <label key={k}>
                          {k}
                          <input
                            type="number"
                            value={bounds[k]}
                            onChange={(e) => setB(k, e.target.value)}
                          />
                        </label>
                      ))}
                    </div>
                    <button
                      onClick={() => setBounds(autoRange(active, styles))}
                    >
                      自动范围
                    </button>
                  </fieldset>
                  <fieldset>
                    <legend>版式</legend>
                    <label>
                      横坐标名称及单位
                      <input
                        value={xLabel}
                        onChange={(e) => setXLabel(e.target.value)}
                      />
                    </label>
                    <label>
                      纵坐标名称及单位
                      <input
                        value={yLabel}
                        onChange={(e) => setYLabel(e.target.value)}
                      />
                    </label>
                    <label>
                      Y 数据归一化
                      <select
                        value={normalization}
                        onChange={(e) => setNormalization(e.target.value)}
                      >
                        <option value="none">不归一化</option>
                        <option value="max">峰值归一到 1</option>
                        <option value="percent">峰值归一到 100%</option>
                        <option value="area">面积归一到 1</option>
                      </select>
                    </label>
                    <label>
                      输出图片尺寸
                      <select
                        value={plotSize}
                        onChange={(e) => setPlotSize(e.target.value)}
                      >
                        <option value="1200x900">1200 × 900（4:3 常用）</option>
                        <option value="1800x1200">1800 × 1200（3:2 双栏）</option>
                        <option value="1920x1080">1920 × 1080（16:9 宽图）</option>
                        <option value="1600x1600">1600 × 1600（1:1 方图）</option>
                        <option value="2400x1800">2400 × 1800（4:3 高清）</option>
                      </select>
                    </label>
                    <label className="axis-visibility">
                      <input
                        type="checkbox"
                        checked={showYTickLabels}
                        onChange={(e) => setShowYTickLabels(e.target.checked)}
                      />
                      显示 Y 轴刻度数字
                    </label>
                    <label className="axis-visibility">
                      <input
                        type="checkbox"
                        checked={showYTickMarks}
                        onChange={(e) => setShowYTickMarks(e.target.checked)}
                      />
                      显示 Y 轴短刻度线（关闭后仍保留竖轴）
                    </label>
                    <label>
                      字体
                      <select
                        value={font}
                        onChange={(e) => setFont(e.target.value)}
                      >
                        <option>Arial</option>
                        <option>Microsoft YaHei</option>
                        <option>Times New Roman</option>
                      </select>
                    </label>
                    <div className="two">
                      <label>
                        坐标数字
                        <input
                          type="number"
                          value={tick}
                          onChange={(e) => setTick(+e.target.value)}
                        />
                      </label>
                      <label>
                        坐标标题
                        <input
                          type="number"
                          value={title}
                          onChange={(e) => setTitle(+e.target.value)}
                        />
                      </label>
                      <label>
                        曲线宽度
                        <input
                          type="number"
                          value={lineW}
                          onChange={(e) => setLineW(+e.target.value)}
                        />
                      </label>
                      <label>
                        边框宽度
                        <input
                          type="number"
                          value={frameW}
                          onChange={(e) => setFrameW(+e.target.value)}
                        />
                      </label>
                    </div>
                  </fieldset>
                  <section className="curve-panel curve-panel-sidebar">
                    <div className="section-title">
                      <div><p className="eyebrow">CURVE MANAGER</p><h2>逐条曲线编辑</h2></div>
                      <p>显示、改名、颜色、范围和标注位置。</p>
                    </div>
                    {active.length ? <div className="curve-list">{active.map((t) => {
                      const s = styles[t.id] || {visible:true,name:t.file.replace(/\.(txt|raw)$/i,""),color:palette[0],labelX:.72,labelY:.08,xMin:"",xMax:"",yMin:"",yMax:""};
                      return <article className="curve" key={t.id}>
                        <div className="curve-top">
                          <input aria-label="颜色" type="color" value={s.color} onChange={(e)=>edit(t.id,{color:e.target.value})}/>
                          <input className="name" value={s.name} onChange={(e)=>edit(t.id,{name:e.target.value})}/>
                          <label className="check"><input type="checkbox" checked={s.visible} onChange={(e)=>edit(t.id,{visible:e.target.checked})}/>显示</label>
                          <button onClick={()=>setStyles((o)=>Object.fromEntries(Object.entries(o).map(([id,v])=>[id,{...v,visible:id===t.id}])))}>仅看此线</button>
                        </div>
                        <div className="curve-bottom curve-data-range">
                          {(["xMin","xMax","yMin","yMax"] as const).map((key)=><label key={key}>{key.replace("Min"," min").replace("Max"," max")}<input value={s[key]} onChange={(e)=>edit(t.id,{[key]:e.target.value})} placeholder="自动"/></label>)}
                        </div>
                        <div className="curve-bottom curve-label-position">
                          <span title={t.file}>{t.file}</span>
                          <label>标注 X<input type="number" min="0" max="1" step="0.01" value={s.labelX.toFixed(2)} onChange={(e)=>edit(t.id,{labelX:+e.target.value})}/></label>
                          <label>标注 Y<input type="number" min="0" max="1" step="0.01" value={s.labelY.toFixed(2)} onChange={(e)=>edit(t.id,{labelY:+e.target.value})}/></label>
                        </div>
                      </article>;
                    })}</div> : <div className="empty">当前波段暂无曲线。</div>}
                  </section>
                </aside>
                <section className="stage">
                  <div className="plot-head">
                    <div>
                      <strong>{group || "等待上传"}</strong>
                      <span>
                        {wave} nm · {active.length} 条曲线
                      </span>
                    </div>
                    <span>拖动画布内文字可移动标注</span>
                  </div>
                  <canvas
                    ref={canvas}
                    onPointerDown={down}
                    onPointerMove={move}
                    onPointerUp={() => (drag.current = null)}
                    aria-label="HPLC 色谱叠加图"
                  />
                </section>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
