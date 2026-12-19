import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_IMAGE_OPTIMIZATION,
  PRODUCT_LOGO_OPTIMIZATION,
  computeTargetDimensions,
  optimizeImageFile,
  toWebpFilename,
  type DecodedImageSource,
  type ImageOptimizerDeps,
} from '../src/pages/landing-page/image-optimizer'

function makeFakeSource(width: number, height: number): { source: DecodedImageSource; released: () => boolean } {
  let isReleased = false
  return {
    source: {
      width,
      height,
      drawTo: () => {},
      release: () => {
        isReleased = true
      },
    },
    released: () => isReleased,
  }
}

function makeWebpBlob(sizeBytes: number): Blob {
  return new Blob([new Uint8Array(sizeBytes)], { type: 'image/webp' })
}

describe('image-optimizer (WebP adaptif 700px & <= 80 KB)', () => {
  it('computeTargetDimensions mempertahankan rasio dan tidak pernah upscale gambar kecil', () => {
    expect(computeTargetDimensions(1250, 1250, 700)).toEqual({ width: 700, height: 700, resized: true })
    expect(computeTargetDimensions(1400, 2800, 700)).toEqual({ width: 700, height: 1400, resized: true })
    expect(computeTargetDimensions(500, 800, 700)).toEqual({ width: 500, height: 800, resized: false })
    expect(computeTargetDimensions(1250, 1250, null)).toEqual({ width: 1250, height: 1250, resized: false })
  })

  it('toWebpFilename menormalkan ekstensi output ke .webp', () => {
    expect(toWebpFilename('Banner Promo.png')).toBe('Banner Promo.webp')
    expect(toWebpFilename('Hotel Novotel.JPG')).toBe('Hotel Novotel.webp')
    expect(toWebpFilename('tanpa-ekstensi')).toBe('tanpa-ekstensi.webp')
  })

  it('mengubah PNG 1250x1250 (2 MB) menjadi WebP 700x700 dengan kualitas adaptif <= 80 KB', async () => {
    const rawPng = new File([new Uint8Array(2 * 1024 * 1024)], 'Poster Kelas.png', { type: 'image/png' })
    const { source, released } = makeFakeSource(1250, 1250)
    const qualitiesTried: number[] = []

    // Simulasikan ukuran output yang bergantung pada kualitas (0.84 -> 110 KB, 0.70 -> 72 KB, 0.55 -> 50 KB)
    const deps: ImageOptimizerDeps = {
      decode: vi.fn(async () => source),
      encodeWebp: vi.fn(async (_src, w, h, q) => {
        expect(w).toBe(700)
        expect(h).toBe(700)
        qualitiesTried.push(q)
        const bytes = Math.round(50_000 + ((q - 0.55) / (0.84 - 0.55)) * 60_000)
        return makeWebpBlob(bytes)
      }),
      isGenuineWebp: vi.fn(async () => false),
    }

    const res = await optimizeImageFile(rawPng, DEFAULT_IMAGE_OPTIMIZATION, deps)
    expect(released()).toBe(true)
    expect(res.optimized).toBe(true)
    expect(res.file.name).toBe('Poster Kelas.webp')
    expect(res.file.type).toBe('image/webp')
    expect(res.width).toBe(700)
    expect(res.height).toBe(700)
    expect(res.finalBytes).toBeLessThanOrEqual(80 * 1024)
    expect(res.finalBytes).toBeGreaterThan(75 * 1024) // Memilih kualitas tertinggi yang muat <= 80 KB
    expect(qualitiesTried.length).toBeGreaterThan(2)
  })

  it('berhenti di batas kualitas aman 0.55 agar poster panjang tidak buram meski sedikit di atas 80 KB', async () => {
    const tallPoster = new File([new Uint8Array(1_500_000)], 'LP Panjang.png', { type: 'image/png' })
    const { source } = makeFakeSource(1080, 3200)
    const qualitiesTried: number[] = []

    const deps: ImageOptimizerDeps = {
      decode: vi.fn(async () => source),
      encodeWebp: vi.fn(async (_src, _w, _h, q) => {
        qualitiesTried.push(q)
        // Bahkan di 0.55 masih 94 KB
        return makeWebpBlob(q <= 0.55 ? 94_000 : 140_000)
      }),
      isGenuineWebp: vi.fn(async () => false),
    }

    const res = await optimizeImageFile(tallPoster, DEFAULT_IMAGE_OPTIMIZATION, deps)
    expect(res.optimized).toBe(true)
    expect(res.finalBytes).toBe(94_000)
    expect(qualitiesTried).toEqual([0.84, 0.55])
  })

  it('melewati GIF animasi & mode nonaktif tanpa mengubah file asli', async () => {
    const gif = new File([new Uint8Array(50_000)], 'animasi.gif', { type: 'image/gif' })
    const decodeSpy = vi.fn()
    const deps: ImageOptimizerDeps = {
      decode: decodeSpy,
      encodeWebp: vi.fn(),
      isGenuineWebp: vi.fn(async () => false),
    }

    const gifRes = await optimizeImageFile(gif, DEFAULT_IMAGE_OPTIMIZATION, deps)
    expect(gifRes.optimized).toBe(false)
    expect(gifRes.skippedReason).toBe('gif')
    expect(gifRes.file).toBe(gif)
    expect(decodeSpy).not.toHaveBeenCalled()

    const png = new File([new Uint8Array(200_000)], 'asli.png', { type: 'image/png' })
    const offRes = await optimizeImageFile(png, { enabled: false, maxWidth: 700, targetMaxBytes: 80 * 1024 }, deps)
    expect(offRes.optimized).toBe(false)
    expect(offRes.skippedReason).toBe('disabled')
    expect(offRes.file).toBe(png)
    expect(decodeSpy).not.toHaveBeenCalled()
  })

  it('mempertahankan file asli jika sudah WebP asli, tidak di-resize, dan hasil encode ulang lebih besar', async () => {
    const tinyWebp = new File([new Uint8Array(15_000)], 'logo.webp', { type: 'image/webp' })
    const { source } = makeFakeSource(400, 400)
    const deps: ImageOptimizerDeps = {
      decode: vi.fn(async () => source),
      encodeWebp: vi.fn(async () => makeWebpBlob(18_000)),
      isGenuineWebp: vi.fn(async () => true),
    }

    const res = await optimizeImageFile(tinyWebp, DEFAULT_IMAGE_OPTIMIZATION, deps)
    expect(res.optimized).toBe(false)
    expect(res.skippedReason).toBe('not_smaller')
    expect(res.file).toBe(tinyWebp)
  })

  it('PRODUCT_LOGO_OPTIMIZATION me-resize proporsional maks 200px (lebar & tinggi) dan mengompres ke WebP <= 25 KB', async () => {
    expect(computeTargetDimensions(1200, 1200, 200, 200)).toEqual({ width: 200, height: 200, resized: true })
    expect(computeTargetDimensions(400, 800, 200, 200)).toEqual({ width: 100, height: 200, resized: true })
    expect(computeTargetDimensions(160, 160, 200, 200)).toEqual({ width: 160, height: 160, resized: false })

    const rawLogo = new File([new Uint8Array(600_000)], 'Logo Besar.png', { type: 'image/png' })
    const { source, released } = makeFakeSource(1000, 500)
    const qualitiesTried: number[] = []

    const deps: ImageOptimizerDeps = {
      decode: vi.fn(async () => source),
      encodeWebp: vi.fn(async (_src, w, h, q) => {
        expect(w).toBe(200)
        expect(h).toBe(100)
        qualitiesTried.push(q)
        const bytes = Math.round(12_000 + ((q - 0.45) / (0.84 - 0.45)) * 28_000)
        return makeWebpBlob(bytes)
      }),
      isGenuineWebp: vi.fn(async () => false),
    }

    const res = await optimizeImageFile(rawLogo, PRODUCT_LOGO_OPTIMIZATION, deps)
    expect(released()).toBe(true)
    expect(res.optimized).toBe(true)
    expect(res.file.name).toBe('Logo Besar.webp')
    expect(res.file.type).toBe('image/webp')
    expect(res.width).toBe(200)
    expect(res.height).toBe(100)
    expect(res.finalBytes).toBeLessThanOrEqual(25 * 1024)
    expect(qualitiesTried.length).toBeGreaterThan(2)
  })
})
