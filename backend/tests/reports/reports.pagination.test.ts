import request from "supertest";
import { app } from "../../src/app";
import { prisma } from "../../src/db/client";
import * as reportsService from "../../src/services/reports.service";
import { decodeCursor } from "../../src/utils/keyset-cursor";
import { createTestUser } from "../helpers/users";

interface Page {
  items: { id: number }[];
  nextCursor: string | null;
}

// paginado keyset de GET /api/reports y /api/reports/mine (#339)
describe("/api/reports paginado (#339)", () => {
  const zone = `Zona paginado ${Date.now()}`;
  let userId: number;
  let token: string;
  let emptyUserId: number;
  let emptyToken: string;
  // ids en el orden esperado: más nuevo primero
  let expectedOrder: number[];

  beforeAll(async () => {
    const owner = await createTestUser({ prefix: "reports-pagination" });
    userId = owner.user.id;
    token = owner.token;
    const empty = await createTestUser({ prefix: "reports-pagination-empty" });
    emptyUserId = empty.user.id;
    emptyToken = empty.token;

    // misma fecha en dos filas: el desempate por id evita saltos y repetidos
    const dates = ["2024-01-01", "2024-03-01", "2024-03-01", "2024-05-01", "2024-07-01"];
    const created = [];
    for (const date of dates) {
      created.push(
        await prisma.report.create({
          data: {
            userId,
            reportType: "lost",
            status: "published",
            title: `Paginado ${date}`,
            imageUrl: "https://cdn.example.com/foto.jpg",
            locationAddress: zone,
            createdAt: new Date(`${date}T10:20:30.456Z`),
          },
        })
      );
    }
    expectedOrder = created
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
      .map((r) => r.id);
  });

  afterAll(async () => {
    await prisma.report.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, emptyUserId] } } });
    await prisma.$disconnect();
  });

  const feed = (query: object) => request(app).get("/api/reports").query({ zone, ...query });
  const mine = (query: object, authToken = token) =>
    request(app).get("/api/reports/mine").query(query).set("Authorization", `Bearer ${authToken}`);
  const ids = (page: Page) => page.items.map((r) => r.id);

  describe.each([
    ["GET /api/reports", feed],
    ["GET /api/reports/mine", mine],
  ])("%s", (_name, list) => {
    test("primera página, siguiente y fin de lista: sin repetir ni saltear", async () => {
      const page1 = await list({ limit: 2 });
      const page2 = await list({ limit: 2, cursor: page1.body.nextCursor });
      const page3 = await list({ limit: 2, cursor: page2.body.nextCursor });

      expect(page1.status).toBe(200);
      expect(ids(page1.body)).toEqual(expectedOrder.slice(0, 2));
      expect(ids(page2.body)).toEqual(expectedOrder.slice(2, 4));
      expect(ids(page3.body)).toEqual(expectedOrder.slice(4));
      expect(page3.body.nextCursor).toBeNull();
    });

    test("la última página completa no ofrece otra", async () => {
      const res = await list({ limit: expectedOrder.length });
      expect(ids(res.body)).toEqual(expectedOrder);
      expect(res.body.nextCursor).toBeNull();
    });

    test.each([{ limit: 0 }, { limit: 101 }, { limit: "abc" }, { cursor: "no-es-un-cursor" }])(
      "responde 400 con query inválida %o",
      async (query) => {
        expect((await list(query)).status).toBe(400);
      }
    );
  });

  test("order=asc pagina del más viejo al más nuevo", async () => {
    const page1 = await feed({ limit: 3, order: "asc" });
    const page2 = await feed({ limit: 3, order: "asc", cursor: page1.body.nextCursor });

    expect([...ids(page1.body), ...ids(page2.body)]).toEqual([...expectedOrder].reverse());
    expect(page2.body.nextCursor).toBeNull();
  });

  test("un reporte nuevo entre páginas no corre la siguiente", async () => {
    const page1 = await feed({ limit: 2 });
    const extra = await prisma.report.create({
      data: { userId, reportType: "lost", status: "published", title: "Nuevo", locationAddress: zone },
    });
    const page2 = await feed({ limit: 2, cursor: page1.body.nextCursor });
    await prisma.report.delete({ where: { id: extra.id } });

    expect(ids(page2.body)).toEqual(expectedOrder.slice(2, 4));
  });

  test("sin limit trae 24 por defecto", async () => {
    await prisma.report.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        userId: emptyUserId,
        reportType: "found" as const,
        status: "published" as const,
        title: `Lote ${i}`,
        locationAddress: `${zone} lote`,
      })),
    });
    const feedPage = await request(app).get("/api/reports").query({ zone: `${zone} lote` });
    const minePage = await mine({}, emptyToken);
    await prisma.report.deleteMany({ where: { userId: emptyUserId } });

    expect(feedPage.body.items).toHaveLength(24);
    expect(decodeCursor(feedPage.body.nextCursor)?.id).toBe(feedPage.body.items[23].id);
    expect(minePage.body.items).toHaveLength(24);
  });

  test("sin reportes: items vacío y nextCursor null", async () => {
    expect((await mine({}, emptyToken)).body).toEqual({ items: [], nextCursor: null });
    expect(await reportsService.list({ status: "pending" })).toEqual({ items: [], nextCursor: null });
  });
});
