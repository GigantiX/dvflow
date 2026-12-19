import { detectImageType } from '@dvflow/shared'

export type ImageOptimizationOptions = {
  enabled: boolean
  /** Lebar maksimal dalam pixel; `null` berarti pertahankan resolusi asli. */
  maxWidth: number | null
  /** Tinggi maksimal dalam pixel (opsional); `null` berarti hanya batasi lebar. */
  maxHeight?: number | null
  /** Target batas atas ukuran file dalam byte; `null` berarti kualitas standar 82% tanpa batas KB. */
  targetMaxBytes: number | null
  /** Batas bawah kualitas WebP (default 0.55). */
  minQuality?: number
}

export const DEFAULT_IMAGE_OPTIMIZATION: ImageOptimizationOptions = {
  enabled: true,
  maxWidth: 700,
  targetMaxBytes: 80 * 1024,
}

/** Aturan khusus logo produk: resize proporsional maks. 200px & kompres lebih agresif ke WebP <= 25 KB. */
export const PRODUCT_LOGO_OPTIMIZATION: ImageOptimizationOptions = {
  enabled: true,
  maxWidth: 200,
  maxHeight: 200,
  targetMaxBytes: 25 * 1024,
  minQuality: 0.45,
}

export const IMAGE_MAX_WIDTH_PRESETS: Array<{ value: string; label: string; maxWidth: number | null }> = [
  { value: '500', label: '500px (Hemat)', maxWidth: 500 },
  { value: '700', label: '700px (HP Optimal)', maxWidth: 700 },
  { value: '1000', label: '1000px (HD)', maxWidth: 1000 },
  { value: 'original', label: 'Asli (Tanpa Resize)', maxWidth: null },
]

export const IMAGE_TARGET_SIZE_PRESETS: Array<{ value: string; label: string; targetMaxBytes: number | null }> = [
  { value: '80', label: '≤ 80 KB (LP Cepat)', targetMaxBytes: 80 * 1024 },
  { value: '150', label: '≤ 150 KB (Gambar Panjang)', targetMaxBytes: 150 * 1024 },
  { value: 'none', label: 'Kualitas 82% (Bebas KB)', targetMaxBytes: null },
]

export type OptimizedImageResult = {
  file: File
  originalBytes: number
  finalBytes: number
  width: number | null
  height: number | null
  optimized: boolean
  skippedReason?: 'disabled' | 'gif' | 'unsupported' | 'not_smaller'
}

export type DecodedImageSource = {
  width: number
  height: number
  drawTo: (ctx: CanvasRenderingContext2D, targetWidth: number, targetHeight: number) => void
  release: () => void
}

export type ImageOptimizerDeps = {
  decode: (file: File) => Promise<DecodedImageSource | null>
  encodeWebp: (source: DecodedImageSource, targetWidth: number, targetHeight: number, quality: number) => Promise<Blob | null>
  isGenuineWebp: (file: File) => Promise<boolean>
}

const INITIAL_TARGET_QUALITY = 0.84
const DEFAULT_FREE_QUALITY = 0.82
const MIN_SAFE_QUALITY = 0.55
const MAX_BINARY_SEARCH_STEPS = 5

/** Hitung dimensi target proporsional tanpa pernah memperbesar (upscale) gambar kecil. */
export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number | null,
  maxHeight: number | null = null,
): { width: number; height: number; resized: boolean } {
  const safeW = Math.max(1, Math.round(srcWidth))
  const safeH = Math.max(1, Math.round(srcHeight))
  const widthRatio = maxWidth !== null && maxWidth > 0 && safeW > maxWidth ? maxWidth / safeW : 1
  const heightRatio = maxHeight !== null && maxHeight > 0 && safeH > maxHeight ? maxHeight / safeH : 1
  const scale = Math.min(widthRatio, heightRatio)
  if (scale >= 1) {
    return { width: safeW, height: safeH, resized: false }
  }
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
    resized: true,
  }
}

export function toWebpFilename(filename: string): string {
  const trimmed = filename.trim() || 'image'
  const replaced = trimmed.replace(/\.[a-z0-9]+$/i, '')
  return `${replaced || 'image'}.webp`
}

async function defaultIsGenuineWebp(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, 16)
    const buffer = await slice.arrayBuffer()
    return detectImageType(new Uint8Array(buffer))?.contentType === 'image/webp'
  } catch {
    return false
  }
}

async function defaultDecodeImage(file: File): Promise<DecodedImageSource | null> {
  if (typeof window === 'undefined') return null

  if (typeof window.createImageBitmap === 'function') {
    try {
      const bitmap = await window.createImageBitmap(file)
      return {
        width: bitmap.width,
        height: bitmap.height,
        drawTo: (ctx, w, h) => {
          ctx.drawImage(bitmap, 0, 0, w, h)
        },
        release: () => {
          bitmap.close()
        },
      }
    } catch {
      // Lanjut fallback HTMLImageElement (mis. Safari tertentu / codec khusus)
    }
  }

  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Image === 'undefined') {
    return null
  }

  return new Promise((resolve) => {
    let objectUrl: string
    try {
      objectUrl = URL.createObjectURL(file)
    } catch {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        drawTo: (ctx, w, h) => {
          ctx.drawImage(img, 0, 0, w, h)
        },
        release: () => {
          URL.revokeObjectURL(objectUrl)
        },
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(null)
    }
    img.src = objectUrl
  })
}

