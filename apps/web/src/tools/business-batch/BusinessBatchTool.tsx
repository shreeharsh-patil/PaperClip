import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import { escapeHtml, sanitizeDocument } from '../../components/text-workspace/documents'
import { safeStorage } from '../../safe-storage'
import '../utility-workbench.css'
import '../office-suite/office-suite.css'
import { OfficeNav } from '../office-suite/OfficeNav'
import { useEffect, useMemo, useState } from 'react'
import { Printer, Download, RotateCcw } from 'lucide-react'
import CalcPanel from '../ub-suite/CalcPanel'
import { businessSpecs } from './business-specs'
import { fileSlug, isDocumentKind, printHtml, richSection, saveBlob } from './document-core'
import DocumentBuilder from './DocumentBuilder'

type ResumeTemplate = 'classic' | 'modern' | 'compact'
const RESUME_DRAFT_KEY = 'paperclip:draft:resume-builder'
const RESUME_ACCENTS = [
  { id: 'ink', label: 'Ink', hex: '#14161a' },
  { id: 'cobalt', label: 'Cobalt', hex: '#1746d1' },
  { id: 'forest', label: 'Forest', hex: '#0b7a48' },
  { id: 'signal', label: 'Signal', hex: '#c0281a' },
] as const

const DEFAULT_RESUME = {
  template: 'classic' as ResumeTemplate,
  accent: '#14161a',
  name: 'Alex Rivera',
  role: 'Senior Product Engineer',
  contact: 'alex@example.com · San Francisco, CA · github.com/alex',
  summary: 'Builder focused on fast, privacy-first web applications and developer tools.',
  experience: 'Lead Engineer, Example Studio (2023–Present)\n• Describe what you built and who used it.\n• Add a result you can measure.',
  education: 'B.S. in Computer Science — State University',
  skills: 'TypeScript, React, WebAssembly, Canvas, Web Crypto, Node.js, Accessibility',
  projects: 'Paperclip — Privacy-first browser utility studio built with React and WebAssembly.',
  certifications: '',
}

type ResumeDraft = typeof DEFAULT_RESUME

function loadResumeDraft(): ResumeDraft {
  const raw = safeStorage.getItem(RESUME_DRAFT_KEY)
  if (typeof raw !== 'string') return DEFAULT_RESUME
  try {
    const parsed = JSON.parse(raw) as Partial<ResumeDraft>
    if (!parsed || typeof parsed !== 'object') return DEFAULT_RESUME
    const template: ResumeTemplate = parsed.template === 'modern' || parsed.template === 'compact' ? parsed.template : 'classic'
    const accent = RESUME_ACCENTS.some(a => a.hex === parsed.accent) ? parsed.accent! : DEFAULT_RESUME.accent
    return {
      template,
      accent,
      name: typeof parsed.name === 'string' ? parsed.name : DEFAULT_RESUME.name,
      role: typeof parsed.role === 'string' ? parsed.role : DEFAULT_RESUME.role,
      contact: typeof parsed.contact === 'string' ? parsed.contact : DEFAULT_RESUME.contact,
      summary: typeof parsed.summary === 'string' ? parsed.summary : DEFAULT_RESUME.summary,
      experience: typeof parsed.experience === 'string' ? parsed.experience : DEFAULT_RESUME.experience,
      education: typeof parsed.education === 'string' ? parsed.education : DEFAULT_RESUME.education,
      skills: typeof parsed.skills === 'string' ? parsed.skills : DEFAULT_RESUME.skills,
      projects: typeof parsed.projects === 'string' ? parsed.projects : DEFAULT_RESUME.projects,
      certifications: typeof parsed.certifications === 'string' ? parsed.certifications : '',
    }
  } catch { return DEFAULT_RESUME }
}

