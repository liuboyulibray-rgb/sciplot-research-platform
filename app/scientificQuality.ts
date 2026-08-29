export type QualityFinding={level:"good"|"review"|"reject";title:string;detail:string};
export type QualitySummary={status:"可采用"|"建议复核"|"不建议采用";score:number;findings:QualityFinding[];metrics:{rows:number;missing:number;duplicates:number;outliers:number;snr:number;baselineDrift:number}};

export function inspectSeries(rows:number[][],xCol=0,yCol=1):QualitySummary{
 const pairs=rows.map(r=>[Number(r[xCol]),Number(r[yCol])] as const),valid=pairs.filter(p=>Number.isFinite(p[0])&&Number.isFinite(p[1]));
 const missing=Math.max(0,rows.length-valid.length),seen=new Set<string>(),duplicates=valid.reduce((n,p)=>{const k=`${p[0]}|${p[1]}`;if(seen.has(k))return n+1;seen.add(k);return n},0);
 const ys=valid.map(p=>p[1]),mean=ys.length?ys.reduce((a,b)=>a+b,0)/ys.length:0,sd=Math.sqrt(ys.reduce((s,v)=>s+(v-mean)**2,0)/Math.max(1,ys.length-1)),outliers=sd?ys.filter(v=>Math.abs(v-mean)>4.5*sd).length:0;
 const sorted=[...ys].sort((a,b)=>a-b),q=(p:number)=>sorted[Math.min(sorted.length-1,Math.max(0,Math.floor((sorted.length-1)*p)))]||0,noise=Math.max(Number.EPSILON,(q(.75)-q(.25))/1.349),snr=(Math.max(...ys,0)-q(.5))/noise;
 const edge=Math.max(2,Math.floor(valid.length*.08)),head=valid.slice(0,edge).reduce((s,p)=>s+p[1],0)/edge,tail=valid.slice(-edge).reduce((s,p)=>s+p[1],0)/edge,range=Math.max(Number.EPSILON,Math.max(...ys,0)-Math.min(...ys,0)),baselineDrift=Math.abs(tail-head)/range*100;
 const findings:QualityFinding[]=[];
 findings.push(valid.length>=20?{level:"good",title:"数据完整度",detail:`识别 ${valid.length} 个有效点`}:{level:"reject",title:"数据量不足",detail:"有效数据点少于 20，无法稳定分析"});
 if(missing)findings.push({level:missing/Math.max(1,rows.length)>.05?"reject":"review",title:"缺失或非数字数据",detail:`发现 ${missing} 行`});
 if(duplicates)findings.push({level:"review",title:"重复数据点",detail:`发现 ${duplicates} 个完全重复点`});
 if(outliers)findings.push({level:outliers/Math.max(1,valid.length)>.02?"review":"good",title:"异常值筛查",detail:`4.5σ 规则识别 ${outliers} 个候选异常点`});
 findings.push({level:snr>=10?"good":snr>=3?"review":"reject",title:"信噪比",detail:`稳健估计 S/N ≈ ${Number.isFinite(snr)?snr.toFixed(2):"0"}`});
 findings.push({level:baselineDrift<=5?"good":baselineDrift<=15?"review":"reject",title:"基线漂移",detail:`首尾基线变化约 ${baselineDrift.toFixed(2)}%`});
 const rejects=findings.filter(f=>f.level==="reject").length,reviews=findings.filter(f=>f.level==="review").length,score=Math.max(0,100-rejects*30-reviews*12);
 return{status:rejects?"不建议采用":reviews?"建议复核":"可采用",score,findings,metrics:{rows:valid.length,missing,duplicates,outliers,snr:Number.isFinite(snr)?snr:0,baselineDrift}};
}

export function convertUnit(value:number,from:string,to:string){const scale:Record<string,number>={s:1,min:60,h:3600,A:1,mA:1e-3,uA:1e-6,V:1,mV:1e-3,M:1,mM:1e-3,uM:1e-6};if(!(from in scale)||!(to in scale))return value;return value*scale[from]/scale[to]}