async function defaultEncodeWebp(
  source: DecodedImageSource,
  targetWidth: number,
  targetHeight: number,
  quality: number,
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  source.drawTo(ctx, targetWidth, targetHeight)

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        resolve(blob)
      },
      'image/webp',
      quality,
    )
  })
}

const BROWSER_DEPS: ImageOptimizerDeps = {
  decode: defaultDecodeImage,
  encodeWebp: defaultEncodeWebp,
  isGenuineWebp: defaultIsGenuineWebp,
}

function isGifFile(file: File): boolean {
  return file.type.toLowerCase() === 'image/gif' || /\.gif$/i.test(file.name.trim())
}

/**
 * Resize proporsional + konversi ke WebP asli di browser dengan pencarian kualitas adaptif
 * agar mendekati target ukuran file (default 700px, <= 80 KB) tanpa pernah turun di bawah
 * kualitas aman 55% (anti teks buram).
 */
export async function optimizeImageFile(
  file: File,
  options: ImageOptimizationOptions = DEFAULT_IMAGE_OPTIMIZATION,
  deps: ImageOptimizerDeps = BROWSER_DEPS,
): Promise<OptimizedImageResult> {
  const originalBytes = file.size

  if (!options.enabled) {
    return {
      file,
      originalBytes,
      finalBytes: originalBytes,
      width: null,
      height: null,
      optimized: false,
      skippedReason: 'disabled',
    }
  }

  // Jangan konversi GIF agar animasi tidak hilang menjadi 1 frame statis.
  if (isGifFile(file)) {
    return {
      file,
      originalBytes,
      finalBytes: originalBytes,
      width: null,
      height: null,
      optimized: false,
      skippedReason: 'gif',
    }
  }

  const decoded = await deps.decode(file)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return {
      file,
      originalBytes,
      finalBytes: originalBytes,
      width: null,
      height: null,
      optimized: false,
      skippedReason: 'unsupported',
    }
  }

  try {
    const target = computeTargetDimensions(decoded.width, decoded.height, options.maxWidth, options.maxHeight ?? null)
    const minQuality = options.minQuality ?? MIN_SAFE_QUALITY
    const startQuality = options.targetMaxBytes === null ? DEFAULT_FREE_QUALITY : INITIAL_TARGET_QUALITY
    const firstBlob = await deps.encodeWebp(decoded, target.width, target.height, startQuality)

    if (!firstBlob || firstBlob.type !== 'image/webp') {
      return {
        file,
        originalBytes,
        finalBytes: originalBytes,
        width: decoded.width,
        height: decoded.height,
        optimized: false,
        skippedReason: 'unsupported',
      }
    }

    let bestBlob = firstBlob

    if (options.targetMaxBytes !== null && firstBlob.size > options.targetMaxBytes) {
      const floorBlob = await deps.encodeWebp(decoded, target.width, target.height, minQuality)
      if (floorBlob && floorBlob.type === 'image/webp') {
        if (floorBlob.size > options.targetMaxBytes) {
          // Berhenti di batas kualitas minimum agar detail logo tidak pecah.
          bestBlob = floorBlob
        } else {
          let lo = minQuality
          let hi = startQuality
          bestBlob = floorBlob
          for (let step = 0; step < MAX_BINARY_SEARCH_STEPS; step += 1) {
            const mid = Number(((lo + hi) / 2).toFixed(3))
            const cand = await deps.encodeWebp(decoded, target.width, target.height, mid)
            if (cand && cand.type === 'image/webp' && cand.size <= options.targetMaxBytes) {
              bestBlob = cand
              lo = mid
            } else {
              hi = mid
            }
          }
        }
      }
    }

    // Jika file sudah WebP asli, tidak di-resize, dan hasil encode ulang tidak lebih kecil -> pakai file asli.
    const genuineWebp = await deps.isGenuineWebp(file)
    if (!target.resized && genuineWebp && bestBlob.size >= originalBytes) {
      return {
        file,
        originalBytes,
        finalBytes: originalBytes,
        width: decoded.width,
        height: decoded.height,
        optimized: false,
        skippedReason: 'not_smaller',
      }
    }

    const optimizedFile = new File([bestBlob], toWebpFilename(file.name), {
      type: 'image/webp',
      lastModified: file.lastModified,
    })

    return {
      file: optimizedFile,
      originalBytes,
      finalBytes: optimizedFile.size,
      width: target.width,
      height: target.height,
      optimized: true,
    }
  } finally {
    decoded.release()
  }
}
