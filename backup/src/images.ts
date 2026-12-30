import type { StoredObject } from "./ports";

export const IMAGES_PREFIX = "images/";
// marca vacía por imagen borrada en el origen; su fecha inicia el plazo
export const DELETED_PREFIX = "images-deleted/";
export const DELETED_IMAGE_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CopyItem {
  sourceKey: string;
  destKey: string;
}

function normalizeEtag(etag: string): string {
  return etag.replace(/"/g, "").toLowerCase();
}

// copia incremental: faltantes o distintos (tamaño/ETag)
export function selectImagesToCopy(source: StoredObject[], backup: StoredObject[]): CopyItem[] {
  const existing = new Map(backup.map((object) => [object.key, object]));
  return source
    .filter((object) => !object.key.endsWith("/"))
    .filter((object) => {
      const copy = existing.get(IMAGES_PREFIX + object.key);
      return (
        !copy || copy.size !== object.size || normalizeEtag(copy.etag) !== normalizeEtag(object.etag)
      );
    })
    .map((object) => ({ sourceKey: object.key, destKey: IMAGES_PREFIX + object.key }));
}

export interface DeletedImagesPlan {
  mark: string[];
  unmark: string[];
  // claves de imagen sin prefijo; su marca se borra después
  expire: string[];
}

// imágenes que ya no están en el origen: se marcan y, vencido el plazo, se borran de la copia
export function planDeletedImages(
  source: StoredObject[],
  backup: StoredObject[],
  marks: StoredObject[],
  now: Date
): DeletedImagesPlan {
  const inSource = new Set(source.map((object) => object.key));
  const inBackup = new Set(backup.map((object) => object.key.slice(IMAGES_PREFIX.length)));
  const markedAt = new Map(marks.map((mark) => [mark.key.slice(DELETED_PREFIX.length), mark.lastModified]));

  const missing = [...inBackup].filter((key) => !inSource.has(key));
  return {
    mark: missing.filter((key) => !markedAt.has(key)),
    unmark: [...markedAt.keys()].filter((key) => inSource.has(key) || !inBackup.has(key)),
    expire: missing.filter((key) => {
      const date = markedAt.get(key);
      if (!date) return false;
      // la marca se pone hasta un día después del borrado: con un día menos no se superan los 30
      const days = Math.round((now.getTime() - date.getTime()) / DAY_MS);
      return days >= DELETED_IMAGE_RETENTION_DAYS - 1;
    }),
  };
}
