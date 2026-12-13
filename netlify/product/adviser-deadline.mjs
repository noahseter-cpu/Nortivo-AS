// Bound how long this check waits for a shared read. Its underlying transport
// owns its own cancellation and cache. A late result cannot change this check.
export async function readWithin(promise,ms,fallback){
  let timer;
  try{
    return await Promise.race([promise,new Promise(resolve=>{
      timer=setTimeout(()=>resolve(fallback),ms);
    })]);
  }finally{
    clearTimeout(timer);
  }
}
