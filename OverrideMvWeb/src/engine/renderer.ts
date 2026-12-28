// OverrideMv Web engine — a TypeScript port of OverrideMvStudio's PreviewRenderer.cs
// and Engine\Program.cs (generic asset renderer + KeyframeEvaluator).
// All coordinates follow the desktop engine:
//   layout = min(width/1920, height/1080)
//   layer scale = asset.scale * layout
//   0 < value <= 1 => fraction of frame; otherwise 1080p-reference pixels

export interface Keyframe {
  time: number
  x?: number | null
  y?: number | null
  scale?: number | null
  tilt?: number | null
}

export interface AssetConfig {
  name: string
  sourceFile?: string | null
  file?: string | null
  hidden?: boolean | null
  solo?: boolean | null
  role?: string | null
  pose?: number | null
  scale?: number | null
  x?: number | null
  y?: number | null
  offsetX?: number | null
  offsetY?: number | null
  flipX?: boolean | null
  pivotX?: number | null
  pivotY?: number | null
  follow?: number | null
  tilt?: number | null
  shiftX?: number | null
  shiftY?: number | null
  direction?: number | null
  layers?: AssetConfig[] | null
  keyframes?: Keyframe[] | null
}

export interface BackgroundInfo {
  r: number
  g: number
  b: number
}

export interface LyricEntry {
  start: number
  end: number
  text: string
}

export interface LyricConfig {
  texts?: string[] | null
  entries?: LyricEntry[] | null
  style?: 'plain' | 'outline' | string | null
  sizeRatio?: number | null
  x?: number | null
  y?: number | null
}

export interface ProjectConfig {
  sharedCanvas?: boolean | null
  audio?: string | null
  keyframeEasing?: string | null
  output?: {
    width?: number | null
    height?: number | null
    fps?: number | null
    crf?: number | null
    preset?: string | null
  } | null
  background?: BackgroundInfo | null
  assets?: AssetConfig[] | null
  motion?: Record<string, number | null> | null
  lyrics?: LyricConfig | null
}

export interface MotionData {
  width?: number
  height?: number
  fps?: number
  totalFrames?: number
  duration?: number
  background?: BackgroundInfo | null
  baselineTopY?: number
  poseSwitchFrame?: number
  poseSwitchFallback?: boolean
  motionFallback?: boolean
  characterY?: number[]
  characterYOffset?: number[]
}

export interface LayerKeyValues {
  x: number | null
  y: number | null
  scale: number | null
  tilt: number | null
}

export type ImageMap = Map<string, CanvasImageSource & { width: number; height: number }>
// HTMLImageElement / HTMLCanvasElement / ImageBitmap all satisfy the above when loaded.

export const DEFAULT_BG = { r: 248, g: 233, b: 143 }

// ---------------------------------------------------------------------------
// KeyframeEvaluator (shared logic ported 1:1 from Engine\Program.cs)
// ---------------------------------------------------------------------------

export function isEaseInOut(easing?: string | null): boolean {
  const e = (easing ?? '').toLowerCase()
  return e === 'easeinout' || e === 'ease-in-out' || e === 'ease'
}

export function hasKeyframes(a: AssetConfig): boolean {
  return Array.isArray(a.keyframes) && a.keyframes.length > 0
}

function fromKey(k: Keyframe, a: AssetConfig): LayerKeyValues {
  return {
    x: k.x ?? a.x ?? null,
    y: k.y ?? a.y ?? null,
    scale: k.scale ?? a.scale ?? null,
    tilt: k.tilt ?? a.tilt ?? null,
  }
}

function lerpField(p: number | null, q: number | null, u: number): number | null {
  if (p == null && q == null) return null
  const a = p ?? q ?? 0
  const b = q ?? p ?? 0
  return a + (b - a) * u
}

function lerpKeyValues(p: LayerKeyValues, q: LayerKeyValues, u: number): LayerKeyValues {
  return {
    x: lerpField(p.x, q.x, u),
    y: lerpField(p.y, q.y, u),
    scale: lerpField(p.scale, q.scale, u),
    tilt: lerpField(p.tilt, q.tilt, u),
  }
}

export function emptyKeyValues(): LayerKeyValues {
  return { x: null, y: null, scale: null, tilt: null }
}

