import { lazy } from 'react'

const MediaTool = lazy(() => import('./tools/media/MediaTool'))
const DataTool = lazy(() => import('./tools/data/DataTool'))
const CsvQualityTool = lazy(() => import('./tools/csv-quality/CsvQualityTool'))
const EditorTool = lazy(() => import('./tools/editor/EditorTool'))
const ArchiveTool = lazy(() => import('./tools/archive/ArchiveTool'))
const FormatterTool = lazy(() => import('./tools/formatter/FormatterTool'))
const PdfReaderTool = lazy(() => import('./tools/pdf-reader/PdfReaderTool'))
const ImagesToPdfTool = lazy(() => import('./tools/images-to-pdf/ImagesToPdfTool'))
const PdfNumberTool = lazy(() => import('./tools/pdf-number/PdfNumberTool'))
const PdfStudioTool = lazy(() => import('./tools/pdf-studio/PdfStudioTool'))
const ImageBatchTool = lazy(() => import('./tools/image-batch/ImageBatchTool'))
const TextBatchTool = lazy(() => import('./tools/text-batch/TextBatchTool'))
const DesignBatchTool = lazy(() => import('./tools/design-batch/DesignBatchTool'))
const MathBatchTool = lazy(() => import('./tools/math-batch/MathBatchTool'))
const AudioBatchTool = lazy(() => import('./tools/audio-batch/AudioBatchTool'))
const DeveloperBatchTool = lazy(() => import('./tools/developer-batch/DeveloperBatchTool'))
const DataConversionBatchTool = lazy(() => import('./tools/data-conversion-batch/DataConversionBatchTool'))
const SocialBatchTool = lazy(() => import('./tools/social-batch/SocialBatchTool'))
const MoreUtilitiesTool = lazy(() => import('./tools/more-utilities/MoreUtilitiesTool'))
const SecurityBatchTool = lazy(() => import('./tools/security-batch/SecurityBatchTool'))
const BusinessBatchTool = lazy(() => import('./tools/business-batch/BusinessBatchTool'))
const StudioExtrasTool = lazy(() => import('./tools/studio-extras/StudioExtrasTool'))
const DevFilesBatchTool = lazy(() => import('./tools/dev-files-batch/DevFilesBatchTool'))
const UtilTextBatchTool = lazy(() => import('./tools/util-text-batch/UtilTextBatchTool'))
const PdfSuiteTool = lazy(() => import('./tools/pdf-suite/PdfSuiteTool'))
const ImageSuiteTool = lazy(() => import('./tools/image-suite/ImageSuiteTool'))
const MediaSuiteTool = lazy(() => import('./tools/media-suite/MediaSuiteTool'))
const DataSuiteTool = lazy(() => import('./tools/data-suite/DataSuiteTool'))
const DevSuiteTool = lazy(() => import('./tools/dev-suite/DevSuiteTool'))
const TextDesignSocialSuiteTool = lazy(() => import('./tools/tds-suite/TextDesignSocialSuiteTool'))
const UtilBizSuiteTool = lazy(() => import('./tools/ub-suite/UtilBizSuiteTool'))
const OfficeSuiteTool = lazy(() => import('./tools/office-suite/OfficeSuiteTool'))
const ProductivitySuiteTool = lazy(() => import('./tools/productivity-suite/ProductivitySuiteTool'))
const UtilityTool = lazy(() => import('./tools/UtilityTool'))

export const engines = {
  pdf: MediaTool,
  image: MediaTool,
  editor: EditorTool,
  data: DataTool,
  'csv-quality': CsvQualityTool,
  formatter: FormatterTool,
  archive: ArchiveTool,
  'pdf-reader': PdfReaderTool,
  'pdf-studio': PdfStudioTool,
  'pdf-number': PdfNumberTool,
  'images-to-pdf': ImagesToPdfTool,
  'image-batch': ImageBatchTool,
  'text-batch': TextBatchTool,
  'design-batch': DesignBatchTool,
  'math-batch': MathBatchTool,
  'audio-batch': AudioBatchTool,
  'developer-batch': DeveloperBatchTool,
  'data-conversion-batch': DataConversionBatchTool,
  'social-batch': SocialBatchTool,
  'more-utilities': MoreUtilitiesTool,
  'security-batch': SecurityBatchTool,
  'business-batch': BusinessBatchTool,
  'studio-extras': StudioExtrasTool,
  'dev-files-batch': DevFilesBatchTool,
  'util-text-batch': UtilTextBatchTool,
  'pdf-suite': PdfSuiteTool,
  'image-suite': ImageSuiteTool,
  'media-suite': MediaSuiteTool,
  'data-suite': DataSuiteTool,
  'dev-suite': DevSuiteTool,
  'tds-suite': TextDesignSocialSuiteTool,
  'ub-suite': UtilBizSuiteTool,
  'office-suite': OfficeSuiteTool,
  'productivity-suite': ProductivitySuiteTool,
  utility: UtilityTool,
}
