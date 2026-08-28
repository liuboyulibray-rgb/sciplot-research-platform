import type {Metadata} from "next";
import "./globals.css";
import "./uiEnhancements.css";
import "./unknownFit.css";
import "./exportEnhancements.css";
import "./visualUnity.css";
export const metadata:Metadata={title:"科研绘图平台",description:"HPLC、电化学、XRD、定量计算与科研图片导出一体化平台。",openGraph:{title:"科研绘图平台",description:"HPLC、电化学、XRD、定量计算、图形编辑与高清导出。",images:["/og.png"]},twitter:{card:"summary_large_image",images:["/og.png"]}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="zh-CN"><body>{children}</body></html>}
