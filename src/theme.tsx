import { DEFAULT_THEME, DefaultDashStyle, DefaultFillStyle, DefaultFontStyle, type TLTheme, type TLUiOverrides } from 'tldraw'

DefaultFontStyle.setDefaultValue('sans')
DefaultDashStyle.setDefaultValue('solid')
DefaultFillStyle.setDefaultValue('none')

export const slateAccent = '#0D99FF'

const colors = (mode: 'light' | 'dark', background: string) => ({
  ...DEFAULT_THEME.colors[mode], background, selectionStroke: slateAccent, snap: slateAccent,
})

export const slateThemes = {
  default: {
    ...DEFAULT_THEME,
    colors: { light: colors('light', '#F5F5F5'), dark: colors('dark', '#1E1E1E') },
  } satisfies TLTheme,
}

const labels = {
  'font-style.sans': 'Geist',
  'font-style.serif': 'Geist Serif',
  'font-style.mono': 'Geist Mono',
  'tool.design-rect': 'Rechteck',
  'tool.design-ellipse': 'Ellipse',
  'action.toggle-tooltips': 'Tooltips umschalten',
  'action.toggle-tooltips.menu': 'Tooltips anzeigen',
  // Toasts fall back to tldraw's English label when the browser locale is English.
  'toast.close': 'Schließen',
}

export const slateOverrides: TLUiOverrides = {
  translations: { en: labels, de: labels },
  tools(editor, tools) {
    tools.rectangle.kbd = undefined
    tools.ellipse.kbd = undefined
    tools.arrow.kbd = 'shift+l'
    tools.draw.kbd = 'p'
    tools.asset.kbd = 'cmd+shift+k,ctrl+shift+k'
    for (const [id, key, icon] of [
      ['design-rect', 'r', 'geo-rectangle'],
      ['design-ellipse', 'o', 'geo-ellipse'],
    ] as const) {
      tools[id] = { id, label: `tool.${id}`, icon, kbd: key, onSelect: () => editor.setCurrentTool(id) }
    }
    return tools
  },
  actions(_editor, actions) {
    actions['insert-media'].kbd = 'cmd+shift+k,ctrl+shift+k,cmd+u,ctrl+u'
    actions['toggle-lock'].kbd = undefined
    actions['toggle-group'].kbd = undefined
    actions.group.kbd = 'cmd+g,ctrl+g'
    actions['bring-forward'].kbd = 'cmd+],ctrl+]'
    actions['send-backward'].kbd = 'cmd+[,ctrl+['
    return actions
  },
}
