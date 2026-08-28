"use client";
import {FormEvent,useEffect,useMemo,useState} from "react";
const methodNav=[{icon:"⌁",label:"HPLC 色谱",mode:"hplc"},{icon:"◇",label:"光谱与 XRD",mode:"category:spectrum"},{icon:"⌁",label:"电化学分析",mode:"category:electro"},{icon:"▦",label:"定量与标曲",mode:"category:chrom"},{icon:"◎",label:"通用绘图",mode:"general"}];
const searchItems=[["HPLC 色谱","hplc"],["XRD / PDF 卡片","xrd"],["XPS 光电子能谱","xps"],["XAS / XANES / EXAFS","xas"],["循环伏安 CV","cv"],["线性扫描 LSV","lsv"],["Tafel 分析","tafel"],["HPLC 定量","quant"],["校准曲线","calibration"],["拉曼光谱","raman"],["红外 FTIR","ftir"],["紫外 UV-Vis","uvvis"],["通用绘图","general"]];
export default function AppChrome({children}:{children:React.ReactNode}){
 const [open,setOpen]=useState(false),[path,setPath]=useState("/"),[query,setQuery]=useState(""),[notice,setNotice]=useState(false),[profile,setProfile]=useState(false);
 useEffect(()=>setPath(globalThis.location.pathname),[]);const title=path==="/guide"?"使用说明":path==="/updates"?"更新记录":"科研分析工作台";
 const matches=useMemo(()=>query.trim()?searchItems.filter(([label])=>label.toLowerCase().includes(query.trim().toLowerCase())).slice(0,6):[],[query]);
 const openMethod=(mode:string)=>{if(path!=="/"){globalThis.location.href=`/?open=${mode}`;return}globalThis.dispatchEvent(new CustomEvent("sciplot-open",{detail:mode}));setOpen(false);setQuery("")};
 const goHome=()=>path==="/"?globalThis.dispatchEvent(new CustomEvent("sciplot-open",{detail:"home"})):globalThis.location.assign("/");
 const submit=(e:FormEvent)=>{e.preventDefault();if(matches[0])openMethod(matches[0][1])};
 return <div className={`app-shell ${open?"nav-open":""}`}><aside className="app-sidebar">
  <button className="app-brand" onClick={goHome}><span className="brand-mark">S</span><span><strong>SciPlot</strong><small>科研绘图分析平台</small></span></button>
  <nav><button className={path==="/"?"active":""} onClick={goHome}><i>⌂</i><span>工作台</span></button>{methodNav.map(item=><button key={item.mode} onClick={()=>openMethod(item.mode)}><i>{item.icon}</i><span>{item.label}</span><b>›</b></button>)}<a className={path==="/guide"?"active":""} href="/guide"><i>?</i><span>使用说明</span></a><a className={path==="/updates"?"active":""} href="/updates"><i>↻</i><span>更新记录</span></a></nav>
  <button className="sidebar-foot" onClick={()=>setProfile(v=>!v)}><span className="lab-avatar">柴</span><div><strong>柴柴的数据中心</strong><small>本地安全处理</small></div><i>⌄</i></button>
 </aside><div className="app-main"><header className="app-topbar"><button className="nav-toggle" aria-label="切换导航" onClick={()=>setOpen(v=>!v)}>☰</button><div><small>SCIENTIFIC ANALYTICS</small><strong>{title}</strong></div>
  <form className="top-search" onSubmit={submit}><span>⌕</span><input value={query} onChange={e=>setQuery(e.target.value)} aria-label="搜索功能" placeholder="搜索方法、功能或数据…"/>{!!matches.length&&<div className="search-results">{matches.map(([label,mode])=><button key={mode} type="button" onClick={()=>openMethod(mode)}><span>{label}</span><small>打开 →</small></button>)}</div>}</form>
  <div className="top-actions"><button aria-label="通知" onClick={()=>{setNotice(v=>!v);setProfile(false)}}>♢<em>3</em></button><a className="top-icon" aria-label="帮助" href="/guide">?</a><button className="user-dot" onClick={()=>{setProfile(v=>!v);setNotice(false)}}>柴</button><button className="profile-trigger" onClick={()=>setProfile(v=>!v)}><strong>柴柴</strong><small>平台管理员</small></button></div>
  {notice&&<aside className="top-popover notice-pop"><header><strong>通知</strong><button onClick={()=>setNotice(false)}>×</button></header><a href="/updates"><b>界面升级</b><span>查看本次全站重设计内容</span></a><a href="/guide"><b>使用提示</b><span>查看数据导入与绘图说明</span></a><button onClick={()=>openMethod("hplc")}><b>快速开始</b><span>进入 HPLC 色谱工作区</span></button></aside>}
  {profile&&<aside className="top-popover profile-pop"><strong>柴柴</strong><span>所有数据仅在本地浏览器处理</span><button onClick={()=>{globalThis.dispatchEvent(new CustomEvent("sciplot-open",{detail:"settings"}));setProfile(false)}}>平台设置</button><a href="/guide">使用说明</a><a href="/updates">查看更新</a></aside>}
 </header><div className="app-content">{children}</div></div>{open&&<button className="nav-scrim" aria-label="关闭导航" onClick={()=>setOpen(false)}/>}</div>
}
