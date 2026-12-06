import data from './tool-guides.json'
import './tool-guide.css'

type Guide={summary:string;steps:string[];faq:string[][]}
const guides:Record<string,Guide>=data

export function getToolGuide(id:string):Guide|undefined{
  return Object.hasOwn(guides,id)?guides[id]:undefined
}

export function ToolGuide({guide}:{guide:Guide}){
  return <section className="tool-guide" aria-labelledby="tool-guide-heading">
    <h2 id="tool-guide-heading">How to use this tool</h2>
    <p>{guide.summary}</p>
    <ol>{guide.steps.map(step=><li key={step}>{step}</li>)}</ol>
    <h3>Frequently asked questions</h3>
    {guide.faq.map(([question,answer])=><details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
  </section>
}
