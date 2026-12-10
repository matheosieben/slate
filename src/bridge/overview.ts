import type { Editor, TLShape } from 'tldraw'
import type { BrandKit } from '../../shared/brand'
import { areaOf, getAreas } from '../areas/model'
import { effectParamsOf } from '../effects/actions'
import { getNotes, getPads } from '../notes/model'
import { isNode } from '../pipeline/model'

function areaNameOf(editor: Editor, shape: TLShape): string | undefined {
  const areaId = areaOf(editor, shape.id)
  const frame = areaId ? editor.getShape(areaId) : undefined
  return frame?.type === 'frame' ? frame.props.name : undefined
}

/**
 * Unified business & design board overview („Gesamtbild“) for agents and exports:
 * combines Brand Brain, content notepads, annotated canvas references, areas, HTML drafts,
 * and active Generate / Effect Studio / Agent pipeline cards in a single structured payload.
 */
export function buildBoardOverview(editor: Editor, board: string, kit: BrandKit | undefined) {
  const shapes = editor.getCurrentPageShapes()

  const notepads = getPads(editor).map((pad) => {
    const notes = getNotes(editor, pad.id)
    return {
      id: pad.id,
      name: pad.name,
      count: notes.length,
      notes: notes.map((n) => ({
        id: n.id,
        by: n.by ?? 'user',
        text: n.text,
        ...(n.images.length ? { images: n.images.map((i) => i.src) } : {}),
      })),
    }
  })

  const annotatedImages: { id: string; name: string; src: string; note?: string; division?: string; area?: string }[] = []
  const drafts: { id: string; title: string; src: string; w: number; h: number; area?: string }[] = []
  const pipeline: { id: string; kind: string; summary: string; division?: string; area?: string }[] = []

  for (const shape of shapes) {
    if (shape.meta.hidden === true) continue
    if (shape.type === 'image' && shape.props.assetId) {
      const note = typeof shape.meta.note === 'string' ? shape.meta.note.trim() : ''
      const division = typeof shape.meta.division === 'string' ? shape.meta.division.trim() : ''
      if (note || division) {
        const asset = editor.getAsset(shape.props.assetId)
        if (asset?.type === 'image' && asset.props.src) {
          annotatedImages.push({
            id: shape.id,
            name: asset.props.name || 'Bild',
            src: asset.props.src,
            ...(note ? { note } : {}),
            ...(division ? { division } : {}),
            area: areaNameOf(editor, shape),
          })
        }
      }
    } else if (shape.type === 'html') {
      drafts.push({
        id: shape.id,
        title: shape.props.title || shape.props.src,
        src: shape.props.src,
        w: Math.round(shape.props.w),
        h: Math.round(shape.props.h),
        area: areaNameOf(editor, shape),
      })
    } else if (isNode(shape)) {
      const { kind } = shape.props
      if (kind === 'generate') {
        pipeline.push({
          id: shape.id,
          kind,
          summary: `${shape.props.mode.toUpperCase()}${shape.props.compare ? ' (Beide)' : ''} · ${shape.props.runs.length} Läufe${shape.props.prompt ? ` · „${shape.props.prompt.slice(0, 100)}“` : ''}`,
          ...(shape.props.division ? { division: shape.props.division } : {}),
          area: areaNameOf(editor, shape),
        })
      } else if (kind === 'effect') {
        const p = effectParamsOf(shape)
        pipeline.push({
          id: shape.id,
          kind,
          summary: `Preset ${p.preset} (${p.mode}, ${p.composite}, Farblook: ${p.grade})`,
          area: areaNameOf(editor, shape),
        })
      } else if (kind === 'agent') {
        const div = typeof shape.meta.division === 'string' ? shape.meta.division : undefined
        pipeline.push({
          id: shape.id,
          kind,
          summary: shape.props.briefing?.thread ? `Thread ${shape.props.briefing.thread}` : 'Entwurf / bereit',
          ...(div ? { division: div } : {}),
          area: areaNameOf(editor, shape),
        })
      }
    }
  }

  const areaList = getAreas(editor).map((frame) => {
    const children = [...editor.getShapeAndDescendantIds([frame.id])]
      .map((id) => editor.getShape(id))
      .filter((s): s is TLShape => Boolean(s && s.id !== frame.id))
    return {
      id: frame.id,
      name: frame.name,
      images: children.filter((s) => s.type === 'image').length,
      html: children.filter((s) => s.type === 'html').length,
      cards: children.filter((s) => isNode(s)).length,
    }
  })

  return {
    board,
    brandBrain: kit ? {
      name: kit.name,
      description: kit.description,
      identity: kit.identity,
      divisions: kit.divisions ?? [],
      motifs: kit.motifs,
      logos: kit.assets.filter((a) => a.role === 'logo'),
      references: kit.assets.filter((a) => a.role === 'reference'),
      effectPresets: (kit.effectPresets ?? []).map((p) => ({ id: p.id, name: p.name, mode: p.params.mode, grade: p.params.grade })),
      blocks: kit.blocks ?? [],
      ...(kit.exportTarget ? { exportTarget: kit.exportTarget } : {}),
    } : null,
    notepads,
    annotatedImages,
    areas: areaList,
    drafts,
    pipeline,
  }
}
