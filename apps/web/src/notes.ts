/** Articles on /blog. Also read by scripts/prerender.mjs, so keep this file free of imports. */
export type Note = {
  slug: string
  title: string
  summary: string
  wire: string
  tools: string[]
  body: { heading?: string; text: string }[]
}

export const NOTES: Note[] = [
  {
    slug: 'what-runs-locally-means',
    title: 'What “runs locally” means here',
    summary: 'What your browser does with a file you open in Paperclip, what still crosses the network, and how to check for yourself.',
    wire: 'security',
    tools: ['file-inspector', 'hash-generator', 'exif-remover'],
    body: [
      { text: 'When you open a file in a Paperclip tool, the page asks the browser to read it into the tab’s memory. The work then happens in JavaScript or WebAssembly on your own processor, and the result is handed back to you as a download. The file itself is never part of a network request.' },
      { heading: 'What does use the network', text: 'The site has to download its own code. That happens when you load a page and the first time you open a tool. Signing in, paying for a plan and sending feedback also talk to a server, because they have to. None of those requests carry the contents of a file you opened in a tool.' },
      { heading: 'How to check', text: 'Open a tool and wait for it to load. Turn off your Wi-Fi, then run it. It still works, because there is nothing left to ask a server for. For more detail, open your browser’s developer tools, switch to the Network tab and watch it while you process a file.' },
      { heading: 'What it costs you', text: 'Your device does the work, so a very large video or a thousand-page PDF is limited by your memory rather than ours. Several tools set a size limit so that a big file gives you an error message instead of a crashed tab.' },
    ],
  },
  {
    slug: 'which-image-format',
    title: 'PNG, JPEG or WebP?',
    summary: 'A short way to choose an image format, and the two mistakes that cost the most quality.',
    wire: 'images',
    tools: ['convert-image', 'compress-image', 'resize-image'],
    body: [
      { text: 'Use JPEG for photographs. Use PNG for screenshots, logos and anything with sharp edges, flat colour or transparency. Use WebP when the picture is going on a website: it does both jobs, and usually in a smaller file.' },
      { heading: 'Mistake one: photos saved as PNG', text: 'PNG keeps every pixel exactly. In a photograph most of that is fine noise nobody can see, so the file is often several times larger than a good JPEG for no visible gain.' },
      { heading: 'Mistake two: saving a JPEG again and again', text: 'JPEG throws away a little detail on every save. Converting a JPEG to PNG does not bring the detail back; it only stops further loss. Keep an original, and export a fresh copy from it each time.' },
      { heading: 'Resize first', text: 'If a picture will be shown 1200 pixels wide, a 4000 pixel version is wasted weight. Resizing usually saves more than any quality slider, so do it before you compress.' },
    ],
  },
  {
    slug: 'redaction-that-holds',
    title: 'A black box is not a redaction',
    summary: 'Why text under a black rectangle can often be copied straight out of a PDF, and how to remove it properly.',
    wire: 'pdf',
    tools: ['pdf-redact', 'pdf-to-text', 'pdf-editor'],
    body: [
      { text: 'A PDF is a list of drawing instructions. If you draw a black rectangle over a sentence, the file now says “write this sentence, then paint a rectangle on top”. The sentence is still in there. Anyone can select it, copy it, or run a text extractor over the file.' },
      { heading: 'What works', text: 'The text has to be removed, not covered. Paperclip’s redaction tool turns the pages into pictures with the marked areas painted in, so there is no text left behind to recover.' },
      { heading: 'The trade-off', text: 'Pages in a PDF can share hidden content, so marking one page turns every page of that PDF into a picture. None of its text can be selected or searched afterwards. Keep the original somewhere safe.' },
      { heading: 'Test it before you send it', text: 'Open the finished file in the PDF to text tool and look for the words you removed. Paperclip also removes the author and replaces the title, but look at the file name: that is still whatever you called it.' },
    ],
  },
]
