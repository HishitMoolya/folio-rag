// Runs in a dedicated worker. Only model binaries and runtime code are fetched.
let model;
self.onmessage=async({data:messages})=>{
  try{
    if(!model){
      const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2');
      env.allowLocalModels=false;
      env.backends.onnx.wasm.numThreads=1;
      const adapter=await self.navigator.gpu?.requestAdapter().catch(()=>null);
      const device=adapter?'webgpu':'wasm';
      model=await pipeline('text-generation','onnx-community/Qwen2.5-0.5B-Instruct',{
        device,dtype:'q4',
        progress_callback(info){
          if(info.status==='progress' && info.total>1e6)
            self.postMessage({status:'Loading local AI · '+Math.round(info.progress)+'%'});
        }
      });
    }
    self.postMessage({status:'Writing a cited answer…'});
    const result=await model(messages,{max_new_tokens:200,do_sample:false,return_full_text:false,repetition_penalty:1.08});
    const output=result[0].generated_text;
    self.postMessage({text:typeof output==='string'?output:output.at(-1).content});
  }catch(e){
    console.warn('Local inference failed',e.message);
    self.postMessage({error:'Could not run Local AI. Check available memory and the model download.'});
  }
};
