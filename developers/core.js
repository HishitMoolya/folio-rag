'use strict';
// Folio Reasoner · portable inference kernel (MIT).
// Model input never becomes executable code.
function createReasoner(model){
  const norm=s=>String(s).normalize('NFKC').toLowerCase().trim().replace(/[.?!]+$/,'').replace(/\s+/g,' ');
  const unique=a=>[...new Set(a)];
  const softmax=s=>{const m=Math.max(...s),ex=s.map(x=>Math.exp(x-m)),total=ex.reduce((a,b)=>a+b,0);return ex.map(x=>x/total)};
  const sigmoid=x=>1/(1+Math.exp(-x));
  function features(question){
    const str=norm(question).replace(/\d+(?:[.,]\d+)*/g,' num ');
    const words=str.match(/[a-z]+|[%+*/-]/g)||[];
    const tokens=words.filter(w=>!['the','a','an','it','of','from','to','and','is','do','be','are','in','that','on','these','their','this','me','for','please'].includes(w));
    const last=(str.split(/[.!?]/).filter(s=>s.trim()).at(-1)||'').match(/[a-z]+|[%+*/-]/g)||[];
    return unique(['@',...tokens,...tokens.slice(1).map((w,i)=>tokens[i]+'_'+w),...last.map(w=>'?'+w)]);
  }
  function predict(question){
    const scores=model.classes.map(()=>0);
    let hits=0;
    for(const feature of features(question)){
      const row=model.weights[feature];
      if(!Array.isArray(row))continue;
      if(feature!=='@')hits++;
      row.forEach((w,i)=>scores[i]+=w/model.scale);
    }
    const p=softmax(scores);
    const ranked=model.classes.map((op,i)=>({op,score:p[i]})).sort((a,b)=>b.score-a.score);
    return {...ranked[0],margin:ranked[0].score-ranked[1].score,hits};
  }
  const clean=s=>norm(s).replace(/^(?:the|an) /,'');
  function atom(s){
    let t=clean(s).replace(/\s+(is|are) (?:an?|the) /,' is ').replace(' are ',' is ');
    const q=t.match(/^(?:is|are) (?:the )?([\w-]+) (.+)$/);
    if(q)t=q[1]+' is '+q[2].replace(/^(?:a|an|the) /,'');
    return t.replace(/^(?:someone|something|they|it) is /,'$x is ');
  }
  function opposite(s){
    if(s.includes(' is not '))return s.replace(' is not ',' is ');
    if(s.includes(' is '))return s.replace(' is ',' is not ');
    return s.startsWith('not ')?s.slice(4):'not '+s;
  }
  function parseRule(line){
    let t=norm(line).replace(/,\s*then /,' then ');
    const conditional=t.match(/^if (.+?) then (.+)$/);
    if(conditional){
      const terms=conditional[1].split(' and ');
      const subject=atom(terms[0]).split(' is ')[0];
      const pre=terms.map((x,i)=>i&&!x.includes(' is ')&&!x.includes(' are ')&&!x.includes(' ')?subject+' is '+x:atom(x));
      return {pre,post:atom(conditional[2])};
    }
    if(t.length>500)return null;
    const all=t.match(/^(?:all |every )?([\w ,-]+?) (?:things|people|objects|entities) are (.+)$/)||
      t.match(/^all ([\w -]+) are (.+)$/);
    if(all){
      const plural=t.startsWith('all ') && !/ (things|people|objects|entities) are /.test(t);
      const singular=w=>plural&&!/(ss|us|is)$/.test(w)?w.replace(/ies$/,'y').replace(/s$/,''):w;
      return {pre:all[1].split(/,\s*| and /).map(w=>'$x is '+singular(w)),post:'$x is '+singular(all[2])};
    }
    const each=t.match(/^(?:all|every) ([\w-]+) (?:is|are) (?:an? )?(.+)$/);
    if(each)return {pre:['$x is '+each[1]],post:'$x is '+each[2]};
    return null;
  }
  function graph({facts=[],rules=[],question='',goal},depth=12){
    if(facts.length+rules.length>2000)throw RangeError('Use at most 2,000 statements');
    const known=new Map(),edges=[],subjects=new Set();
    function add(key,refs,n){
      if(!key||known.has(key))return false;
      known.set(key,{refs:unique(refs),n});
      if(key.includes(' is '))subjects.add(key.split(' is ')[0]);
      return true;
    }
    for(const [i,item] of facts.entries()){
      const text=typeof item==='string'?item:item.text,ref=item.id??i;
      if(typeof text!=='string'||text.length>1000)throw TypeError('Expected a short statement');
      const rule=parseRule(text);
      if(rule)edges.push({...rule,ref});
      else add(atom(text),[ref],0);
    }
    for(const [i,r] of rules.entries()){
      if(!Array.isArray(r.if)||!r.if.length||!r.then)throw TypeError('Rules require if[] and then');
      edges.push({pre:r.if.map(atom),post:atom(r.then),ref:r.id??facts.length+i});
    }
    const target=atom(goal||question),anti=opposite(target);
    let work=0,limited=false;
    for(let n=1;n<=depth;n++){
      const pending=[];
      for(const r of edges){
        const generic=r.pre.some(p=>p.includes('$x'));
        for(const who of generic?subjects:['']){
          if(++work>100000){limited=true;break}
          const bind=s=>s.replaceAll('$x',()=>who);
          const post=bind(r.post);
          if(known.has(post)||post.includes('$x'))continue;
          const pre=r.pre.map(bind);
          if(pre.every(p=>known.has(p)&&!known.has(opposite(p)))){
            pending.push([post,[...pre.flatMap(p=>known.get(p).refs),r.ref],n]);
          }
        }
        if(limited)break;
      }
      if(!pending.length||limited)break;
      for(const p of pending)add(...p);
      if(n===depth)limited=true;
    }
    const yes=known.get(target),no=known.get(anti);
    const conflict=[...known.keys()].some(k=>known.has(opposite(k)));
    const vector=[1,+(yes?.n===0),+(yes?.n>0),+(no?.n===0),+(no?.n>0),+target.includes(' not '),+subjects.has(target.split(' is ')[0]),+edges.length>0];
    return {vector,yes,no,limited,conflict};
  }
  function proof(input){
    const {yes,no,vector,limited,conflict}=graph(input);
    const score=sigmoid(vector.reduce((s,x,i)=>s+x*model.logic[i],0));
    const refs=unique([...(yes?.refs||[]),...(no?.refs||[])]);
    if(conflict)return {status:'conflict',op:'proof',refs,score};
    if(limited||(!yes&&!no)||Boolean(yes)!==(score>=.5))return {status:'unknown',op:'proof',refs:[],score};
    return {status:'ok',op:'proof',answer:!!yes,refs,depth:(yes||no).n,score};
  }
  const operations=['sum','subtract','multiply','divide','difference','mean','median','change','share','max','min','count'];
  function solve(input){
    if(!input||typeof input!=='object')throw TypeError('Pass an input object');
    if(input.goal||input.op==='proof'||input.facts?.length)return proof(input);
    const prediction=predict(input.question||'');
    const op=input.op||prediction.op;
    const meta={op,score:input.op?null:prediction.score};
    const skip=reason=>({...meta,status:'unknown',reason,refs:[]});
    if(!operations.includes(op))return skip('Unsupported operation');
    if(!input.op && (prediction.hits<2||prediction.score<.56||prediction.margin<.22))return skip('Ambiguous question');
    const values=input.values;
    if(!Array.isArray(values)||values.length<1||values.length>10000)return skip('Provide 1 to 10,000 values');
    const rows=values.map((v,i)=>typeof v==='number'?{id:i,value:v}:{...v,id:v?.id??i});
    const a=rows.map(r=>r.value);
    if(a.some(n=>!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER))return skip('Invalid numeric input');
    if(new Set(rows.map(r=>r.id)).size!==rows.length)return skip('Duplicate source IDs');
    if(new Set(rows.map(r=>r.unit||'')).size>1 && op!=='count')return skip('Mixed units');
    if(['difference','subtract','divide','change','share'].includes(op)&&a.length!==2)return skip('Requires two ordered values');
    const [x,y]=a;
    if((op==='change' && x<=0)||(['divide','share'].includes(op)&&y===0))return skip('Undefined baseline or divisor');
    const total=a.reduce((s,v)=>s+v,0),b=a.slice().sort((u,v)=>u-v);
    const calc={
      sum:()=>total,subtract:()=>x-y,multiply:()=>a.reduce((m,v)=>m*v,1),
      divide:()=>x/y,difference:()=>Math.abs(x-y),mean:()=>total/a.length,
      median:()=>(b[Math.floor((b.length-1)/2)]+b[Math.floor(b.length/2)])/2,
      change:()=>(y-x)*100/x,share:()=>x*100/y,max:()=>b.at(-1),min:()=>b[0],count:()=>a.length
    };
    const value=calc[op]();
    if(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)return skip('Out of numeric range');
    const unit=['share','change'].includes(op)?'%':['count','divide','multiply'].includes(op)?'':rows[0].unit||'';
    const output={...meta,status:'ok',answer:Number(value.toPrecision(15)),unit,refs:rows.map(r=>r.id)};
    if(op==='min'||op==='max')output.matches=rows.filter(r=>r.value===value).map(r=>r.id);
    return output;
  }
  // A plan references earlier steps by name. Never evaluate arbitrary expressions.
  function run({values,steps}){
    if(!Array.isArray(steps)||!steps.length||steps.length>50)throw RangeError('Use 1 to 50 steps');
    const entries=new Map(),results=[];
    for(const row of values){
      if(row.id==null||entries.has(row.id))throw TypeError('Unique input IDs required');
      entries.set(row.id,{...row,refs:[row.id]});
    }
    for(const step of steps){
      if(!step.id||entries.has(step.id)||!Array.isArray(step.inputs)||step.inputs.some(k=>!entries.has(k)))throw TypeError('Invalid step or missing input');
      const rows=step.inputs.map(k=>entries.get(k));
      const out=solve({values:rows,op:step.op,question:step.question});
      if(out.status!=='ok')return {...out,steps:results};
      out.refs=unique(rows.flatMap(r=>r.refs));
      entries.set(step.id,{id:step.id,value:out.answer,unit:out.unit,refs:out.refs});
      results.push({id:step.id,...out});
    }
    return {...results.at(-1),steps:results};
  }
  // Exact joins across graph edges, with source IDs preserved at each hop.
  function follow({edges,start,path}){
    if(!Array.isArray(edges)||!Array.isArray(path)||!path.length||path.length>12||!start)
      throw TypeError('Provide edges, start and 1 to 12 relation names');
    const hops=[];
    let node=start;
    for(const relation of path){
      const matches=edges.filter(r=>norm(r.from)===norm(node)&&norm(r.relation)===norm(relation));
      if(!matches.length)return {status:'unknown',hops,refs:hops.map(h=>h.id)};
      if(unique(matches.map(r=>norm(r.to))).length!==1)
        return {status:'conflict',hops,refs:matches.map(r=>r.id)};
      hops.push(matches[0]);
      node=matches[0].to;
    }
    return {status:'ok',answer:node,hops,refs:unique(hops.map(r=>r.id))};
  }
  return {follow,version:model?.version,features,graph,operations,predict,solve,run};
}
if(typeof module!=='undefined'&&module.exports)module.exports=createReasoner;
else globalThis.createFolioReasoner=createReasoner;
