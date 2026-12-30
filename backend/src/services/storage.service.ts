import { randomUUID } from "crypto";
import {
  DeleteObjectsCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type ListObjectsV2CommandOutput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AppError } from "../errors/app-error";
import type { PresignUploadInput } from "../validators/uploads.validator";

const PRESIGN_EXPIRY_SECONDS = 300;

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const REQUIRED_R2_VARS = [
  "R2_ENDPOINT",
  "R2_BUCKET_NAME",
  "R2_PUBLIC_URL",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
] as const;

function missingR2Vars(env: NodeJS.ProcessEnv): string[] {
  return REQUIRED_R2_VARS.filter((name) => !env[name]);
}

export function isR2Configured(env: NodeJS.ProcessEnv = process.env): boolean {
  return missingR2Vars(env).length === 0;
}

/**
 * Sin esta guarda, un .env sin las claves de R2 llega hasta el SDK de AWS y
 * revienta con "No value provided for input HTTP label: Bucket", un 500 mudo
 * que no dice cuál es la variable que falta. Se valida acá y no al arrancar el
 * server para que el resto de la API siga levantando en entornos de desarrollo
 * donde todavía no se configuró el bucket.
 */
export function assertR2Configured(env: NodeJS.ProcessEnv = process.env): void {
  const missing = missingR2Vars(env);
  if (missing.length > 0) {
    throw new AppError(
      503,
      "El servicio de almacenamiento de imágenes no está configurado",
      { missingEnvVars: missing }
    );
  }
}

export function getS3Client(env: NodeJS.ProcessEnv = process.env): S3Client {
  return new S3Client({
    endpoint: env.R2_ENDPOINT,
    region: "auto",
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID as string,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY as string,
    },
  });
}

function buildObjectKey(contentType: string): string {
  const extension = CONTENT_TYPE_EXTENSIONS[contentType] ?? "bin";
  return `pets/${randomUUID()}.${extension}`;
}

export interface PresignedUpload {
  uploadUrl: string;
  publicUrl: string;
  key: string;
}

export async function createPresignedUpload(data: PresignUploadInput): Promise<PresignedUpload> {
  assertR2Configured();

  const key = buildObjectKey(data.contentType);
  const client = getS3Client();

  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    ContentType: data.contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: PRESIGN_EXPIRY_SECONDS });
  const publicUrl = `${process.env.R2_PUBLIC_URL}/${key}`;

  return { uploadUrl, publicUrl, key };
}

export function publicObjectUrl(key: string): string {
  assertR2Configured();
  return `${process.env.R2_PUBLIC_URL}/${key}`;
}

/**
 * Whether `url` points inside the public R2 bucket (same origin and under the
 * R2_PUBLIC_URL path). Used to avoid asking the AI service to fetch arbitrary
 * user-supplied URLs synchronously (SSRF). False when R2 is not configured.
 */
export function isR2PublicUrl(url: string): boolean {
  const base = process.env.R2_PUBLIC_URL;
  if (!base) return false;
  try {
    const baseUrl = new URL(base);
    const candidate = new URL(url);
    if (candidate.origin !== baseUrl.origin) return false;
    const basePath = baseUrl.pathname.endsWith("/") ? baseUrl.pathname : `${baseUrl.pathname}/`;
    return candidate.pathname.startsWith(basePath);
  } catch {
    return false;
  }
}

// "\", espacios y control: otro parser (httpx) puede leer otro host
export function hasAmbiguousUrlChars(url: string): boolean {
  return /[\\\x00-\x20\x7f]/.test(url);
}

// href normalizado si la URL es del bucket R2 y no es ambigua (ni credenciales); si no, null
export function normalizeR2PublicUrl(url: string): string | null {
  if (hasAmbiguousUrlChars(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return null;
    return isR2PublicUrl(parsed.href) ? parsed.href : null;
  } catch {
    return null;
  }
}

// clave del objeto a partir de su URL pública; null si no es del bucket
export function objectKeyFromUrl(url: string): string | null {
  const normalized = normalizeR2PublicUrl(url);
  if (!normalized) return null;
  const basePath = new URL(process.env.R2_PUBLIC_URL as string).pathname.replace(/\/$/, "");
  try {
    return decodeURIComponent(new URL(normalized).pathname.slice(basePath.length + 1));
  } catch {
    return null;
  }
}

// límite de DeleteObjects por pedido
const DELETE_BATCH = 1000;

// borra objetos por clave; una clave inexistente no es un error
export async function deleteObjects(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  assertR2Configured();
  const client = getS3Client();
  const failed: string[] = [];
  for (let i = 0; i < keys.length; i += DELETE_BATCH) {
    const result = await client.send(
      new DeleteObjectsCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Delete: { Objects: keys.slice(i, i + DELETE_BATCH).map((Key) => ({ Key })), Quiet: true },
      })
    );
    failed.push(...(result.Errors ?? []).map((error) => `${error.Key}: ${error.Message ?? error.Code}`));
  }
  if (failed.length > 0) {
    throw new Error(`R2 no pudo borrar: ${failed.join("; ")}`);
  }
}

export interface StoredObject {
  key: string;
  lastModified: Date;
}

export async function listObjects(prefix: string): Promise<StoredObject[]> {
  assertR2Configured();
  const client = getS3Client();
  const objects: StoredObject[] = [];
  let token: string | undefined;
  do {
    const page: ListObjectsV2CommandOutput = await client.send(
      new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET_NAME, Prefix: prefix, ContinuationToken: token })
    );
    for (const item of page.Contents ?? []) {
      if (item.Key && item.LastModified) objects.push({ key: item.Key, lastModified: item.LastModified });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return objects;
}

function isNotFoundError(error: unknown): boolean {
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return candidate?.name === "NotFound" || candidate?.$metadata?.httpStatusCode === 404;
}

/**
 * Devuelve la metadata de usuario de un objeto (HEAD, sin bajar el cuerpo) o
 * null si el objeto no existe. Cualquier otro error de R2 se propaga: no se
 * interpreta como "no existe" para no disparar regeneraciones en cadena si
 * R2 está degradado.
 */
export async function getObjectMetadata(key: string): Promise<Record<string, string> | null> {
  assertR2Configured();

  try {
    const result = await getS3Client().send(
      new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key })
    );
    return result.Metadata ?? {};
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

/**
 * Sube un buffer generado por el propio backend (ej. un flyer compuesto en
 * canvas) directo a R2, sin pasar por el flujo de presigned URL que usa el
 * cliente para sus propias fotos. `metadata` viaja como metadata de usuario
 * del objeto (x-amz-meta-*) y se puede leer después con getObjectMetadata.
 */
export async function uploadBuffer(
  key: string,
  body: Buffer,
  contentType: string,
  metadata: Record<string, string> = {}
): Promise<string> {
  assertR2Configured();

  const client = getS3Client();
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: body,
      ContentType: contentType,
      Metadata: metadata,
    })
  );

  return publicObjectUrl(key);
}
