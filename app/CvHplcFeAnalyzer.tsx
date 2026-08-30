"use client";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { canvasPng, saveBlob, saveText } from "./download";
const F = 96485.33212,
  P = ["HMFCA", "DFF", "FFCA", "FDCA"],
  Z: any = { DFF: 2, HMFCA: 2, FFCA: 4, FDCA: 6 },
  C: any = {
    HMF: "#374151",
    DFF: "#8b5cf6",
    HMFCA: "#0ea5e9",
    FFCA: "#f59e0b",
    FDCA: "#16a34a",
    total: "#087c91",
  };
type Q = {
  file: string;
  end: number;
  cycles: number;
  sec: number;
  plus: number;
  minus: number;
  net: number;
  detail: { cycle: number; plus: number; minus: number; net: number }[];
};
type CS = Record<number, Record<string, number>>;
async function text(f: File) {
  let b = await f.arrayBuffer(),
    s = new TextDecoder().decode(b);
  return (s.match(/\uFFFD/g) || []).length > 2
    ? new TextDecoder("gb18030").decode(b)
    : s;
}
function iq(p: number[][]) {
  let plus = 0,
    minus = 0;
  for (let i = 1; i < p.length; i++) {
    let [t0, i0] = p[i - 1],
      [t1, i1] = p[i],
      dt = t1 - t0;
    if (dt <= 0 || dt > 2) continue;
    if (i0 * i1 >= 0) {
      if (i0 >= 0) plus += ((i0 + i1) * dt) / 2;
      else minus += ((i0 + i1) * dt) / 2;
    } else {
      let z = (dt * Math.abs(i0)) / (Math.abs(i0) + Math.abs(i1));
      if (i0 > 0) {
        plus += (i0 * z) / 2;
        minus += (i1 * (dt - z)) / 2;
      } else {
        minus += (i0 * z) / 2;
        plus += (i1 * (dt - z)) / 2;
      }
    }
  }
  return { plus, minus, net: plus + minus };
}
function dta(s: string, n: string): Q | null {
  let ms = [...n.matchAll(/CV[-_ ]?(\d+)/gi)],
    end = +(ms.at(-1)?.[1] || NaN),
    cy = +(s.match(/^CYCLES\s+IQUANT\s+(\d+)/m)?.[1] || 0),
    a = s.replace(/\r/g, "").split("\n"),
    h = a.findIndex((x) => /^\s*Pt\s+T\s+Vf\s+Im/i.test(x)),
    p = a
      .slice(h + 2)
      .map((x) => x.trim().split(/\s+/))
      .filter((x) => x.length > 3)
      .map((x) => [+x[1], +x[3]])
      .filter((x) => isFinite(x[0]) && isFinite(x[1]));
  if (h < 0 || !isFinite(end)) return null;
  let total = iq(p),
    detail = Array.from({ length: cy }, (_, k) => {
      let x = iq(
        p.slice(
          Math.floor((k * (p.length - 1)) / cy),
          Math.floor(((k + 1) * (p.length - 1)) / cy) + 1,
        ),
      );
      return { cycle: end - cy + k + 1, ...x };
    });
  return {
    file: n,
    end,
    cycles: cy,
    sec: (p.at(-1)?.[0] || 0) - (p[0]?.[0] || 0),
    ...total,
    detail,
  };
}
function quant(s: string) {
  let o: CS = {},
    name = "",
    head: string[] = [];
  for (let l of s.replace(/\r/g, "").split("\n")) {
    let a = l.split("\t").map((x) => x.trim());
    if (a[0]?.toLowerCase() === "name") {
      name = (a[1] || "").toUpperCase();
      head = [];
      continue;
    }
    if (
      name &&
      a.some((x) => x.includes("数据文件名")) &&
      a.some((x) => x.includes("浓度"))
    ) {
      head = a;
      continue;
    }
    let fi = head.findIndex((x) => x.includes("数据文件名")),
      ci = head.findIndex((x) => x.includes("浓度")),
      m = (a[fi] || "").match(/CV[-_ ]?(\d+)/i);
    if (m) (o[+m[1]] ??= {})[name] = isFinite(+a[ci]) ? +a[ci] : 0;
  }
  return o;
}
export default function CvHplcFeAnalyzer() {
  let [qs, setQs] = useState<Q[]>([]),
    [cs, setCs] = useState<CS>({}),
    [vol, setVol] = useState(10),
    [sample, setSample] = useState(0.1),
    [fac, setFac] = useState(1),
    [fallback, setFallback] = useState(10),
    [pot, setPot] = useState(""),
    [metric, setMetric] = useState("totalFe"),
    [plotRatio, setPlotRatio] = useState("16:9"),
    [msg, setMsg] = useState("");
  let canvas = useRef<HTMLCanvasElement>(null);
  async function upQ(e: ChangeEvent<HTMLInputElement>) {
    let a: Q[] = [];
    for (let f of [...(e.target.files || [])]) {
      let q = dta(await text(f), f.name);
      if (q) a.push(q);
    }
    setQs(a.sort((x, y) => x.end - y.end));
    setMsg(`已读取 ${a.length} 个CV分段文件`);
  }
  async function upC(e: ChangeEvent<HTMLInputElement>) {
    let o: CS = {};
    for (let f of [...(e.target.files || [])])
      Object.entries(quant(await text(f))).forEach(
        ([k, v]) => (o[+k] = { ...(o[+k] || {}), ...v }),
      );
    setCs(o);
    setMsg(`已读取 ${Object.keys(o).length} 个取样点；CV-0为0时刻基线`);
  }
  let rows = useMemo(() => {
    let base = cs[0] || {},
      b = (base.HMF || 0) * fac || fallback,
      initial = b * vol,
      qp = 0,
      qn = 0,
      sec = 0,
      withdrawn: Record<string, number> = {},
      previous = base,
      samplesTaken = cs[0] ? 1 : 0;
    let a = qs.map((q) => {
      Object.keys(previous).forEach(
        (n) =>
          (withdrawn[n] =
            (withdrawn[n] || 0) +
            (previous[n] || 0) * fac * Math.max(0, sample)),
      );
      qp += q.plus;
      qn += q.net;
      sec += q.sec;
      let c = cs[q.end] || {},
        remainingVolume = Math.max(0, vol - sample * samplesTaken),
        amt: any = {},
        fe: any = {},
        y: any = {},
        sel: any = {};
      for (let n of P) {
        const currentTotal =
            (c[n] || 0) * fac * remainingVolume + (withdrawn[n] || 0),
          initialTotal = (base[n] || 0) * fac * vol;
        amt[n] = Math.max(0, currentTotal - initialTotal);
        fe[n] =
          Math.abs(qn) > 1e-12
            ? ((amt[n] * 1e-6 * Z[n] * F) / Math.abs(qn)) * 100
            : 0;
        y[n] = initial > 0 ? (amt[n] / initial) * 100 : 0;
      }
      let sum = P.reduce((s, n) => s + amt[n], 0);
      P.forEach((n) => (sel[n] = sum > 0 ? (amt[n] / sum) * 100 : 0));
      const hmfRemaining =
          (c.HMF || 0) * fac * remainingVolume + (withdrawn.HMF || 0),
        conv =
          initial > 0
            ? Math.max(
                0,
                Math.min(100, ((initial - hmfRemaining) / initial) * 100),
              )
            : 0;
      previous = c;
      samplesTaken++;
      return {
        ...q,
        time: sec / 60,
        qp,
        qn,
        c,
        conv,
        fe,
        y,
        sel,
        total: P.reduce((s, n) => s + fe[n], 0),
      };
    });
    if (cs[0])
      a.unshift({
        end: 0,
        cycles: 0,
        sec: 0,
        plus: 0,
        minus: 0,
        net: 0,
        time: 0,
        qp: 0,
        qn: 0,
        c: base,
        conv: 0,
        fe: {},
        y: {},
        sel: {},
        total: 0,
      });
    return a;
  }, [qs, cs, vol, sample, fac, fallback]);
  function csv() {
    let h = [
      "CV cycles",
      "Reaction time (min)",
      "HMF concentration",
      "HMF conversion (%)",
      ...P.flatMap((n) => [
        n + " concentration",
        n + " yield (%)",
        n + " FE (%)",
        n + " selectivity (%)",
      ]),
      "+Q segment (C)",
      "-Q segment (C)",
      "Cumulative +Q (C)",
      "Cumulative Q = Σ(+Q)+Σ(-Q) (C)",
      "Total FE (%)",
    ];
    return [
      h.join(","),
      ...rows.map((r) =>
        [
          r.end,
          r.time,
          (r.c.HMF || 0) * fac,
          r.conv,
          ...P.flatMap((n) => [
            (r.c[n] || 0) * fac,
            r.y[n] || 0,
            r.fe[n] || 0,
            r.sel[n] || 0,
          ]),
          r.plus,
          r.minus,
          r.qp,
          r.qn,
          r.total,
        ].join(","),
      ),
    ].join("\r\n");
  }
  useEffect(() => {
    let c = canvas.current;
    if (!c || !rows.length) return;
    let W = 1200,
      H =
        plotRatio === "4:3"
          ? 900
          : plotRatio === "3:2"
            ? 800
            : plotRatio === "1:1"
              ? 1200
              : 675,
      g = c.getContext("2d")!;
    c.width = W;
    c.height = H;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    let L = 125,
      T = 82,
      R = 190,
      pw = W - L - R,
      ph = H - T - 98,
      S =
        metric === "conc"
          ? ["HMF", ...P]
          : metric === "conv"
            ? ["HMF"]
            : metric === "totalFe"
              ? ["total"]
              : P,
      x1 = Math.max(...rows.map((r) => r.end), 1),
      val = (r: any, n: string) =>
        metric === "conc"
          ? (r.c[n] || 0) * fac
          : metric === "conv"
            ? r.conv
            : metric === "yield"
              ? r.y[n] || 0
              : metric === "fe"
                ? r.fe[n] || 0
                : r.total,
      rawMax = Math.max(1, ...rows.flatMap((r) => S.map((n) => val(r, n)))),
      step =
        rawMax <= 10
          ? 2
          : rawMax <= 50
            ? 10
            : rawMax <= 100
              ? 20
              : Math.ceil(rawMax / 5 / 10) * 10,
      y1 = Math.ceil(rawMax / step) * step,
      sx = (x: number) => L + (x / x1) * pw,
      sy = (y: number) => T + ph - (y / y1) * ph,
      title =
        metric === "conc"
          ? "Concentration vs. CV cycles"
          : metric === "conv"
            ? "HMF conversion vs. CV cycles"
            : metric === "yield"
              ? "Product yield vs. CV cycles"
              : metric === "fe"
                ? "Faradaic efficiency vs. CV cycles"
                : "Total Faradaic efficiency vs. CV cycles",
      yl =
        metric === "conc"
          ? "Concentration (mM)"
          : metric === "conv"
            ? "HMF conversion (%)"
            : metric === "yield"
              ? "Yield (%)"
              : "Faradaic efficiency (%)";
    g.font = "bold 22px Arial";
    g.fillStyle = "#18272f";
    g.textAlign = "center";
    g.fillText(title, W / 2, 34);
    g.font = "16px Arial";
    g.strokeStyle = "#dce6ea";
    g.lineWidth = 1;
    g.textAlign = "right";
    for (let i = 0; i <= 5; i++) {
      let y = (y1 * i) / 5,
        py = sy(y);
      g.beginPath();
      g.moveTo(L, py);
      g.lineTo(L + pw, py);
      g.stroke();
      g.fillStyle = "#34454d";
      g.fillText(y.toFixed(y1 <= 10 ? 1 : 0), L - 14, py + 6);
    }
    g.strokeStyle = "#18272f";
    g.lineWidth = 2;
    g.strokeRect(L, T, pw, ph);
    g.textAlign = "center";
    rows.forEach((r) => {
      g.fillStyle = "#34454d";
      g.fillText(String(r.end), sx(r.end), T + ph + 28);
    });
    g.font = "bold 18px Arial";
    g.fillText("CV cycles", L + pw / 2, H - 22);
    g.save();
    g.translate(32, T + ph / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(yl, 0, 0);
    g.restore();
    S.forEach((n, si) => {
      g.strokeStyle = C[n];
      g.fillStyle = C[n];
      g.lineWidth = 3;
      g.beginPath();
      rows.forEach((r, i) =>
        i
          ? g.lineTo(sx(r.end), sy(val(r, n)))
          : g.moveTo(sx(r.end), sy(val(r, n))),
      );
      g.stroke();
      rows.forEach((r) => {
        g.beginPath();
        g.arc(sx(r.end), sy(val(r, n)), 5, 0, Math.PI * 2);
        g.fill();
      });
      let label = n === "total" ? "Total FE" : n;
      g.fillStyle = C[n];
      g.fillRect(L + pw + 24, T + 14 + si * 24, 24, 3);
      g.beginPath();
      g.arc(L + pw + 36, T + 15.5 + si * 24, 4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#263840";
      g.font = "15px Arial";
      g.textAlign = "left";
      g.fillText(label, L + pw + 57, T + 21 + si * 24);
    });
  }, [rows, metric, fac, plotRatio]);
  async function png() {
    if (canvas.current)
      await saveBlob(
        await canvasPng(canvas.current),
        "CV-HPLC-plot.png",
        "CV HPLC plot",
      );
  }
  return (
    <details className="cv-fe-card">
      <summary>
        <strong>不常用功能 · 分段CV电荷与HPLC定量联算</strong>
        <span>点击展开</span>
      </summary>
      <div className="cv-fe-body">
        <div className="workspace-actions"><button type="button" onClick={async()=>{const project={qs,cs,vol,sample,fac,fallback,pot,metric,plotRatio};if(await saveText(JSON.stringify(project,null,2),`CV-HPLC-${Date.now()}.sciplot.json`,"application/json;charset=utf-8","SciPlot project")){localStorage.setItem("sciplot-cv-hplc",JSON.stringify(project));setMsg("项目已保存到所选位置")}}}>保存项目文件</button><button type="button" onClick={()=>{try{const s=JSON.parse(localStorage.getItem("sciplot-cv-hplc")||"null");if(!s)return;setQs(s.qs||[]);setCs(s.cs||{});setVol(s.vol||10);setSample(s.sample||.1);setFac(s.fac||1);setFallback(s.fallback||10);setPot(s.pot||"");setMetric(s.metric||"totalFe");setPlotRatio(s.plotRatio||"16:9");setMsg("已恢复保存的联算项目")}catch{setMsg("项目恢复失败")}}}>打开项目</button><button type="button" className="danger-quiet" onClick={()=>{if(!confirm("清空 CV–HPLC 联算数据？"))return;setQs([]);setCs({});setMsg("")}}>一键清空</button></div>
        <div className="cv-fe-upload">
          <label>
            上传HPLC定量TXT
            <input type="file" multiple onChange={upC} />
          </label>
          <label>
            上传全部CV DTA
            <input type="file" multiple onChange={upQ} />
          </label>
        </div>
        <div className="cv-fe-options">
          <label>
            初始体积
            <input
              type="number"
              value={vol}
              onChange={(e) => setVol(+e.target.value)}
            />
          </label>
          <label>
            取样/mL
            <input
              type="number"
              value={sample}
              onChange={(e) => setSample(+e.target.value)}
            />
          </label>
          <label>
            浓度倍率
            <input
              type="number"
              value={fac}
              onChange={(e) => setFac(+e.target.value)}
            />
          </label>
          <label>
            CV0无HMF时回退值
            <input
              type="number"
              value={fallback}
              onChange={(e) => setFallback(+e.target.value)}
            />
          </label>
        </div>
        <p>{msg}</p>
        {rows.length > 0 && (
          <>
            <div className="table-scroll wide-results">
              <table>
                <thead>
                  <tr>
                    <th rowSpan={2}>CV圈数</th>
                    <th rowSpan={2}>时间/min</th>
                    <th colSpan={2}>HMF</th>
                    {P.map((n) => (
                      <th colSpan={4} key={n}>
                        {n}
                      </th>
                    ))}
                    <th rowSpan={2}>本段+Q/C</th>
                    <th rowSpan={2}>本段−Q/C</th>
                    <th rowSpan={2}>累计+Q/C</th>
                    <th rowSpan={2}>
                      累计Q/C
                      <br />
                      FE分母
                    </th>
                    <th rowSpan={2}>总FE</th>
                  </tr>
                  <tr>
                    <th>浓度/mM</th>
                    <th>转化率</th>
                    {P.flatMap((n) => [
                      <th key={n + "hc"}>浓度/mM</th>,
                      <th key={n + "hy"}>产率</th>,
                      <th key={n + "hf"}>FE</th>,
                      <th key={n + "hs"}>选择性</th>,
                    ])}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.end}>
                      <td>{r.end}</td>
                      <td>{r.time.toFixed(2)}</td>
                      <td>{((r.c.HMF || 0) * fac).toFixed(3)}</td>
                      <td>{r.conv.toFixed(2)}%</td>
                      {P.flatMap((n) => [
                        <td key={n + 1}>{((r.c[n] || 0) * fac).toFixed(3)}</td>,
                        <td key={n + 2}>{(r.y[n] || 0).toFixed(2)}%</td>,
                        <td key={n + 3}>{(r.fe[n] || 0).toFixed(2)}%</td>,
                        <td key={n + 4}>{(r.sel[n] || 0).toFixed(2)}%</td>,
                      ])}
                      <td>{r.plus.toFixed(3)}</td>
                      <td>{r.minus.toFixed(3)}</td>
                      <td>{r.qp.toFixed(3)}</td>
                      <td>{r.qn.toFixed(3)}</td>
                      <td>{r.total.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details className="cycle-charge-details">
              <summary>查看逐圈电荷与各文件合计</summary>
              {qs.map((q) => {
                let cumulative = 0;
                return (
                  <div className="table-scroll" key={q.file}>
                    <div className="charge-file-label">{q.file}</div>
                    <table>
                      <thead>
                        <tr>
                          <th>圈数</th>
                          <th>+Q/C</th>
                          <th>−Q/C</th>
                          <th>Q/C</th>
                          <th>文件内累计Q/C</th>
                        </tr>
                      </thead>
                      <tbody>
                        {q.detail.map((d) => {
                          cumulative += d.net;
                          return (
                            <tr key={d.cycle}>
                              <td>{d.cycle}</td>
                              <td>{d.plus.toFixed(5)}</td>
                              <td>{d.minus.toFixed(5)}</td>
                              <td>{d.net.toFixed(5)}</td>
                              <td>{cumulative.toFixed(5)}</td>
                            </tr>
                          );
                        })}
                        <tr className="charge-total">
                          <td>
                            文件合计（{q.end - q.cycles + 1}–{q.end}圈）
                          </td>
                          <td>{q.plus.toFixed(5)}</td>
                          <td>{q.minus.toFixed(5)}</td>
                          <td>{q.net.toFixed(5)}</td>
                          <td>{q.net.toFixed(5)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </details>
            <div className="cv-fe-plot-tools">
              <label>
                绘图指标
                <select
                  value={metric}
                  onChange={(e) => setMetric(e.target.value)}
                >
                  <option value="conc">浓度</option>
                  <option value="conv">HMF转化率</option>
                  <option value="yield">产率</option>
                  <option value="fe">分项FE</option>
                  <option value="totalFe">总FE</option>
                </select>
              </label>
              <label>
                输出图比例
                <select
                  value={plotRatio}
                  onChange={(e) => setPlotRatio(e.target.value)}
                >
                  <option value="4:3">4:3</option>
                  <option value="3:2">3:2</option>
                  <option value="16:9">16:9</option>
                  <option value="1:1">1:1</option>
                </select>
              </label>
              <button onClick={png}>导出PNG</button>
              <button
                onClick={() =>
                  saveBlob(
                    new Blob(["\uFEFF" + csv()]),
                    "CV-HPLC-wide-results.csv",
                    "Results",
                  )
                }
              >
                导出宽表CSV
              </button>
            </div>
            <div className="quant-canvas">
              <canvas ref={canvas} />
            </div>
          </>
        )}
      </div>
    </details>
  );
}
