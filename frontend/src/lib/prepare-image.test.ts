import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_SIDE, prepareImage } from '@/lib/prepare-image'

// jsdom no tiene canvas ni decodifica imágenes: se simulan los dos
const drawImage = vi.fn()
const context = { fillStyle: '', imageSmoothingQuality: 'low', fillRect: vi.fn(), drawImage }
let toBlob: ReturnType<typeof vi.spyOn>

function stubImage(width: number, height: number, decode = vi.fn().mockResolvedValue(undefined)) {
  class FakeImage {
    src = ''
    naturalWidth = width
    naturalHeight = height
    decode = decode
  }
  vi.stubGlobal('Image', FakeImage)
}

const photo = (name = 'foto.png', type = 'image/png') => new File(['original'], name, { type })
const drawnSize = () => drawImage.mock.calls[0].slice(3)

describe('prepareImage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    URL.createObjectURL = vi.fn(() => 'blob:foto')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback, type) => callback(new Blob(['nueva'], { type })))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    ['horizontal', 4000, 3000, 2048, 1536],
    ['vertical', 3000, 4000, 1536, 2048],
  ])('achica una foto %s sin deformarla', async (_name, width, height, newWidth, newHeight) => {
    stubImage(width, height)
    await prepareImage(photo())
    expect(drawnSize()).toEqual([newWidth, newHeight])
  })

  it('no agranda una foto chica', async () => {
    stubImage(MAX_SIDE, 900)
    await prepareImage(photo())
    expect(drawnSize()).toEqual([MAX_SIDE, 900])
  })

  it('devuelve un JPEG nuevo, no el archivo original', async () => {
    stubImage(800, 600)
    const result = await prepareImage(photo('mi.perro.png'))
    expect(result.name).toBe('mi.perro.jpg')
    expect(result.type).toBe('image/jpeg')
    expect(result.size).toBe('nueva'.length)
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85)
  })

  it('si no puede leer la foto avisa y no devuelve la original', async () => {
    stubImage(0, 0, vi.fn().mockRejectedValue(new Error('EncodingError')))
    await expect(prepareImage(photo())).rejects.toThrow('No pudimos leer la imagen. Probá con otra foto.')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:foto')
  })

  it('si el navegador no puede generar el JPEG también avisa', async () => {
    stubImage(800, 600)
    toBlob.mockImplementation(((callback: BlobCallback) => callback(null)) as never)
    await expect(prepareImage(photo())).rejects.toThrow('No pudimos leer la imagen')
  })
})
