import { Prisma } from "@prisma/client";
import { prisma } from "../../src/db/client";
import { AppError } from "../../src/errors/app-error";
import * as reportsService from "../../src/services/reports.service";
import * as matchingService from "../../src/services/matching.service";
import * as reportPipelineService from "../../src/services/report-pipeline.service";
import { publishReport } from "../helpers/reports";
import { ListReportsQuery } from "../../src/validators/reports.validator";

// página amplia: la base de tests es compartida (#339)
const listItems = async (filters: Partial<ListReportsQuery> = {}) =>
  (await reportsService.list({ limit: 100, ...filters })).items;

describe("reports.service", () => {
  let userId: number;
  let petId: number;
  let petIdPoodle: number;
  const createdReportIds: number[] = [];

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `reports-service-test-${Date.now()}@example.com`, passwordHash: "test-hash" },
    });
    userId = user.id;

    const pet = await prisma.pet.create({
      data: {
        userId,
        name: "Firulais",
        breed: "Labrador",
        age: 3,
        color: "Marrón",
        description: "Mascota de prueba",
        photoUrls: ["https://cdn.example.com/foto.jpg"],
      },
    });
    petId = pet.id;

    const poodle = await prisma.pet.create({
      data: {
        userId,
        name: "Toby",
        breed: "Poodle",
        age: 2,
        color: "Blanco",
        description: "Mascota de prueba 2",
        photoUrls: [],
      },
    });
    petIdPoodle = poodle.id;
  });

  beforeEach(() => {
    jest.spyOn(matchingService, "triggerEmbeddingGeneration").mockResolvedValue(undefined);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    while (createdReportIds.length > 0) {
      const id = createdReportIds.pop()!;
      await prisma.report.deleteMany({ where: { id } });
    }
  });

  afterAll(async () => {
    await prisma.pet.delete({ where: { id: petId } });
    await prisma.pet.delete({ where: { id: petIdPoodle } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  const baseReportData = {
    reportType: "found" as const,
    title: "Perrito encontrado en Plaza de Mayo",
    description: "Cachorro mestizo, collar rojo",
    location: { lat: -34.6037, lng: -58.3816 },
    locationAddress: "Plaza de Mayo, CABA",
    imageUrl: "https://cdn.example.com/hallazgo.jpg",
  };

  // crea y publica directo en la base (el veredicto del Backend IA queda fuera de estas pruebas)
  async function createPublished(data: Parameters<typeof reportsService.create>[0]) {
    const report = await reportsService.create(data);
    await publishReport(report.id);
    return { ...report, status: "published" as const };
  }

  test("create() crea un reporte de avistamiento sin petId (encontrado)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(report.id).toBeDefined();
    expect(report.userId).toBe(userId);
    expect(report.petId).toBeNull();
    expect(report.reportType).toBe("found");
    expect(report.status).toBe("pending");
    expect(report.publishedAt).toBeNull();
    expect(report.location?.lat).toBeCloseTo(-34.6037, 5);
    expect(report.location?.lng).toBeCloseTo(-58.3816, 5);
  });

  test("create() guarda las fotos extra y todas las lecturas las devuelven", async () => {
    const extras = ["https://cdn.example.com/extra-1.jpg", "https://cdn.example.com/extra-2.jpg"];
    const report = await reportsService.create({ userId, ...baseReportData, extraImageUrls: extras });
    createdReportIds.push(report.id);

    expect(report.extraImageUrls).toEqual(extras);
    expect((await reportsService.getById(report.id)).extraImageUrls).toEqual(extras);
    expect((await reportsService.listOwned(userId)).items.find((r) => r.id === report.id)?.extraImageUrls).toEqual(extras);
  });

  test("create() sin fotos extra devuelve una lista vacía", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);
    expect(report.extraImageUrls).toEqual([]);
  });

  test("create() asocia un petId cuando se provee", async () => {
    const report = await reportsService.create({ userId, petId, ...baseReportData });
    createdReportIds.push(report.id);
    expect(report.petId).toBe(petId);
  });

  test("create() lanza AppError 400 si userId no existe", async () => {
    await expect(reportsService.create({ userId: 999999999, ...baseReportData })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  test("create() lanza AppError 400 si petId no existe", async () => {
    await expect(reportsService.create({ userId, petId: 999999999, ...baseReportData })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  test("create() deja showPhoneOnFlyer en false por defecto (#259)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(report.showPhoneOnFlyer).toBe(false);
  });

  test("create() guarda el consentimiento para mostrar el teléfono en el flyer (#259)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData, showPhoneOnFlyer: true });
    createdReportIds.push(report.id);

    expect(report.showPhoneOnFlyer).toBe(true);
    expect((await reportsService.getById(report.id)).showPhoneOnFlyer).toBe(true);
  });

  test("update() cambia el consentimiento del teléfono en el flyer (#259)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData, showPhoneOnFlyer: true });
    createdReportIds.push(report.id);

    const updated = await reportsService.update(report.id, userId, { showPhoneOnFlyer: false });

    expect(updated.showPhoneOnFlyer).toBe(false);
  });

  test("create() deja eventDate en null si no se indica (#259)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(report.eventDate).toBeNull();
  });

  test("create() guarda la fecha del suceso y la expone como YYYY-MM-DD (#259)", async () => {
    const report = await reportsService.create({
      userId,
      ...baseReportData,
      eventDate: new Date("2026-09-01T00:00:00.000Z"),
    });
    createdReportIds.push(report.id);

    expect(report.eventDate).toBe("2026-09-01");
    expect((await reportsService.getById(report.id)).eventDate).toBe("2026-09-01");
  });

  test("update() cambia la fecha del suceso (#259)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const updated = await reportsService.update(report.id, userId, {
      eventDate: new Date("2026-08-15T00:00:00.000Z"),
    });

    expect(updated.eventDate).toBe("2026-08-15");
  });

  test("list() incluye los reportes creados y expone location", async () => {
    const report = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const reports = await listItems();
    const found = reports.find((r) => r.id === report.id);
    expect(found).toBeDefined();
    expect(found?.location?.lat).toBeCloseTo(-34.6037, 5);
  });

  test("list() filtra por type y status", async () => {
    const report = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const reports = await listItems({ type: "found", status: "published" });
    expect(reports.some((r) => r.id === report.id)).toBe(true);

    const lostOnly = await listItems({ type: "lost" });
    expect(lostOnly.some((r) => r.id === report.id)).toBe(false);
  });

  test("getById() devuelve el reporte correcto", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const found = await reportsService.getById(report.id);
    expect(found.id).toBe(report.id);
    expect(found.title).toBe(baseReportData.title);
  });

  test("getById() lanza AppError 404 si no existe", async () => {
    await expect(reportsService.getById(-1)).rejects.toMatchObject(
      new AppError(404, "Reporte no encontrado")
    );
  });

  test("update() modifica campos escalares", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const updated = await reportsService.update(report.id, userId, { title: "Actualizado" });
    expect(updated.title).toBe("Actualizado");
  });

  test("update() actualiza la ubicación", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const updated = await reportsService.update(report.id, userId, { location: { lat: 10, lng: 20 } });
    expect(updated.location?.lat).toBeCloseTo(10, 5);
    expect(updated.location?.lng).toBeCloseTo(20, 5);
  });

  test("update() lanza AppError 404 si no existe", async () => {
    await expect(reportsService.update(-1, userId, { title: "x" })).rejects.toMatchObject({ statusCode: 404 });
  });

  test("update() lanza AppError 403 si el userId no es el autor", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    await expect(reportsService.update(report.id, userId + 1, { title: "x" })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  test("remove() elimina el reporte", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    await reportsService.remove(report.id, userId);
    await expect(reportsService.getById(report.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  test("remove() lanza AppError 404 si no existe", async () => {
    await expect(reportsService.remove(-1, userId)).rejects.toMatchObject({ statusCode: 404 });
  });

  test("remove() lanza AppError 403 si el userId no es el autor", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    await expect(reportsService.remove(report.id, userId + 1)).rejects.toMatchObject({ statusCode: 403 });
  });

  // FK restrictiva futura (#242)
  test("remove() lanza AppError 409 si otra tabla todavía referencia al reporte", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);
    jest.spyOn(prisma.report, "delete").mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Foreign key constraint failed", {
        code: "P2003",
        clientVersion: Prisma.prismaVersion.client,
      })
    );

    await expect(reportsService.remove(report.id, userId)).rejects.toMatchObject({ statusCode: 409 });
  });

  test("create() con reportType found expone tag ENCONTRADO", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);
    expect(report.tag.label).toBe("ENCONTRADO");
  });

  test("create() con reportType lost expone tag PERDIDO", async () => {
    const report = await reportsService.create({ userId, ...baseReportData, reportType: "lost" });
    createdReportIds.push(report.id);
    expect(report.tag.label).toBe("PERDIDO");
  });

  test("update() a status resolved expone tag RESUELTO sin importar el reportType", async () => {
    const report = await createPublished({ userId, ...baseReportData, reportType: "lost" });
    createdReportIds.push(report.id);

    const updated = await reportsService.update(report.id, userId, { status: "resolved" });
    expect(updated.tag.label).toBe("RESUELTO");
  });

  test("create() dispara triggerEmbeddingGeneration cuando el reporte tiene imageUrl", async () => {
    const spy = jest.spyOn(matchingService, "triggerEmbeddingGeneration").mockResolvedValue();

    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(spy).toHaveBeenCalledWith(report.id, baseReportData.imageUrl);
    spy.mockRestore();
  });

  test("create() encola el pipeline IA con el id del reporte y su foto (#177)", async () => {
    const spy = jest.spyOn(reportPipelineService, "enqueueReportPipeline").mockResolvedValue();

    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(spy).toHaveBeenCalledWith(report.id, baseReportData.imageUrl);
  });

  test("create() devuelve el reporte en pending aunque encolar falle (#177)", async () => {
    jest.spyOn(reportPipelineService, "enqueueReportPipeline").mockRejectedValue(new Error("redis down"));
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);
    await new Promise((resolve) => setImmediate(resolve));

    expect(report.status).toBe("pending");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining(`report ${report.id}`), expect.any(Error));
  });

  test("create() sigue devolviendo el reporte creado aunque triggerEmbeddingGeneration falle", async () => {
    const spy = jest.spyOn(matchingService, "triggerEmbeddingGeneration").mockImplementation(() => {
      throw new Error("ai service down");
    });

    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(report.id).toBeDefined();
    expect(report.status).toBe("pending");
    spy.mockRestore();
  });

  test("create() inserta con status pending cuando se provee imageUrl (queda pendiente de moderación)", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(report.status).toBe("pending");
  });

  test("create() deja publishedAt en null mientras el reporte está pendiente de moderación", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    // Un reporte en "pending" todavía no se publicó: sellar la fecha acá hacía
    // que el detalle mostrara "Publicado: <fecha>" para algo que nunca lo estuvo.
    expect(report.publishedAt).toBeNull();
  });

  test("los tags PERDIDO, ENCONTRADO y RESUELTO tienen colores diferenciados entre sí", async () => {
    const lost = await createPublished({ userId, ...baseReportData, reportType: "lost" });
    createdReportIds.push(lost.id);
    const found = await createPublished({ userId, ...baseReportData, reportType: "found" });
    createdReportIds.push(found.id);
    const resolved = await reportsService.update(found.id, userId, { status: "resolved" });

    const colors = new Set([lost.tag.color, found.tag.color, resolved.tag.color]);
    expect(colors.size).toBe(3);
  });

  test("los colores de los tags cumplen contraste AA (4.5:1) con texto blanco", async () => {
    const lost = await createPublished({ userId, ...baseReportData, reportType: "lost" });
    createdReportIds.push(lost.id);
    const found = await createPublished({ userId, ...baseReportData, reportType: "found" });
    createdReportIds.push(found.id);
    const resolved = await reportsService.update(found.id, userId, { status: "resolved" });

    // luminancia relativa WCAG 2.x
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrastWithWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

    for (const tag of [lost.tag, found.tag, resolved.tag]) {
      expect(contrastWithWhite(tag.color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("list() sin filtro de status solo devuelve reportes activos (published)", async () => {
    const published = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(published.id);
    const resolved = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(resolved.id);
    await reportsService.update(resolved.id, userId, { status: "resolved" });

    const activeFeed = await listItems();
    expect(activeFeed.some((r) => r.id === published.id)).toBe(true);
    expect(activeFeed.some((r) => r.id === resolved.id)).toBe(false);

    const resolvedOnly = await listItems({ status: "resolved" });
    expect(resolvedOnly.some((r) => r.id === resolved.id)).toBe(true);
  });

  test("list() filtra por raza a través de la mascota asociada", async () => {
    const labradorReport = await createPublished({ userId, petId, ...baseReportData });
    createdReportIds.push(labradorReport.id);
    const poodleReport = await createPublished({ userId, petId: petIdPoodle, ...baseReportData });
    createdReportIds.push(poodleReport.id);

    const reports = await listItems({ breed: "Labrador" });
    expect(reports.some((r) => r.id === labradorReport.id)).toBe(true);
    expect(reports.some((r) => r.id === poodleReport.id)).toBe(false);
  });

  test("list() filtra por raza sin distinguir mayúsculas/minúsculas", async () => {
    const labradorReport = await createPublished({ userId, petId, ...baseReportData });
    createdReportIds.push(labradorReport.id);

    const reports = await listItems({ breed: "labrador" });
    expect(reports.some((r) => r.id === labradorReport.id)).toBe(true);
  });

  test("list() filtra por zona con match parcial de locationAddress", async () => {
    const plazaDeMayo = await createPublished({
      userId,
      ...baseReportData,
      locationAddress: "Plaza de Mayo, CABA",
    });
    createdReportIds.push(plazaDeMayo.id);
    const parqueRivadavia = await createPublished({
      userId,
      ...baseReportData,
      locationAddress: "Parque Rivadavia, CABA",
    });
    createdReportIds.push(parqueRivadavia.id);

    const reports = await listItems({ zone: "Plaza de Mayo" });
    expect(reports.some((r) => r.id === plazaDeMayo.id)).toBe(true);
    expect(reports.some((r) => r.id === parqueRivadavia.id)).toBe(false);
  });

  test("list() filtra por rango de fechas (dateFrom/dateTo)", async () => {
    const recent = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(recent.id);
    const old = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(old.id);
    await prisma.$executeRaw`UPDATE reports SET created_at = '2020-01-01T00:00:00Z' WHERE id = ${old.id}`;

    const onlyRecent = await listItems({ dateFrom: new Date(Date.now() - 60_000) });
    expect(onlyRecent.some((r) => r.id === recent.id)).toBe(true);
    expect(onlyRecent.some((r) => r.id === old.id)).toBe(false);

    const onlyOld = await listItems({ dateTo: new Date("2020-06-01") });
    expect(onlyOld.some((r) => r.id === old.id)).toBe(true);
    expect(onlyOld.some((r) => r.id === recent.id)).toBe(false);
  });

  test("close() cierra el reporte y devuelve tag RESUELTO", async () => {
    const report = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const closed = await reportsService.close(report.id, userId);
    expect(closed.status).toBe("resolved");
    expect(closed.tag.label).toBe("RESUELTO");
  });

  test("close() excluye el reporte del feed activo", async () => {
    const report = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    await reportsService.close(report.id, userId);

    const feed = await listItems();
    expect(feed.some((r) => r.id === report.id)).toBe(false);
  });

  test("close() lanza AppError 404 si el reporte no existe", async () => {
    await expect(reportsService.close(-1, userId)).rejects.toMatchObject({ statusCode: 404 });
  });

  test("close() lanza AppError 403 si el userId no es el autor", async () => {
    const report = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    await expect(reportsService.close(report.id, userId + 1)).rejects.toMatchObject({ statusCode: 403 });
  });

  test("close() lanza AppError 409 si el reporte ya está resuelto", async () => {
    const report = await createPublished({ userId, ...baseReportData });
    createdReportIds.push(report.id);
    await reportsService.close(report.id, userId);

    await expect(reportsService.close(report.id, userId)).rejects.toMatchObject({ statusCode: 409 });
  });

  // Solo un reporte publicado se puede cerrar: cerrar uno pending o rejected
  // lo dejaría visible como resuelto sin haber pasado la moderación.
  test.each(["pending", "rejected"] as const)(
    "close() lanza AppError 409 si el reporte está %s",
    async (status) => {
      const report = await createPublished({ userId, ...baseReportData });
      createdReportIds.push(report.id);
      await prisma.report.update({ where: { id: report.id }, data: { status } });

      await expect(reportsService.close(report.id, userId)).rejects.toMatchObject(
        new AppError(409, "Solo se pueden cerrar reportes publicados")
      );
      const stored = await prisma.report.findUniqueOrThrow({ where: { id: report.id } });
      expect(stored.status).toBe(status);
    }
  );

  test.each(["pending", "rejected"] as const)(
    "update() con status resolved lanza AppError 409 si el reporte está %s",
    async (status) => {
      const report = await createPublished({ userId, ...baseReportData });
      createdReportIds.push(report.id);
      await prisma.report.update({ where: { id: report.id }, data: { status } });

      await expect(reportsService.update(report.id, userId, { status: "resolved" })).rejects.toMatchObject(
        new AppError(409, "Solo se pueden cerrar reportes publicados")
      );
      const stored = await prisma.report.findUniqueOrThrow({ where: { id: report.id } });
      expect(stored.status).toBe(status);
    }
  );

  test("create() deja customFlyerUrl en null cuando el reporte no tiene flyer propio", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    expect(report.customFlyerUrl).toBeNull();
  });

  test("setCustomFlyer() guarda la URL del flyer propio", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    const updated = await reportsService.setCustomFlyer(report.id, userId, "https://cdn.example.com/mi-flyer.png");
    expect(updated.customFlyerUrl).toBe("https://cdn.example.com/mi-flyer.png");
  });

  test("setCustomFlyer() persiste el flyer propio, visible en getById()", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    await reportsService.setCustomFlyer(report.id, userId, "https://cdn.example.com/mi-flyer.png");
    const found = await reportsService.getById(report.id);
    expect(found.customFlyerUrl).toBe("https://cdn.example.com/mi-flyer.png");
  });

  test("setCustomFlyer() lanza AppError 404 si el reporte no existe", async () => {
    await expect(reportsService.setCustomFlyer(-1, userId, "https://cdn.example.com/mi-flyer.png")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  test("setCustomFlyer() lanza AppError 403 si el userId no es el autor", async () => {
    const report = await reportsService.create({ userId, ...baseReportData });
    createdReportIds.push(report.id);

    await expect(
      reportsService.setCustomFlyer(report.id, userId + 1, "https://cdn.example.com/mi-flyer.png")
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test("list() ordena por fecha, DESC por defecto y ASC cuando se pide", async () => {
    const zone = `Zona orden ${Date.now()}`;
    const first = await createPublished({ userId, ...baseReportData, locationAddress: zone });
    createdReportIds.push(first.id);
    await prisma.$executeRaw`UPDATE reports SET created_at = '2021-01-01T00:00:00Z' WHERE id = ${first.id}`;
    const second = await createPublished({ userId, ...baseReportData, locationAddress: zone });
    createdReportIds.push(second.id);
    await prisma.$executeRaw`UPDATE reports SET created_at = '2022-01-01T00:00:00Z' WHERE id = ${second.id}`;

    const desc = await listItems({ zone, order: "desc" });
    const descIds = desc.map((r) => r.id).filter((id) => id === first.id || id === second.id);
    expect(descIds).toEqual([second.id, first.id]);

    const asc = await listItems({ zone, order: "asc" });
    const ascIds = asc.map((r) => r.id).filter((id) => id === first.id || id === second.id);
    expect(ascIds).toEqual([first.id, second.id]);
  });
});
