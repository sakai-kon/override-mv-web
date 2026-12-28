import type { AssetConfig, ImageMap, MotionData, ProjectConfig } from '../engine/renderer'

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const FACE = `
  <circle cx="300" cy="250" r="125" fill="#fde7d8" stroke="#5b3a3a" stroke-width="6"/>
  <path d="M175 230 Q185 115 300 115 Q415 115 425 230 Q380 170 300 170 Q220 170 175 230Z" fill="#4d5f95" stroke="#2d3658" stroke-width="5"/>
  <circle cx="255" cy="255" r="16" fill="#2d3658"/>
  <circle cx="345" cy="255" r="16" fill="#2d3658"/>
  <circle cx="260" cy="250" r="5" fill="#fff"/>
  <circle cx="350" cy="250" r="5" fill="#fff"/>
  <path d="M272 305 Q300 330 328 305" fill="none" stroke="#a04545" stroke-width="7" stroke-linecap="round"/>
  <circle cx="220" cy="285" r="16" fill="#ffb3b3" opacity="0.65"/>
  <circle cx="380" cy="285" r="16" fill="#ffb3b3" opacity="0.65"/>
`

const BODY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700" viewBox="0 0 600 700">
  <path d="M205 370 Q300 340 395 370 L440 690 Q300 720 160 690 Z" fill="#7587b8" stroke="#2d3658" stroke-width="6"/>
  <path d="M250 380 L300 450 L350 380" fill="none" stroke="#fde7d8" stroke-width="18" stroke-linecap="round"/>
  ${FACE}
</svg>`

const HAT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700" viewBox="0 0 600 700">
  <path d="M300 120 Q305 65 355 55 Q320 80 330 120" fill="#4fc3f7" stroke="#2d3658" stroke-width="6"/>
  <path d="M150 205 Q170 125 300 120 Q430 125 450 205 Q300 165 150 205Z" fill="#3a4266" stroke="#20263d" stroke-width="6"/>
  <path d="M120 205 Q300 150 480 205 Q455 240 300 215 Q145 240 120 205Z" fill="#4a5482" stroke="#20263d" stroke-width="6"/>
  <path d="M360 150 l12 26 28 4 -20 20 5 28 -25 -13 -25 13 5 -28 -20 -20 28 -4Z" fill="#ffd24d" stroke="#7a5a00" stroke-width="4"/>
</svg>`

const ARM_L_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700" viewBox="0 0 600 700">
  <path d="M205 390 Q150 415 140 480 Q130 550 175 585 Q200 600 220 575 Q235 550 205 525 Q175 500 190 455 Q200 430 230 420Z" fill="#fde7d8" stroke="#5b3a3a" stroke-width="6"/>
  <circle cx="192" cy="562" r="24" fill="#fde7d8" stroke="#5b3a3a" stroke-width="6"/>
</svg>`

const ARM_R_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700" viewBox="0 0 600 700">
  <path d="M395 390 Q450 415 460 480 Q470 550 425 585 Q400 600 380 575 Q365 550 395 525 Q425 500 410 455 Q400 430 370 420Z" fill="#fde7d8" stroke="#5b3a3a" stroke-width="6"/>
  <circle cx="408" cy="562" r="24" fill="#fde7d8" stroke="#5b3a3a" stroke-width="6"/>
</svg>`

export const DEMO_IMAGES: Record<string, string> = {
  demo_body: svgDataUrl(BODY_SVG),
  demo_hat: svgDataUrl(HAT_SVG),
  demo_arm_l: svgDataUrl(ARM_L_SVG),
  demo_arm_r: svgDataUrl(ARM_R_SVG),
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('画像の読み込みに失敗しました'))
    img.src = src
  })
}

export async function loadDemoImages(): Promise<ImageMap> {
  const map: ImageMap = new Map()
  for (const [name, src] of Object.entries(DEMO_IMAGES)) {
    const img = await loadImage(src)
    map.set(name, img)
  }
  return map
}

