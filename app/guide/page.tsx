const groups = [
  {
    title: "快速开始",
    intro: "第一次使用只需完成四步。",
    items: [
      "在首页选择绘图类型。平台会根据类型加载对应的数据处理流程。",
      "上传 TXT、CSV、Gamry DTA、文本型 RAW，或直接粘贴表格；系统会自动识别数字列并推荐 X/Y。",
      "检查自动识别结果，需要时调整列、单位、参比电极、积分区间或定量参数。",
      "点击绘图后调整范围、刻度、图例、文字与期刊模板，最后导出 PNG 或 CSV。",
    ],
  },
  {
    title: "数据导入与自动识别",
    intro: "上传后优先自动完成常见设置，也保留完整手动控制。",
    items: [
      "文本型 RAW 可直接读取；Bruker RAW1.01 二进制 XRD 可直接解析为 2θ–Intensity，并显示样品、波长、步长、时间、管压和管流等原始参数。其他厂商或版本需先导出为 ASCII/TXT/CSV。通用绘图支持制表符、逗号、分号和空格分隔的数据；建议第一行为列名。",
      "一个 X 可对应多个 Y，也可建立 X1→Y1、X2→Y2 等独立配对。每条曲线可改名、改色、隐藏或限制数据范围。",
      "Gamry DTA 可识别 CV 多圈、CA/CP 与 EIS 表格；CV 可选择任意一圈或多圈。上传后会显示文件中存在的原始采集参数。",
      "所有文件只在浏览器本地解析。刷新页面前请先导出图与计算结果。",
    ],
  },
  {
    title: "HPLC 色谱图",
    intro: "面向 LabSolutions TXT 的快速叠加绘图。",
    items: [
      "选择 HPLC 图谱后再上传文件；识别成功后才显示绘图工作区。",
      "页面默认只显示快速绘图主流程；混标建库和标准曲线位于顶部“定量与方法工具”，按需展开，避免与常用绘图控件重复显示。",
      "自动识别波长，存在 265 nm 时默认选择 265 nm；相同电位或样品类型自动叠加。",
      "默认 Arial、刻度 16 pt、加粗轴标题 18 pt、曲线与边框 3 pt；可选择峰值归一到 1/100% 或面积归一到 1。",
      "可逐条隐藏、单独查看、改名、改色、限制范围并移动或缩放图例；Y 轴数字和短刻度线可分别隐藏，关闭后仍保留竖轴。",
    ],
  },
  {
    title: "HPLC 定量分析",
    intro: "将多物质报告转换为浓度、转化率、产率、选择性和法拉第效率。",
    items: [
      "完整报告中的每个 Name 区块识别为一个物质；混标自动积分采用稳健噪声估计、峰谷边界、亚采样峰顶和插值半峰宽，低信噪比或边界截断会提示复核。",
      "为物质指定底物、中间产物、产物或副产物，输入电子数、溶液体积、取样体积、时间映射和各时段电荷 Q；连续取样联算会修正剩余体积和已取出物质量。",
      "转化率按初始物质量与体系剩余/已取样总量计算；产率=产物净增量/底物初始量；选择性=产物净增量/全部产物净增量；FE=zFΔn/Q。",
      "标准曲线工作区直接解析 LabSolutions A-Ch1 峰表和色谱，自动归属 FDCA、HMFCA、FFCA、HMF、DFF 等多个物质；可在色谱图上拖拽每个物质的积分范围，并分别输出方程、R²、RMSE 和标准曲线。",
      "峰表完整时可优先采用仪器 Area；无峰表时按目标 RT ±0.30 min 自动匹配，或采用端点连线基线校正与梯形积分。采集范围不足、缺峰和回归残差异常会特殊标色，每个样品 × 物质均可人工选择计入或剔除。",
      "建立标曲后可批量上传未知浓度样，沿用每种物质的峰归属与积分规则，按 C原液=(Area−b)/k×稀释倍数反算浓度；范围内插值正常显示，超出标准浓度或响应范围时标为外推估算。",
      "未知样允许设置合理外推比例，默认不超过标曲跨度的 20%；范围内、合理外推和超范围分别标注。标准曲线可逐条导出 PNG，积分色谱图可导出 PNG，全部标准点、未知样、异常状态和方程可导出 CSV/TXT。",
      "点击“应用到 HPLC 定量”可同步各物质斜率、截距、R² 和有效范围；定量模块按峰面积重新换算浓度，并联动更新转化率、产率、选择性和 FE。定量页可补充上传原始 LabSolutions TXT，显示峰名、RT 和积分区域色谱图。",
      "定量页上传原始色谱 TXT 后，命名峰的 Area、RT、文件名、电位和时间会直接写入定量表，不再仅用于预览；页面报告读取峰数、成功换算数及缺少标曲的物质。文件名建议包含如 1.4V-0.5h，以便自动识别电位与时间。",
      "结果按每个电位分别显示，支持浓度、转化率、产率、FE、组合图和多面板独立调节。",
    ],
  },
  {
    title: "电化学绘图",
    intro: "覆盖 CV、LSV、CA、CP、EIS 及常用派生图。",
    items: [
      "CV/LSV 支持多文件叠加、多圈选择、散点/折线/点线/柱状样式和可编辑图例。",
      "参比电极支持 Ag/AgCl、SCE、Hg/HgO、SHE、RHE 等换算；RHE 换算需填写 pH。",
      "CA 自动以真实 T=0 为起点计算每个时间点的 0–t 累计电荷，并显示电流曲线及积分区间预览；CP 可结合恒电流与时间区间计算电荷。多个累计窗口的 Total 求和不代表最终累计电荷，最终电荷取最后一个 0–t 值。",
      "EIS 自动识别 Frequency、Zreal、Zimag、|Z|、Phase，可绘制 Nyquist、Bode 相位和 Bode 模值。",
    ],
  },
  {
    title: "XRD、XPS 与光谱",
    intro: "用于快速检查、比较与科研图输出。",
    items: [
      "XRD 自动推荐 2θ 与 Intensity，可叠加谱图、错位堆叠并导入 PDF 卡片峰表进行匹配。",
      "XPS 自动反转结合能轴，支持原始谱、归一化、线性背景和 Shirley 背景快速处理。",
      "Raman、FTIR、UV–Vis、TGA/DSC 支持多曲线比较、填充瀑布图、3D 堆叠和多面板。",
      "HPLC、XRD、XPS、Raman、FTIR、UV–Vis、NMR、热分析和通用谱图均可进行多峰识别，报告峰位、峰高、半峰宽、面积、S/N、可信度及复核状态；FTIR/热分析会自动判断正峰或负峰。",
      "所有连续曲线数据均提供基于局部中位数和 MAD 的稳健异常检测；先标记疑似异常点，再由用户勾选是否在绘图和分析中剔除，原始数据不会被覆盖。",
      "通用“校准曲线”方法支持输入未知样响应值和稀释倍数，使用当前线性拟合反算未知浓度，并显示所用方程、R²、有效范围及外推警告。",
      "数据库物相确认、XPS 最终峰拟合等关键结论应使用授权数据库或专业软件复核。",
    ],
  },
  {
    title: "XAS / XANES / EXAFS",
    intro: "按元素和数据类型引导完成快速预处理与空间变换。",
    items: [
      "选择吸收元素后自动填写参考边能量与建议窗口；也可使用一阶导数最大值自动估算 E0。",
      "支持透射 ln(I0/It)、荧光 If/I0、已有 μ(E) 或手动列选择。",
      "可查看归一化 XANES、一阶导数、k 加权 χ(k) 和傅里叶变换 |χ(R)|。",
      "正式 EXAFS 背景扣除、误差分析和结构拟合应在 Athena、Larch、Artemis 等专业工具中复核。",
    ],
  },
  {
    title: "图形编辑与交互",
    intro: "所有图采用统一的编辑方式。",
    items: [
      "选择散点、折线、点线、柱状、面积、阶梯、针状、堆叠、瀑布或组合样式。",
      "设置 X/Y 最小值、最大值和刻度间距；每条曲线与每个子图还可单独覆盖。",
      "图例可显示/隐藏、逐项控制、改名和排列，并可在图中直接拖动；柱状图图例自带安全背景以避免数据遮挡。文字标注输入后按回车确认，也可直接拖动。",
      "常用的对比方式、指标、曲线显示和图形类型保留在图旁快捷栏；画布/坐标全局设置、各面板独立设置和逐条数据明细默认收起，需要时再展开。",
      "鼠标拖框选择局部放大，双击恢复；点击曲线附近读取最近数据点坐标。",
    ],
  },
  {
    title: "期刊模板与导出",
    intro: "平台默认样式仍为默认选项，也可一键套用出版社尺寸。",
    items: [
      "可选平台默认、Nature 单/双栏、ACS 单/双栏、Elsevier、Wiley、RSC 等模板。",
      "模板用于快速设置常见画布比例、字号和线宽；投稿前仍需核对目标期刊最新作者指南。",
      "清晰度默认高清 2×，可选标准 1×或超清 3×；预览和 PNG 使用相同高 DPI 渲染。导出 PNG 前检查标签是否被裁切、轴单位是否正确、图例颜色是否与曲线一致。",
      "计算结果支持复制和 UTF-8 CSV 导出，建议与原始数据和参数记录一并归档。",
    ],
  },
  {
    title: "常见问题",
    intro: "无法绘图时按顺序检查。",
    items: [
      "不识别数据：确认至少有两列数值，分隔符一致，数字使用小数点。",
      "HPLC 无波长：确认 TXT 中包含 Wavelength (nm)、R.Time 与 Intensity。",
      "FE 为 0：确认 Q、体积、电子数均非零，且该物质不是底物。",
      "图形被裁切：清空手动范围或使用自动范围；旧界面可按 Ctrl+F5 强制刷新。",
    ],
  },
];
export default function Guide() {
  return (
    <main className="manual-page">
      <header className="manual-hero">
        <a href="/">← 返回科研绘图平台</a>
        <p>COMPLETE USER GUIDE</p>
        <h1>详细使用说明</h1>
        <span>从自动识别、计算处理到期刊级绘图与导出</span>
        <div className="manual-actions">
          <a href="/updates">版本更新记录</a>
            <b>当前版本 v57</b>
        </div>
      </header>
      <div className="manual-layout">
        <aside>
          <strong>目录</strong>
          {groups.map((g, i) => (
            <a href={"#guide-" + i} key={g.title}>
              {String(i + 1).padStart(2, "0")} · {g.title}
            </a>
          ))}
        </aside>
        <article>
          <section className="manual-intro">
            <p className="eyebrow">PLATFORM OVERVIEW</p>
            <h2>一个页面完成数据到科研图</h2>
            <p>
              科研绘图平台集成 HPLC
              图谱与定量、电化学、XRD、XPS、XAS、光谱、热分析和通用二维/多面板绘图。优先自动识别，常用操作保持简洁，专业参数仍可逐项修改。
            </p>
            <div>
              <b>默认绘图规范</b>
              <span>
                Arial · 坐标刻度 16 pt · 加粗轴标题 18 pt · 曲线 3 pt · 边框 3
                pt
              </span>
            </div>
          </section>
          {groups.map((g, i) => (
            <section id={"guide-" + i} className="manual-section" key={g.title}>
              <div className="manual-section-title">
                <span>{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h2>{g.title}</h2>
                  <p>{g.intro}</p>
                </div>
              </div>
              <ol>
                {g.items.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
            </section>
          ))}
          <section className="manual-section formula-reference">
            <div className="manual-section-title">
              <span>ƒ</span>
              <div>
                <h2>公式与单位速查</h2>
                <p>参与计算的浓度和体积必须使用一致单位。</p>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th>符号</th>
                  <th>含义</th>
                  <th>建议单位</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>C</td>
                  <td>物质浓度</td>
                  <td>mol/L 或 mmol/L，全程一致</td>
                </tr>
                <tr>
                  <td>V</td>
                  <td>溶液体积</td>
                  <td>L</td>
                </tr>
                <tr>
                  <td>Q</td>
                  <td>通过电荷量</td>
                  <td>C</td>
                </tr>
                <tr>
                  <td>z</td>
                  <td>每分子转移电子数</td>
                  <td>无量纲</td>
                </tr>
                <tr>
                  <td>F</td>
                  <td>法拉第常数</td>
                  <td>96485.33212 C/mol</td>
                </tr>
                <tr>
                  <td>E₀</td>
                  <td>吸收边能量</td>
                  <td>eV</td>
                </tr>
                <tr>
                  <td>k / R</td>
                  <td>光电子波数 / 径向距离</td>
                  <td>Å⁻¹ / Å</td>
                </tr>
              </tbody>
            </table>
          </section>
          <footer>Creator: Liu Boyu · 科研绘图平台</footer>
        </article>
      </div>
    </main>
  );
}
