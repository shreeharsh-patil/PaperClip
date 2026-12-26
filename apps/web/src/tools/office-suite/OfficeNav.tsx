import { Link } from 'react-router-dom'
import { FileSpreadsheet, FileText, LayoutTemplate, Mail, Presentation, Receipt, UserCheck } from 'lucide-react'
import './office-suite.css'

export const OFFICE_LINKS = [
  { id: 'word-editor', label: 'Word', icon: FileText },
  { id: 'spreadsheet-editor', label: 'Excel', icon: FileSpreadsheet },
  { id: 'presentation-editor', label: 'PowerPoint', icon: Presentation },
  { id: 'document-templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'letter-generator', label: 'Letter', icon: Mail },
  { id: 'invoice-generator', label: 'Invoice', icon: Receipt },
  { id: 'resume-builder', label: 'Resume', icon: UserCheck },
] as const

export function OfficeNav({ toolId }: { toolId: string }) {
  return (
    <nav className="pc-office-hub" aria-label="Create documents and office files">
      <span className="pc-office-hub-label">Create</span>
      {OFFICE_LINKS.map(item => {
        const Icon = item.icon
        return (
          <Link key={item.id} to={`/tools/${item.id}`} aria-current={toolId === item.id ? 'page' : undefined}>
            <Icon size={14} aria-hidden="true" />
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
