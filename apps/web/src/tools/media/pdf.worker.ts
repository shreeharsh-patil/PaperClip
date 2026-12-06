import { runPdf, type CropMargins, type PdfId, type Result } from './engine'
export type PdfRequest={id:PdfId;files:File[];selection:string;angle:90|180|270;margins?:CropMargins}
export type PdfReply={output:Result[]}|{error:string}
const ctx=self as unknown as {
  onmessage:((e:MessageEvent<PdfRequest>)=>void)|null;
  postMessage:(result:PdfReply)=>void
}
ctx.onmessage=async ({data})=>{
  try{ctx.postMessage({output:await runPdf(data.id,data.files,data.selection,data.angle,data.margins)})}
  catch(e){ctx.postMessage({error:e instanceof Error?e.message:'PDF processing failed.'})}
}
