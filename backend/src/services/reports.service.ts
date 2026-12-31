import { Prisma, ReportType, ReportStatus, ReportFlagReason } from "@prisma/client";
import { prisma } from "../db/client";
import { AppError } from "../errors/app-error";
import * as reportPipelineService from "./report-pipeline.service";
import { releaseImages } from "./image-cleanup.service";
import { assertImagesHaveAnimals } from "./image-screening.service";
import { isAuthorSuspended, visibleAuthorSql } from "./account-sanctions/visibility";
import { activityReset, markWarningsRead } from "./report-inactivity.service";
import {
  CreateReportInput,
  UpdateReportInput,
  ListReportsQuery,
  ReportsPageQuery,
  REPORTS_PAGE_LIMIT,
} from "../validators/reports.validator";
import { CursorPage, KeysetCursor, toCursorPage } from "../utils/keyset-cursor";

function isPrismaKnownError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

export interface ReportRow {
  id: number;
  userId: number;
  petId: number | null;
  reportType: ReportType;
  status: ReportStatus;
  title: string;
  description: string | null;
  imageUrl: string | null;
  extraImageUrls: string[];
  customFlyerUrl: string | null;
  locationAddress: string | null;
  showPhoneOnFlyer: boolean;
  eventDate: Date | null;
  lat: number | null;
  lng: number | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
}

export type ReportTagLabel = "PERDIDO" | "ENCONTRADO" | "RESUELTO";

export interface ReportTag {
  label: ReportTagLabel;
  color: string;
}

const REPORT_TAG_COLORS: Record<ReportTagLabel, string> = {
  PERDIDO: "#C4342B",
  ENCONTRADO: "#2457A6",
  RESUELTO: "#1F7A4D",
};

function toReportTag(reportType: ReportType, status: ReportStatus): ReportTag {
  const label: ReportTagLabel = status === "resolved" ? "RESUELTO" : reportType === "lost" ? "PERDIDO" : "ENCONTRADO";
  return { label, color: REPORT_TAG_COLORS[label] };
}

export interface HiddenReason {
  reason: ReportFlagReason;
  count: number;
}

export interface ReportDTO extends Omit<ReportRow, "lat" | "lng" | "eventDate"> {
  location: { lat: number; lng: number } | null;
  // motivos de las denuncias del ciclo, solo para el dueño de un reporte oculto (#218)
  hiddenReasons?: HiddenReason[];
  // YYYY-MM-DD: sin hora, así no se corre un día por la zona horaria
  eventDate: string | null;
  tag: ReportTag;
}

export function toReportDTO(row: ReportRow): ReportDTO {
  const { lat, lng, eventDate, ...rest } = row;
  return {
    ...rest,
    eventDate: eventDate ? eventDate.toISOString().slice(0, 10) : null,
    location: lat !== null && lng !== null ? { lat, lng } : null,
    tag: toReportTag(row.reportType, row.status),
  };
}

export const reportColumns = Prisma.sql`
  r.id, r.user_id AS "userId", r.pet_id AS "petId", r.report_type AS "reportType",
  r.status, r.title, r.description, r.image_url AS "imageUrl",
  r.extra_image_urls AS "extraImageUrls",
  r.custom_flyer_url AS "customFlyerUrl",
  r.location_address AS "locationAddress",
  r.show_phone_on_flyer AS "showPhoneOnFlyer",
  r.event_date AS "eventDate",
  ST_Y(r.location::geometry) AS lat, ST_X(r.location::geometry) AS lng,
  r.created_at AS "createdAt", r.updated_at AS "updatedAt", r.published_at AS "publishedAt"
`;

// filas posteriores al cursor en el orden pedido (#339)
function afterCursorSql({ createdAt, id }: KeysetCursor, ascending = false): Prisma.Sql {
  return ascending
    ? Prisma.sql`(r.created_at, r.id) > (${createdAt}, ${id})`
    : Prisma.sql`(r.created_at, r.id) < (${createdAt}, ${id})`;
}

