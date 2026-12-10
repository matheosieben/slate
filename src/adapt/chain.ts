import type { Editor, TLShapeId } from 'tldraw'
import { presetById } from '../../shared/effects'
import { isRefRole, type Aspect, type OutputMode, type RefRole } from '../../shared/pipeline'
import { boardKitName, getCachedBrandKit } from '../brand/store'
import { connectNodes } from '../pipeline/connections'
import { createNode, isNode, NODE_DEFS, refRolesOf, sourceType } from '../pipeline/model'
import { freeSlot, reveal } from '../pipeline/results'

export type ProductionChainRef = { id: TLShapeId; role?: RefRole }

export type ProductionChainOptions = {
  references?: ProductionChainRef[]
  prompt?: string
  division?: string
  preset?: string
  palette?: string
  mode?: OutputMode
  aspect?: Aspect
  compare?: boolean
  effectPreset?: string
  position?: { x: number; y: number }
}

/** Suggested default Effect Studio preset per brand division when building a 1-click studio chain. */
export function defaultEffectForDivision(divisionId?: string): string {
  if (divisionId === 'executive-ai') return 'executive-offset'
  if (divisionId === 'ai-advisory') return 'advisory-dither'
  return 'editorial-ascii'
}

/**
 * Atomically creates and wires a complete agency studio chain on the canvas:
 * `[Reference image(s) with explicit roles] → [Generate card (division, Dual-Engine compare, selfCheck)] → [Effect Studio card]`
 * Because the Generate card feeds an Effect Studio card, `ExecutionGraph` automatically activates
 * `basePhoto: true` so the image generator produces a clean, artefact-free base photograph.
 */
export function buildProductionChain(editor: Editor, options: ProductionChainOptions = {}) {
  const mode: OutputMode = options.mode === 'svg' ? 'svg' : 'image'
  const refShapes = (options.references ?? []).flatMap((ref) => {
    const shape = editor.getShape(ref.id)
    return shape && sourceType(editor, shape) ? [{ shape, role: ref.role }] : []
  })

  // Choose clean placement right of references (or viewport center).
  let anchorX: number
  let anchorY: number
  if (options.position) {
    anchorX = options.position.x
    anchorY = options.position.y
  } else if (refShapes.length) {
    const boxes = refShapes.flatMap(({ shape }) => editor.getShapePageBounds(shape) ?? [])
    anchorX = Math.round(Math.max(...boxes.map((b) => b.maxX)) + 110)
    anchorY = Math.round(Math.min(...boxes.map((b) => b.minY)))
  } else {
    const center = editor.getViewportPageBounds().center
    anchorX = Math.round(center.x - NODE_DEFS.generate.w - 40)
    anchorY = Math.round(center.y - NODE_DEFS.generate.h / 2)
  }

  const avoid = refShapes.map(({ shape }) => shape.id)
  const genSlot = freeSlot(editor, anchorX, anchorY, NODE_DEFS.generate.w, NODE_DEFS.generate.h, avoid)

  const kit = getCachedBrandKit(boardKitName(editor))
  const division = options.division ? kit?.divisions?.find((d) => d.id === options.division) : undefined
  const wantEffect = mode === 'image' && Boolean(options.effectPreset)
  const matchedEffect = wantEffect ? presetById(options.effectPreset, kit?.effectPresets ?? []) : undefined

  editor.markHistoryStoppingPoint('Produktions-Kette anlegen')
  let genId: TLShapeId | undefined
  let effectId: TLShapeId | undefined

  editor.run(() => {
    genId = createNode(editor, 'generate', genSlot, {
      prompt: options.prompt ?? '',
      mode,
      aspect: options.aspect ?? 'square',
      division: options.division ?? '',
      preset: options.preset ?? division?.preset ?? '',
      palette: options.palette ?? division?.palette ?? '',
      compare: mode === 'image' ? (options.compare ?? true) : false,
      selfCheck: true,
    })
    const genCard = editor.getShape(genId)
    if (!isNode(genCard)) return

    const roles: Record<string, RefRole> = { ...refRolesOf(genCard) }
    for (const { shape, role } of refShapes) {
      connectNodes(editor, shape, genCard)
      if (role && isRefRole(role)) roles[shape.id] = role
    }
    if (Object.keys(roles).length) {
      editor.updateShape({ id: genCard.id, type: 'pipeline-node', meta: { ...genCard.meta, refRoles: roles } })
    }

    if (wantEffect) {
      const fxSlot = freeSlot(
        editor,
        Math.round(genSlot.x + NODE_DEFS.generate.w + 90),
        genSlot.y,
        NODE_DEFS.effect.w,
        NODE_DEFS.effect.h,
        [...avoid, genCard.id],
      )
      effectId = createNode(editor, 'effect', fxSlot)
      const fxCard = editor.getShape(effectId)
      if (isNode(fxCard)) {
        if (matchedEffect) {
          editor.updateShape({ id: fxCard.id, type: 'pipeline-node', meta: { effect: { ...matchedEffect.params } } })
        }
        connectNodes(editor, genCard, fxCard, 'images', 'image')
      }
    }
  })

  if (!genId) throw new Error('Produktions-Kette konnte nicht angelegt werden.')
  const created = [genId, ...(effectId ? [effectId] : [])]
  editor.select(genId)
  reveal(editor, [...avoid, ...created])
  return {
    generate: genId,
    ...(effectId ? { effect: effectId, effectPreset: matchedEffect?.id ?? options.effectPreset } : {}),
    references: refShapes.map(({ shape, role }) => ({ id: shape.id, role: role ?? 'auto' })),
    division: options.division ?? '',
    compare: mode === 'image' ? (options.compare ?? true) : false,
    basePhoto: wantEffect,
  }
}
