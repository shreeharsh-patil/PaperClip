// Runs a snippet as the body of a throwaway worker: no page, no DOM, no network APIs, and a hard time limit.
// The code is the worker's own script, so this works under a CSP that forbids eval.

const PRELUDE = `(()=>{
const post=self.postMessage.bind(self),timeouts={set:self.setTimeout,clear:self.clearTimeout};
for(const name of ['fetch','XMLHttpRequest','WebSocket','WebSocketStream','EventSource','WebTransport','importScripts','indexedDB','caches','Worker','SharedWorker','BroadcastChannel','navigator','postMessage','setInterval','clearInterval','RTCPeerConnection','Notification'])for(let o=self;o;o=Object.getPrototypeOf(o)){try{delete o[name]}catch{}}
let count=0,pending=new Set(),finished=false;
const show=(v,depth=0,seen=[])=>{
if(typeof v==='string')return depth?JSON.stringify(v):v;
if(typeof v==='bigint')return v+'n';
if(typeof v==='function')return '[Function '+(v.name||'anonymous')+']';
if(typeof v==='symbol')return v.toString();
if(Object.is(v,-0))return '-0';
if(v===null||typeof v!=='object')return String(v);
if(v instanceof Error)return v.name+': '+v.message;
if(v instanceof Date)return isNaN(v)?'Invalid Date':v.toISOString();
if(v instanceof RegExp)return String(v);
if(v instanceof Promise)return 'Promise';
if(seen.includes(v))return '[Circular]';
if(depth>5)return Array.isArray(v)?'[Array]':'[Object]';
const next=[...seen,v],inner=x=>show(x,depth+1,next),cap=(list,n)=>list.length>n?[...list.slice(0,n),'… '+(list.length-n)+' more']:list;
if(v instanceof Map)return 'Map('+v.size+') {'+cap([...v].map(([k,x])=>inner(k)+' => '+inner(x)),200).join(', ')+'}';
if(v instanceof Set)return 'Set('+v.size+') {'+cap([...v].map(inner),200).join(', ')+'}';
if(Array.isArray(v)||ArrayBuffer.isView(v)&&!(v instanceof DataView))return (Array.isArray(v)?'':v.constructor.name+' ')+'['+cap(Array.from(v.slice(0,201),inner),200).join(', ')+']';
const name=v.constructor&&v.constructor.name!=='Object'?v.constructor.name+' ':'';
const entries=Object.keys(v).map(k=>(/^[A-Za-z_$][\\w$]*$/.test(k)?k:JSON.stringify(k))+': '+inner(v[k]));
return name+(entries.length?'{ '+cap(entries,200).join(', ')+' }':'{}')};
const line=(prefix,args)=>{if(++count>1000){if(count===1001)post({log:'… output stopped after 1,000 lines.'});return}post({log:(prefix+args.map(a=>show(a)).join(' ')).slice(0,20000)})};
self.console={log:(...a)=>line('',a),info:(...a)=>line('',a),debug:(...a)=>line('',a),warn:(...a)=>line('Warning: ',a),error:(...a)=>line('Error: ',a),table:(...a)=>line('',a),assert:(ok,...a)=>{if(!ok)line('Assertion failed: ',a)}};
const check=()=>{if(finished&&!pending.size)post({done:true})};
self.setTimeout=(fn,ms,...a)=>{const id=timeouts.set.call(self,()=>{try{fn(...a)}finally{pending.delete(id);check()}},ms);pending.add(id);return id};
self.clearTimeout=id=>{timeouts.clear.call(self,id);pending.delete(id);check()};
self.addEventListener('unhandledrejection',e=>{e.preventDefault();post({error:show(e.reason)})});
self.__finish=(ok,v)=>{delete self.__finish;if(ok){if(v!==undefined)line('Returned: ',[v]);finished=true;check()}else post({error:show(v)})};
})();`.replace(/\n/g, '')

export type SandboxResult = { output: string; error: string }

export function runInSandbox(code: string, onDone: (result: SandboxResult) => void, limitMs = 3000): () => void {
  // The prelude stays on line 1 so reported line numbers only need one subtracted.
  const script = `${PRELUDE}const __done=self.__finish;(async()=>{\n${code}\n})().then(v=>__done(true,v),e=>__done(false,e));`
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
  const lines: string[] = []
  let worker: Worker | undefined, timer = 0, over = false
  const finish = (error = '') => {
    if (over) return
    over = true
    window.clearTimeout(timer)
    worker?.terminate()
    URL.revokeObjectURL(url)
    onDone({ output: lines.join('\n'), error })
  }
  try { worker = new Worker(url) } catch { finish('This browser could not start a worker to run the code.'); return () => {} }
  worker.onmessage = ({ data }: MessageEvent<{ log?: string; error?: string; done?: boolean }>) => {
    if (typeof data?.log === 'string') lines.push(data.log)
    else if (data?.error) finish(data.error)
    else if (data?.done) finish()
  }
  worker.onerror = event => {
    event.preventDefault()
    finish(`${event.message.replace(/^Uncaught /, '') || 'The code could not run.'}${event.lineno > 1 ? ` (line ${event.lineno - 1})` : ''}`)
  }
  timer = window.setTimeout(() => finish(`Stopped after ${limitMs / 1000} seconds. The code may contain an endless loop.`), limitMs)
  return () => { over = true; window.clearTimeout(timer); worker?.terminate(); URL.revokeObjectURL(url) }
}
