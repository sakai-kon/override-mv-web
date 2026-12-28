import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type AssetConfig,
  type ImageMap,
  type LayerKeyValues,
  type MotionData,
  type ProjectConfig,
  emptyKeyValues,
  evaluateKeyframes,
  findNearKeyframe,
  getDuration,
  getSourceFps,
  hasKeyframes,
  isEaseInOut,
  renderFrame,
} from './engine/renderer'
import { exportMp4, webCodecsSupported } from './engine/exporter'
import { DEMO_MOTION, cloneDemoProject, defaultAssetScale, loadDemoImages, loadImage } from './demo/demo'

const PREVIEW_W = 960
const PREVIEW_H = 540

type Draft = { layer: AssetConfig; values: LayerKeyValues }

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

function parseNumber(v: string, fallback: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export default function App() {
  const [project, setProject] = useState<ProjectConfig>(() => cloneDemoProject())
  const [motion, setMotion] = useState<MotionData | null>(() => JSON.parse(JSON.stringify(DEMO_MOTION)) as MotionData)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [guides, setGuides] = useState(true)
  const [imagesVersion, setImagesVersion] = useState(0)
  const [status, setStatus] = useState('デモ素材を読み込み中...')
  const [modalOpen, setModalOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportText, setExportText] = useState('')
  const [audioSource, setAudioSource] = useState<'demo' | 'file' | 'none'>('demo')
  const [audioName, setAudioName] = useState('デモリズム音源（Web Audio）')
  const [volume, setVolume] = useState(0.7)
  const [muted, setMuted] = useState(false)
  const [logLines, setLogLines] = useState<string[]>([])
  const [audioTick, setAudioTick] = useState(0) // re-render helper for audio labels

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imagesRef = useRef<ImageMap>(new Map())
  const projectRef = useRef(project)
  const motionRef = useRef(motion)
  const selectedIndexRef = useRef(selectedIndex)
  const timeRef = useRef(time)
  const guidesRef = useRef(guides)
  const draftRef = useRef<Draft | null>(null)
  const playStartRef = useRef(0)
  const perfStartRef = useRef(0)
  const audioElRef = useRef<HTMLAudioElement | null>(null)
  const audioSourceRef = useRef<'demo' | 'file' | 'none'>(audioSource)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const lastBeatRef = useRef(-1)
  const fileInputAddImages = useRef<HTMLInputElement | null>(null)
  const fileInputReplaceImage = useRef<HTMLInputElement | null>(null)
  const fileInputImportProject = useRef<HTMLInputElement | null>(null)
  const fileInputAudio = useRef<HTMLInputElement | null>(null)

  projectRef.current = project
  motionRef.current = motion
  selectedIndexRef.current = selectedIndex
  timeRef.current = time
  guidesRef.current = guides
  audioSourceRef.current = audioSource

  const assets = project.assets ?? []
  const selected = assets[selectedIndex] ?? null
  const duration = getDuration(project, motion)
  const fps = Math.min(60, Math.max(1, project.output?.fps ?? 30))
  const sourceFps = getSourceFps(motion)
  const tol = 1 / fps + 1e-4
  const beatSec = 60 / 120

  const log = useCallback((line: string) => {
    setLogLines((prev) => [...prev.slice(-8), line])
    setStatus(line)
  }, [])

  const drawNow = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    const p = projectRef.current
    const sel = p.assets?.[selectedIndexRef.current] ?? null
    const draft = draftRef.current
    renderFrame({
      ctx,
      width: PREVIEW_W,
      height: PREVIEW_H,
      project: p,
      motion: motionRef.current,
      images: imagesRef.current,
      time: timeRef.current,
      draftLayer: draft?.layer ?? null,
      draftValues: draft?.values ?? null,
      guides: guidesRef.current,
      selected: sel,
    })
  }, [])

  // Redraw whenever React state changes.
  useEffect(() => {
    drawNow()
  })

  // Load demo images once.
  useEffect(() => {
    let cancelled = false
    loadDemoImages()
      .then((map) => {
        if (cancelled) return
        imagesRef.current = map
        setImagesVersion((v) => v + 1)
        log('デモ素材を読み込みました。Space で再生、ドラッグで移動、K でキー確定。')
      })
      .catch((err) => setStatus(String(err)))
    return () => {
      cancelled = true
    }
  }, [log])

  const commitProject = useCallback((next?: ProjectConfig) => {
    projectRef.current = next ?? { ...projectRef.current }
    setProject(projectRef.current)
  }, [])

  const markDraft = useCallback((asset: AssetConfig) => {
    if (hasKeyframes(asset)) {
      draftRef.current = {
        layer: asset,
        values: {
          x: asset.x ?? 0.5,
          y: asset.y ?? 0,
          scale: asset.scale ?? 1,
          tilt: asset.tilt ?? 0,
        },
      }
    } else {
      draftRef.current = null
    }
  }, [])

  const syncSelectedToEvaluated = useCallback(
    (t: number) => {
      draftRef.current = null
      const p = projectRef.current
      const asset = p.assets?.[selectedIndexRef.current]
      if (!asset || !hasKeyframes(asset)) return
      const kv = evaluateKeyframes(asset, t, p.keyframeEasing)
      if (kv.x != null) asset.x = kv.x
      if (kv.y != null) asset.y = kv.y
      if (kv.scale != null) asset.scale = kv.scale
      if (kv.tilt != null) asset.tilt = kv.tilt
      commitProject({ ...p })
    },
    [commitProject],
  )

  const seekTo = useCallback(
    (target: number) => {
      const dur = getDuration(projectRef.current, motionRef.current)
      const t = clamp(target, 0, dur)
      timeRef.current = t
      setTime(t)
      playStartRef.current = t
      perfStartRef.current = performance.now()
      const audio = audioElRef.current
      if (audio && audioSourceRef.current === 'file') {
        try {
          audio.currentTime = t
        } catch {
          // ignore
        }
      }
      syncSelectedToEvaluated(t)
      drawNow()
    },
    [drawNow, syncSelectedToEvaluated],
  )

  const selectAsset = useCallback(
    (index: number) => {
      selectedIndexRef.current = index
      draftRef.current = null
      setSelectedIndex(index)
      syncSelectedToEvaluated(timeRef.current)
    },
    [syncSelectedToEvaluated],
  )

  // ------------------------------------------------------------------
  // Audio (Web Audio demo rhythm + optional local audio file)
  // ------------------------------------------------------------------
  const playClick = useCallback(
    (beat: number) => {
      if (audioSourceRef.current !== 'demo' || muted) return
      try {
        let ctx = audioCtxRef.current
        if (!ctx) {
          ctx = new AudioContext()
          audioCtxRef.current = ctx
        }
        if (ctx.state === 'suspended') void ctx.resume()
        const now = ctx.currentTime
        const accent = beat % 4 === 0
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = accent ? 'triangle' : 'sine'
        osc.frequency.setValueAtTime(accent ? 880 : 440, now)
        osc.frequency.exponentialRampToValueAtTime(accent ? 440 : 220, now + 0.07)
        gain.gain.setValueAtTime(0.0001, now)
        gain.gain.exponentialRampToValueAtTime((accent ? 0.35 : 0.2) * volume, now + 0.005)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
        osc.connect(gain).connect(ctx.destination)
        osc.start(now)
        osc.stop(now + 0.14)
      } catch {
        // ignore audio errors
      }
    },
    [muted, volume],
  )

  useEffect(() => {
    const audio = audioElRef.current
    if (audio) {
      audio.volume = volume
      audio.muted = muted
    }
  }, [volume, muted, audioTick])

  // Playback loop.
  useEffect(() => {
    if (!playing) return
    playStartRef.current = timeRef.current
    perfStartRef.current = performance.now()
    lastBeatRef.current = Math.floor(timeRef.current / beatSec)
    const audio = audioElRef.current
    if (audio && audioSourceRef.current === 'file') {
      try {
        audio.currentTime = timeRef.current
        void audio.play()
      } catch {
        // ignore
      }
    }
    let raf = 0
    const tick = () => {
      const dur = getDuration(projectRef.current, motionRef.current)
      let t = playStartRef.current + (performance.now() - perfStartRef.current) / 1000
      const el = audioElRef.current
      if (el && audioSourceRef.current === 'file' && !el.paused && el.readyState >= 2) {
        if (Math.abs(el.currentTime - t) < 0.5) t = el.currentTime
      }
      if (t >= dur) {
        timeRef.current = dur
        setTime(dur)
        setPlaying(false)
        el?.pause()
        return
      }
      timeRef.current = t
      setTime(t)
      if (audioSourceRef.current === 'demo') {
        const beat = Math.floor(t / beatSec)
        if (beat !== lastBeatRef.current) {
          lastBeatRef.current = beat
          playClick(beat)
        }
      }
      drawNow()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, beatSec, drawNow, playClick])

  const togglePlay = useCallback(() => {
    if (playing) {
      setPlaying(false)
      audioElRef.current?.pause()
      log('一時停止')
    } else {
      if (timeRef.current >= getDuration(projectRef.current, motionRef.current) - 0.01) {
        timeRef.current = 0
        setTime(0)
      }
      if (audioSourceRef.current === 'demo') {
        try {
          if (!audioCtxRef.current) audioCtxRef.current = new AudioContext()
          void audioCtxRef.current.resume()
        } catch {
          // ignore
        }
      }
      setPlaying(true)
      log('再生')
    }
  }, [playing, log])

  // ------------------------------------------------------------------
  // Layer editing helpers
  // ------------------------------------------------------------------
  const patchSelected = useCallback(
    (patch: Partial<AssetConfig>, draft = true) => {
      const p = projectRef.current
      const asset = p.assets?.[selectedIndexRef.current]
      if (!asset) return
      Object.assign(asset, patch)
      if (draft) markDraft(asset)
      commitProject({ ...p })
    },
    [commitProject, markDraft],
  )

  // ------------------------------------------------------------------
  // Canvas pointer / wheel interactions
  // ------------------------------------------------------------------
  const canvasPoint = (e: PointerEvent | React.PointerEvent): { x: number; y: number } => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * PREVIEW_W,
      y: ((e.clientY - rect.top) / rect.height) * PREVIEW_H,
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = projectRef.current
    const asset = p.assets?.[selectedIndexRef.current]
    if (!asset) return
    e.preventDefault()
    const start = canvasPoint(e)
    const pivotMode = e.shiftKey
    const layout = Math.min(PREVIEW_W / 1920, PREVIEW_H / 1080)
    const startX = asset.x ?? 0.5
    const startY = asset.y ?? 0
    const startPivotX = asset.pivotX ?? 0.5
    const startPivotY = asset.pivotY ?? 1.0
    const startTx = startX >= 0 && startX <= 1 ? startX * PREVIEW_W : startX * layout
    const startTy = startY >= 0 && startY <= 1 ? startY * PREVIEW_H : startY * layout
    const startPx = startPivotX >= 0 && startPivotX <= 1 ? startPivotX * PREVIEW_W : startPivotX * layout
    const startPy = startPivotY >= 0 && startPivotY <= 1 ? startPivotY * PREVIEW_H : startPivotY * layout

    const onMove = (ev: PointerEvent) => {
      const pos = canvasPoint(ev)
      const dx = pos.x - start.x
      const dy = pos.y - start.y
      if (pivotMode) {
        asset.pivotX = clamp((startPx + dx) / PREVIEW_W, 0, 1)
        asset.pivotY = clamp((startPy + dy) / PREVIEW_H, 0, 1)
      } else {
        asset.x = clamp((startTx + dx) / PREVIEW_W, 0, 1)
        asset.y = clamp((startTy + dy) / layout, -2000, 4000)
      }
      markDraft(asset)
      commitProject({ ...projectRef.current })
      drawNow()
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      draftRef.current = null
      commitProject({ ...projectRef.current })
      drawNow()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent) => {
      const p = projectRef.current
      const asset = p.assets?.[selectedIndexRef.current]
      if (!asset) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.04 : 1 / 1.04
      asset.scale = clamp((asset.scale ?? 1) * factor, 0.05, 20)
      markDraft(asset)
      commitProject({ ...p })
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [commitProject, markDraft])

  // ------------------------------------------------------------------
  // Keyframe operations
  // ------------------------------------------------------------------
  const addOrUpdateKeyframe = useCallback(() => {
    const p = projectRef.current
    const asset = p.assets?.[selectedIndexRef.current]
    if (!asset) return
    const t = Math.round(clamp(timeRef.current, 0, getDuration(p, motionRef.current)) * 10000) / 10000
    asset.keyframes = asset.keyframes ?? []
    const near = findNearKeyframe(asset, t, tol)
    const x = asset.x ?? 0.5
    const y = asset.y ?? 0
    const scale = asset.scale ?? 1
    const tilt = asset.tilt ?? 0
    if (near) {
      near.time = t
      near.x = x
      near.y = y
      near.scale = scale
      near.tilt = tilt
    } else {
      asset.keyframes.push({ time: t, x, y, scale, tilt })
    }
    asset.keyframes.sort((a, b) => a.time - b.time)
    draftRef.current = null
    commitProject({ ...p })
    log(`[keyframe] ${near ? '更新' : '追加'}: ${asset.name} t=${t.toFixed(2)}s x=${x.toFixed(3)} y=${y.toFixed(1)} scale=${scale.toFixed(3)} tilt=${tilt.toFixed(2)}`)
  }, [commitProject, log, tol])

  const deleteKeyframe = useCallback(() => {
    const p = projectRef.current
    const asset = p.assets?.[selectedIndexRef.current]
    if (!asset?.keyframes?.length) return
    const near = findNearKeyframe(asset, timeRef.current, tol)
    if (!near) {
      log('現在位置にキーフレームはありません')
      return
    }
    asset.keyframes = asset.keyframes.filter((k) => k !== near)
    draftRef.current = null
    syncSelectedToEvaluated(timeRef.current)
    commitProject({ ...p })
    log(`[keyframe] 削除: ${asset.name} t=${near.time.toFixed(2)}s`)
  }, [commitProject, log, syncSelectedToEvaluated, tol])

  const jumpKeyframe = useCallback(
    (dir: -1 | 1) => {
      const p = projectRef.current
      const asset = p.assets?.[selectedIndexRef.current]
      if (!asset?.keyframes?.length) return
      const sorted = [...asset.keyframes].sort((a, b) => a.time - b.time)
      const cur = timeRef.current
      const target = dir < 0 ? [...sorted].reverse().find((k) => k.time < cur - tol) : sorted.find((k) => k.time > cur + tol)
      if (target) seekTo(target.time)
    },
    [seekTo, tol],
  )

  // ------------------------------------------------------------------
  // Keyboard shortcuts
  // ------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.ctrlKey || e.metaKey) return
      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault()
        const step = e.shiftKey ? 1 : 1 / fps
        seekTo(timeRef.current - step)
      } else if (e.code === 'ArrowRight') {
        e.preventDefault()
        const step = e.shiftKey ? 1 : 1 / fps
        seekTo(timeRef.current + step)
      } else if (e.code === 'KeyK') {
        e.preventDefault()
        addOrUpdateKeyframe()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, seekTo, fps, addOrUpdateKeyframe])

  // ------------------------------------------------------------------
  // Project import / export, local files
  // ------------------------------------------------------------------
  const exportProject = () => {
    const clone: ProjectConfig = JSON.parse(JSON.stringify(projectRef.current)) as ProjectConfig
    if (clone.assets) clone.assets = clone.assets.map((a) => ({ ...a, sourceFile: null }))
    const blob = new Blob([JSON.stringify(clone, null, 2)], { type: 'application/json' })
    downloadBlob(blob, 'project.json')
    log('project.json をエクスポートしました')
  }

  const importProjectText = useCallback(
    (text: string, name: string) => {
      try {
        const obj = JSON.parse(text) as ProjectConfig
        if (!obj || typeof obj !== 'object') throw new Error('JSON オブジェクトではありません')
        if (!Array.isArray(obj.assets)) obj.assets = []
        if (!obj.output) obj.output = { width: 1280, height: 720, fps: 30, crf: 20, preset: 'fast' }
        if (!obj.background) obj.background = { r: 248, g: 233, b: 143 }
        const usesDemoMotion = obj.assets.some((a) => a.name.startsWith('demo_'))
        setMotion(usesDemoMotion ? (JSON.parse(JSON.stringify(DEMO_MOTION)) as MotionData) : null)
        setProject(obj)
        setSelectedIndex(0)
        selectedIndexRef.current = 0
        draftRef.current = null
        timeRef.current = 0
        setTime(0)
        log(`project.json を読み込みました: ${name}（画像素材は「画像追加」で割り当ててください）`)
      } catch (err) {
        setStatus(`project.json の読み込みに失敗: ${(err as Error).message}`)
      }
    },
    [log],
  )

  const addImageFiles = useCallback(
    async (files: File[], replaceSelected = false) => {
      const p = projectRef.current
      p.assets = p.assets ?? []
      let changed = 0
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue
        const name = file.name.replace(/\.[^.]+$/, '')
        try {
          const url = URL.createObjectURL(file)
          const img = await loadImage(url)
          if (replaceSelected) {
            const asset = p.assets[selectedIndexRef.current]
            if (!asset) continue
            const targetName = asset.layers && asset.layers.length > 0 ? asset.layers[0].name : asset.name
            imagesRef.current.set(targetName, img)
            changed++
          } else {
            imagesRef.current.set(name, img)
            const existing = p.assets.find((a) => a.name === name)
            if (!existing) {
              p.assets.push({ name, role: 'static', scale: 1.0, x: 0.5, y: 0, keyframes: [] })
            }
            changed++
          }
        } catch (err) {
          log(`画像の読み込みに失敗: ${file.name} (${(err as Error).message})`)
        }
      }
      if (changed > 0) {
        setImagesVersion((v) => v + 1)
        commitProject({ ...p })
        log(replaceSelected ? `画像を差し替えました (${changed})` : `画像を追加しました (${changed})`)
      }
    },
    [commitProject, log],
  )

  const setAudioFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('audio/') && !/\.(wav|mp3|m4a|aac|ogg|flac)$/i.test(file.name)) return
      const url = URL.createObjectURL(file)
      const audio = new Audio(url)
      audio.preload = 'auto'
      audio.volume = volume
      audio.muted = muted
      audioElRef.current?.pause()
      audioElRef.current = audio
      setAudioSource('file')
      audioSourceRef.current = 'file'
      setAudioName(file.name)
      setAudioTick((v) => v + 1)
      setProject((p) => ({ ...p, audio: file.name }))
      log(`音源を読み込みました: ${file.name}`)
    },
    [muted, volume, log],
  )

  const useDemoAudio = () => {
    audioElRef.current?.pause()
    setAudioSource('demo')
    audioSourceRef.current = 'demo'
    setAudioName('デモリズム音源（Web Audio）')
    setAudioTick((v) => v + 1)
    log('デモ音源（Web Audio リズム）に切り替えました')
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files)
    const images = files.filter((f) => f.type.startsWith('image/'))
    const audio = files.find((f) => f.type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|ogg|flac)$/i.test(f.name))
    const json = files.find((f) => f.name.toLowerCase().endsWith('.json'))
    if (images.length) void addImageFiles(images, false)
    if (audio) setAudioFile(audio)
    if (json) void json.text().then((t) => importProjectText(t, json.name))
  }

  const runExport = async () => {
    if (exporting) return
    setExporting(true)
    setExportText('エンコード準備中...')
    log('MP4 書き出しを開始...')
    try {
      const result = await exportMp4({
        project: projectRef.current,
        motion: motionRef.current,
        images: imagesRef.current,
        onProgress: (done, total) => setExportText(`エンコード中 ${done}/${total} フレーム (${((done / total) * 100).toFixed(0)}%)`),
      })
      downloadBlob(result.blob, 'override_mv_web.mp4')
      setExportText(`完了: ${result.width}x${result.height} / ${result.frames} frames / ${(result.blob.size / 1024).toFixed(0)} KB / ${result.codec}`)
      log(`MP4 を書き出しました: ${result.width}x${result.height}, ${result.frames} frames, ${(result.blob.size / 1024).toFixed(0)} KB`)
    } catch (err) {
      setExportText(`失敗: ${(err as Error).message}`)
      log(`MP4 書き出し失敗: ${(err as Error).message}`)
    } finally {
      setExporting(false)
    }
  }

  // ------------------------------------------------------------------
  // Derived values for UI
  // ------------------------------------------------------------------
  const selectedKeys = useMemo(
    () => (selected?.keyframes ? [...selected.keyframes].sort((a, b) => a.time - b.time) : []),
    [selected, project],
  )
  const durationSafe = Math.max(0.01, duration)

  const numberField = (label: string, value: number, step: number, onChange: (v: number) => void, min?: number, max?: number) => (
    <label className="flex items-center gap-2 text-xs text-slate-300">
      <span className="w-20 shrink-0 text-slate-400">{label}</span>
      <input
        type="range"
        min={min ?? (step < 1 ? -2 : -200)}
        max={max ?? (step < 1 ? 2 : 200)}
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1 flex-1 accent-amber-400"
      />
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? Number(value.toFixed(4)) : 0}
        onChange={(e) => onChange(parseNumber(e.target.value, value))}
        className="w-20 rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-right text-xs text-slate-100"
      />
    </label>
  )

  return (
    <div
      className="min-h-screen bg-[#17181d] text-slate-200"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      {/* Header */}
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-700/70 bg-[#22242c] px-4 py-2">
        <div className="mr-2">
          <span className="text-base font-bold text-amber-300">OverrideMv Web</span>
          <span className="ml-2 text-[11px] text-slate-400">ブラウザだけで動くローカル MV メーカー</span>
        </div>
        <button className="rounded bg-slate-700 px-2.5 py-1 text-xs hover:bg-slate-600" onClick={() => fileInputImportProject.current?.click()}>project.json 読込</button>
        <button className="rounded bg-slate-700 px-2.5 py-1 text-xs hover:bg-slate-600" onClick={exportProject}>project.json 保存</button>
        <button className="rounded bg-slate-700 px-2.5 py-1 text-xs hover:bg-slate-600" onClick={() => fileInputAddImages.current?.click()}>画像追加</button>
        <button className="rounded bg-slate-700 px-2.5 py-1 text-xs hover:bg-slate-600" onClick={() => fileInputAudio.current?.click()}>音源読込</button>
        <button
          className="rounded bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-900 hover:bg-amber-300 disabled:opacity-40"
          onClick={runExport}
          disabled={exporting || imagesRef.current.size === 0}
        >
          {exporting ? '書き出し中...' : 'MP4 書き出し'}
        </button>
        <button className="ml-auto rounded border border-amber-400/60 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-400/10" onClick={() => setModalOpen(true)}>
          デスクトップ版 / CLI自動化版（4K・背景自動透過対応）
        </button>
      </header>

      <input ref={fileInputImportProject} type="file" accept=".json,application/json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) importProjectText(await f.text(), f.name); e.target.value = '' }} />
      <input ref={fileInputAddImages} type="file" accept="image/png,image/jpeg,image/webp,image/*" multiple className="hidden" onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) void addImageFiles(fs, false); e.target.value = '' }} />
      <input ref={fileInputReplaceImage} type="file" accept="image/png,image/jpeg,image/webp,image/*" className="hidden" onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) void addImageFiles(fs, true); e.target.value = '' }} />
      <input ref={fileInputAudio} type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setAudioFile(f); e.target.value = '' }} />

      {/* Main */}
      <div className="grid grid-cols-1 gap-0 lg:grid-cols-[270px_minmax(0,1fr)_330px]">
        {/* Left: layers */}
        <aside className="border-b border-slate-700/70 bg-[#20222a] p-2 lg:border-b-0 lg:border-r">
          <div className="mb-1 text-xs font-bold text-amber-300">素材（レイヤー）</div>
          <div className="max-h-[300px] space-y-1 overflow-y-auto pr-1 lg:max-h-[520px]">
            {assets.map((a, i) => (
              <div
                key={`${a.name}-${i}`}
                onClick={() => selectAsset(i)}
                className={`cursor-pointer rounded border px-2 py-1.5 ${i === selectedIndex ? 'border-amber-400/80 bg-slate-700/60' : 'border-slate-700 bg-slate-800/40 hover:bg-slate-800'}`}
              >
                <div className="flex items-center gap-2">
                  <button
                    className={`rounded px-1 text-[11px] ${a.hidden ? 'bg-slate-700 text-slate-500' : 'bg-amber-400 text-slate-900'}`}
                    title="表示 / 非表示（プレビュー）"
                    onClick={(e) => { e.stopPropagation(); a.hidden = !a.hidden; commitProject({ ...projectRef.current }) }}
                  >👁</button>
                  <button
                    className={`rounded px-1 text-[11px] ${a.solo ? 'bg-amber-400 text-slate-900' : 'bg-slate-700 text-slate-400'}`}
                    title="ソロ表示（プレビュー）"
                    onClick={(e) => { e.stopPropagation(); a.solo = !a.solo; commitProject({ ...projectRef.current }) }}
                  >S</button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold">{a.name}</div>
                    <div className="text-[10px] text-slate-400">{a.role ?? 'static'} / pose {a.pose ?? '-'} / keys {a.keyframes?.length ?? 0}</div>
                  </div>
                </div>
              </div>
            ))}
            {assets.length === 0 && <div className="text-xs text-slate-400">画像を追加してください</div>}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
            <button className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600" onClick={() => fileInputAddImages.current?.click()}>画像を追加</button>
            <button className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600" onClick={() => fileInputReplaceImage.current?.click()}>選択素材を差し替え</button>
            <button className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600" onClick={() => { const a = projectRef.current.assets?.[selectedIndexRef.current]; if (a) { a.hidden = false; a.solo = false; commitProject({ ...projectRef.current }) } }}>表示・ソロ解除</button>
            <button className="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600" onClick={() => { const p = projectRef.current; const i = selectedIndexRef.current; const a = p.assets?.[i]; if (!a) return; const copy: AssetConfig = { ...JSON.parse(JSON.stringify(a)), name: `${a.name}_copy` }; p.assets?.splice(i + 1, 0, copy); selectAsset(i + 1); commitProject({ ...p }) }}>複製</button>
          </div>
          <div className="mt-2 text-[10px] leading-relaxed text-slate-500">
            画像・音声・project.json はドラッグ＆ドロップでも読み込めます。すべてローカル処理（サーバー送信なし）。
          </div>
        </aside>

        {/* Center: preview + timeline */}
        <main className="min-w-0 bg-[#14151a] p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <label className="flex cursor-pointer items-center gap-1 rounded bg-slate-800 px-2 py-1">
              <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} className="accent-amber-400" />
              ガイド表示
            </label>
            <label className="flex items-center gap-1 text-slate-400">
              キー補間
              <select
                value={isEaseInOut(project.keyframeEasing) ? 'easeInOut' : 'linear'}
                onChange={(e) => { draftRef.current = null; commitProject({ ...projectRef.current, keyframeEasing: e.target.value }) }}
                className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-slate-100"
              >
                <option value="linear">linear（等速）</option>
                <option value="easeInOut">easeInOut（滑らか）</option>
              </select>
            </label>
            <span className="text-slate-400">出力: {project.output?.width ?? 1280}×{project.output?.height ?? 720} @ {fps}fps</span>
            {webCodecsSupported() ? <span className="text-emerald-400">WebCodecs 対応</span> : <span className="text-red-400">WebCodecs 非対応（Chrome/Edge 推奨）</span>}
            <span className="ml-auto text-slate-400">duration {duration.toFixed(3)}s / {Math.round(duration * fps)} frames</span>
          </div>

          <div className="flex justify-center">
            <div className="w-full max-w-[960px] overflow-hidden rounded border border-slate-700 bg-black shadow-lg">
              <canvas
                ref={canvasRef}
                width={PREVIEW_W}
                height={PREVIEW_H}
                className="block h-auto w-full cursor-crosshair touch-none"
                onPointerDown={handlePointerDown}
              />
            </div>
          </div>

          {/* Timeline */}
          <div className="mx-auto mt-3 w-full max-w-[960px] rounded border border-slate-700/70 bg-[#20222a] p-3">
            <div className="flex items-center gap-2">
              <button className="rounded bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-900 hover:bg-amber-300" onClick={togglePlay}>
                {playing ? '停止 (Space)' : '再生 (Space)'}
              </button>
              <input
                type="range"
                min={0}
                max={durationSafe}
                step={1 / (fps * 4)}
                value={Math.min(time, durationSafe)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="h-1 flex-1 accent-amber-400"
              />
              <span className="w-14 text-right font-mono text-xs text-slate-300">{time.toFixed(2)}s</span>
              <span className="w-24 text-right font-mono text-xs text-slate-400">f {Math.round(time * fps)}/{Math.round(duration * fps)}</span>
            </div>
            {/* Keyframe markers */}
            <div className="relative mx-1 mt-2 h-5 select-none border-b border-slate-700/60">
              {selectedKeys.map((k, i) => {
                const cur = Math.abs(k.time - time) <= tol
                return (
                  <button
                    key={`${k.time}-${i}`}
                    className={`absolute top-0 -translate-x-1/2 text-[13px] leading-none ${cur ? 'text-white' : 'text-amber-400'} hover:scale-125`}
                    style={{ left: `${(clamp(k.time / durationSafe, 0, 1) * 100).toFixed(3)}%` }}
                    title={`キーフレーム ${k.time.toFixed(2)}s（クリックで移動）`}
                    onClick={() => seekTo(k.time)}
                  >
                    ◆
                  </button>
                )
              })}
              <div className="pointer-events-none absolute top-0 h-5 w-px bg-red-400/80" style={{ left: `${(clamp(time / durationSafe, 0, 1) * 100).toFixed(3)}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <button className="rounded bg-slate-700 px-2.5 py-1 font-semibold text-amber-200 hover:bg-slate-600" onClick={addOrUpdateKeyframe}>◆ キー追加 / 更新（位置確定） <span className="text-slate-400">K</span></button>
              <button className="rounded bg-slate-700 px-2.5 py-1 hover:bg-slate-600" onClick={deleteKeyframe}>キー削除</button>
              <button className="rounded bg-slate-700 px-2.5 py-1 hover:bg-slate-600" onClick={() => jumpKeyframe(-1)}>◀ 前キー</button>
              <button className="rounded bg-slate-700 px-2.5 py-1 hover:bg-slate-600" onClick={() => jumpKeyframe(1)}>次キー ▶</button>
              <span className="ml-1 text-slate-400">キー {selectedKeys.length} 個 / 補間 {isEaseInOut(project.keyframeEasing) ? 'easeInOut' : 'linear'}</span>
              <button className="ml-auto rounded bg-slate-700 px-2.5 py-1 hover:bg-slate-600" onClick={useDemoAudio}>デモ音源</button>
              <button className="rounded bg-slate-700 px-2.5 py-1 hover:bg-slate-600" onClick={() => { setMuted((m) => !m); setAudioTick((v) => v + 1) }}>{muted ? 'ミュート解除' : 'ミュート'}</button>
              <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-20 accent-amber-400" title="音量" />
              <span className="text-slate-400">♪ {audioName}</span>
            </div>
            <div className="mt-1 text-[10px] text-slate-500">
              ドラッグ: 選択レイヤー移動 / Shift+ドラッグ: 回転軸 / ホイール: 拡縮 / Space: 再生 / ←→: 1フレーム / Shift+←→: 1秒 / K: キー確定
            </div>
          </div>
        </main>

        {/* Right: properties */}
        <aside className="border-t border-slate-700/70 bg-[#20222a] p-3 lg:border-l lg:border-t-0">
          <div className="mb-2 text-xs font-bold text-amber-300">選択レイヤー: {selected?.name ?? 'なし'}</div>
          {selected ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="w-20">role</span>
                <select
                  value={(selected.role ?? 'static').toLowerCase() === 'armleft' ? 'armLeft' : (selected.role ?? 'static').toLowerCase() === 'armright' ? 'armRight' : (selected.role ?? 'static').toLowerCase()}
                  onChange={(e) => patchSelected({ role: e.target.value })}
                  className="flex-1 rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-slate-100"
                >
                  <option value="body">body</option>
                  <option value="armLeft">armLeft</option>
                  <option value="armRight">armRight</option>
                  <option value="static">static</option>
                </select>
                <span>pose</span>
                <input
                  type="number"
                  value={selected.pose ?? ''}
                  placeholder="-"
                  onChange={(e) => patchSelected({ pose: e.target.value === '' ? null : Number(e.target.value) })}
                  className="w-14 rounded border border-slate-600 bg-slate-800 px-1 py-0.5 text-right text-slate-100"
                />
              </div>
              {numberField('x（中心）', selected.x ?? 0.5, 0.005, (v) => patchSelected({ x: v }), -1, 2)}
              {numberField('y（上端）', selected.y ?? 0, 1, (v) => patchSelected({ y: v }), -600, 900)}
              {numberField('scale', selected.scale ?? 1, 0.01, (v) => patchSelected({ scale: Math.max(0.05, v) }), 0.05, 4)}
              {numberField('tilt（度）', selected.tilt ?? 0, 0.5, (v) => patchSelected({ tilt: v }), -45, 45)}
              {numberField('follow', selected.follow ?? 0, 0.01, (v) => patchSelected({ follow: v }), 0, 1.5)}
              {numberField('shiftX', selected.shiftX ?? 0, 0.5, (v) => patchSelected({ shiftX: v }), -100, 100)}
              {numberField('shiftY', selected.shiftY ?? 0, 0.5, (v) => patchSelected({ shiftY: v }), -100, 100)}
              {numberField('pivotX', selected.pivotX ?? 0.5, 0.005, (v) => patchSelected({ pivotX: v }), 0, 1)}
              {numberField('pivotY', selected.pivotY ?? 1, 0.005, (v) => patchSelected({ pivotY: v }), 0, 1)}
              <div className="text-[11px] text-slate-400">
                baseScale: {defaultAssetScale(selected).toFixed(3)} / キーフレーム {selectedKeys.length} 個
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-slate-700/60 bg-slate-900/40 p-1">
                {selectedKeys.map((k, idx) => (
                  <div key={idx} className="flex items-center gap-1 text-[10px] text-slate-300">
                    <button className="rounded bg-slate-700 px-1 hover:bg-slate-600" onClick={() => seekTo(k.time)}>t={k.time.toFixed(2)}s</button>
                    <span className="flex-1 truncate font-mono text-slate-400">x {k.x?.toFixed(2) ?? '-'} y {k.y?.toFixed(0) ?? '-'} s {k.scale?.toFixed(2) ?? '-'} t {k.tilt?.toFixed(1) ?? '-'}</span>
                    <button className="rounded bg-red-900/60 px-1 text-red-200 hover:bg-red-800" onClick={() => { selected.keyframes = (selected.keyframes ?? []).filter((x) => x !== k); draftRef.current = null; commitProject({ ...projectRef.current }) }}>×</button>
                  </div>
                ))}
                {selectedKeys.length === 0 && <div className="text-[10px] text-slate-500">キーフレームなし（基本パラメータで固定）</div>}
              </div>
              <button
                className="w-full rounded bg-slate-700 px-2 py-1 text-[11px] hover:bg-slate-600"
                onClick={() => { previewBaseToDraft(selected); log('基本パラメータを下書きに反映しました。K で確定。') }}
              >
                基本パラメータをプレビューに反映（下書き）
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-400">レイヤーを選択してください</div>
          )}

          <div className="mt-4 border-t border-slate-700/60 pt-3 text-xs">
            <div className="mb-1 font-bold text-amber-300">出力設定</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['width', 'height', 'fps', 'crf'] as const).map((key) => (
                <label key={key} className="flex items-center gap-1 text-slate-400">
                  <span className="w-10">{key}</span>
                  <input
                    type="number"
                    value={project.output?.[key] ?? (key === 'width' ? 1280 : key === 'height' ? 720 : key === 'fps' ? 30 : 20)}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      commitProject({ ...projectRef.current, output: { ...(projectRef.current.output ?? {}), [key]: Number.isFinite(v) ? v : 0 } })
                    }}
                    className="w-full rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-right text-slate-100"
                  />
                </label>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2 text-slate-400">
              <span>背景</span>
              <input
                type="color"
                value={`#${[project.background?.r ?? 248, project.background?.g ?? 233, project.background?.b ?? 143].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`}
                onChange={(e) => {
                  const hex = e.target.value
                  commitProject({ ...projectRef.current, background: { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) } })
                }}
                className="h-6 w-10 cursor-pointer rounded border border-slate-600 bg-transparent"
              />
              <span className="font-mono text-[11px]">{`rgb(${project.background?.r ?? 248},${project.background?.g ?? 233},${project.background?.b ?? 143})`}</span>
            </div>
            <div className="mt-2 text-[10px] leading-relaxed text-slate-500">
              書き出しはブラウザ内で H.264 / MP4 を生成（最大 1920×1080・無音）。対応ブラウザ: Chrome / Edge（WebCodecs）。
            </div>
          </div>

          {exportText && (
            <div className="mt-3 rounded border border-amber-400/40 bg-amber-400/10 p-2 text-[11px] text-amber-200">{exportText}</div>
          )}
        </aside>
      </div>

      {/* Footer log */}
      <footer className="border-t border-slate-700/70 bg-[#191b20] px-4 py-2 text-[11px]">
        <div className="text-amber-300">{status}</div>
        <div className="mt-1 max-h-20 overflow-y-auto font-mono text-[10px] leading-relaxed text-slate-400">
          {logLines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      </footer>

      {/* Desktop / CLI info modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setModalOpen(false)}>
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-amber-400/50 bg-[#22242c] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-amber-300">デスクトップ版 / CLI 自動化版</h2>
              <button className="rounded bg-slate-700 px-2 py-1 text-xs hover:bg-slate-600" onClick={() => setModalOpen(false)}>閉じる</button>
            </div>
            <div className="space-y-3 text-sm leading-relaxed text-slate-300">
              <p>
                ブラウザ版は手軽な確認・簡易書き出し向けです。本番の <b>4K / 60fps 書き出し</b>、<b>白背景の自動透過（prep）</b>、
                <b>リファレンス動画の自動解析（analyze）</b>、<b>フル解像度の MP4（yuv420p / H.264 High）</b> は
                デスクトップ版 / CLI 版を使ってください。
              </p>
              <div>
                <div className="font-semibold text-amber-200">GUI（Windows / WPF）</div>
                <pre className="mt-1 overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-300">{`cd C:\\Users\\ibuki\\OverrideMvStudio
dotnet run`}</pre>
              </div>
              <div>
                <div className="font-semibold text-amber-200">CLI 自動化（ヘッドレス）</div>
                <pre className="mt-1 overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-300">{`cd C:\\Users\\ibuki\\OverrideMvStudio
dotnet run --project Engine -- --project C:\\path\\to\\project.json --step all --out C:\\path\\to\\output.mp4
# 部分レンダリング + JSON 進捗
dotnet run --project Engine -- --project project.json --step render --start 0 --duration 5 --width 1920 --height 1080 --fps 30 --crf 20 --out preview.mp4 --json-progress`}</pre>
              </div>
              <p>
                <code>project.json</code> はこの Web 版と完全互換です。ここでエクスポートした JSON をデスクトップ版 / CLI に渡して
                4K 書き出しできます。Python サンプルは <code>OverrideMvStudio\\automation\\generate_mv_sample.py</code>、
                スキーマは <code>automation\\project.schema.json</code> を参照してください。
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  function previewBaseToDraft(asset: AssetConfig) {
    if (hasKeyframes(asset)) {
      draftRef.current = {
        layer: asset,
        values: { x: asset.x ?? 0.5, y: asset.y ?? 0, scale: asset.scale ?? 1, tilt: asset.tilt ?? 0 },
      }
      commitProject({ ...projectRef.current })
    }
  }
}