function ResumeBuilder() {
  const [draft, setDraft] = useState<ResumeDraft>(() => loadResumeDraft())
  const [summaryHtml, setSummaryHtml] = useState<string>()
  const [experienceHtml, setExperienceHtml] = useState<string>()
  const [printError, setPrintError] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    safeStorage.setItem(RESUME_DRAFT_KEY, JSON.stringify(draft))
  }, [draft])

  const patch = (next: Partial<ResumeDraft>) => { setStatus(''); setDraft(prev => ({ ...prev, ...next })) }
  const { template, accent, name, role, contact, summary, experience, education, skills, projects, certifications } = draft

  const html = useMemo(() => {
    const esc = escapeHtml
    const expHtml = experience.trim()
      ? (experienceHtml ? sanitizeDocument(experienceHtml) : `<pre>${esc(experience)}</pre>`)
      : ''
    const mainBlocks = [
      summary.trim() ? `<section><h2>Summary</h2>${richSection(summary, summaryHtml)}</section>` : '',
      expHtml ? `<section><h2>Experience</h2>${expHtml}</section>` : '',
      projects.trim() ? `<section><h2>Projects &amp; Links</h2><pre>${esc(projects)}</pre></section>` : '',
    ].join('')
    const sideBlocks = [
      education.trim() ? `<section><h2>Education</h2><pre>${esc(education)}</pre></section>` : '',
      skills.trim() ? `<section><h2>Skills</h2><div class="skills">${skills.split(',').map(s => s.trim()).filter(Boolean).map(s => `<span>${esc(s)}</span>`).join('')}</div></section>` : '',
      certifications.trim() ? `<section><h2>Certifications</h2><pre>${esc(certifications)}</pre></section>` : '',
    ].join('')
    const body = template === 'modern'
      ? `<div class="layout"><aside class="side"><h1>${esc(name)}</h1><div class="role">${esc(role)}</div><div class="contact">${esc(contact)}</div>${sideBlocks}</aside><main class="body">${mainBlocks}</main></div>`
      : `<header><h1>${esc(name)}</h1><div class="role">${esc(role)}</div><div class="contact">${esc(contact)}</div></header>${mainBlocks}${education.trim() ? `<section><h2>Education</h2><pre>${esc(education)}</pre></section>` : ''}${skills.trim() ? `<section><h2>Skills</h2><p>${esc(skills)}</p></section>` : ''}${certifications.trim() ? `<section><h2>Certifications</h2><pre>${esc(certifications)}</pre></section>` : ''}`
    const css = template === 'modern'
      ? `body{margin:0;font-family:system-ui,-apple-system,sans-serif;color:#14161a;line-height:1.48;background:#fff}
.layout{display:grid;grid-template-columns:230px minmax(0,1fr);min-height:100vh}
.side{background:${accent};color:#fff;padding:28px 22px}
.side h1{margin:0;font-size:23px;line-height:1.15}
.role{margin-top:6px;font-weight:600;opacity:.92;font-size:13.5px}
.contact{margin-top:10px;font-size:12px;opacity:.88;overflow-wrap:anywhere}
.side h2{font-size:11px;text-transform:uppercase;letter-spacing:.1em;border-bottom:1px solid rgba(255,255,255,.35);padding-bottom:4px;margin:20px 0 8px}
.side pre{font-family:inherit;white-space:pre-wrap;margin:0;font-size:12.5px}
.skills{display:flex;flex-wrap:wrap;gap:5px}
.skills span{padding:2px 7px;border-radius:4px;background:rgba(255,255,255,.16);font-size:11.5px}
.body{padding:28px 30px}
.body h2{font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:${accent};border-bottom:2px solid ${accent};padding-bottom:4px;margin:18px 0 8px}
.body section:first-child h2{margin-top:0}
pre{font-family:inherit;white-space:pre-wrap;margin:0;font-size:13.5px}p{margin:0 0 8px;font-size:13.5px}
@media print{.layout{min-height:auto}}@media(max-width:560px){.layout{grid-template-columns:1fr}}`
      : template === 'compact'
        ? `body{font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:24px auto;padding:18px 24px;color:#14161a;line-height:1.4;font-size:13.5px}
header{border-left:4px solid ${accent};padding-left:14px;margin-bottom:16px}
h1{margin:0;font-size:24px;letter-spacing:-.02em}.role{font-weight:700;color:${accent};font-size:13.5px}.contact{color:#555;font-size:12.5px;margin-top:2px;overflow-wrap:anywhere}
h2{font-size:11.5px;text-transform:uppercase;letter-spacing:.09em;color:${accent};border-bottom:1px solid #d4d8de;padding-bottom:3px;margin:14px 0 6px}
pre{font-family:inherit;white-space:pre-wrap;margin:0}p{margin:0 0 6px}@media print{body{margin:0;padding:0;max-width:none}}`
        : `body{font-family:Georgia,"Times New Roman",serif;max-width:760px;margin:32px auto;padding:24px 28px;color:#1b1b1a;line-height:1.52;font-size:14px}
header{border-bottom:2px solid ${accent};padding-bottom:12px;margin-bottom:16px}
h1{margin:0;font-size:28px;letter-spacing:-.015em}.role{margin-top:3px;font-family:system-ui,sans-serif;font-weight:700;color:${accent};font-size:14px}
.contact{margin-top:4px;font-family:system-ui,sans-serif;color:#555;font-size:12.5px;overflow-wrap:anywhere}
h2{font-family:system-ui,sans-serif;font-size:12px;text-transform:uppercase;letter-spacing:.09em;color:${accent};border-bottom:1px solid ${accent};padding-bottom:3px;margin:20px 0 8px}
pre{font-family:inherit;white-space:pre-wrap;margin:0}p{margin:0 0 8px}@media print{body{margin:0;padding:0;max-width:none}}`
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(name)} — Resume</title><style>${css}</style></head><body>${body}</body></html>`
  }, [template, accent, name, role, contact, summary, summaryHtml, experience, experienceHtml, education, skills, projects, certifications])

  const exportHtml = () => saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${fileSlug(name, 'my')}-resume.html`)
  const printDoc = () => setPrintError(printHtml(html))
  const resetSample = () => {
    safeStorage.removeItem(RESUME_DRAFT_KEY)
    setDraft(DEFAULT_RESUME)
    setSummaryHtml(undefined)
    setExperienceHtml(undefined)
    setPrintError('')
    setStatus('Reset resume to sample.')
  }

  return (
    <div className="pc-office">
      <OfficeNav toolId="resume-builder" />
      <div className="pc-office-bar">
        <div className="pc-office-seg" role="group" aria-label="Resume layout template">
          {([['classic', 'Classic'], ['modern', 'Modern'], ['compact', 'Compact']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={template === key} onClick={() => patch({ template: key })}>{label}</button>
          ))}
        </div>
        <div className="pc-swatch-row" role="group" aria-label="Accent color">
          {RESUME_ACCENTS.map(sw => (
            <button key={sw.id} type="button" className="pc-swatch-btn" aria-pressed={accent === sw.hex} onClick={() => patch({ accent: sw.hex })}>
              <span className="pc-swatch-dot" style={{ background: sw.hex }} aria-hidden="true" />
              {sw.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pc-doc-split">
        <div className="form-stack">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '.75rem' }}>
            <label className="field">Full name<input value={name} onChange={e => patch({ name: e.target.value })} /></label>
            <label className="field">Role / headline<input value={role} onChange={e => patch({ role: e.target.value })} /></label>
          </div>
          <label className="field">Contact line<input value={contact} onChange={e => patch({ contact: e.target.value })} /></label>
          <TextField label="Professional summary" format="prose" rows={2} value={summary} onValueChange={v => patch({ summary: v })} onStyledChange={setSummaryHtml} />
          <TextField label="Experience" format="prose" rows={5} value={experience} onValueChange={v => patch({ experience: v })} onStyledChange={setExperienceHtml} />
          <TextField label="Projects & links (optional)" rows={2} value={projects} onValueChange={v => patch({ projects: v })} />
          <TextField label="Education" rows={2} value={education} onValueChange={v => patch({ education: v })} />
          <label className="field">Skills (comma-separated)<input value={skills} onChange={e => patch({ skills: e.target.value })} /></label>
          <TextField label="Certifications (optional)" rows={2} value={certifications} onValueChange={v => patch({ certifications: v })} />
          <div className="button-row">
            <button type="button" className="button button-primary" onClick={printDoc}><Printer size={15} /> Print / Save as PDF</button>
            <button type="button" className="button" onClick={exportHtml}><Download size={15} /> Download Resume (HTML)</button>
            <TextWorkspaceAction name="Resume" format="html" value={html} />
            <button type="button" className="button button-ghost" onClick={resetSample}><RotateCcw size={14} aria-hidden="true" /> Reset sample</button>
          </div>
          {printError && <p className="intake-error" role="alert">{printError}</p>}
          {status && <p className="muted" role="status">{status}</p>}
        </div>

        <div className="pc-doc-frame-wrap">
          <div className="pc-doc-frame-head">
            <span>Live preview · {template}</span>
            <span>Draft saved locally</span>
          </div>
          <iframe className="pc-doc-frame" title="Resume live preview" srcDoc={html} sandbox="" />
        </div>
      </div>
    </div>
  )
}

export default function BusinessBatchTool({ toolId }: { toolId: string }) {
  if (toolId === 'resume-builder') return <ResumeBuilder />
  if (isDocumentKind(toolId)) return <DocumentBuilder key={toolId} kind={toolId} />
  if (Object.hasOwn(businessSpecs, toolId)) return <CalcPanel key={toolId} spec={businessSpecs[toolId]} />
  return <p role="alert">This tool is not available.</p>
}
