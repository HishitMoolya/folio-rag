// Text stays in this worker. Only public runtime and model assets are fetched.
const checkpoint='onnx-community/Qwen2.5-0.5B-Instruct';
let model,device;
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
const checkpoints={
  embed:'Xenova/all-MiniLM-L6-v2',
  rank:'Xenova/ms-marco-MiniLM-L-6-v2',
  check:'Xenova/mobilebert-uncased-mnli'
};
const jobs={embed:'Indexing passages',rank:'Ranking passages',check:'Checking evidence'};
const tools=new Map();
async function encoder(task){
  if(tools.has(task))return tools.get(task);
  const {env,pipeline,AutoModelForSequenceClassification,AutoTokenizer}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2');
  env.allowLocalModels=false;
  env.backends.onnx.wasm.numThreads=1;
  const id=checkpoints[task],status=jobs[task];
  const opts={device:'wasm',dtype:'q8',progress_callback:info=>{
    if(info.status==='progress'&&info.total>1e6)self.postMessage({status:status+' · download '+Math.round(info.progress)+'%'});
  }};
  for(let i=0;;i++){
    try{
      const tool=task==='embed'?await pipeline('feature-extraction',id,opts):{
        tokenizer:await AutoTokenizer.from_pretrained(id),
        classifier:await AutoModelForSequenceClassification.from_pretrained(id,opts)
      };
      tools.set(task,tool);
      return tool;
    }catch(e){
      if(i===2||!/429|50[0234]|fetch|network/i.test(e.message))throw e;
      self.postMessage({status:status+' · retrying model download…'});
      await new Promise(r=>setTimeout(r,[4000,16000][i]));
    }
  }
}
async function infer(data){
  const task=data.texts?'embed':data.task;
  self.postMessage({status:jobs[task]+'…'});
  const tool=await encoder(task);
  if(task==='embed'){
    const vectors=[];
    for(let i=0;i<data.texts.length;i+=8){
      const batch=data.texts.slice(i,i+8);
      const result=await tool(batch,{pooling:'mean',normalize:true});
      for(let j=0;j<batch.length;j++){
        const v=Float32Array.from(result.data.subarray(j*384,(j+1)*384));
        if(v.length!==384||!Number.isFinite(Math.hypot(...v))||!v.some(Boolean))throw Error('Invalid embedding');
        vectors.push(v);
      }
      self.postMessage({status:'Encoded '+vectors.length+' of '+data.texts.length+' passages'});
    }
    self.postMessage({vectors},vectors.map(v=>v.buffer));return;
  }
  const scores=[];
  for(let i=0;i<data.pairs.length;i+=4){
    const batch=data.pairs.slice(i,i+4);
    const input=tool.tokenizer(batch.map(p=>p[0]),{text_pair:batch.map(p=>p[1]),padding:true,truncation:true,max_length:512});
    const {logits}=await tool.classifier(input);
    const width=task==='rank'?1:3;
    if(logits.data.length!==width*batch.length)throw Error('Unexpected classifier output');
    for(let j=0;j<batch.length;j++){
      const row=Array.from(logits.data.slice(j*width,(j+1)*width));
      if(!row.every(Number.isFinite))throw Error('Invalid classifier output');
      if(task==='rank')scores.push(row[0]);
      else{
        // MobileBERT MNLI class order is entailment, neutral, contradiction.
        const weights=row.map(x=>Math.exp(x-Math.max(...row)));
        scores.push(weights.map(v=>v/weights.reduce((a,b)=>a+b,0)));
      }
    }
  }
  self.postMessage({scores});
}
async function perform(data){
  self.postMessage({status:(data.label||'Thinking…')+' · '+(device==='wasm'?'CPU':'WebGPU')});
  const result=await model(data.messages,{max_new_tokens:data.limit||200,do_sample:false,return_full_text:false,repetition_penalty:1.08});
  const output=result[0].generated_text;
  self.postMessage({text:typeof output==='string'?output:output.at(-1).content});
}
self.onmessage=async({data})=>{
  try{
    if(data.texts||data.task)return await infer(data);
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
    if(data.texts||data.task){
      self.postMessage({error:jobs[data.task||'embed']+' failed. Check your connection or available memory.'});return;
    }
    if(/429/.test(e.message)){
      self.postMessage({error:'The model host is limiting downloads. Wait a few minutes, then retry. Your document stays on this device.'});
      return;
    }
    self.postMessage({error:'Qwen could not finish. Check the first download and available memory, then retry.'});
  }
};