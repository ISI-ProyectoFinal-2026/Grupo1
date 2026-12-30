import { prepareImage } from '@/lib/prepare-image'
import { getPresignedUrl, uploadToR2, type UploadContentType } from '@/services/uploads.service'

// prepara la foto, la sube a R2 y devuelve su URL pública
export async function uploadImage(file: File): Promise<string> {
  const image = await prepareImage(file)
  const presign = await getPresignedUrl(image.name, image.type as UploadContentType, image.size)
  await uploadToR2(presign.uploadUrl, image)
  return presign.publicUrl
}