export function evaluateKeyframes(a: AssetConfig, timeSeconds: number, easing?: string | null): LayerKeyValues {
  const keys = a.keyframes
  if (!keys || keys.length === 0) return emptyKeyValues()
  const sorted = keys.length === 1 ? keys : [...keys].sort((k1, k2) => k1.time - k2.time)
  if (sorted.length === 1 || timeSeconds <= sorted[0].time) return fromKey(sorted[0], a)
  if (timeSeconds >= sorted[sorted.length - 1].time) return fromKey(sorted[sorted.length - 1], a)
  for (let i = 0; i < sorted.length - 1; i++) {
    const k0 = sorted[i]
    const k1 = sorted[i + 1]
    if (timeSeconds < k0.time || timeSeconds > k1.time) continue
    const span = k1.time - k0.time
    let u = span > 1e-9 ? Math.min(1, Math.max(0, (timeSeconds - k0.time) / span)) : 1
    if (isEaseInOut(easing)) u = u * u * (3 - 2 * u)
    return lerpKeyValues(fromKey(k0, a), fromKey(k1, a), u)
  }
  return fromKey(sorted[sorted.length - 1], a)
}

export function findNearKeyframe(a: AssetConfig, timeSeconds: number, toleranceSeconds: number): Keyframe | null {
  if (!a.keyframes || a.keyframes.length === 0) return null
  let best: Keyframe | null = null
  let bestDelta = Number.MAX_VALUE
  for (const k of a.keyframes) {
    const d = Math.abs(k.time - timeSeconds)
    if (d <= toleranceSeconds + 1e-9 && d < bestDelta) {
      best = k
      bestDelta = d
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// Shared motion helpers
// ---------------------------------------------------------------------------

export function sampleMotion(values: number[] | undefined | null, sourcePos: number): number {
  if (!values || values.length === 0) return 0
  const i0 = Math.min(values.length - 1, Math.max(0, Math.floor(sourcePos)))
  const i1 = Math.min(i0 + 1, values.length - 1)
  const frac = Math.min(1, Math.max(0, sourcePos - i0))
  return values[i0] + (values[i1] - values[i0]) * frac
}

export function getSourceFps(motion?: MotionData | null): number {
  return motion?.fps && motion.fps > 0.5 ? motion.fps : 30
}

export function getDuration(project: ProjectConfig, motion?: MotionData | null): number {
  if (motion?.duration && motion.duration > 0.01) return motion.duration
  if (motion?.totalFrames && motion.fps && motion.fps > 0.5) return motion.totalFrames / motion.fps
  return 3.0
}

function isFraction(v: number): boolean {
  return v >= 0 && v <= 1
}

export interface LayerGeometry {
  config: AssetConfig
  tx: number
  ty: number
  width: number
  height: number
  angle: number
  pivotX: number
  pivotY: number
  shiftX: number
  shiftY: number
  dir: number
  role: string
}

export function layerCorners(g: LayerGeometry): Array<{ x: number; y: number }> {
  const pts = [
    { x: g.tx, y: g.ty },
    { x: g.tx + g.width, y: g.ty },
    { x: g.tx + g.width, y: g.ty + g.height },
    { x: g.tx, y: g.ty + g.height },
  ]
  return pts.map((p) => layerTransformPoint(p.x, p.y, g))
}

export function layerTransformPoint(px: number, py: number, g: LayerGeometry): { x: number; y: number } {
  const rad = (g.angle * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const dx = px - g.pivotX
  const dy = py - g.pivotY
  return {
    x: g.pivotX + dx * cos - dy * sin + g.shiftX,
    y: g.pivotY + dx * sin + dy * cos + g.shiftY,
  }
}

export interface RenderOptions {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  project: ProjectConfig
  motion?: MotionData | null
  images: ImageMap
  time: number
  draftLayer?: AssetConfig | null
  draftValues?: LayerKeyValues | null
  guides?: boolean
  selected?: AssetConfig | null
}

export function renderFrame(opts: RenderOptions): LayerGeometry[] {
  const { ctx, width, height, project, motion, images, time, draftLayer, draftValues, guides, selected } = opts
  const assets = project.assets ?? []
  const sourceFps = getSourceFps(motion)
  const sourcePos = time * sourceFps
  const yOffset = motion ? sampleMotion(motion.characterYOffset, sourcePos) : 0
  const baseline = motion?.baselineTopY ?? 38
  const minY = motion?.characterY?.length ? Math.min(...motion.characterY) : baseline
  const bobRange = Math.max(1, baseline - minY)
  const secondPose = !!motion && sourcePos >= (motion.poseSwitchFrame ?? Number.MAX_SAFE_INTEGER)
  const drop = motion ? Math.min(1.5, Math.max(0, 1 + yOffset / bobRange)) : 0
  const layout = Math.min(width / 1920, height / 1080)

  // background
  const bg = project.background ?? motion?.background ?? DEFAULT_BG
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = `rgb(${clampByte(bg.r)},${clampByte(bg.g)},${clampByte(bg.b)})`
  ctx.fillRect(0, 0, width, height)
  ctx.restore()

  const anySolo = assets.some((a) => a.solo)
  const shown = (a: AssetConfig) => !a.hidden && (!anySolo || !!a.solo)
  const poses = assets.filter((a) => a.pose != null).map((a) => a.pose as number)
  const firstPose = poses.length ? Math.min(...poses) : null
  const lastPose = poses.length ? Math.max(...poses) : null
  const usesPose = firstPose != null && lastPose != null && firstPose !== lastPose

  const poseActive = (a: AssetConfig): boolean => {
    if (!usesPose || a.pose == null) return true
    if (a.pose === firstPose) return !secondPose
    if (a.pose === lastPose) return secondPose
    return true
  }

  const geos: LayerGeometry[] = []
  for (const a of assets) {
    if (!shown(a) || !poseActive(a)) continue
    const parts = a.layers && a.layers.length > 0 ? a.layers : [a]
    const firstPart = parts[0]
    const firstImg = images.get(firstPart.name)
    if (!firstImg) continue
    const baseScale = a.scale ?? firstPart.scale ?? 1
    const layerScale = baseScale * layout
    const lw = Math.max(1, firstImg.width * layerScale)
    const lh = Math.max(1, firstImg.height * layerScale)

    let kv = evaluateKeyframes(a, time, project.keyframeEasing)
    if (draftValues && draftLayer === a) kv = draftValues
    const ex = kv.x ?? a.x ?? null
    const ey = kv.y ?? a.y ?? null
    const effectiveScale = kv.scale ?? baseScale
    let ratio = baseScale > 1e-9 ? effectiveScale / baseScale : 1
    if (!Number.isFinite(ratio) || ratio <= 0.0001) ratio = 1
    const drawW = lw * ratio
    const drawH = lh * ratio

    const tx = ex != null ? (isFraction(ex) ? ex * width : ex * layout) - drawW / 2 : (width - drawW) / 2
    const ty = ey != null ? (isFraction(ey) ? ey * height : ey * layout) : 0
    const role = (a.role ?? 'static').toLowerCase()
    const isBody = role === 'body'
    const isArm = role.startsWith('arm')
    const follow = isBody ? 1 : isArm ? a.follow ?? 0 : a.follow ?? 0
    const dy = yOffset * follow
    const tilt = (kv.tilt ?? a.tilt ?? 0) * drop
    const shiftX = (a.shiftX ?? 0) * layout * drop
    const shiftY = (a.shiftY ?? 0) * layout * drop
    const dir = a.direction ?? (role === 'armleft' ? 1 : role === 'armright' ? -1 : 1)
    const pivotX = Math.min(width, Math.max(0, a.pivotX != null ? (isFraction(a.pivotX) ? a.pivotX * width : a.pivotX * layout) : width / 2))
    const pivotY = Math.min(height, Math.max(0, a.pivotY != null ? (isFraction(a.pivotY) ? a.pivotY * height : a.pivotY * layout) : height))
    const angle = dir * tilt

    const geo: LayerGeometry = {
      config: a,
      tx,
      ty: ty + dy,
      width: drawW,
      height: drawH,
      angle,
      pivotX,
      pivotY,
      shiftX: dir * shiftX,
      shiftY,
      dir,
      role,
    }
    geos.push(geo)

    ctx.save()
    ctx.translate(dir * shiftX, shiftY)
    if (tilt !== 0) {
      ctx.translate(pivotX, pivotY)
      ctx.rotate((angle * Math.PI) / 180)
      ctx.translate(-pivotX, -pivotY)
    }
    ctx.translate(tx, ty + dy)
    ctx.scale(ratio, ratio)
    // Draw composite parts in base layer coordinates (same as Engine BuildLayer).
    for (const part of parts) {
      const img = images.get(part.name)
      if (!img) continue
      const partScale = part.scale ?? baseScale
      const partW = Math.max(1, img.width * partScale * layout)
      const partH = Math.max(1, img.height * partScale * layout)
      ctx.save()
      ctx.translate((part.offsetX ?? 0) * layout, (part.offsetY ?? 0) * layout)
      if (part.flipX) {
        ctx.translate(partW, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(img, 0, 0, partW, partH)
      ctx.restore()
    }
    ctx.restore()
  }

  // Lyrics
  drawLyrics(ctx, width, height, layout, project, time)

  // Guides
  if (guides) {
    drawGuides(ctx, width, height, selected ? geos.find((g) => g.config === selected) : undefined)
  }
  return geos
}

function drawLyrics(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  layout: number,
  project: ProjectConfig,
  time: number,
) {
  const lyr = project.lyrics
  if (!lyr) return
  let text: string | null = null
  if (lyr.entries && lyr.entries.length > 0) {
    const e = lyr.entries.find((en) => time >= en.start && time < en.end && en.text.trim().length > 0)
    text = e ? e.text : null
  } else if (lyr.texts && lyr.texts.length > 0) {
    const duration = getDuration(project, undefined)
    const idx = time < duration / 2 ? 0 : 1
    text = lyr.texts[Math.min(idx, lyr.texts.length - 1)] ?? null
  }
  if (!text) return
  const size = width * (lyr.sizeRatio ?? 0.07)
  const cx = lyr.x != null ? (isFraction(lyr.x) ? lyr.x * width : lyr.x * layout) : width / 2
  const cy = lyr.y != null ? (isFraction(lyr.y) ? lyr.y * height : lyr.y * layout) : height * 0.8
  ctx.save()
  ctx.font = `700 ${size}px "Yu Gothic", "Meiryo", "MS Gothic", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if ((lyr.style ?? 'plain').toLowerCase() === 'outline') {
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.lineWidth = width * 0.0115
    ctx.strokeStyle = '#000000'
    ctx.strokeText(text, cx, cy)
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillText(text, cx, cy)
  ctx.restore()
}

function drawGuides(ctx: CanvasRenderingContext2D, width: number, height: number, geo?: LayerGeometry) {
  ctx.save()
  ctx.lineWidth = Math.max(1, width / 960)
  const unit = width / 960
  // center lines
  ctx.strokeStyle = 'rgba(255,255,255,0.32)'
  ctx.setLineDash([6 * unit, 4 * unit])
  ctx.beginPath()
  ctx.moveTo(width / 2, 0)
  ctx.lineTo(width / 2, height)
  ctx.moveTo(0, height / 2)
  ctx.lineTo(width, height / 2)
  ctx.stroke()
  // safe zones
  ctx.strokeStyle = 'rgba(255,210,77,0.5)'
  ctx.strokeRect(width * 0.05, height * 0.05, width * 0.9, height * 0.9)
  ctx.setLineDash([2 * unit, 5 * unit])
  ctx.strokeRect(width * 0.1, height * 0.1, width * 0.8, height * 0.8)
  if (geo) {
    ctx.setLineDash([])
    ctx.strokeStyle = '#4fc3f7'
    ctx.lineWidth = 1.5 * unit
    const corners = layerCorners(geo)
    ctx.beginPath()
    corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.stroke()
    const px = geo.pivotX + geo.shiftX
    const py = geo.pivotY + geo.shiftY
    const arm = 10 * unit
    ctx.strokeStyle = '#ff3b30'
    ctx.lineWidth = 2.2 * unit
    ctx.beginPath()
    ctx.moveTo(px - arm, py)
    ctx.lineTo(px + arm, py)
    ctx.moveTo(px, py - arm)
    ctx.lineTo(px, py + arm)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(px, py, 8 * unit, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)))
}

export function rgbToHex(c: BackgroundInfo | undefined | null): string {
  const bg = c ?? DEFAULT_BG
  return `#${clampByte(bg.r).toString(16).padStart(2, '0')}${clampByte(bg.g).toString(16).padStart(2, '0')}${clampByte(bg.b).toString(16).padStart(2, '0')}`
}
