import { Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import * as storageService from "./storage.service";

type Db = Prisma.TransactionClient;

// solo fotos subidas por usuarios y flyers generados; demo/ y otras claves no se tocan
const UPLOAD_KEY = /^pets\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(?:jpg|png|webp)$/;
const FLYER_KEY = /^flyers\/report-(\d+)\.png$/;

// margen para una foto recién subida con el formulario todavía abierto
const UNUSED_IMAGE_GRACE_MS = 24 * 60 * 60 * 1000;
// domingos a las 4
const SWEEP_WEEKDAY = 0;
const SWEEP_HOUR = 4;

export interface ReleasedImages {
  urls: (string | null | undefined)[];
  // reportes eliminados: se borra también su flyer generado
  reportIds?: number[];
}

export function flyerObjectKey(reportId: number): string {
  return `flyers/report-${reportId}.png`;
}

// ids de foto (UUID) en uso; se compara el id y no la URL, que admite más de una forma
async function findUsedImageIds(onlyIds?: string[]): Promise<Set<string>> {
  const filter = onlyIds ? Prisma.sql`WHERE id = ANY(${onlyIds}::text[])` : Prisma.sql`WHERE id IS NOT NULL`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT id FROM (
      SELECT lower(substring(url FROM '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}')) AS id
      FROM (
        SELECT image_url AS url FROM reports
        UNION ALL SELECT custom_flyer_url FROM reports
        UNION ALL SELECT unnest(extra_image_urls) FROM reports
        UNION ALL SELECT unnest(photo_urls) FROM pets
        UNION ALL SELECT image_url FROM messages
        UNION ALL SELECT image_url FROM ads
      ) AS urls
    ) AS used
    ${filter}
  `;
  return new Set(rows.map((row) => row.id));
}

// borra de R2 las fotos liberadas que ningún otro registro usa
export async function deleteReleasedImages({ urls, reportIds = [] }: ReleasedImages): Promise<number> {
  const uploads = new Map<string, string>();
  for (const url of urls) {
    const key = url ? storageService.objectKeyFromUrl(url) : null;
    const id = key?.match(UPLOAD_KEY)?.[1];
    if (key && id) uploads.set(key, id);
  }
  const used = uploads.size > 0 ? await findUsedImageIds([...uploads.values()]) : new Set<string>();
  const keys = [...uploads].filter(([, id]) => !used.has(id)).map(([key]) => key);
  keys.push(...reportIds.map(flyerObjectKey));
  await storageService.deleteObjects(keys);
  return keys.length;
}

// se llama después del commit y no se espera: un fallo de R2 no deshace el cambio
export function releaseImages(released: ReleasedImages): void {
  if (!storageService.isR2Configured()) return;
  if (!released.urls.some(Boolean) && !released.reportIds?.length) return;
  deleteReleasedImages(released).catch((error) => {
    console.error("[imagenes] no se pudieron borrar de R2 las fotos liberadas:", error);
  });
}

// imágenes que la baja de la cuenta borra en cascada; leer antes de eliminarla
export async function collectAccountImages(db: Db, userId: number): Promise<ReleasedImages> {
  const [reports, pets, messages, ads] = await Promise.all([
    db.report.findMany({
      where: { userId },
      select: { id: true, imageUrl: true, extraImageUrls: true, customFlyerUrl: true },
    }),
    db.pet.findMany({ where: { userId }, select: { photoUrls: true } }),
    // se borra el chat entero, con los mensajes de los dos
    db.message.findMany({
      where: { imageUrl: { not: null }, chat: { OR: [{ userAId: userId }, { userBId: userId }] } },
      select: { imageUrl: true },
    }),
    db.ad.findMany({ where: { business: { userId } }, select: { imageUrl: true } }),
  ]);
  return {
    urls: [
      ...reports.flatMap((report) => [report.imageUrl, report.customFlyerUrl, ...report.extraImageUrls]),
      ...pets.flatMap((pet) => pet.photoUrls),
      ...messages.map((message) => message.imageUrl),
      ...ads.map((ad) => ad.imageUrl),
    ],
    reportIds: reports.map((report) => report.id),
  };
}

// borra los objetos sin uso: fotos rechazadas, subidas sin publicar y borrados que fallaron
export async function sweepUnusedImages(now: Date = new Date()): Promise<number> {
  // primero el listado y después la base: una foto que se empieza a usar en el medio queda
  const [uploads, flyers] = await Promise.all([
    storageService.listObjects("pets/"),
    storageService.listObjects("flyers/"),
  ]);
  const usedIds = await findUsedImageIds();
  // una base vacía o equivocada no debe vaciar el bucket
  if (usedIds.size === 0) {
    if (uploads.length > 0) console.warn("[imagenes] la base no usa ninguna foto: se omite la limpieza");
    return 0;
  }

  const isOld = (object: storageService.StoredObject) =>
    now.getTime() - object.lastModified.getTime() >= UNUSED_IMAGE_GRACE_MS;
  const unusedUploads = uploads.filter((object) => {
    const id = object.key.match(UPLOAD_KEY)?.[1];
    return id !== undefined && !usedIds.has(id) && isOld(object);
  });

  const reportIds = new Set((await prisma.report.findMany({ select: { id: true } })).map((report) => report.id));
  const unusedFlyers = flyers.filter((object) => {
    const reportId = object.key.match(FLYER_KEY)?.[1];
    return reportId !== undefined && !reportIds.has(Number(reportId)) && isOld(object);
  });

  const keys = [...unusedUploads, ...unusedFlyers].map((object) => object.key);
  await storageService.deleteObjects(keys);
  return keys.length;
}

export function nextSweepAt(now: Date): Date {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), SWEEP_HOUR);
  next.setDate(next.getDate() + ((SWEEP_WEEKDAY - next.getDay() + 7) % 7));
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 7);
  return next;
}

// limpieza semanal, apagada salvo pedido explícito: con un bucket compartido entre
// varias bases, borraría las fotos de las demás
export function startImageSweep(env: NodeJS.ProcessEnv = process.env): void {
  if (env.IMAGE_SWEEP_ENABLED !== "true") return;
  const scheduleNext = (): void => {
    const now = new Date();
    const timer = setTimeout(async () => {
      try {
        console.info(`[imagenes] limpieza semanal: ${await sweepUnusedImages()} archivos sin uso borrados`);
      } catch (error) {
        console.error("[imagenes] falló la limpieza semanal:", error);
      }
      scheduleNext();
    }, nextSweepAt(now).getTime() - now.getTime());
    timer.unref();
  };
  scheduleNext();
}