export async function list(filters: Partial<ListReportsQuery> = {}, viewerId?: number): Promise<CursorPage<ReportDTO>> {
  // pending/rejected/hidden son estados de moderacion: solo el dueño puede listar
  // los propios, un anonimo o un tercero no debe poder scrapearlos pidiendo
  // el status explicito (ver issue #180).
  const isPrivateStatus =
    filters.status === "pending" || filters.status === "rejected" || filters.status === "hidden";
  if (isPrivateStatus && viewerId === undefined) {
    return { items: [], nextCursor: null };
  }

  const { cursor, limit = REPORTS_PAGE_LIMIT } = filters;
  const ascending = filters.order === "asc";

  const conditions: Prisma.Sql[] = [];
  if (filters.type) conditions.push(Prisma.sql`r.report_type = ${filters.type}::report_type`);
  conditions.push(
    filters.status
      ? Prisma.sql`r.status = ${filters.status}::report_status`
      : Prisma.sql`r.status = 'published'::report_status`
  );
  if (isPrivateStatus) conditions.push(Prisma.sql`r.user_id = ${viewerId}`);
  conditions.push(visibleAuthorSql(Prisma.sql`r.user_id`));
  if (filters.breed) conditions.push(Prisma.sql`p.breed ILIKE ${`%${filters.breed}%`}`);
  if (filters.zone) conditions.push(Prisma.sql`r.location_address ILIKE ${`%${filters.zone}%`}`);
  if (filters.dateFrom) conditions.push(Prisma.sql`r.created_at >= ${filters.dateFrom}`);
  if (filters.dateTo) conditions.push(Prisma.sql`r.created_at <= ${filters.dateTo}`);
  if (cursor) conditions.push(afterCursorSql(cursor, ascending));
  const where = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;
  const order = ascending ? Prisma.sql`ASC` : Prisma.sql`DESC`;

  const rows = await prisma.$queryRaw<ReportRow[]>`
    SELECT ${reportColumns} FROM reports r LEFT JOIN pets p ON p.id = r.pet_id ${where}
    ORDER BY r.created_at ${order}, r.id ${order}
    LIMIT ${limit + 1}
  `;
  return toCursorPage(rows.map(toReportDTO), limit);
}

// agrega hiddenReasons a los reportes ocultos: denuncias del ciclo actual agrupadas por motivo
async function withHiddenReasons(reports: ReportDTO[]): Promise<ReportDTO[]> {
  const hiddenIds = reports.filter((r) => r.status === "hidden").map((r) => r.id);
  if (hiddenIds.length === 0) return reports;

  const rows = await prisma.$queryRaw<{ reportId: number; reason: ReportFlagReason; count: number }[]>`
    SELECT f.report_id AS "reportId", f.reason::text AS reason, COUNT(*)::int AS count
    FROM report_flags f
    JOIN reports r ON r.id = f.report_id AND f.cycle = r.flag_cycle
    WHERE f.report_id = ANY(${hiddenIds}::int[])
    GROUP BY f.report_id, f.reason
    ORDER BY count DESC, reason ASC
  `;
  return reports.map((report) =>
    report.status === "hidden"
      ? {
          ...report,
          hiddenReasons: rows.filter((row) => row.reportId === report.id).map(({ reason, count }) => ({ reason, count })),
        }
      : report
  );
}

// "Mis reportes" (#225): todos los estados, solo del dueño
export async function listOwned(
  userId: number,
  { limit = REPORTS_PAGE_LIMIT, cursor }: Partial<ReportsPageQuery> = {}
): Promise<CursorPage<ReportDTO>> {
  const after = cursor ? Prisma.sql`AND ${afterCursorSql(cursor)}` : Prisma.empty;
  const rows = await prisma.$queryRaw<ReportRow[]>`
    SELECT ${reportColumns} FROM reports r
    WHERE r.user_id = ${userId} ${after}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT ${limit + 1}
  `;
  const { items, nextCursor } = toCursorPage(rows.map(toReportDTO), limit);
  return { items: await withHiddenReasons(items), nextCursor };
}

export async function getById(id: number): Promise<ReportDTO> {
  const rows = await prisma.$queryRaw<ReportRow[]>`
    SELECT ${reportColumns} FROM reports r WHERE r.id = ${id}
  `;
  if (!rows[0]) {
    throw new AppError(404, "Reporte no encontrado");
  }
  return toReportDTO(rows[0]);
}

