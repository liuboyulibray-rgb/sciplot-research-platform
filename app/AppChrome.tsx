"use client";
import {useEffect,useState} from "react";

const nav=[
  ["⌂","工作台","/"],
  ["⌁","HPLC 色谱","/#quick-hplc"],
  ["⌁","光谱与 XRD","/"],
  ["⌁","电化学分析","/"],
  ["▦","定量与标曲","/"],
  ["◎","图形编辑","/"],
  ["?","使用说明","/guide"],
  ["↻","更新记录","/updates"],
];
export default function AppChrome({children}:{children:React.ReactNode}){
 const [open,setOpen]=useState(false),[path,setPath]=useState("/");
 useEffect(()=>setPath(globalThis.location.pathname),[]);
 const title=path==="/guide"?"使用说明":path==="/updates"?"更新记录":"科研分析工作台";
 return <div className={`app-shell ${open?"nav-open":""}`}>
  <aside className="app-sidebar">
   <a className="app-brand" href="/"><span className="brand-mark">S</span><span><strong>SciPlot</strong><small>科研绘图分析平台</small></span></a>
   <nav>{nav.map(([icon,label,href])=><a key={label} href={href} className={(path===href||path!=="/"&&href===path)?"active":""}><i>{icon}</i><span>{label}</span>{!["工作台","使用说明","更新记录"].includes(label)&&<b>›</b>}</a>)}</nav>
   <div className="sidebar-foot"><span className="lab-avatar">LB</span><div><strong>实验数据中心</strong><small>本地安全处理</small></div><i>⌄</i></div>
  </aside>
  <div className="app-main">
   <header className="app-topbar"><button className="nav-toggle" aria-label="切换导航" onClick={()=>setOpen(v=>!v)}>☰</button><div><small>SCIENTIFIC ANALYTICS</small><strong>{title}</strong></div><label className="top-search"><span>⌕</span><input aria-label="搜索功能" placeholder="搜索方法、功能或数据…"/></label><div className="top-actions"><button aria-label="通知">♢<em>3</em></button><button aria-label="帮助">?</button><span className="user-dot">刘</span><div><strong>刘博宇</strong><small>系统管理员</small></div></div></header>
   <div className="app-content">{children}</div>
  </div>
  {open&&<button className="nav-scrim" aria-label="关闭导航" onClick={()=>setOpen(false)}/>} 
 </div>
}
