// Retrieval and verification policies, independent of the browser and models.
const Evidence=(()=>{
  const version='minilm-l6-v2/384/1';
  const clean=s=>s.normalize('NFKC').toLowerCase().replace(/[\s.,!?;:]+$/g,'').replace(/\s+/g,' ').trim();
  const dot=(a,b)=>{
    if(!a||!b||a.length!==b.length)return 0;
    let n=0;for(let i=0;i<a.length;i++)n+=a[i]*b[i];return n;
  };
  function queries(q,expanded,context){
    const parts=[q,expanded];
    if(context)parts.push(q+' '+context.slice(0,240));
    const sides=q.split(/\s+(?:versus|vs\.?|compared (?:with|to)|and (?:what|when|why|who|where|how)|as well as)\s+/i);
    if(sides.length>1)parts.push(...sides.filter(s=>s.length>=3));
    return [...new Set(parts.map(t=>t.trim().slice(0,650)).filter(Boolean))].slice(0,4);
  }
  function candidates(docs,queries,vectors,lexical,options={}){
    const pool=[];
    for(const doc of docs){
      const sections=doc.reading?.sections||[];
      const topics=sections.map(s=>Math.max(0,...vectors.map(v=>dot(s.vector,v))));
      let index=0;
      for(const p of doc.profile.parts){
        while(index+1<sections.length&&sections[index].end<p.start)index++;
        const lex=lexical.findIndex(l=>l.doc===doc&&l.start<=p.end&&l.end>=p.start);
        const sims=vectors.map(v=>dot(p.vector,v));
        pool.push({p,lex,sims,topic:topics[index]||0,score:0});
      }
    }
    // Rank fusion keeps lexical, document-level and per-query scores comparable.
    for(let i=0;i<vectors.length;i++){
      const weight=i===0?1:.6/Math.max(1,vectors.length-1);
      pool.slice().sort((a,b)=>b.sims[i]-a.sims[i]).slice(0,50).forEach((x,j)=>x.score+=weight*12/(12+j));
    }
    for(const x of pool)x.score+=(x.lex<0?0:10/(10+x.lex))+.35*x.topic;
    pool.sort((a,b)=>b.score-a.score);
    const chosen=new Set();
    const take=x=>{if(x)chosen.add(x)};
    for(const doc of docs)take(pool.find(x=>x.p.doc===doc));
    for(const x of pool.slice(0,12))take(x);
    for(const x of pool.filter(x=>x.lex>=0).sort((a,b)=>a.lex-b.lex).slice(0,4))take(x);
    // Look for bridge terms in other sections, e.g. a supplier named in one
    // passage whose lead time is stated in another. Exclude common terms.
    if(pool.length>3){
      const question=clean(queries[0]);
      const words=new Set();
      for(const {p} of pool.slice(0,3)){
        for(const w of p.text.match(/\b(?:[A-Z][a-zA-Z-]{3,}|[A-Z]{2,}[-\d]+\w*)\b/g)||[])
          if(!question.includes(w.toLowerCase())&&!/^(The|This|Their|There|From|After|Before|Project|That|With|When|They|These|Each|Other|During)$/.test(w))words.add(w);
      }
      let bridges=0;
      for(const w of [...words].slice(0,12)){
        const matches=pool.filter(x=>x.p.text.includes(w));
        if(matches.length<2||matches.length>Math.max(3,pool.length*.2))continue;
        for(const x of matches){
          x.link=true;
          if(!chosen.has(x)&&bridges<4){take(x);bridges++}
        }
      }
    }
    if(options.summary){
      for(const doc of docs){
        const parts=doc.profile.parts;
        for(const i of [0,Math.floor(parts.length/2),parts.length-1])take(pool.find(x=>x.p===parts[i]));
      }
    }
    return [...chosen];
  }
  function select(pool,scores,options={}){
    if(!pool.length)return [];
    const reranked=Array.isArray(scores)&&scores.length===pool.length&&scores.every(Number.isFinite);
    const ranked=pool.map((x,i)=>({...x,rank:reranked?scores[i]:0}));
    ranked.sort((a,b)=>b.rank-a.rank||b.score-a.score);
    ranked.forEach((x,i)=>{x.final=x.score+(reranked?2.8*5/(5+i):0)+(x.link?.22:0)});
    ranked.sort((a,b)=>b.final-a.final);
    const docs=[...new Set(pool.map(x=>x.p.doc))],chosen=[],seen=new Set();
    let budget=3400;
    function add(x,force=false){
      if(!x||chosen.length>=9||seen.has(x.p)||x.p.text.length>budget)return;
      if(!force&&chosen.some(y=>y.p.doc===x.p.doc&&y.p.text===x.p.text))return;
      seen.add(x.p);budget-=x.p.text.length;chosen.push(x);
    }
    if(options.compare||options.summary)for(const doc of docs)add(ranked.find(x=>x.p.doc===doc));
    add(ranked[0]);
    add(ranked.find(x=>x.lex===0));
    if(reranked)add(ranked.reduce((a,b)=>a.rank>=b.rank?a:b));
    if(options.summary)for(const doc of docs){
      const parts=doc.profile.parts;
      for(const p of [parts[0],parts.at(-1)])add(ranked.find(x=>x.p===p));
    }
    for(const x of ranked.filter(x=>x.link).slice(0,2))add(x);
    for(const x of ranked)add(x);
    if(options.summary)chosen.sort((a,b)=>docs.indexOf(a.p.doc)-docs.indexOf(b.p.doc)||a.p.start-b.p.start);
    return chosen.map(({p},i)=>({doc:p.doc,text:p.text,start:p.start,end:p.end,id:i+1}));
  }
  // Keep checkable source sentences close to the claim. Do not send generated
  // outlines, previous answers or search scores to the verifier as evidence.
  function checks(text,sources,split){
    return split(text).map(sentence=>{
      const ids=[...new Set([...sentence.matchAll(/\[(\d+)\]/g)].map(m=>Number(m[1])))];
      const claim=sentence.replace(/\[\d+\]/g,'').replace(/ +([.!?])/g,'$1').trim();
      const cited=ids.map(id=>sources[id-1]).filter(Boolean);
      const exact=cited.some(p=>p.text.split(/\n|(?<=[.!?])\s+/).some(s=>clean(s)===clean(claim)));
      return {sentence,claim,exact,premise:cited.map(p=>p.text).join('\n')};
    }).filter(x=>x.claim&&x.premise);
  }
  function decide(tasks,scores){
    const kept=[];
    let i=0;
    for(const task of tasks){
      if(task.exact){kept.push(task.sentence);continue}
      const row=scores?.[i++];
      if(!Array.isArray(row)||row.length!==3||!row.every(Number.isFinite))continue;
      const [entailment,neutral,contradiction]=row;
      if(entailment>=.55&&entailment>neutral&&contradiction<.2)kept.push(task.sentence);
    }
    return {text:kept.join(' ')||null,partial:kept.length<tasks.length,accepted:kept.length};
  }
  return {version,queries,candidates,select,checks,decide};
})();
if(typeof module!=='undefined')module.exports=Evidence;
