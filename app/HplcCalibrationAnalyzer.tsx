"use client";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { detectSpectrumPeaks, SpectrumPoint } from "./spectralPeaks";
type Standard = {
  id: string;
  file: string;
  concentration: number;
  points: SpectrumPoint[];
  left: number;
  right: number;
  rt: number;
  area: number;
  include: boolean;
};
const parse = (text: string): SpectrumPoint[] =>
  text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) =>
      l
        .trim()
        .split(/[\t,; ]+/)
        .map(Number),
    )
    .filter(
      (v) => v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]),
    )
    .map((v) => [v[0], v[1]]);
const concentrationFromName = (name: string) => {
  const m = name.match(/(-?\d+(?:\.\d+)?)\s*(?:mM|mmol|mg|ug|μg|ppm)?/i);
  return m ? +m[1] : 0;
};
function integrate(points: SpectrumPoint[], left: number, right: number) {
  const p = points
    .filter((v) => v[0] >= left && v[0] <= right)
    .sort((a, b) => a[0] - b[0]);
  if (p.length < 2) return { area: 0, rt: NaN };
  const x0 = p[0][0],
    x1 = p.at(-1)![0],
    y0 = p[0][1],
    y1 = p.at(-1)![1],
    corrected = p.map(
      ([x, y]) =>
        [
          x,
          Math.max(0, y - (y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1))),
        ] as SpectrumPoint,
    );
  let area = 0;
  for (let i = 1; i < corrected.length; i++)
    area +=
      ((corrected[i][0] - corrected[i - 1][0]) *
        (corrected[i][1] + corrected[i - 1][1])) /
      2;
  const apex = corrected.reduce((a, b) => (b[1] > a[1] ? b : a));
  return { area: Math.max(0, area), rt: apex[0] };
}
function fit(rows: Standard[], throughZero: boolean) {
  const p = rows.filter(
    (r) =>
      r.include && Number.isFinite(r.concentration) && Number.isFinite(r.area),
  );
  if (p.length < 2) return { m: NaN, b: NaN, r2: NaN, rmse: NaN, n: p.length };
  const mx = p.reduce((s, r) => s + r.concentration, 0) / p.length,
    my = p.reduce((s, r) => s + r.area, 0) / p.length,
    m = throughZero
      ? p.reduce((s, r) => s + r.concentration * r.area, 0) /
        Math.max(
          1e-30,
          p.reduce((s, r) => s + r.concentration * r.concentration, 0),
        )
      : p.reduce((s, r) => s + (r.concentration - mx) * (r.area - my), 0) /
        Math.max(
          1e-30,
          p.reduce((s, r) => s + (r.concentration - mx) ** 2, 0),
        ),
    b = throughZero ? 0 : my - m * mx,
    sse = p.reduce((s, r) => s + (r.area - (m * r.concentration + b)) ** 2, 0),
    sst = p.reduce((s, r) => s + (r.area - my) ** 2, 0);
  return {
    m,
    b,
    r2: sst > 0 ? 1 - sse / sst : 0,
    rmse: Math.sqrt(sse / Math.max(1, p.length - (throughZero ? 1 : 2))),
    n: p.length,
  };
}
export default function HplcCalibrationAnalyzer() {
  const [rows, setRows] = useState<Standard[]>([]),
    [name, setName] = useState("目标物"),
    [mode, setMode] = useState<"auto" | "manual">("auto"),
    [target, setTarget] = useState(""),
    [tolerance, setTolerance] = useState(0.15),
    [left, setLeft] = useState(""),
    [right, setRight] = useState(""),
    [throughZero, setThroughZero] = useState(false),
    [message, setMessage] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const result = useMemo(() => fit(rows, throughZero), [rows, throughZero]);
  function recalc(source = rows, nextMode = mode) {
    let targetRt = Number(target);
    if (!Number.isFinite(targetRt)) {
      const first = source[0],
        peaks = first
          ? detectSpectrumPeaks(first.points, {
              polarity: "positive",
              maxPeaks: 12,
              minSnr: 4,
            }).peaks
          : [];
      targetRt = peaks.sort((a, b) => b.prominence - a.prominence)[0]?.x ?? NaN;
      if (Number.isFinite(targetRt)) setTarget(String(targetRt));
    }
    const out = source.map((r) => {
      let l = +left,
        rr = +right;
      if (nextMode === "auto" && Number.isFinite(targetRt)) {
        const peaks = detectSpectrumPeaks(r.points, {
            polarity: "positive",
            maxPeaks: 30,
            minDistance: tolerance * 0.35,
            minSnr: 3.5,
          }).peaks,
          targetPeak = peaks
            .filter((p) => Math.abs(p.x - targetRt) <= tolerance)
            .sort(
              (a, b) => Math.abs(a.x - targetRt) - Math.abs(b.x - targetRt),
            )[0];
        l = targetPeak?.left ?? targetRt - tolerance;
        rr = targetPeak?.right ?? targetRt + tolerance;
      } else if (!Number.isFinite(l) || !Number.isFinite(rr)) {
        l = Number.isFinite(targetRt)
          ? targetRt - tolerance
          : (r.points[0]?.[0] ?? 0);
        rr = Number.isFinite(targetRt)
          ? targetRt + tolerance
          : (r.points.at(-1)?.[0] ?? 1);
      }
      const q = integrate(r.points, l, rr);
      return { ...r, left: l, right: rr, rt: q.rt, area: q.area };
    });
    setRows(out);
    setMessage(
      `已按${nextMode === "auto" ? "自动峰位" : "手动区域"}完成 ${out.length} 个标准样积分。`,
    );
  }
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files || [])],
      next: Standard[] = [];
    for (const f of files) {
      const points = parse(await f.text());
      if (points.length >= 10)
        next.push({
          id: f.name + f.size,
          file: f.name,
          concentration: concentrationFromName(f.name),
          points,
          left: 0,
          right: 0,
          rt: NaN,
          area: 0,
          include: true,
        });
    }
    setRows(next);
    setMessage(
      next.length
        ? `已读取 ${next.length} 个标准样；请检查浓度后执行积分。`
        : "未识别到有效两列色谱数据。",
    );
  }
  useEffect(() => {
    const c = canvas.current;
    if (!c || result.n < 2) return;
    const g = c.getContext("2d")!,
      W = 1000,
      H = 620,
      L = 110,
      R = 45,
      T = 55,
      B = 90,
      p = rows.filter((r) => r.include),
      xMax = Math.max(1, ...p.map((r) => r.concentration)) * 1.08,
      yMax = Math.max(1, ...p.map((r) => r.area)) * 1.12,
      sx = (x: number) => L + (x / xMax) * (W - L - R),
      sy = (y: number) => T + ((yMax - y) / yMax) * (H - T - B);
    c.width = W;
    c.height = H;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "#172b36";
    g.lineWidth = 2.5;
    g.strokeRect(L, T, W - L - R, H - T - B);
    g.font = "17px Arial";
    g.fillStyle = "#334a56";
    for (let i = 0; i <= 5; i++) {
      const x = (xMax * i) / 5,
        y = (yMax * i) / 5;
      g.textAlign = "center";
      g.fillText(x.toPrecision(3), sx(x), H - B + 28);
      g.textAlign = "right";
      g.fillText(y.toPrecision(3), L - 12, sy(y) + 6);
    }
    g.strokeStyle = "#0b7892";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(sx(0), sy(result.b));
    g.lineTo(sx(xMax), sy(result.m * xMax + result.b));
    g.stroke();
    g.fillStyle = "#e24a4a";
    p.forEach((r) => {
      g.beginPath();
      g.arc(sx(r.concentration), sy(r.area), 6, 0, Math.PI * 2);
      g.fill();
    });
    g.fillStyle = "#172b36";
    g.font = "700 23px Arial";
    g.textAlign = "center";
    g.fillText(
      `${name} calibration: Area = ${result.m.toPrecision(6)} × C ${result.b >= 0 ? "+" : "−"} ${Math.abs(result.b).toPrecision(5)}; R² = ${result.r2.toFixed(6)}`,
      W / 2,
      30,
    );
    g.fillText("Concentration", L + (W - L - R) / 2, H - 24);
    g.save();
    g.translate(30, T + (H - T - B) / 2);
    g.rotate(-Math.PI / 2);
    g.fillText("Integrated peak area", 0, 0);
    g.restore();
  }, [rows, result, name]);
  return (
    <section className="calibration-card">
      <header>
        <div>
          <p>HPLC CALIBRATION</p>
          <h3>标准曲线与区域积分</h3>
          <span>
            上传不同浓度标准样，自动或手动锁定同一目标峰，计算基线校正面积、回归方程和
            R²。
          </span>
        </div>
        <label>
          上传标准样 TXT/CSV
          <input
            type="file"
            accept=".txt,.csv,text/plain"
            multiple
            onChange={upload}
          />
        </label>
      </header>
      <div className="calibration-controls">
        <label>
          物质名称
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          积分方式
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "auto" | "manual")}
          >
            <option value="auto">自动识别峰位与峰谷</option>
            <option value="manual">手动统一积分区域</option>
          </select>
        </label>
        <label>
          目标 RT / min
          <input
            type="number"
            step="any"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="自动"
          />
        </label>
        {mode === "auto" ? (
          <label>
            RT 容差 / min
            <input
              type="number"
              min=".01"
              step=".01"
              value={tolerance}
              onChange={(e) => setTolerance(+e.target.value)}
            />
          </label>
        ) : (
          <>
            <label>
              积分起点
              <input
                type="number"
                step="any"
                value={left}
                onChange={(e) => setLeft(e.target.value)}
              />
            </label>
            <label>
              积分终点
              <input
                type="number"
                step="any"
                value={right}
                onChange={(e) => setRight(e.target.value)}
              />
            </label>
          </>
        )}
        <label className="inline-check">
          <input
            type="checkbox"
            checked={throughZero}
            onChange={(e) => setThroughZero(e.target.checked)}
          />
          强制过原点
        </label>
        <button onClick={() => recalc()}>执行积分并拟合</button>
      </div>
      {message && <p className="standard-mix-message">{message}</p>}
      {rows.length > 0 && (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>计入</th>
                  <th>文件</th>
                  <th>浓度</th>
                  <th>RT</th>
                  <th>积分起点</th>
                  <th>积分终点</th>
                  <th>峰面积</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={r.include}
                        onChange={(e) =>
                          setRows((v) =>
                            v.map((x) =>
                              x.id === r.id
                                ? { ...x, include: e.target.checked }
                                : x,
                            ),
                          )
                        }
                      />
                    </td>
                    <td>{r.file}</td>
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={r.concentration}
                        onChange={(e) =>
                          setRows((v) =>
                            v.map((x) =>
                              x.id === r.id
                                ? { ...x, concentration: +e.target.value }
                                : x,
                            ),
                          )
                        }
                      />
                    </td>
                    <td>{Number.isFinite(r.rt) ? r.rt.toFixed(5) : "-"}</td>
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={r.left}
                        onChange={(e) => {
                          const l = +e.target.value,
                            q = integrate(r.points, l, r.right);
                          setRows((v) =>
                            v.map((x) =>
                              x.id === r.id ? { ...x, left: l, ...q } : x,
                            ),
                          );
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="any"
                        value={r.right}
                        onChange={(e) => {
                          const rr = +e.target.value,
                            q = integrate(r.points, r.left, rr);
                          setRows((v) =>
                            v.map((x) =>
                              x.id === r.id ? { ...x, right: rr, ...q } : x,
                            ),
                          );
                        }}
                      />
                    </td>
                    <td>{r.area.toPrecision(7)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="calibration-result">
            <strong>
              Area = {Number.isFinite(result.m) ? result.m.toPrecision(7) : "-"}{" "}
              × C {result.b >= 0 ? "+" : "−"}{" "}
              {Number.isFinite(result.b)
                ? Math.abs(result.b).toPrecision(6)
                : "-"}
            </strong>
            <span>
              R² = {Number.isFinite(result.r2) ? result.r2.toFixed(7) : "-"} ·
              RMSE ={" "}
              {Number.isFinite(result.rmse) ? result.rmse.toPrecision(5) : "-"}{" "}
              · n = {result.n}
            </span>
          </div>
          <canvas ref={canvas} />
        </>
      )}
    </section>
  );
}
