import { iconTypes } from 'tldraw'
import iconSheet from '@tldraw/assets/icons/icon/0_merged.svg?url'
import sans from '../node_modules/geist/dist/fonts/geist-sans/Geist-Regular.woff2?url'
import sansBold from '../node_modules/geist/dist/fonts/geist-sans/Geist-Bold.woff2?url'
import sansItalic from '../node_modules/geist/dist/fonts/geist-sans/Geist-Italic.woff2?url'
import sansBoldItalic from '../node_modules/geist/dist/fonts/geist-sans/Geist-BoldItalic.woff2?url'
import serif from '../node_modules/geist/dist/fonts/geist-serif/GeistSerif-Regular.woff2?url'
import mono from '../node_modules/geist/dist/fonts/geist-mono/GeistMono-Regular.woff2?url'
import monoBold from '../node_modules/geist/dist/fonts/geist-mono/GeistMono-Bold.woff2?url'
import monoItalic from '../node_modules/geist/dist/fonts/geist-mono/GeistMono-Italic.woff2?url'
import monoBoldItalic from '../node_modules/geist/dist/fonts/geist-mono/GeistMono-BoldItalic.woff2?url'

const icons = Object.fromEntries(iconTypes.map((name) => [name, `${iconSheet}#${name}`]))
const translations = nameAssets(import.meta.glob<string>('/node_modules/@tldraw/assets/translations/*.json', {
  eager: true, import: 'default', query: '?url',
}))
const embedIcons = nameAssets(import.meta.glob<string>('/node_modules/@tldraw/assets/embed-icons/*.png', {
  eager: true, import: 'default', query: '?url',
}))

function nameAssets(files: Record<string, string>) {
  return Object.fromEntries(Object.entries(files).map(([path, url]) => [
    path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.')), url,
  ]))
}

// Keep tldraw's font identifiers so its rich-text loader and SVG exporter use the same files.
export const assetUrls = {
  icons,
  translations,
  embedIcons,
  fonts: {
    tldraw_draw: sans,
    tldraw_draw_bold: sansBold,
    tldraw_draw_italic: sansItalic,
    tldraw_draw_italic_bold: sansBoldItalic,
    tldraw_sans: sans,
    tldraw_sans_bold: sansBold,
    tldraw_sans_italic: sansItalic,
    tldraw_sans_italic_bold: sansBoldItalic,
    tldraw_serif: serif,
    tldraw_serif_bold: serif,
    tldraw_serif_italic: serif,
    tldraw_serif_italic_bold: serif,
    tldraw_mono: mono,
    tldraw_mono_bold: monoBold,
    tldraw_mono_italic: monoItalic,
    tldraw_mono_italic_bold: monoBoldItalic,
  },
}
