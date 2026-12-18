// A single checkpoint supplies both next-token features and generated text.
const checkpoint='onnx-community/Qwen2.5-0.5B-Instruct';
let model,device,baseline;
function progress(info){
  if(info.status==='progress' && info.total>1e6)
    self.postMessage({status:'Downloading Qwen · '+Math.round(info.progress)+'%'});
}
async function loadOnce(cpu=false){
  const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2');
  env.allowLocalModels=false;
  env.backends.onnx.wasm.numThreads=1;
  const adapter=!cpu && await self.navigator.gpu?.requestAdapter().catch(()=>null);
  device=adapter?'webgpu':'wasm';
  self.postMessage({status:'Loading Qwen on this device…'});
  model=await pipeline('text-generation',checkpoint,{device,dtype:'q4',progress_callback:progress});
  baseline=null;
}
// Keep the same checkpoint and retry transient download errors in place.
// Terminating this worker also stops the retry timer.
async function load(cpu=false){
  const delays=[8,25,60];
  for(let i=0;;i++){
    try{return await loadOnce(cpu)}
    catch(error){
      if(i===delays.length || !/429|50[0234]|fetch|network/i.test(error.message))throw error;
      self.postMessage({status:'Download temporarily unavailable. Retrying in '+delays[i]+' seconds…'});
      await new Promise(resolve=>setTimeout(resolve,delays[i]*1000));
    }
  }
}
// Estimate topic similarity from the distribution of predicted topic tokens.
// Capture one decoding step. No second model or external embedding API.
async function topics(text){
  let scores;
  const capture=(_,logits)=>{
    scores=Float32Array.from(logits.data);
    return logits;
  };
  await model([{role:'user',content:'Give a single keyword describing the topic of this text. Reply with one word only.\nText: '+text}],
    {max_new_tokens:1,do_sample:false,logits_processor:[capture],return_full_text:false});
  if(!scores?.length)throw Error('Missing model scores');
  return scores;
}
async function vector(text){
  baseline??=await topics('');
  const scores=await topics(text);
  // Subtract the empty-prompt bias, then compress with signed feature hashing.
  let peak=-Infinity;
  for(const x of scores)if(x>peak)peak=x;
  const v=new Float32Array(2048);
  for(let i=0;i<scores.length;i++){
    const x=scores[i];
    if(x<peak-14)continue;
    const weight=Math.exp((x-peak)/3)*Math.max(.05,x-baseline[i]);
    const hash=Math.imul(i^i>>>9,0x9e3779b1);
    v[(hash>>>20)&2047]+=hash<0?-weight:weight;
  }
  const norm=Math.hypot(...v);
  if(!norm||!Number.isFinite(norm))throw Error('Invalid model scores');
  return v.map(x=>x/norm);
}
async function perform(data){
  if(data.texts){
    const vectors=[];
    for(const text of data.texts){
      self.postMessage({status:'Indexing meaning · '+(vectors.length+1)+' of '+data.texts.length});
      vectors.push(await vector(text));
    }
    self.postMessage({vectors},vectors.map(v=>v.buffer));
    return;
  }
  self.postMessage({status:(data.label||'Thinking…')+' · '+(device==='wasm'?'CPU':'WebGPU')});
  const result=await model(data.messages,{max_new_tokens:data.limit||200,do_sample:false,return_full_text:false,repetition_penalty:1.08});
  const output=result[0].generated_text;
  self.postMessage({text:typeof output==='string'?output:output.at(-1).content});
}
self.onmessage=async({data})=>{
  try{
    try{
      if(!model)await load();
      await perform(data);
    }catch(error){
      if(device!=='webgpu'||/429|50[0234]|fetch|network/i.test(error.message))throw error;
      await model?.dispose().catch(()=>{});
      await load(true);
      await perform(data);
    }
  }catch(e){
    console.warn('Local inference failed',e.message);
    if(/429/.test(e.message)){
      self.postMessage({error:'The model host is limiting downloads. Wait a few minutes, then retry. Your document stays on this device.'});
      return;
    }
    self.postMessage({error:'Qwen could not finish. Check the first download and available memory, then retry.'});
  }
};