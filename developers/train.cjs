'use strict';
const fs=require('node:fs');
const createReasoner=require('./core.js');
// Reproducible sparse softmax and proof-score training, no dependencies.
function prepare(dataset,rows){
  const label={'+':'sum','-':'subtract','*':'multiply','/':'divide'};
  const examples=[];
  rows.forEach((r,index)=>{
    if(!r)return;
    if(dataset==='rule'){
      if(r.context.includes('[truncated')||r.question.includes('[truncated'))return;
      examples.push({index,facts:r.context.split('. ').filter(Boolean),goal:r.question,y:Number(r.label==='entailment')});
      return;
    }
    const sv=dataset==='svamp';
    const q=sv?r.Body+' '+r.Question:r.question;
    const expression=sv?r.Equation:[...r.answer.matchAll(/<<([^=<>]+)=/g)].at(-1)?.[1];
    if(!expression||q.includes('[truncated')||expression.includes('[truncated')||r.answer?.includes('[truncated'))return;
    const ops=expression.match(/[+*/-]/g)||[];
    if(ops.length!==1)return;
    examples.push({index,q,y:label[ops[0]]});
  });
  return examples;
}
function train({svamp,gsm,rule,custom}){
  const api=createReasoner(null);
  const classes=[...api.operations,'other'];
  // Normalize punctuation only for exact duplicate checks.
  const extras=Object.entries(custom).flatMap(([y,items])=>items.flatMap(q=>[q,q+' for the given values','please calculate '+q,'find '+q+' in the report'].map(q=>({q,y}))));
  const examples=[...svamp,...gsm,...extras];
  const df=new Map();
  for(const {q} of examples)for(const t of api.features(q))df.set(t,(df.get(t)||0)+1);
  const vocabulary=[...df].filter(([t,n])=>n>=4&&t!=='__proto__').map(([k])=>k);
  const W=new Map(vocabulary.map(t=>[t,classes.map(()=>0)]));
  const rows=examples.map(({q,y})=>({i:classes.indexOf(y),x:api.features(q).filter(t=>W.has(t)).map(t=>W.get(t))}));
  let seed=1337;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]]}}
  for(let epoch=0;epoch<24;epoch++){
    shuffle(rows);
    for(const {i,x} of rows){
      const s=classes.map(()=>0);
      for(const w of x)for(let j=0;j<w.length;j++)s[j]+=w[j];
      const highest=Math.max(...s),e=s.map(z=>Math.exp(z-highest)),total=e.reduce((a,b)=>a+b,0);
      const rate=.19/Math.sqrt(1+epoch)/Math.sqrt(Math.max(1,x.length/12));
      for(const w of x)for(let j=0;j<w.length;j++)w[j]+=rate*((i===j?1:0)-e[j]/total-.001*w[j]);
    }
  }
  const scale=100;
  const weights=Object.fromEntries([...W].map(([k,w])=>[k,w.map(n=>Math.round(n*scale))]));
  const logic=Array(8).fill(0);
  const proof=rule.map(x=>({x:api.graph(x).vector,y:x.y}));
  for(let epoch=0;epoch<45;epoch++){
    shuffle(proof);
    for(const {x,y} of proof){
      const p=1/(1+Math.exp(-x.reduce((s,v,i)=>s+v*logic[i],0)));
      for(let i=0;i<logic.length;i++)logic[i]+=.14/Math.sqrt(epoch+1)*((y-p)*x[i]-.0005*logic[i]);
    }
  }
  return {version:'1.0.0',classes,scale,weights,logic:logic.map(v=>+v.toFixed(6)),
    counts:{svamp:svamp.length,gsm: gsm.length,rule:rule.length,synthetic:extras.length}};
}

function evaluate(model,test){
  const api=createReasoner(model);
  const report={};
  for(const name of ['svamp','gsm']){
    const rows=test[name],n=rows.length;
    let right=0,accepted=0,hits=0;
    const labels={};
    for(const {q,y} of rows){
      const p=api.predict(q);
      const ok=p.op===y;
      labels[y]=(labels[y]||0)+1;
      if(ok)right++;
      if(p.hits>=2&&p.score>=.56&&p.margin>=.22&&api.operations.includes(p.op)){
        accepted++;if(ok)hits++;
      }
    }
    report[name]={n,correctOperator:right,alwaysMostFrequent:Math.max(...Object.values(labels)),accepted,correctAmongAccepted:hits};
  }
  let correct=0,answered=0,answeredRight=0;
  for(const row of test.rule){
    const result=api.solve(row);
    if(Number(result.score>=.5)===row.y)correct++;
    if(result.status==='ok'){
      answered++;
      if(Number(result.answer)===row.y)answeredRight++;
    }
  }
  report.rule={n:test.rule.length,correctClassifier:correct,answered,correctAmongAnswered:answeredRight};
  return report;
}
const data=require('./examples.local.json');
for(const split of ['train','test']){
  for(const key of ['rule','svamp','gsm'])data[split][key]=prepare(key,data[split][key]);
}
const model=train({...data.train,custom:require('./prompts.json')});
const metrics=evaluate(model,data.test);
console.log(JSON.stringify({counts:model.counts,metrics},null,2));
fs.writeFileSync('model.retrained.json',JSON.stringify(model)+'\n');
fs.writeFileSync('metrics.retrained.json',JSON.stringify(metrics,null,2)+'\n');
