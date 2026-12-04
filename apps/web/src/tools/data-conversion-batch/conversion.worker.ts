import { convert, type ConversionId, type ConversionOptions } from './convert'
self.addEventListener('message',({data}:MessageEvent<{toolId:ConversionId;source:string;options:ConversionOptions}>)=>{
  try {self.postMessage({result:convert(data.toolId,data.source,data.options)})}
  catch(error) {self.postMessage({error:(error instanceof Error ? error.message : 'Conversion failed.').slice(0,500)})}
})
