import { isAlias, isMap, isScalar, isSeq, parseDocument, stringify } from 'yaml'
import { formatJson, parseCsv, parseJson, serializeCsv, type JsonValue } from '../data/data-core'

export const MAX_CONVERSION_BYTES = 256 * 1024
const MAX_LINES = 12000
const MAX_DEPTH = 60
const MAX_OUTPUT = 1024 * 1024
export type ConversionId = 'yaml-json' | 'csv-to-tsv' | 'tsv-to-csv' | 'json-to-typescript' | 'json-lines-converter'
export type ConversionOptions = { reverse?:boolean; protect?:boolean; name?:string }
export type ConversionResult = { output:string; ext:string; media:string }

function canonicalDecimal(input:string) {
  const parts = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(input)
  if (!parts || (!parts[2] && !parts[3])) throw Error('A number uses an unsupported notation.')
  const coefficient = (parts[2]+(parts[3]??'')).replace(/^0+/,'')
  if (!coefficient) return '0'
  const trimmed = coefficient.replace(/0+$/,'')
  return `${parts[1]==='-'?'-':''}${trimmed}e${Number(parts[4]??0)-(parts[3]?.length??0)+coefficient.length-trimmed.length}`
}
function exactNumber(lexeme:string) {
  const n = Number(lexeme)
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n)) ||
      canonicalDecimal(lexeme) !== canonicalDecimal(String(n))) {
    throw Error('A number is outside the supported safe precision or range. Quote it as a string to preserve it.')
  }
  if (Object.is(n,-0)) throw Error('Negative zero is not round-trippable in this converter. Use 0 or quote it as text.')
  return n
}

// Maps keep key order; plain objects would move integer-like keys to the front.
type Plain = null | boolean | string | number | Plain[] | Map<string,Plain>
function fromJson(node:JsonValue, depth=0):Plain {
  if (depth>MAX_DEPTH) throw Error('Documents may be nested up to 60 levels.')
  switch(node.kind) {
    case 'null':return null
    case 'number':return exactNumber(node.value)
    case 'array':return node.items.map(v=>fromJson(v,depth+1))
    case 'object':return new Map(node.entries.map(([k,v])=>[k,fromJson(v,depth+1)]))
    default:return node.value
  }
}
function fromYaml(text:string):Plain {
  const doc = parseDocument(text, {version:'1.2',schema:'core',intAsBigInt:true,strict:true,uniqueKeys:true,merge:false})
  if (doc.errors.length || doc.warnings.length) throw Error((doc.errors[0]??doc.warnings[0]).message.slice(0,220))
  let nodes=0
  function visit(node:unknown,depth=0):Plain {
    if (depth>MAX_DEPTH || ++nodes>40000) throw Error('YAML is too deeply nested or contains too many nodes.')
    if (node == null) return null
    if (isAlias(node)) throw Error('YAML aliases are not supported.')
    if ((isScalar(node)||isSeq(node)||isMap(node)) && (node.anchor || node.tag)) throw Error('YAML anchors and explicit tags are not supported.')
    if (isScalar(node)) {
      const value:unknown = node.value
      if (typeof value === 'bigint') {
        if (value===0n && node.source && /^-/.test(node.source)) throw Error('Negative zero is not round-trippable. Use 0 or quote it as text.')
        return exactNumber(String(value))
      }
      if (typeof value === 'number') {
        if (node.source == null) throw Error('Could not validate numeric precision.')
        return exactNumber(node.source)
      }
      if (value===null || typeof value==='string' || typeof value==='boolean') return value
      throw Error('YAML contains a type unsupported by JSON.')
    }
    if (isSeq(node)) return node.items.map(v=>visit(v,depth+1))
    if (isMap(node)) {
      return new Map(node.items.map(({key,value})=>{
        if (!isScalar(key) || typeof key.value!=='string' || key.anchor || key.tag) throw Error('JSON object keys must be plain strings.')
        return [key.value,visit(value,depth+1)]
      }))
    }
    throw Error('Unsupported YAML value.')
  }
  return visit(doc.contents)
}

