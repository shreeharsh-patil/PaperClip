import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import { escapeHtml, sanitizeDocument } from '../../components/text-workspace/documents'
import '../utility-workbench.css'
import { useState } from 'react'
import { Printer, Download } from 'lucide-react'
import CalcPanel from '../ub-suite/CalcPanel'
import { businessSpecs } from './business-specs'
import { fileSlug, isDocumentKind, printHtml, richSection, saveBlob } from './document-core'
import DocumentBuilder from './DocumentBuilder'

function ResumeBuilder() {
  const [name, setName] = useState('Alex Rivera')
  const [role, setRole] = useState('Senior Product Engineer')
  const [contact, setContact] = useState('alex@example.com · San Francisco, CA · github.com/alex')
  const [summary, setSummary] = useState('Builder focused on fast, privacy-first web applications and developer tools.')
  const [summaryHtml, setSummaryHtml] = useState<string>()
  const [experience, setExperience] = useState('Lead Engineer, Example Studio (2023–Present)\n• Describe what you built and who used it.\n• Add a result you can measure.')
  const [experienceHtml, setExperienceHtml] = useState<string>()
  const [education, setEducation] = useState('B.S. in Computer Science — State University')
  const [skills, setSkills] = useState('TypeScript, React, WebAssembly, Canvas, Web Crypto, Node.js, Accessibility')
  const esc = escapeHtml
  const buildHtml = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(name)} — Resume</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:36px auto;padding:24px;color:#1b1b1a;line-height:1.5}
h1{margin:0;font-size:28px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;border-bottom:2px solid #1b1b1a;padding-bottom:4px;margin-top:22px}
pre{font-family:inherit;white-space:pre-wrap;margin:6px 0}</style></head>
<body><h1>${esc(name)}</h1><div><strong>${esc(role)}</strong></div><div style="color:#555;font-size:14px">${esc(contact)}</div>
${summary.trim() ? `<h2>Summary</h2>${richSection(summary, summaryHtml)}` : ''}${experience.trim() ? `<h2>Experience</h2>${experienceHtml ? sanitizeDocument(experienceHtml) : `<pre>${esc(experience)}</pre>`}` : ''}
${education.trim() ? `<h2>Education</h2><pre>${esc(education)}</pre>` : ''}${skills.trim() ? `<h2>Skills</h2><p>${esc(skills)}</p>` : ''}</body></html>`
  const exportHtml = () => saveBlob(new Blob([buildHtml()], { type: 'text/html;charset=utf-8' }), `${fileSlug(name, 'my')}-resume.html`)
  const [printError, setPrintError] = useState('')
  const printDoc = () => setPrintError(printHtml(buildHtml()))
  return (
    <div className="form-stack">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.75rem' }}>
        <label className="field">Full name<input value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="field">Role / headline<input value={role} onChange={e => setRole(e.target.value)} /></label>
      </div>
      <label className="field">Contact line<input value={contact} onChange={e => setContact(e.target.value)} /></label>
      <TextField label="Professional summary" format="prose" rows={2} value={summary} onValueChange={setSummary} onStyledChange={setSummaryHtml} />
      <TextField label="Experience" format="prose" rows={5} value={experience} onValueChange={setExperience} onStyledChange={setExperienceHtml} />
      <TextField label="Education" rows={2} value={education} onValueChange={setEducation} />
      <label className="field">Skills<input value={skills} onChange={e => setSkills(e.target.value)} /></label>
      <div className="button-row">
        <button type="button" className="button button-primary" onClick={exportHtml}><Download size={15} /> Download Resume (HTML)</button>
        <button type="button" className="button" onClick={printDoc}><Printer size={15} /> Print / Save as PDF</button>
        <TextWorkspaceAction name="Resume" format="html" value={buildHtml()} />
      </div>
      {printError && <p className="intake-error" role="alert">{printError}</p>}
    </div>
  )
}

export default function BusinessBatchTool({ toolId }: { toolId: string }) {
  if (toolId === 'resume-builder') return <ResumeBuilder />
  if (isDocumentKind(toolId)) return <DocumentBuilder key={toolId} kind={toolId} />
  if (Object.hasOwn(businessSpecs, toolId)) return <CalcPanel key={toolId} spec={businessSpecs[toolId]} />
  return <p role="alert">This tool is not available.</p>
}
