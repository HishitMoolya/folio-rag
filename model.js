// One local worker shares the runtime across embedding and generation tasks.
let encoder;
const models=new Map();
const checkpoints={
  reader:'onnx-community/Qwen2.5-0.5B-Instruct',
  conversation:'HuggingFaceTB/SmolLM2-360M-Instruct'
};
function progress(name){
  return info=>{
    if(info.status==='progress' && info.total>1e6)
      self.postMessage({status:name+' · '+Math.round(info.progress)+'%'});
  };
}
async function embed(texts,pipeline){
  if(!encoder){
    self.postMessage({status:'Loading the local embedding model…'});
    encoder=await pipeline('feature-extraction','Xenova/all-MiniLM-L6-v2',{
      dtype:'q8',device:'wasm',progress_callback:progress('Loading MiniLM')
    });
  }
  const vectors=[];
  for(let start=0;start<texts.length;start+=8){
    const batch=texts.slice(start,start+8);
    const data=await encoder(batch,{pooling:'mean',normalize:true});
    for(let i=0;i<batch.length;i++)vectors.push(new Float32Array(data.data.slice(i*384,(i+1)*384)));
    if(texts.length>1)self.postMessage({status:'Analyzing meaning · '+vectors.length+' of '+texts.length});
  }
  self.postMessage({vectors},vectors.map(v=>v.buffer));
}
self.onmessage=async({data})=>{
  try{
    const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2');
    env.allowLocalModels=false;
    env.backends.onnx.wasm.numThreads=1;
    if(data.texts)return await embed(data.texts,pipeline);
    const role=data.role==='conversation'?'conversation':'reader';
    const name=role==='reader'?'Document reader':'Conversation model';
    if(!models.has(role)){
      const adapter=await self.navigator.gpu?.requestAdapter().catch(()=>null);
      let device=adapter?'webgpu':'wasm';
      const load=()=>pipeline('text-generation',checkpoints[role],{
        device,dtype:'q4',progress_callback:progress(name)
      });
      let model;
      try{model=await load()}catch(e){
        if(device!=='webgpu')throw e;
        device='wasm';model=await load();
      }
      models.set(role,{model,device});
    }
    const {model,device}=models.get(role);
    self.postMessage({status:(data.label||name)+' · '+(device==='wasm'?'CPU':'WebGPU')});
    const result=await model(data.messages,{max_new_tokens:data.limit||200,do_sample:false,return_full_text:false,repetition_penalty:1.08});
    const output=result[0].generated_text;
    self.postMessage({text:typeof output==='string'?output:output.at(-1).content});
  }catch(e){
    console.warn('Local inference failed',e.message);
    self.postMessage({error:'Could not run the local '+(data.texts?'embedding':data.role==='conversation'?'conversation':'document')+' model. Check available memory and the model download.'});
  }
};
