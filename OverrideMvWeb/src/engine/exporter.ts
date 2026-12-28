import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import {
  getDuration,
  renderFrame,
  type ImageMap,
  type MotionData,
  type ProjectConfig,
} from './renderer'

export interface ExportMp4Options {
  project: ProjectConfig
  motion?: MotionData | null
  images: ImageMap
  startTime?: number
  duration?: number
  onProgress?: (done: number, total: number) => void
}

export interface ExportMp4Result {
  blob: Blob
  width: number
  height: number
  frames: number
  codec: string
}

function even(v: number): number {
  return Math.max(2, Math.round(v / 2) * 2)
}

export function webCodecsSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder === 'function'
}

export async function exportMp4(opts: ExportMp4Options): Promise<ExportMp4Result> {
  const { project, motion, images, onProgress } = opts
  if (!webCodecsSupported()) {
    throw new Error('このブラウザは WebCodecs (VideoEncoder) に対応していません。Chrome / Edge の最新版を localhost または HTTPS で開いてください。')
  }

  const fps = Math.min(60, Math.max(1, project.output?.fps ?? 30))
  const fullDuration = getDuration(project, motion)
  const startTime = Math.max(0, Math.min(opts.startTime ?? 0, Math.max(0, fullDuration - 0.05)))
  const duration = Math.max(0.05, Math.min(opts.duration ?? fullDuration - startTime, fullDuration - startTime))
  const totalFrames = Math.max(1, Math.round(duration * fps))

  const reqW = Math.max(2, project.output?.width ?? 1280)
  const reqH = Math.max(2, project.output?.height ?? 720)
  // Browser export is capped at 1920x1080 for practical memory / encoder support.
  const fit = Math.min(1, 1920 / reqW, 1080 / reqH)
  const width = even(reqW * fit)
  const height = even(reqH * fit)
  const bitrate = Math.max(1_000_000, Math.round(width * height * fps * 0.14))

  const candidates = ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']
  let codec = ''
  let supportedConfig: VideoEncoderConfig | null = null
  for (const c of candidates) {
    const config: VideoEncoderConfig = {
      codec: c,
      width,
      height,
      bitrate,
      framerate: fps,
      avc: { format: 'avc' },
    }
    try {
      const support = await VideoEncoder.isConfigSupported(config)
      if (support.supported) {
        codec = c
        supportedConfig = config
        break
      }
    } catch {
      // try next codec
    }
  }
  if (!supportedConfig) {
    throw new Error(`H.264 (WebCodecs) エンコード設定がサポートされていません: ${width}x${height} @${fps}fps`)
  }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  })

  let encoderError: Error | null = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta)
    },
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e))
    },
  })
  encoder.configure(supportedConfig)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('2D canvas context を作成できませんでした')

  const frameDurationUs = Math.round(1_000_000 / fps)
  try {
    for (let i = 0; i < totalFrames; i++) {
      if (encoderError) throw encoderError
      const t = startTime + i / fps
      renderFrame({
        ctx,
        width,
        height,
        project,
        motion,
        images,
        time: t,
        guides: false,
        selected: null,
      })
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(i * 1_000_000 / fps),
        duration: frameDurationUs,
      })
      encoder.encode(frame, { keyFrame: i % Math.max(1, Math.round(fps * 2)) === 0 })
      frame.close()
      onProgress?.(i + 1, totalFrames)
      if (i % 2 === 0) await new Promise((r) => setTimeout(r, 0))
      while (encoder.encodeQueueSize > 6) {
        await new Promise((r) => setTimeout(r, 2))
      }
    }
    await encoder.flush()
    if (encoderError) throw encoderError
  } finally {
    try {
      encoder.close()
    } catch {
      // already closed
    }
  }

  muxer.finalize()
  const buffer = (muxer.target as ArrayBufferTarget).buffer
  return {
    blob: new Blob([buffer], { type: 'video/mp4' }),
    width,
    height,
    frames: totalFrames,
    codec,
  }
}
