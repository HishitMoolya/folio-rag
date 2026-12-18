// IndexedDB structured cloning preserves shared document references, typed
// arrays and citation anchors. Keep history labels separate for lazy loading.
const Archive=(()=>{
  let connection;
  function open(){
    return connection??=new Promise((resolve,reject)=>{
      const req=indexedDB.open('folio-chats',1);
      req.onupgradeneeded=()=>{
        for(const name of ['chats','history'])req.result.createObjectStore(name,{keyPath:'id'});
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  }
  async function access(write,operation){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['chats','history'],write?'readwrite':'readonly');
      tx.onabort=()=>reject(tx.error||Error('Storage interrupted'));
      const req=operation(tx.objectStore('chats'),tx.objectStore('history'));
      tx.oncomplete=()=>resolve(req?.result);
    });
  }
  function save({id,title,docs,turns}){
    return access(true,(data,list)=>{
      data.put({id,title,docs,turns});
      list.put({id,title,updated:Date.now(),names:docs.map(d=>d.name),questions:turns.map(t=>t.q)});
    });
  }
  const list=()=>access(false,(_,history)=>history.getAll());
  const get=id=>access(false,data=>data.get(id));
  const remove=id=>access(true,(data,list)=>{data.delete(id);list.delete(id)});
  async function clear(){
    await access(true,(data,list)=>{data.clear();list.clear()});
    // Earlier releases saved anonymous embeddings separately.
    await new Promise((resolve,reject)=>{
      const req=indexedDB.deleteDatabase('folio-local-vectors');
      req.onsuccess=resolve;req.onerror=req.onblocked=()=>reject(Error('Close other tabs and retry.'));
    });
  }
  return {save,list,get,remove,clear};
})();
