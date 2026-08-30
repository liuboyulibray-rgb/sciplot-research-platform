import type {Metadata} from "next";
import "./globals.css";
import "./uiEnhancements.css";
import "./unknownFit.css";
import "./exportEnhancements.css";
import "./projectHub.css";
import "./visualUnity.css";
import "./enterpriseRedesign.css";
import "./finalFixes.css";
import "./elements/periodic.css";
import "./elements/periodicFix.css";
import AppChrome from "./AppChrome";
export const metadata:Metadata={title:"科研绘图分析平台",description:"HPLC、电化学、XRD、定量计算与科研图片导出一体化工作台。",openGraph:{title:"科研绘图分析平台",description:"HPLC · XRD · 电化学 · 光谱分析与高清科研图导出。",images:["/og.png"]},twitter:{card:"summary_large_image",title:"科研绘图分析平台",description:"HPLC · XRD · 电化学 · 光谱分析",images:["/og.png"]}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="zh-CN"><body><AppChrome>{children}</AppChrome></body></html>}
