# Design

## Idea

One bent wire. A paperclip is a single piece of steel wire bent into something useful, so the site draws everything with that wire. In the hero it bends from a clip into a picture frame, a page, a waveform, a padlock and so on, each one a link to a tool.

Paperclips also come coated in coloured vinyl. Each of the 13 categories has a coating (`--cat`), used for its tiles, banner and list marks. Everything else is desk grey, white and ink.

The wall of illustrated tiles, the filter rail and the large type take their cue from motionsites.ai. The colours, drawings and type do not.

## Where things live

| Thing | File |
| --- | --- |
| Colours, type, every shared class | `apps/web/src/theme.css` |
| Wire shapes and the bending animation | `apps/web/src/shell/Wire.tsx` |
| Tiles and their drawings, list rows, pins | `apps/web/src/shell/Tile.tsx` |
| Header, dialogs, file intake, footer | `apps/web/src/App.tsx` |
| Pages | `apps/web/src/pages/` |

Type is Special Gothic Expanded One for headings and Special Gothic for everything else, both served with the app.

## Rules

- Text on a coating is always `--on-cat`. Every coating keeps at least 6:1 contrast with it.
- A tool uses the shared classes (`button`, `field`, `tool-panel`, `utility-stats`) and theme variables, so it works in light and dark.
- Motion comes from the thing it belongs to: the wire bends, the zip closes, the receipt prints. The hero can be paused, and reduced-motion settings stop all of it.
- `public/theme.js` sets the theme before first paint. It is a separate file because the Content Security Policy blocks inline scripts.
- `tests/e2e/shell.spec.ts` checks every page in both themes, on desktop and phone sizes, for overflow and automated accessibility errors. That is not a full accessibility audit.