function toJsonNode(value:Plain):JsonValue {
  if (value===null) return {kind:'null'}
  if (value instanceof Map) return {kind:'object',entries:[...value].map(([k,v])=>[k,toJsonNode(v)])}
  if (Array.isArray(value)) return {kind:'array',items:value.map(toJsonNode)}
  if (typeof value==='number') return {kind:'number',value:String(value)}
  return typeof value==='boolean' ? {kind:'boolean',value} : {kind:'string',value}
}

function typeName(input:string) {
  const name=input.trim()
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(name) ||
      /^(?:any|unknown|never|string|number|object|boolean|undefined|null|void|let|const|type|interface|export|class|enum|bigint|symbol|break|case|catch|debugger|default|delete|do|else|extends|false|finally|for|function|if|import|in|instanceof|new|return|super|switch|this|throw|true|try|typeof|var|while|with|as|await|implements|package|private|protected|public|static|yield|readonly|keyof|infer|declare|namespace|module)$/.test(name)) {
    throw Error('Use a valid, non-reserved TypeScript type name.')
  }
  return name
}
function infer(node:JsonValue, depth=0):string {
  if (depth>MAX_DEPTH) throw Error('Documents may be nested up to 60 levels.')
  switch(node.kind) {
    case 'object': {
      if (!node.entries.length) return 'Record<string, never>'
      const here='  '.repeat(depth), child=here+'  '
      return '{\n'+node.entries.map(([key,value])=>child+JSON.stringify(key)+': '+infer(value,depth+1)+';').join('\n')+'\n'+here+'}'
    }
    case 'array': {
      if (!node.items.length) return 'unknown[]'
      const values=[...new Set(node.items.map(v=>infer(v,depth)))].sort()
      return values.length===1 ? `Array<${values[0]}>` : `Array<${values.join(' | ')}>`
    }
    default: return node.kind
  }
}
function jsonLines(text:string,reverse:boolean) {
  if (reverse) {
    const data=parseJson(text)
    if (data.kind!=='array') throw Error('JSON must be an array; each item becomes one line.')
    if (data.items.length>MAX_LINES) throw Error('Too many JSON Lines records.')
    return data.items.length ? data.items.map(item=>formatJson(item,0)).join('\n')+'\n' : ''
  }
  const lines=text.split(/\r?\n/)
  if (lines.at(-1)==='') lines.pop()
  if (lines.length>MAX_LINES) throw Error('Too many JSON Lines records.')
  const items=lines.map((line,i)=>{
    if (!line.trim()) throw Error(`Line ${i+1}: blank records are not allowed.`)
    try {return parseJson(line)}
    catch(e) {throw Error(`Line ${i+1}: ${e instanceof Error?e.message:'invalid JSON'}`)}
  })
  return formatJson({kind:'array',items},2)
}

export function convert(toolId:ConversionId,raw:string,options:ConversionOptions={}):ConversionResult {
  if (new TextEncoder().encode(raw).length>MAX_CONVERSION_BYTES) throw Error('Choose text no larger than 256 KB.')
  const text=raw.replace(/^\uFEFF/,'')
  if (!text.trim()) throw Error('Paste text or open a file first.')
  const reverse=Boolean(options.reverse)
  let result:ConversionResult
  if (toolId==='yaml-json') {
    result=reverse
      ? {output:stringify(fromJson(parseJson(text)), {lineWidth:0,aliasDuplicateObjects:false}),ext:'yaml',media:'application/yaml'}
      : {output:formatJson(toJsonNode(fromYaml(text)),2)+'\n',ext:'json',media:'application/json'}
  } else if (toolId==='csv-to-tsv' || toolId==='tsv-to-csv') {
    const toTsv=toolId==='csv-to-tsv'
    result={output:serializeCsv(parseCsv(text,toTsv?',':'\t'),toTsv?'\t':',',Boolean(options.protect)),ext:toTsv?'tsv':'csv',media:toTsv?'text/tab-separated-values':'text/csv'}
  } else if (toolId==='json-to-typescript') {
    result={output:`export type ${typeName(options.name??'Root')} = ${infer(parseJson(text))};\n`,ext:'ts',media:'text/plain'}
  } else {
    result={output:jsonLines(text,reverse),ext:reverse?'jsonl':'json',media:reverse?'application/x-ndjson':'application/json'}
  }
  if(new TextEncoder().encode(result.output).length>MAX_OUTPUT) throw Error('Output is too large. Try a smaller document.')
  return result
}
