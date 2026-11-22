import { createHostedOperations } from '../korvnt-terminal/hosted.mjs';
import { securityHeaders } from '../../services/security-core/src/headers.mjs';

const operations=createHostedOperations();
// Native paths preserve the browser's original URL, without a rewrite into a
// different function path. No forwarded host or caller-supplied route is used.
export const config={path:['/operations/api/*','/operations/demo/api/*']};
export function createOperationsFunction(service=operations){
  return async request=>{
    const headers=Object.fromEntries(request.headers);
    if(!headers.host)headers.host=new URL(request.url).host;
    let body='';
    if(!['GET','HEAD'].includes(request.method)&&request.body){
      const reader=request.body.getReader(),parts=[];let bytes=0;
      try{for(;;){const item=await reader.read();if(item.done)break;bytes+=item.value.byteLength;
        if(bytes>16384){await reader.cancel();return Response.json({error:{code:'BODY_TOO_LARGE',message:'The request is too large.'}},{status:413,headers:securityHeaders({https:true})});}
        parts.push(Buffer.from(item.value));
      }}finally{reader.releaseLock();}
      body=Buffer.concat(parts).toString('utf8');
    }
    const result=await service.handle({rawUrl:request.url,httpMethod:request.method,headers,body,isBase64Encoded:false});
    return new Response(result.body,{status:result.statusCode,headers:result.headers});
  };
}
export default createOperationsFunction();