export async function getVisibleById(id: number, viewerId?: number): Promise<ReportDTO> {
  const report = await getById(id);
  const isPublicStatus = report.status === "published" || report.status === "resolved";
  if (report.userId === viewerId) {
    return (await withHiddenReasons([report]))[0];
  }
  if (isPublicStatus && !(await isAuthorSuspended(report.userId))) {
    return report;
  }
  // 404 y no 403: no confirmarle a quien no es el dueño que el reporte existe.
  throw new AppError(404, "Reporte no encontrado");
}

// Encola el pipeline IA (#177) sin esperarlo: un fallo al encolar no hace
// fallar la operación sobre el reporte, que queda en pending.
function triggerModeration(reportId: number, imageUrl: string): void {
  reportPipelineService.enqueueReportPipeline(reportId, imageUrl).catch((error) => {
    console.error(`[matching] fallo al encolar el pipeline IA para report ${reportId}:`, error);
  });
}

// solo la mascota propia (#310); si no existe sigue el P2003
async function assertPetOwnedBy(db: Prisma.TransactionClient, petId: number | null | undefined, userId: number): Promise<void> {
  if (petId == null) return;
  const pet = await db.pet.findUnique({ where: { id: petId }, select: { userId: true } });
  if (pet && pet.userId !== userId) {
    throw new AppError(403, "No tenés permiso para vincular una mascota de otro usuario");
  }
}

export async function create(data: CreateReportInput & { userId: number }): Promise<ReportDTO> {
  const extraImageUrls = data.extraImageUrls ?? [];
  await assertImagesHaveAnimals([data.imageUrl, ...extraImageUrls]);

  const reportId = await prisma.$transaction(async (tx) => {
    await assertPetOwnedBy(tx, data.petId, data.userId);
    let created;
    try {
      created = await tx.report.create({
        data: {
          userId: data.userId,
          petId: data.petId ?? null,
          reportType: data.reportType,
          // Moderación de contenido (issue #19): la foto es obligatoria, así que
          // el reporte queda "pending" hasta que el Backend IA confirme
          // (vía la cola del pipeline IA) que detectó una mascota.
          status: "pending",
          title: data.title,
          description: data.description ?? null,
          imageUrl: data.imageUrl,
          extraImageUrls,
          locationAddress: data.locationAddress ?? null,
          showPhoneOnFlyer: data.showPhoneOnFlyer ?? false,
          eventDate: data.eventDate ?? null,
          // La fecha la sella matching.service al publicar tras el veredicto del Backend IA.
          publishedAt: null,
        },
      });
    } catch (error) {
      if (isPrismaKnownError(error, "P2003")) {
        throw new AppError(400, "userId o petId no corresponde a un registro existente");
      }
      throw error;
    }
    await tx.$executeRaw`
      UPDATE reports
      SET location = ST_SetSRID(ST_MakePoint(${data.location.lng}, ${data.location.lat}), 4326)
      WHERE id = ${created.id}
    `;
    return created.id;
  });

  const report = await getById(reportId);
  triggerModeration(report.id, data.imageUrl);
  return report;
}

// mismo contenido sin importar el orden: reordenar no re-modera
function sameUrls(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((url) => b.includes(url));
}

const CLOSE_ONLY_PUBLISHED_MESSAGE = "Solo se pueden cerrar reportes publicados";

// Only a published report can move to "resolved". Closing a pending or
// rejected one would make it visible as resolved without passing moderation.
function assertCanResolve(status: ReportStatus): void {
  if (status === "resolved") {
    throw new AppError(409, "El reporte ya está resuelto");
  }
  if (status === "hidden") {
    throw new AppError(409, "Un reporte oculto por denuncias no se puede cerrar");
  }
  if (status !== "published") {
    throw new AppError(409, CLOSE_ONLY_PUBLISHED_MESSAGE);
  }
}

const HIDDEN_EDIT_MESSAGE = "Un reporte oculto por denuncias no se puede editar";
const PENDING_FLAGS_PHOTO_MESSAGE = "No podés cambiar las fotos mientras el reporte tiene denuncias en revisión";

// cambiar fotos lo pasa a pending y sacaría las denuncias de la cola
async function assertNoPendingFlags(db: Prisma.TransactionClient, reportId: number): Promise<void> {
  const pending = await db.reportFlag.count({ where: { reportId, status: "pending" } });
  if (pending > 0) {
    throw new AppError(409, PENDING_FLAGS_PHOTO_MESSAGE);
  }
}

