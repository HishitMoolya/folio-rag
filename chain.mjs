import {RunnableLambda,RunnableSequence} from '@langchain/core/runnables';
import {Document} from '@langchain/core/documents';

// Bundle this module for the browser. Every stage uses local functions, with
// no remote tracing, provider credentials or document uploads.
const step=(name,fn)=>RunnableLambda.from(fn).withConfig({runName:name});
const reference=p=>new Document({pageContent:p.text,metadata:{
  file:p.doc.name,first:p.start,last:p.end,location:Rag.location(p)
}});
async function answer({docs,idx,question,query,previous,purpose,compare,model,notice}){
  const options={compare,summary:purpose!=='answer'};
  const audit={engine:'LangChain.js',index:Evidence.version,reranked:false,verified:0,passes:0};
  const warnings=[];
  const chain=RunnableSequence.from([
    step('Expand question',async input=>{
      const queries=Evidence.queries(input.question,Rag.semanticQuery(query),previous);
      return {queries,lexical:Rag.retrieve(idx,input.question,previous)};
    }),
    step('Fuse lexical and semantic retrieval',async ({queries,lexical})=>{
      notice('Searching lines and related sections…');
      const vectors=await model({texts:queries});
      const pool=Evidence.candidates(docs,queries,vectors,lexical,options);
      audit.candidates=pool.length;
      return {pool,documents:pool.map(x=>reference(x.p))};
    }),
    step('Rerank evidence',async ({pool,documents})=>{
      let scores;
      if(documents.length>1){
        try{
          scores=await model({task:'rank',pairs:documents.map(d=>[question.slice(0,550),d.pageContent])});
          if(!Array.isArray(scores)||scores.length!==pool.length||!scores.every(Number.isFinite))throw Error('Missing ranking scores');
          audit.reranked=true;
        }catch(e){
          if(e.message==='Processing stopped.')throw e;
          warnings.push('Reranking unavailable. Used combined search scores.');
        }
      }
      return Evidence.select(pool,scores,options);
    }),
    step('Generate and check citations',async passages=>{
      audit.passages=passages.length;
      const messages=Rag.prompt(question,passages,previous,purpose);
      let result=null,partial=false;
      for(let attempt=0;passages.length&&attempt<2;attempt++){
        audit.passes++;
        const raw=await model({messages,label:attempt?'Rechecking the answer…':'Answering from source passages…',limit:purpose==='overview'?150:200});
        if(/^\s*UNKNOWN\b/i.test(raw))break;
        const verified=Rag.verify(raw,passages);
        if(verified.text){
          const checks=Evidence.checks(verified.text,passages,Rag.claims);
          const pairs=checks.filter(c=>!c.exact).map(c=>[c.premise,c.claim]);
          let scores=[];
          if(pairs.length){
            try{
              scores=await model({task:'check',pairs});
              if(!Array.isArray(scores)||scores.length!==pairs.length)throw Error('Incomplete verification');
              audit.nli=(audit.nli||0)+pairs.length;
            }catch(e){
              if(e.message==='Processing stopped.')throw e;
              scores=[];
              if(!warnings.includes('Only exact source sentences could be checked.'))warnings.push('Only exact source sentences could be checked.');
            }
          }
          const checked=Evidence.decide(checks,scores);
          if(checked.text){
            result=checked.text;partial=checked.partial||verified.partial;audit.verified=checked.accepted;break;
          }
        }
        messages[messages.length-1]={role:'user',content:messages.at(-1).content+'\nReturn one complete sentence from the most relevant source, followed by its [number]. Keep qualifiers and numbers. Use UNKNOWN if unsupported.'};
      }
      if(partial)warnings.push('Some claims were omitted because the cited text did not support them.');
      return {passages,generated:result,audit,warnings};
    })
  ]);
  return chain.invoke({question},{runName:'Folio document QA'});
}
globalThis.FolioChain={answer};
