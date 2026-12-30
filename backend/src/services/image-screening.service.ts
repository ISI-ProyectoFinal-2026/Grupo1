import { AppError } from "../errors/app-error";
import { NO_ANIMAL_DETECTED_MESSAGE } from "../constants/moderation";
import * as matchingService from "./matching.service";
import { isR2PublicUrl } from "./storage.service";

// fotos con animal confirmado al subirlas: URL → vencimiento
export const APPROVED_TTL_MS = 60 * 60 * 1000;
export const APPROVED_MAX_ENTRIES = 5000;
const approvedUntil = new Map<string, number>();

function isApproved(imageUrl: string): boolean {
  const expiresAt = approvedUntil.get(imageUrl);
  if (expiresAt === undefined) return false;
  if (expiresAt > Date.now()) return true;
  approvedUntil.delete(imageUrl);
  return false;
}

// análisis de la subida: siempre consulta a la IA y recuerda solo lo aprobado
export async function screenUploadedImage(imageUrl: string): Promise<matchingService.ImageAnalysisResult> {
  approvedUntil.delete(imageUrl);
  const result = await matchingService.analyzeImage(imageUrl);
  if (result === "animal" || result === "animal_low_quality") {
    if (approvedUntil.size >= APPROVED_MAX_ENTRIES) {
      approvedUntil.delete(approvedUntil.keys().next().value as string);
    }
    approvedUntil.set(imageUrl, Date.now() + APPROVED_TTL_MS);
  }
  return result;
}

// screening de reportes y mascotas: solo bucket R2 (evita SSRF)
export async function assertImageHasAnimal(imageUrl: string): Promise<void> {
  if (!isR2PublicUrl(imageUrl) || isApproved(imageUrl)) return;
  if ((await matchingService.analyzeImage(imageUrl)) === "no_animal") {
    throw new AppError(422, NO_ANIMAL_DETECTED_MESSAGE);
  }
}

export async function assertImagesHaveAnimals(imageUrls: string[]): Promise<void> {
  await Promise.all(imageUrls.map(assertImageHasAnimal));
}