export const DEMO_PROJECT: ProjectConfig = {
  sharedCanvas: false,
  audio: null,
  keyframeEasing: 'easeInOut',
  output: { width: 1280, height: 720, fps: 30, crf: 20, preset: 'fast' },
  background: { r: 248, g: 233, b: 143 },
  assets: [
    {
      name: 'demo_body',
      role: 'body',
      scale: 1.05,
      x: 0.5,
      y: 172,
      keyframes: [
        { time: 0, x: 0.5, y: 172, scale: 1.05, tilt: 0 },
        { time: 0.75, x: 0.57, y: 162, scale: 1.12, tilt: 4 },
        { time: 1.5, x: 0.5, y: 172, scale: 1.05, tilt: 0 },
        { time: 2.25, x: 0.43, y: 180, scale: 0.98, tilt: -4 },
        { time: 3.0, x: 0.5, y: 172, scale: 1.05, tilt: 0 },
      ],
    },
    {
      name: 'demo_hat',
      role: 'body',
      scale: 1.05,
      x: 0.5,
      y: 172,
      keyframes: [
        { time: 0, x: 0.5, y: 172, scale: 1.05, tilt: 0 },
        { time: 0.75, x: 0.57, y: 162, scale: 1.12, tilt: 4 },
        { time: 1.5, x: 0.5, y: 172, scale: 1.05, tilt: 0 },
        { time: 2.25, x: 0.43, y: 180, scale: 0.98, tilt: -4 },
        { time: 3.0, x: 0.5, y: 172, scale: 1.05, tilt: 0 },
      ],
    },
    {
      name: 'demo_arm_l',
      role: 'armLeft',
      scale: 1.05,
      x: 0.5,
      y: 172,
      follow: 0.45,
      tilt: 6,
      shiftX: 14,
      pivotX: 0.2,
      pivotY: 1.0,
      keyframes: [
        { time: 0, x: 0.5, y: 172, scale: 1.05, tilt: 4 },
        { time: 1.5, x: 0.5, y: 166, scale: 1.08, tilt: 8 },
        { time: 3.0, x: 0.5, y: 172, scale: 1.05, tilt: 4 },
      ],
    },
    {
      name: 'demo_arm_r',
      role: 'armRight',
      scale: 1.05,
      x: 0.5,
      y: 172,
      follow: 0.45,
      tilt: 6,
      shiftX: 14,
      pivotX: 0.8,
      pivotY: 1.0,
      keyframes: [
        { time: 0, x: 0.5, y: 172, scale: 1.05, tilt: 4 },
        { time: 1.5, x: 0.5, y: 166, scale: 1.08, tilt: 8 },
        { time: 3.0, x: 0.5, y: 172, scale: 1.05, tilt: 4 },
      ],
    },
  ],
  lyrics: {
    texts: ['OverrideMv Web — demo', 'Space: 再生 / K: キー確定'],
    entries: [
      { start: 0, end: 1.4, text: 'OverrideMv Web — デモ再生中' },
      { start: 1.4, end: 2.4, text: 'ドラッグで移動 / Shift+ドラッグで回転軸 / ホイールで拡縮' },
      { start: 2.4, end: 3.0, text: 'K でキーフレーム確定 → MP4 書き出し！' },
    ],
    style: 'outline',
    sizeRatio: 0.052,
    x: 0.5,
    y: 0.83,
  },
}

export const DEMO_MOTION: MotionData = (() => {
  const fps = 30
  const totalFrames = 90
  const period = 30
  const amp = 24
  const baseline = 38
  const offsets = Array.from({ length: totalFrames }, (_, i) => -amp * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / period)))
  return {
    width: 1280,
    height: 720,
    fps,
    totalFrames,
    duration: totalFrames / fps,
    background: { r: 248, g: 233, b: 143 },
    baselineTopY: baseline,
    poseSwitchFrame: 999999,
    characterY: offsets.map((o) => baseline + o),
    characterYOffset: offsets,
  }
})()

export function cloneDemoProject(): ProjectConfig {
  return JSON.parse(JSON.stringify(DEMO_PROJECT)) as ProjectConfig
}

export function defaultAssetScale(asset: AssetConfig): number {
  return asset.scale ?? asset.layers?.[0]?.scale ?? 1
}
