"use client";

import { useEffect } from "react";

export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("SciPlot workspace error", error);
  }, [error]);

  return (
    <main className="workspace-error" role="alert">
      <section>
        <p>WORKSPACE RECOVERY</p>
        <h1>绘图工作区暂时无法显示</h1>
        <span>已保留浏览器中的项目数据。可重试当前页面，或返回首页重新进入分析方法。</span>
        <div>
          <button type="button" onClick={reset}>重新加载工作区</button>
          <a href="/">返回首页</a>
        </div>
      </section>
    </main>
  );
}