const RESOLVED_PHOTO_MESSAGE = "No se puede cambiar la foto de un reporte resuelto";

// revalida bajo el mismo lock que usan las denuncias (#326: el estado pudo cambiar)
async function assertEditableLocked(
  tx: Prisma.TransactionClient,
  reportId: number,
  photosChanged: boolean,
  resolving = false
): Promise<void> {
  const [row] = await tx.$queryRaw<{ status: ReportStatus }[]>`
    SELECT status::text AS status FROM reports WHERE id = ${reportId} FOR UPDATE
  `;
  if (!row) {
    throw new AppError(404, "Reporte no encontrado");
  }
  if (row.status === "hidden") {
    throw new AppError(409, HIDDEN_EDIT_MESSAGE);
  }
  if (resolving) {
    assertCanResolve(row.status);
  }
  if (photosChanged) {
    if (row.status === "resolved") {
      throw new AppError(409, RESOLVED_PHOTO_MESSAGE);
    }
    await assertNoPendingFlags(tx, reportId);
  }
}

export async function update(id: number, userId: number, data: UpdateReportInput): Promise<ReportDTO> {
  const existing = await getById(id);
  if (existing.userId !== userId) {
    throw new AppError(403, "No tenés permiso para modificar este reporte");
  }
  // oculto por denuncias: sin edición ni cambio de foto (así tampoco se re-modera)
  if (existing.status === "hidden") {
    throw new AppError(409, HIDDEN_EDIT_MESSAGE);
  }

  if (data.status === "resolved") {
    assertCanResolve(existing.status);
  }

  const { location, ...scalarData } = data;

  // A new photo goes through the same moderation as on create(): otherwise a
  // report published with a dog photo could be edited to show anything. The
  // report is hidden again ("pending") until the async pipeline approves it.
  const newImageUrl = data.imageUrl !== undefined && data.imageUrl !== existing.imageUrl ? data.imageUrl : null;
  // fotos extra: cualquier cambio re-modera igual que la principal (D4)
  const currentExtras = existing.extraImageUrls ?? [];
  const extrasChanged = data.extraImageUrls !== undefined && !sameUrls(data.extraImageUrls, currentExtras);
  const addedExtras = extrasChanged ? data.extraImageUrls!.filter((url) => !currentExtras.includes(url)) : [];
  const photosChanged = Boolean(newImageUrl) || extrasChanged;
  if (photosChanged) {
    // Re-moderating a closed report would publish it again, and "resolved"
    // sent along with the new photo would be overwritten by "pending".
    if (existing.status === "resolved" || data.status === "resolved") {
      throw new AppError(409, RESOLVED_PHOTO_MESSAGE);
    }
    // antes de llamar a la IA; se revalida bajo lock
    await assertNoPendingFlags(prisma, id);
    await assertImagesHaveAnimals(newImageUrl ? [newImageUrl, ...addedExtras] : addedExtras);
  }
  // contentEditedAt habilita volver a denunciar tras una restauración
  // editar cuenta como actividad (#264); resolved manual registra el cierre
  const editedData = {
    ...scalarData,
    contentEditedAt: new Date(),
    ...activityReset(),
    ...(data.status === "resolved" ? { closedReason: "manual" as const, closedAt: new Date() } : {}),
  };
  const updateData = photosChanged ? { ...editedData, status: "pending" as const, publishedAt: null } : editedData;

  await prisma.$transaction(async (tx) => {
    await assertEditableLocked(tx, id, photosChanged, data.status === "resolved");
    await assertPetOwnedBy(tx, data.petId, existing.userId);
    try {
      await tx.report.update({ where: { id }, data: updateData });
    } catch (error) {
      if (isPrismaKnownError(error, "P2025")) {
        throw new AppError(404, "Reporte no encontrado");
      }
      if (isPrismaKnownError(error, "P2003")) {
        throw new AppError(400, "petId no corresponde a una mascota existente");
      }
      throw error;
    }
    if (location) {
      await tx.$executeRaw`
        UPDATE reports
        SET location = ST_SetSRID(ST_MakePoint(${location.lng}, ${location.lat}), 4326)
        WHERE id = ${id}
      `;
    }
  });

  await markWarningsRead([id]);
  if (photosChanged) {
    const kept = [data.imageUrl ?? existing.imageUrl, ...(data.extraImageUrls ?? currentExtras)];
    releaseImages({ urls: [existing.imageUrl, ...currentExtras].filter((url) => !kept.includes(url)) });
  }
  const moderatedImageUrl = newImageUrl ?? existing.imageUrl;
  if (photosChanged && moderatedImageUrl) {
    triggerModeration(id, moderatedImageUrl);
  }
  return getById(id);
}

