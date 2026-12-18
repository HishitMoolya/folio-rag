// Adapter between local extracted lines and the reusable reasoning package.
const DocumentReasoner=(()=>{
  let ready;
  function load(){
    return ready??=fetch('./developers/model.json').then(r=>{
      if(!r.ok)throw Error('Reasoner download failed');
      return r.json();
    }).then(createFolioReasoner).catch(e=>{ready=null;throw e});
  }
  function statement(model,question,docs){
    const input=[],refs=[];
    for(const doc of docs){
      for(const [i,line] of doc.lines.entries()){
        for(const text of line.text.split(/(?<=[.!?])\s+/)){
          if(text.length>350||!/\b(is|are)\b/i.test(text))continue;
          input.push({text,id:refs.length});
          refs.push({doc,start:i,end:i,text});
          if(refs.length>1500)return;
        }
      }
    }
    if(!input.some(x=>/^(?:if |all |every )/i.test(x.text)))return;
    const result=model.solve({facts:input,question});
    if(result.status!=='ok'||result.depth<1)return;
    return {title:(result.answer?'Yes. ':'No. ')+'The stated rules support this conclusion.',
      detail:'Applied '+result.depth+' rule '+(result.depth===1?'step':'steps')+' to the facts below.',
      rows:result.refs.map(i=>({text:refs[i].text,refs:[refs[i]]}))};
  }
  const fmt=n=>n.toLocaleString('en',{maximumFractionDigits:6});
  function numeric(model,question,docs){
    if(docs.length!==1||/\b(excluding|except|without|forecast|predict|why|if|estimate|expected|and then|not|including|remaining)\b/i.test(question))return;
    const q=question.toLowerCase().replace(/%/g,' percent ').replace(/[^a-z0-9]+/g,' ').trim();
    const {op,score,margin}=model.predict(q);
    // Require a clear intent, comparable source rows and explicit operand scope.
    const allowed={median:/\bmedian\b/,max:/\b(highest|max|maximum|largest|biggest|greatest|peak)\b/,
      min:/\b(lowest|min|minimum|smallest|cheapest|least)\b/,
      change:/\b(percent|percentage|growth rate)\b/,share:/\b(percent|percentage)\b/,
      mean:/\b(mean|average)\b/,difference:/\b(difference|gap|how much more|how much less)\b/,sum:/\b(sum|combined|total|altogether)\b/};
    if(!allowed[op]?.test(q)||score<.80||margin<.35)return;
    const all=docs[0].facts.amounts;
    if(all.length<2||all.length>120)return;
    const pos=(s,label)=>(' '+s+' ').indexOf(' '+label+' ');
    const matches=all.filter(r=>pos(q,r.key)>=0).sort((a,b)=>pos(q,a.key)-pos(q,b.key));
    let rows=matches.length?matches:all.filter(x=>!x.total);
    if(rows.length<2||new Set(rows.map(x=>x.key)).size!==rows.length)return;
    if(new Set(rows.map(x=>x.unit)).size!==1||rows.some(x=>x.unit==='%'))return;
    if(!matches.length){
      if(!rows.every((x,i)=>!i || x.ref.start===rows[i-1].ref.start+1))return;
      if(rows.some(x=>/\b(limit|balance|budget|subtotal|profit|margin|net|tax|discount|total)\b/i.test(x.key)))return;
      const residual=q.split(' ').filter(t=>!/^(a|the|of|for|on|what|is|are|in|which|find|can|you|me|please|these|all|give|how|much|did|had|was|were|listed|each|show|calculate|highest|lowest|maximum|minimum|largest|smallest|median|mean|average|max|min|sum|total|combined|altogether|growth|rate|change|grow|by|percent|percentage|increase|decrease|values?|amounts?|figures?|items?|entries|numbers?|costs?|expenses?|prices?|scores?|months?)$/.test(t));
      if(residual.some(t=>!rows.every(r=>pos(r.key,t)>=0)))return;
      if(/\bmonth(s)?\b/.test(q)&&!rows.every(x=>/\b(jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\b/i.test(x.key)))return;
    }
    if(op==='change'){
      if(rows.length!==2||!matches.length||!/\bfrom\b.+\bto\b/.test(q))return;
      const [left,right]=q.split(' from ').at(-1).split(' to ');
      if(!right||pos(left,rows[0].key)<0||pos(right,rows[1].key)<0)return;
    }
    if(op==='share'){
      if(matches.length!==2)return;
      // “What percentage of B is A?” and “A as a percentage of B”.
      const m=q.match(/percent(?:age)? of (.+?) (?:is|was) (.+)$/);
      if(m&&pos(m[1],rows[0].key)>=0&&pos(m[2],rows[1].key)>=0)rows=rows.slice().reverse();
      else if(!q.includes(' as a percentage of ')&&!q.includes(' as a percent of '))return;
    }
    if(['sum','mean','median'].includes(op)&&rows.some(x=>x.total))return;
    const r=model.solve({question:q,values:rows.map(({unit,value},id)=>({id,unit,value}))});
    if(r.status!=='ok')return;
    const amount=r.unit==='%'?fmt(r.answer)+'%':r.unit+fmt(r.answer);
    const labels={median:'Median',max:'Highest',min:'Lowest',change:'Percentage change',share:'Percentage share',sum:'Total',difference:'Absolute difference',mean:'Average'};
    const [a,b]=rows;
    const detail=op==='change'?'From '+a.label+' to '+b.label+' · ('+fmt(b.value)+' − '+fmt(a.value)+') ÷ '+fmt(a.value)+' × 100':
      op==='share'?a.label+' ÷ '+b.label+' × 100':
      r.matches?r.matches.map(i=>rows[i].label).join(', '):'Calculated from '+rows.length+' cited values.';
    return {title:labels[op]+' · '+amount,detail,rows:r.refs.map(i=>({text:rows[i].label+' · '+rows[i].unit+fmt(rows[i].value),refs:[rows[i].ref]}))};
  }
  // Follow relationships stated explicitly in any document. No fixed domain
  // vocabulary. Require one unambiguous value at every step of the path.
  function linkQuery(question){
    const q=question.trim().replace(/[?!.]+$/,'').replace(/[’]/g,"'");
    const m=q.match(/^(?:what|who|where) (?:is|are) (.+)$/i);
    if(!m||/\b(?:not|except|before|after|either|versus|or|and)\b/i.test(q))return;
    const parts=m[1].split(/\s+of\s+/i).map(t=>t.trim().replace(/^the /i,''));
    if(parts.length===1){
      const chain=parts[0].split(/'s\s+/);
      if(chain.length>=3)return {start:chain[0],path:chain.slice(1)};
    }
    if(parts.length<3||parts.length>7||parts.some(t=>!t||t.length>70))return;
    return {start:parts.pop(),path:parts.reverse()};
  }
  function linked(model,query,docs){
    const edges=[],refs=[];
    const clean=s=>s.replace(/^the\s+/i,'').replace(/\.$/,'').trim();
    for(const doc of docs){
      for(const [i,line] of doc.lines.entries()){
        if(line.text.length>320)continue;
        const ref={doc,start:i,end:i,text:line.text};
        const add=(from,relation,to)=>{
          if(!from||!relation||!to||/^(?:unknown|pending|not |tbd|n\/a|none|\?)/i.test(to))return;
          edges.push({from:clean(from),relation:clean(relation),to:clean(to),id:refs.length});
          refs.push(ref);
        };
        const cells=line.text.split(/\s*(?:\||→|->)\s*/);
        if(cells.length===3){add(...cells);continue}
        const field=line.text.match(/^(.{1,140}?)(?:\s*[:=]\s*|\s+is\s+)(.{1,150})$/i);
        if(!field)continue;
        const key=clean(field[1]);
        const poss=key.split(/['’]s\s+/);
        if(poss.length===2){add(poss[0],poss[1],field[2]);continue}
        for(const rel of query.path){
          if(key.toLowerCase().startsWith(rel.toLowerCase()+' of '))add(key.slice(rel.length+4),rel,field[2]);
          else if(key.toLowerCase().endsWith(' '+rel.toLowerCase()))add(key.slice(0,-rel.length-1),rel,field[2]);
        }
      }
    }
    const result=model.follow({...query,edges});
    if(result.status==='unknown')return;
    const conflict=result.status==='conflict';
    const ids=[...new Set([...result.hops.map(h=>h.id),...result.refs])];
    return {title:conflict?'Conflicting source values':result.answer,
      detail:conflict?'The documents disagree on a step. I cannot infer a unique answer.':
        'Followed '+result.hops.length+' relationships in the source text.',
      rows:ids.map(i=>({text:edges[i].from+' → '+edges[i].relation+' → '+edges[i].to,refs:[refs[i]]}))};
  }
  async function answer(question,docs){
    if(!question)return;
    const logic=/^(?:is|are) [\w-]+ (?:not )?[\w-]+[?.!]?$/i.test(question);
    const query=linkQuery(question);
    if(!query&&!logic&&!docs.some(d=>d.facts?.amounts?.length>=2))return;
    const model=await load();
    if(query)return linked(model,query,docs);
    return logic?statement(model,question,docs):numeric(model,question,docs);
  }
  return {answer,statement,numeric,linked,linkQuery};
})();
if(typeof module!=='undefined')module.exports=DocumentReasoner;
