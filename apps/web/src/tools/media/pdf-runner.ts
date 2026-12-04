import type { Result } from './engine'
import type { PdfRequest,PdfReply } from './pdf.worker'
export function startPdf(request:PdfRequest){
  const w=new Worker(new URL('./pdf.worker.ts',import.meta.url),{type:'module'})
  let cancel:()=>void=()=>{}
  const promise=new Promise<Result[]>((resolve,reject)=>{
    const cleanup=()=>w.terminate()
    w.onmessage=(event:MessageEvent<PdfReply>)=>{
      cleanup()
      if('error' in event.data)reject(new Error(event.data.error))
      else resolve(event.data.output)
    }
    w.onerror=()=>{cleanup();reject(new Error('Could not start the PDF processor. Reopen the tool and try again.'))}
    w.onmessageerror=()=>{cleanup();reject(new Error('Could not transfer the PDF result.'))}
    cancel=()=>{cleanup();reject(new DOMException('PDF processing cancelled','AbortError'))}
    try{w.postMessage(request)}catch(e){cleanup();reject(e)}
  })
  return {promise,cancel}
}