export async function close(id: number, userId: number): Promise<ReportDTO> {
  const report = await getById(id);
  if (report.userId !== userId) {
    throw new AppError(403, "No tenés permiso para cerrar este reporte");
  }
  assertCanResolve(report.status);
  // Conditional write: if the moderation pipeline changes the status between
  // the read above and this update, the close must not publish it anyway.
  const { count } = await prisma.report.updateMany({
    where: { id, status: "published" },
    data: { status: "resolved", closedReason: "manual", closedAt: new Date() },
  });
  if (count === 0) {
    throw new AppError(409, CLOSE_ONLY_PUBLISHED_MESSAGE);
  }
  await markWarningsRead([id]);
  return getById(id);
}

export interface InactivityWarningDTO {
  pending: boolean;
  warnedAt: string | null;
  day: 30 | 37 | null;
}

// aviso de inactividad pendiente, solo para el dueño (#264)
export async function getInactivityWarning(id: number, userId: number): Promise<InactivityWarningDTO> {
  const report = await prisma.report.findUnique({
    where: { id },
    select: { userId: true, status: true, inactivityWarned30At: true, inactivityWarned37At: true },
  });
  if (!report) {
    throw new AppError(404, "Reporte no encontrado");
  }
  if (report.userId !== userId) {
    throw new AppError(403, "No tenés permiso para ver este aviso");
  }
  const warnedAt = report.inactivityWarned37At ?? report.inactivityWarned30At;
  if (report.status !== "published" || !warnedAt) {
    return { pending: false, warnedAt: null, day: null };
  }
  return { pending: true, warnedAt: warnedAt.toISOString(), day: report.inactivityWarned37At ? 37 : 30 };
}

// "Seguir mostrando" (#264): reinicia el contador de inactividad
export async function keepShowing(id: number, userId: number): Promise<ReportDTO> {
  const report = await getById(id);
  if (report.userId !== userId) {
    throw new AppError(403, "No tenés permiso para modificar este reporte");
  }
  const { count } = await prisma.report.updateMany({ where: { id, status: "published" }, data: activityReset() });
  if (count === 0) {
    throw new AppError(409, "Solo se pueden mantener visibles reportes publicados");
  }
  await markWarningsRead([id]);
  return getById(id);
}

export async function setCustomFlyer(id: number, userId: number, flyerUrl: string): Promise<ReportDTO> {
  const report = await getById(id);
  if (report.userId !== userId) {
    throw new AppError(403, "No tenés permiso para modificar el flyer de este reporte");
  }
  if (report.status === "hidden") {
    throw new AppError(409, HIDDEN_EDIT_MESSAGE);
  }
  // IA fuera del lock; el oculto se revalida bajo lock
  await assertImagesHaveAnimals([flyerUrl]);
  await prisma.$transaction(async (tx) => {
    await assertEditableLocked(tx, id, false);
    await tx.report.update({ where: { id }, data: { customFlyerUrl: flyerUrl } });
  });
  if (report.customFlyerUrl !== flyerUrl) releaseImages({ urls: [report.customFlyerUrl] });
  return getById(id);
}

export async function remove(id: number, userId: number): Promise<void> {
  const report = await getById(id);
  if (report.userId !== userId) {
    throw new AppError(403, "No tenés permiso para eliminar este reporte");
  }

  try {
    await prisma.report.delete({ where: { id } });
  } catch (error) {
    if (isPrismaKnownError(error, "P2025")) {
      throw new AppError(404, "Reporte no encontrado");
    }
    if (isPrismaKnownError(error, "P2003")) {
      throw new AppError(409, "No se puede eliminar el reporte porque tiene datos asociados");
    }
    throw error;
  }
  releaseImages({ urls: [report.imageUrl, report.customFlyerUrl, ...report.extraImageUrls], reportIds: [id] });
}
