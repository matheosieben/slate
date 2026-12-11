import {
  BaseBoxShapeUtil,
  HTMLContainer,
  T,
  resizeBox,
  useIsEditing,
  type RecordProps,
  type TLResizeInfo,
  type TLShape,
} from 'tldraw'

/**
 * "html" shape: renders an HTML or SVG file (served from /assets/...) in a sandboxed iframe.
 * Used for design artefacts the agent writes as code: logo SVGs, palettes, type specimens,
 * website hero mockups. Double-click to interact with the content.
 */
declare module '@tldraw/tlschema' {
  interface TLGlobalShapePropsMap {
    html: { w: number; h: number; src: string; title: string }
  }
}

export type HtmlShape = TLShape<'html'>

const isSvg = (src: string) => /\.svg($|\?)/i.test(src)

async function toDataUrl(src: string): Promise<string | null> {
  try {
    const blob = await (await fetch(src)).blob()
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export class HtmlShapeUtil extends BaseBoxShapeUtil<HtmlShape> {
  static override type = 'html' as const
  static override props: RecordProps<HtmlShape> = {
    w: T.number,
    h: T.number,
    src: T.string,
    title: T.string,
  }

  getDefaultProps(): HtmlShape['props'] {
    return { w: 800, h: 600, src: '', title: '' }
  }

  override canEdit() {
    return true
  }

  override getText(shape: HtmlShape) {
    return shape.props.title || shape.props.src
  }

  override onResize(shape: HtmlShape, info: TLResizeInfo<HtmlShape>) {
    return resizeBox(shape, info)
  }

  component(shape: HtmlShape) {
    const isEditing = useIsEditing(shape.id)
    const { w, h, src, title } = shape.props
    const svg = !!src && isSvg(src)
    return (
      <HTMLContainer
        id={shape.id}
        style={{
          width: w,
          height: h,
          overflow: 'hidden',
          borderRadius: svg ? 0 : 4,
          background: svg ? 'transparent' : 'var(--tl-color-background)',
          boxShadow: svg ? 'none' : '0 0 0 1px var(--tl-color-muted-1, rgba(0,0,0,.08))',
          pointerEvents: isEditing ? 'all' : 'none',
        }}
      >
        {src ? (
          <iframe
            src={src}
            title={title || 'html'}
            sandbox="allow-scripts"
            // Culled (off-screen) drafts are display:none – lazy ones load once they come into view.
            loading="lazy"
            draggable={false}
            tabIndex={isEditing ? 0 : -1}
            style={{
              border: 0,
              width: '100%',
              height: '100%',
              display: 'block',
              background: svg ? 'transparent' : 'white',
              pointerEvents: isEditing ? 'auto' : 'none',
            }}
          />
        ) : null}
      </HTMLContainer>
    )
  }

  getIndicatorPath(shape: HtmlShape) {
    const path = new Path2D()
    path.rect(0, 0, shape.props.w, shape.props.h)
    return path
  }

  // Image export (editor.toImage): SVG sources are inlined; HTML can't be rasterised here,
  // so it exports as a labelled placeholder. `slate shot --real` renders it faithfully.
  override async toSvg(shape: HtmlShape) {
    const { w, h, src, title } = shape.props
    if (src && isSvg(src)) {
      const href = await toDataUrl(src)
      if (href) return <image href={href} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
    }
    return (
      <g>
        <rect width={w} height={h} fill="#f4f4f5" stroke="#d4d4d8" />
        <text x={w / 2} y={h / 2} textAnchor="middle" fontFamily="sans-serif" fontSize={16} fill="#71717a">
          {title || src || 'html'} (use --real)
        </text>
      </g>
    )
  }
}

export function reloadHtmlSource(src: string) {
  const url = new URL(src, location.href)
  url.searchParams.set('v', String(Date.now()))
  return url.origin === location.origin ? `${url.pathname}${url.search}${url.hash}` : url.href
}
