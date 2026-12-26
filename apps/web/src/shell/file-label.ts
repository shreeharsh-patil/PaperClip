import type { IntakeFile } from '../intake'

export const formatLabel = (f: IntakeFile) => f.detectedFormat ? f.detectedFormat.toUpperCase() : 'Unknown type'
export const displaySize = (n: number) => n >= 1024 * 1024 ? ((n / (1024 * 1024)).toFixed(1) + ' MiB') : n >= 1024 ? Math.ceil(n / 1024) + ' KiB' : n + ' B'
