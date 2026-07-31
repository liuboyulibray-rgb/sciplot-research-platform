import type {Metadata} from "next";
import "./globals.css";
export const metadata:Metadata={title:"HPLC 在线自动绘图",description:"从 LabSolutions TXT 自动提取 HPLC 数据，按波段和类型分组叠图并逐线编辑。",openGraph:{title:"HPLC 在线自动绘图",description:"TXT 上传、波段识别、分组叠图、逐线编辑与 PNG 导出。",images:["/og.png"]},twitter:{card:"summary_large_image",images:["/og.png"]}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="zh-CN"><body>{children}</body></html>}
