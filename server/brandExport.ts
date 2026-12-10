import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { brandBriefMarkdown, brandTokensCss, type BrandKit } from '../shared/brand.ts'
import { EFFECT_PRESETS } from '../shared/effects.ts'
import { ASSET_URL_PATTERN } from '../shared/pipeline.ts'
import { buildEffectWebSnippet } from '../src/effects/exportSnippet.ts'
import { HttpError } from './http.ts'

/** Validates an optional user sync directory (e.g. `~/Developer/my-site/brand-kit`). */
function resolveSafeSyncDir(raw: string, exportsDir: string): string {
  const expanded = raw.trim().replace(/^~(?=$|\/)/, homedir())
  if (!expanded) throw new HttpError(400, 'Export-Zielpfad ist leer.')
  const abs = resolve(expanded)
  const devRoot = resolve(homedir(), 'Developer')
  const expRoot = resolve(exportsDir)
  const inDev = abs.startsWith(`${devRoot}/`) && abs !== devRoot
  const inExports = abs.startsWith(`${expRoot}/`) && abs !== expRoot
  if (!inDev && !inExports) {
    throw new HttpError(400, 'Sync-Ziel muss ein Unterordner in ~/Developer/ oder exports/ sein.')
  }
  return abs
}

async function writeBundleToDir(
  outDir: string,
  kit: BrandKit,
  assetsDir: string,
) {
  const outAssets = join(outDir, 'assets')
  const outBlocks = join(outDir, 'blocks')
  const outEffects = join(outDir, 'effects')
  await mkdir(outAssets, { recursive: true })
  await mkdir(outEffects, { recursive: true })

  const written: string[] = []

  const tokensPath = join(outDir, 'tokens.css')
  await writeFile(tokensPath, brandTokensCss(kit), 'utf8')
  written.push(tokensPath)

  const briefPath = join(outDir, 'BRAND.md')
  await writeFile(briefPath, brandBriefMarkdown(kit), 'utf8')
  written.push(briefPath)

  const jsonPath = join(outDir, 'brand.json')
  await writeFile(jsonPath, `${JSON.stringify(kit, null, 2)}\n`, 'utf8')
  written.push(jsonPath)

  // Export reusable live web components for core presets + any saved brand effect presets.
  const presetsToExport = [
    ...EFFECT_PRESETS.slice(0, 3),
    ...(kit.effectPresets ?? []),
  ]
  for (const preset of presetsToExport) {
    const fxPath = join(outEffects, `${preset.id}.html`)
    await writeFile(fxPath, buildEffectWebSnippet(preset.params, '/assets/motif.png'), 'utf8')
    written.push(fxPath)
  }

  const copiedAssets: { id: string; role: string; file: string }[] = []
  const missingAssets: string[] = []
  for (const asset of kit.assets) {
    const match = ASSET_URL_PATTERN.exec(asset.src)
    if (!match) continue
    const srcFile = join(assetsDir, match[1], match[2])
    const destName = `${asset.id}-${basename(match[2])}`
    const destFile = join(outAssets, destName)
    try {
      await copyFile(srcFile, destFile)
      copiedAssets.push({ id: asset.id, role: asset.role, file: destFile })
      written.push(destFile)
    } catch {
      missingAssets.push(asset.src)
    }
  }

  const copiedBlocks: { id: string; name: string; file: string }[] = []
  if (kit.blocks?.length) {
    await mkdir(outBlocks, { recursive: true })
    for (const block of kit.blocks) {
      const match = /^\/assets\/([a-z0-9][a-z0-9-]*)\/([^\s/]+\.html)$/i.exec(block.src)
      if (!match) continue
      const srcFile = join(assetsDir, match[1], match[2])
      const destFile = join(outBlocks, `${block.id}.html`)
      try {
        await copyFile(srcFile, destFile)
        copiedBlocks.push({ id: block.id, name: block.name, file: destFile })
        written.push(destFile)
      } catch {
        missingAssets.push(block.src)
      }
    }
  }

  return { dir: outDir, files: written, assets: copiedAssets, blocks: copiedBlocks, missingAssets }
}

/**
 * Exports a self-contained design-system handoff bundle for downstream repos (e.g. a website repo):
 * - `tokens.css` (CSS custom properties for palettes, roles, division accents, Geist type scale)
 * - `BRAND.md` (complete Brand Brain specification for coding agents)
 * - `brand.json` (normalized Brand Brain data)
 * - `assets/` (copies of all logos & curated references stored in the kit)
 * - `blocks/` (copies of all curated HTML sections/blocks stored in the kit)
 * - `effects/` (zero-dependency live Canvas web components for core & brand effect presets)
 * When `targetOverride` or `kit.exportTarget` is set, also syncs directly into that project folder.
 */
export async function exportBrandBundle(
  kitName: string,
  kit: BrandKit,
  assetsDir: string,
  exportsDir: string,
  targetOverride?: string,
) {
  const defaultDir = resolve(exportsDir, `${kitName}-kit`)
  const primary = await writeBundleToDir(defaultDir, kit, assetsDir)
  if (!primary.files.length) throw new HttpError(500, 'Marken-Export konnte keine Dateien schreiben.')

  const syncRaw = (targetOverride ?? kit.exportTarget ?? '').trim()
  let syncedDir: string | undefined
  if (syncRaw) {
    const safeTarget = resolveSafeSyncDir(syncRaw, exportsDir)
    if (safeTarget !== defaultDir) {
      await writeBundleToDir(safeTarget, kit, assetsDir)
      syncedDir = safeTarget
    }
  }

  return {
    kit: kitName,
    dir: primary.dir,
    ...(syncedDir ? { syncedDir } : {}),
    files: primary.files,
    assets: primary.assets,
    ...(primary.blocks.length ? { blocks: primary.blocks } : {}),
    ...(primary.missingAssets.length ? { missingAssets: primary.missingAssets } : {}),
  }
}
