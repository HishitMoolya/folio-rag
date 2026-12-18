// Local vector store. Normalized Float32 embeddings + exact cosine search.
// Cache keys depend on extracted content, segmentation and embedding model version.
const Vectors=(()=>{
  const version='minilm-l6-384-v2:segments-2';
  const types={
    'Résumé':'Curriculum vitae, professional experience, past employers, education, certifications, skills and work history',
    'Contract':'Contract agreement, parties, clauses, legal obligations, term, termination and liability',
    'Invoice':'Invoice number, payment due, bill to, item quantity, tax, subtotal, balance payable',
    'Research paper':'Abstract, introduction, prior work, methods, experiment, results, conclusion, references',
    'Financial report':'Quarterly annual financial report, revenue, expenses, cash flows, income statement and profits',
    'Meeting notes':'Meeting minutes, attendees, agenda, decisions, owners, action items and deadlines',
    'Policy':'Policy, rules, procedures, eligibility, requirements, compliance, exceptions and guidelines',
    'Project brief':'Project plan, launch brief, objectives, dates, stakeholders, budget, risks and milestones',
    'Manual':'User guide, setup, instructions, configuration steps, troubleshooting and installation',
    'Job description':'Job vacancy, responsibilities, candidate qualifications, apply now, position requirements',
    'Course material':'Lecture, syllabus, course outline, learning objectives, assignment, examination',
    'Correspondence':'Letter or email, dear recipient, subject, regards, sincerely, sender and address',
    'Report':'Analysis, report, executive summary, findings, data and recommendations'
  };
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
  function classify(doc,vectors,labels){
    const center=mean(vectors);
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
    const ranked=Object.keys(types).map((name,i)=>{
      const boost=(rules[name]||[]).filter(re=>re.test(plain)).length*.14;
      return {name,score:.78*cosine(center,labels[i])+.22*cosine(vectors[0],labels[i])+boost};
    }).sort((a,b)=>b.score-a.score);
    const fallback=['pptx','ppt','odp'].includes(doc.ext)?'Presentation':['csv','xlsx','ods','tsv'].includes(doc.ext)?'Spreadsheet':'Document';
    return {type:ranked[0].score>=.31?ranked[0].name:fallback,center};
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
  let dbPromise;
  function database(){
    return dbPromise??=new Promise((resolve,reject)=>{
      const req=indexedDB.open('folio-local-vectors',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('documents');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  }
  async function storage(method,key,value){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('documents',method==='get'?'readonly':'readwrite');
      const store=tx.objectStore('documents');
      const req=method==='put'?store.put(value,key):method==='get'?store.get(key):store.clear();
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  async function prepare(doc,embed,progress){
    const parts=segments(doc);
    const bytes=new TextEncoder().encode(JSON.stringify([version,doc.ext,doc.lines]));
    const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('-');
    let record=await storage('get',key).catch(()=>null);
    const cached=record?.vectors?.length===parts.length && record.vectors.every(v=>v.length===384);
    let saved=!!cached;
    if(!cached){
      const vectors=await embed(parts.map(p=>p.text));
      const labels=await embed(Object.values(types));
      const {type,center}=classify(doc,vectors,labels);
      record={vectors,type,center,ranges:parts.map(p=>[p.start,p.end])};
      try{await storage('put',key,record);saved=true}catch{saved=false}
    }
    parts.forEach((part,i)=>{part.vector=record.vectors[i];part.doc=doc});
    const map=outline(parts,record.center);
    const headings=doc.lines.filter(l=>isHeading(l.text)).slice(0,20).map(l=>l.text);
    progress((cached?'Reused ':'Indexed ')+parts.length+' passages');
    return {type:record.type,parts,map,headings,cached,saved};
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
        return {...p,sim,score:sim+topicBoost+(n<0?0:.075/(1+n*.3))};
      }).sort((a,b)=>b.score-a.score);
      if(global) add(sections[0]?.anchor||profile.map[0]);
      else if(compare) add(scored[0]);
      candidates.push(...(global?[...sections.map(s=>s.anchor),...profile.map].map(p=>({...p,score:cosine(p.vector,query)})):scored.slice(0,12)));
    }
    candidates.sort((a,b)=>b.score-a.score);
    if(!global && !compare && !lexical.length && (candidates[0]?.sim||0)<.16)return [];
    for(const p of candidates){
      if(selected.length>=9)break;
      if(global || compare || p.score>=Math.max(.12,candidates[0].score*.48))add(p);
    }
    if(global)selected.sort((a,b)=>docs.indexOf(a.doc)-docs.indexOf(b.doc)||a.start-b.start);
    return selected.map((p,i)=>({...p,id:i+1}));
  }
  return {segments,prepare,search,cosine,outline,mean,classify,clear:()=>storage('clear')};
})();
if(typeof module!=='undefined')module.exports=Vectors;
