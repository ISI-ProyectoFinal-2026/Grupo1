// lado mayor de la foto que se sube, en píxeles
export const MAX_SIDE = 2048
const JPEG_QUALITY = 0.85

const DECODE_ERROR = 'No pudimos leer la imagen. Probá con otra foto.'

async function decode(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    throw new Error(DECODE_ERROR)
  }
  return image
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(DECODE_ERROR))),
      'image/jpeg',
      JPEG_QUALITY
    )
  })
}

// Achica la foto y la vuelve a generar: el archivo nuevo no lleva ubicación ni otros datos ocultos.
// Si falla, no se sube la original.
export async function prepareImage(file: File): Promise<File> {
  const url = URL.createObjectURL(file)
  try {
    const image = await decode(url)
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))

    const context = canvas.getContext('2d')
    if (!context) throw new Error(DECODE_ERROR)
    // JPEG no tiene transparencia: fondo blanco
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    const blob = await toJpeg(canvas)
    const name = `${file.name.replace(/\.[^.]+$/, '')}.jpg`
    return new File([blob], name, { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(url)
  }
}
