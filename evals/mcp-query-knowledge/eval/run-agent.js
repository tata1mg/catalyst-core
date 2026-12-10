const fs=require("fs"),path=require("path"),https=require("https")
const E=__dirname
const NEW=path.join(E,"../../../packages/catalyst-core/mcp_v2")
const OLD=path.join(E,"old/packages/catalyst-core/mcp_v2")
// no network: GitHub fallback must not mask a miss
https.get=(u,o,cb)=>{const {EventEmitter}=require("events");const r=new EventEmitter();setImmediate(()=>r.emit("error",new Error("offline")));return r}
const {openDatabase}=require(path.join(NEW,"lib/db.js"))
const {seedKnowledgeBase}=require(path.join(NEW,"lib/seed.js"))
const kb=JSON.parse(fs.readFileSync(path.join(NEW,"knowledge-base.json"),"utf8"))
const idx=new Map(kb.map((e,i)=>[e.title,i]))
function mk(dir){
  const db=openDatabase(":memory:")
  db.exec(fs.readFileSync(path.join(NEW,"schema.sql"),"utf8"))
  seedKnowledgeBase(db,path.join(NEW,"knowledge-base.json"),null)
  const k=require(path.join(dir,"tools/knowledge.js")); k.init(db); return k
}
const variants={ "OLD (main)":mk(OLD), "NEW (#688)":mk(NEW) }
const Q=JSON.parse(fs.readFileSync(path.join(E,"questions.json"),"utf8"))
const AQ=JSON.parse(fs.readFileSync(path.join(E,"agent-queries.json"),"utf8"))
let n=0;Q.positives.forEach(p=>p[0]=AQ[n++]);Q.offtopic=Q.offtopic.map(()=>AQ[n++]);Q.adjacent=Q.adjacent.map(()=>AQ[n++])
async function ask(k,q){
  const r=await k.handle_query_knowledge(typeof q==="string"?{query:q}:q)
  const rows=(r.results||[]).map(x=>idx.get(x.title)).filter(x=>x!==undefined)
  return rows
}
;(async()=>{
 const detail=[]
 for(const [name,k] of Object.entries(variants)){
  const m={TP:0,FN_empty:0,FN_wrong:0,hit1:0,hit3:0,hit6:0,mrr:0,relInTop:0,ret:0,FP_off:0,TN_off:0,FP_adj:0,TN_adj:0,sizeNeg:[]}
  for(const [q,exp] of Q.positives){
    const rows=await ask(k,q); const E_=new Set(exp)
    const pos=rows.findIndex(i=>E_.has(i))
    if(pos>=0){m.TP++;if(pos<1)m.hit1++;if(pos<3)m.hit3++;m.hit6++;m.mrr+=1/(pos+1)}
    else if(rows.length===0)m.FN_empty++; else m.FN_wrong++
    m.relInTop+=rows.filter(i=>E_.has(i)).length; m.ret+=rows.length
    detail.push({v:name,q,exp,got:rows,pos})
  }
  for(const [grp,key] of [["offtopic","off"],["adjacent","adj"]]){
    for(const q of Q[grp]){const rows=await ask(k,q); if(rows.length){m["FP_"+key]++;detail.push({v:name,q,neg:grp,got:rows.slice(0,3).map(i=>kb[i].title)})} else m["TN_"+key]++}
  }
  const P=Q.positives.length
  console.log(`\n=== ${name} ===`)
  console.log(`positives ${P}: found ${m.TP} (hit@1 ${m.hit1}, hit@3 ${m.hit3}, hit@6 ${m.hit6})  recall ${(m.TP/P*100).toFixed(0)}%  MRR ${(m.mrr/P).toFixed(2)}`)
  console.log(`  missed: empty result ${m.FN_empty}, wrong entries only ${m.FN_wrong}`)
  console.log(`  precision (relevant rows / rows returned) ${(m.relInTop/Math.max(m.ret,1)*100).toFixed(0)}%  avg rows returned ${(m.ret/P).toFixed(1)}`)
  console.log(`off-topic ${Q.offtopic.length}: TN ${m.TN_off}, FP ${m.FP_off}`)
  console.log(`adjacent-unsupported ${Q.adjacent.length}: TN ${m.TN_adj}, FP ${m.FP_adj}`)
  const TP=m.TP,FN=P-m.TP,FP=m.FP_off+m.FP_adj,TN=m.TN_off+m.TN_adj
  console.log(`confusion: TP ${TP}  FN ${FN}  FP ${FP}  TN ${TN}   precision ${(TP/(TP+FP)*100).toFixed(0)}%  recall ${(TP/(TP+FN)*100).toFixed(0)}%  specificity ${(TN/(TN+FP)*100).toFixed(0)}%`)
 }
 fs.writeFileSync(path.join(E,"detail-agent.json"),JSON.stringify(detail,null,1))
})()
