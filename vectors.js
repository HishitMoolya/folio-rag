// Local vector store. Normalized Float32 embeddings + exact cosine search.
const Vectors=(()=>{
  function segments(doc){
    const parts=[];
    let current;
    doc.lines.forEach(({text,loc},i)=>{
      // Bounded character lengths also cover dense strings and non-Latin scripts.
      for(let offset=0;offset<text.length;){
        let limit=Math.min(offset+390,text.length);
        if(limit<text.length){
          const space=text.lastIndexOf(' ',limit);
          if(space>offset+240)limit=space;
        }
        const s=text.slice(offset,limit);
        if(!current || current.loc!==loc || current.text.length+s.length>390 ||
            i-current.start>=5 || (current.text.length>95 && isHeading(text))){
          current={start:i,end:i,loc,text:s};parts.push(current);
        }else{
          current.end=i;current.text+='\n'+s;
        }
        offset=limit;
      }
    });
    return parts;
  }
  function isHeading(s){
    return s.length>=3 && s.length<=55 && !/[.!?]$/.test(s) &&
      (/^[\d.]*\s*[A-Z][A-Z &/:-]+$/.test(s)||/:$/.test(s)||/^(?:\d+(?:\.\d+)*\.?\s+|#{1,4} )?[A-Z][a-z]+(?: [A-Z][a-z]+){0,4}$/.test(s));
  }
  function cosine(a,b){
    let x=0;
    for(let j=0;j<a.length;j++)x+=a[j]*b[j];
    return x;
  }
  function mean(vs){
    const a=new Float32Array(vs[0].length);
    for(const v of vs) for(let j=0;j<a.length;j++)a[j]+=v[j];
    const length=Math.hypot(...a)||1;
    return a.map(x=>x/length);
  }
  function classify(doc){
    const plain=doc.lines.map(l=>l.text).join('\n');
    const rules={
      'Résumé':[/^(?:work|professional|employment|career|internship|relevant) (?:history|experience)s?\s*:?$/im,/^(education|qualifications|skills|technical skills|projects)\s*:?$/im,/\b(resume|curriculum vitae|résumé)\b/i],
      'Contract':[/\b(agreement|hereinafter|whereas)\b/i,/\b(liability|termination|governing law)\b/i],
      'Invoice':[/\binvoice\b/i,/\b(subtotal|bill to|amount due)\b/i],
      'Research paper':[/^abstract\b/im,/^(?:\d+\.?\s*)?(methods|methodology|references)\b/im],
      'Project brief':[/\b(launch brief|project plan|project brief)\b/i],
      'Meeting notes':[/\b(minutes of meeting|meeting minutes|meeting notes)\b/i],
      'Job description':[/\b(job description|apply now|we are hiring)\b/i],
      'Financial report':[/\b(balance sheet|income statement|financial results)\b/i],
      'Policy':[/\bpolicy\b/i,/\b(eligibility|guidelines|exceptions)\b/i]
    };
    const ranked=Object.entries(rules).map(([name,tests])=>({
      name,score:tests.filter(re=>re.test(plain)).length
    })).sort((a,b)=>b.score-a.score);
    const fallback=['pptx','ppt','odp'].includes(doc.ext)?'Presentation':['csv','xlsx','ods','tsv'].includes(doc.ext)?'Spreadsheet':'Document';
    return ranked[0].score?ranked[0].name:fallback;
  }
  // Select representative passages from different subject areas across the full index.
  function outline(parts,center,max=7){
    const chosen=[];
    const available=parts.map(p=>({p,sim:cosine(center,p.vector),redundancy:0}));
    while(chosen.length<max && available.length){
      let best=0,high=-Infinity;
      for(const [i,item] of available.entries()){
        const score=item.sim-.58*item.redundancy+(item.p.start===0?.12:0);
        if(score>high){high=score;best=i}
      }
      const pick=available.splice(best,1)[0].p;chosen.push(pick);
      for(const item of available)item.redundancy=Math.max(item.redundancy,cosine(item.p.vector,pick.vector));
    }
    return chosen.sort((a,b)=>a.start-b.start);
  }
  async function prepare(doc,embed,progress){
    const {parts}=doc.profile;
    const sections=doc.reading.sections;
    const inputs=[...parts.map(p=>p.text),...sections.map(s=>s.summary||s.anchor.text)];
    const unique=[...new Set(inputs)];
    const features=new Map();
    for(let i=0;i<unique.length;i+=40){
      progress('Building the search index · '+i+' of '+unique.length);
      const batch=unique.slice(i,i+40);
      const vs=await embed(batch);
      batch.forEach((text,j)=>features.set(text,vs[j]));
    }
    for(const p of parts)p.vector=features.get(p.text);
    for(const s of sections){
      s.vector=features.get(s.summary||s.anchor.text);
      s.anchor.vector=features.get(s.anchor.text);
    }
    doc.profile.map=outline(parts,mean(parts.map(p=>p.vector)));
    doc.profile.indexVersion=Evidence.version;
    doc.profile.indexed=true;
  }
  function search(docs,query,lexical=[],global=false,compare=false){
    const candidates=[],selected=[];
    const add=p=>{
      if(p && !selected.some(x=>x.doc===p.doc && x.start===p.start && x.text===p.text))selected.push(p);
    };
    for(const doc of docs){
      const profile=doc.profile;
      // Reader summaries are retrieval hints. Always return original passages.
      const sections=doc.reading?.complete?doc.reading.sections:[];
      const topics=sections.map(s=>s.vector?cosine(s.vector,query):0);
      let section=0;
      const scored=profile.parts.map(p=>{
        while(section+1<sections.length && sections[section].end<p.start)section++;
        const topicBoost=.12*Math.max(0,topics[section]||0);
        const sim=cosine(p.vector,query);
        const n=lexical.findIndex(l=>l.doc===doc && l.start<=p.end && l.end>=p.start);
        return {...p,sim,score:sim+topicBoost+(n<0?0:.32/(1+n*.3))};
      }).sort((a,b)=>b.score-a.score);
      if(global) add(sections[0]?.anchor||profile.map[0]);
      else if(compare) add(scored[0]);
      candidates.push(...(global?[...sections.map(s=>s.anchor),...profile.map].map(p=>({...p,score:cosine(p.vector,query)})):scored.slice(0,12)));
    }
    candidates.sort((a,b)=>b.score-a.score);
    // Keep high-ranking original line matches in the context even when
    // a topic vector favors a different part of a long document.
    if(!global && !compare){
      for(const line of lexical.slice(0,2)){
        const match=line.doc.profile.parts.find(p=>p.start<=line.start && p.end>=line.start && line.text.includes(p.text.split('\n')[line.start-p.start]||p.text));
        if(match)add(match);
      }
    }
    // Include every passage for short documents even for indirect questions.
    const whole=!global && docs.reduce((n,d)=>n+d.profile.parts.length,0)<=8;
    for(const p of candidates){
      if(selected.length>=9)break;
      if(whole || global || compare || selected.length<3 || p.score>=Math.max(.08,candidates[0].score*.35))add(p);
    }
    if(global)selected.sort((a,b)=>docs.indexOf(a.doc)-docs.indexOf(b.doc)||a.start-b.start);
    return selected.map((p,i)=>({...p,id:i+1}));
  }
  return {segments,prepare,search,cosine,outline,mean,classify};
})();
if(typeof module!=='undefined')module.exports=Vectors;
