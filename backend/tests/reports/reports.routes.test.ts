import request from "supertest";
import { createTestUser } from "../helpers/users";
import { app } from "../../src/app";
import { prisma } from "../../src/db/client";
import { createPublishedReport, mockImageModeration, TEST_IMAGE_URL } from "../helpers/reports";

describe("GET/POST/PUT/DELETE /api/reports", () => {
  let userId: number;
  let token: string;
  const createdReportIds: number[] = [];
  const baseReportData = {
    reportType: "found",
    title: "Perrito encontrado en Plaza de Mayo",
    description: "Cachorro mestizo, collar rojo",
    location: { lat: -34.6037, lng: -58.3816 },
    locationAddress: "Plaza de Mayo, CABA",
  };

  let otherUserId: number;
  let otherToken: string;
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    const user = await createTestUser({ prefix: "reports-routes-test" });
    userId = user.user.id;
    token = user.token;

    const otherUser = await createTestUser({ prefix: "reports-routes-test-other" });
    otherUserId = otherUser.user.id;
    otherToken = otherUser.token;
  });

  // las imágenes tienen que venir del bucket R2 (#229)
  beforeEach(() => {
    mockImageModeration();
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
    while (createdReportIds.length > 0) {
      const id = createdReportIds.pop()!;
      await prisma.report.deleteMany({ where: { id } });
    }
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
    await prisma.user.delete({ where: { id: otherUserId } });
    await prisma.$disconnect();
  });

  test("POST /api/reports crea un reporte y responde 201 con status pending", async () => {
    const res = await request(app)
      .post("/api/reports").set("Authorization", `Bearer ${token}`)
      .send({ userId, ...baseReportData, imageUrl: TEST_IMAGE_URL });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("pending");
    expect(res.body.petId).toBeNull();
    expect(res.body.location).toEqual({ lat: expect.any(Number), lng: expect.any(Number) });
    createdReportIds.push(res.body.id);
  });

  test("POST /api/reports responde 400 si falta location (PIN de coordenadas)", async () => {
    const { location, ...withoutLocation } = baseReportData;
    const res = await request(app).post("/api/reports").set("Authorization", `Bearer ${token}`).send({ userId, ...withoutLocation, imageUrl: TEST_IMAGE_URL });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  test("POST /api/reports responde 400 si falta imageUrl (la foto es obligatoria)", async () => {
    const res = await request(app).post("/api/reports").set("Authorization", `Bearer ${token}`).send({ userId, ...baseReportData });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  test("POST /api/reports responde 400 si falta title", async () => {
    const { title, ...withoutTitle } = baseReportData;
    const res = await request(app).post("/api/reports").set("Authorization", `Bearer ${token}`).send({ userId, ...withoutTitle, imageUrl: TEST_IMAGE_URL });
    expect(res.status).toBe(400);
  });

  test("POST /api/reports responde 400 si el JSON del body está mal formado", async () => {
    const res = await request(app)
      .post("/api/reports").set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "application/json")
      .send('{"userId":1,"title":"Malformado"');
    expect(res.status).toBe(400);
  });

  test("GET /api/reports responde 200 con una página e incluye el creado", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).get("/api/reports");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items.some((r: { id: number }) => r.id === created.id)).toBe(true);
  });

  test("GET /api/reports?type=found filtra por tipo", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).get("/api/reports?type=found&status=published");
    expect(res.status).toBe(200);
    expect(res.body.items.some((r: { id: number }) => r.id === created.id)).toBe(true);
  });

  test("GET /api/reports/:id responde 200 con el reporte", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).get(`/api/reports/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(created.id);
  });

  test("GET /api/reports/:id responde 404 si no existe", async () => {
    const res = await request(app).get("/api/reports/999999999");
    expect(res.status).toBe(404);
  });

  test("GET /api/reports/:id responde 400 si el id no es numérico", async () => {
    const res = await request(app).get("/api/reports/abc");
    expect(res.status).toBe(400);
  });

  test("PUT /api/reports/:id actualiza el reporte", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).put(`/api/reports/${created.id}`).set("Authorization", `Bearer ${token}`).send({ title: "Actualizado" });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Actualizado");
  });

  test("PUT /api/reports/:id responde 404 si no existe", async () => {
    const res = await request(app).put("/api/reports/999999999").set("Authorization", `Bearer ${token}`).send({ title: "x" });
    expect(res.status).toBe(404);
  });

  test("PUT /api/reports/:id responde 403 si el usuario no es el autor", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app)
      .put(`/api/reports/${created.id}`).set("Authorization", `Bearer ${otherToken}`)
      .send({ title: "Robado" });
    expect(res.status).toBe(403);
  });

  test("DELETE /api/reports/:id elimina el reporte y responde 204", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    const res = await request(app).delete(`/api/reports/${created.id}`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(204);

    const getRes = await request(app).get(`/api/reports/${created.id}`);
    expect(getRes.status).toBe(404);
  });

  // #242: embedding, coincidencias y denuncias se borran en cascada con el reporte
  describe("DELETE /api/reports/:id con filas dependientes (#242)", () => {
    async function deleteAsOwner(id: number) {
      return request(app).delete(`/api/reports/${id}`).set("Authorization", `Bearer ${token}`);
    }

    test("borra el embedding del reporte", async () => {
      const created = await createPublishedReport(token, { userId, ...baseReportData });
      createdReportIds.push(created.id);
      const literal = `[${Array(768).fill(0.1).join(",")}]`;
      await prisma.$executeRaw`
        INSERT INTO report_embeddings (report_id, embedding) VALUES (${created.id}, ${literal}::vector)
      `;

      const res = await deleteAsOwner(created.id);
      expect(res.status).toBe(204);

      const embeddings = await prisma.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*) AS count FROM report_embeddings WHERE report_id = ${created.id}
      `;
      expect(Number(embeddings[0].count)).toBe(0);
    });

    test.each(["lost", "found"] as const)(
      "borra las coincidencias cuando el reporte eliminado es el %s",
      async (deletedSide) => {
        const lost = await createPublishedReport(token, { userId, ...baseReportData, reportType: "lost" });
        createdReportIds.push(lost.id);
        const found = await createPublishedReport(token, { userId, ...baseReportData, reportType: "found" });
        createdReportIds.push(found.id);
        const match = await prisma.reportMatch.create({
          data: { reportLostId: lost.id, reportFoundId: found.id, similarityScore: 0.9, status: "pending" },
        });

        const deleted = deletedSide === "lost" ? lost : found;
        const kept = deletedSide === "lost" ? found : lost;
        const res = await deleteAsOwner(deleted.id);
        expect(res.status).toBe(204);

        expect(await prisma.reportMatch.findUnique({ where: { id: match.id } })).toBeNull();
        expect(await prisma.report.findUnique({ where: { id: kept.id } })).not.toBeNull();
      }
    );

    test("borra las denuncias del reporte", async () => {
      const created = await createPublishedReport(token, { userId, ...baseReportData });
      createdReportIds.push(created.id);
      const flag = await prisma.reportFlag.create({
        data: { reportId: created.id, userId: otherUserId, reason: "spam" },
      });

      const res = await deleteAsOwner(created.id);
      expect(res.status).toBe(204);

      expect(await prisma.reportFlag.findUnique({ where: { id: flag.id } })).toBeNull();
      expect(await prisma.user.findUnique({ where: { id: otherUserId } })).not.toBeNull();
    });
  });

  test("DELETE /api/reports/:id responde 404 si no existe", async () => {
    const res = await request(app).delete("/api/reports/999999999").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  test("DELETE /api/reports/:id responde 403 si el usuario no es el autor", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).delete(`/api/reports/${created.id}`).set("Authorization", `Bearer ${otherToken}`);
    expect(res.status).toBe(403);
  });

  test("POST /api/reports responde con tag ENCONTRADO cuando reportType es found", async () => {
    const res = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(res.id);
    expect(res.tag).toEqual({ label: "ENCONTRADO", color: expect.any(String) });
  });

  test("PUT /api/reports/:id con status resolved responde con tag RESUELTO", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).put(`/api/reports/${created.id}`).set("Authorization", `Bearer ${token}`).send({ status: "resolved" });
    expect(res.body.tag.label).toBe("RESUELTO");
  });

  // `update()` solo valida propiedad, no la transición de estado. Si el autor
  // pudiera enviar `published`, saltearía el gate de moderación del Backend IA.
  test.each(["published", "pending", "rejected"])(
    "PUT /api/reports/:id responde 400 al intentar forzar status %s",
    async (status) => {
      const created = await createPublishedReport(token, { userId, ...baseReportData });
      createdReportIds.push(created.id);

      const res = await request(app)
        .put(`/api/reports/${created.id}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ status });

      expect(res.status).toBe(400);

      const stored = await request(app).get(`/api/reports/${created.id}`);
      expect(stored.body.status).toBe(created.status);
    }
  );

  test("POST /api/reports responde 400 si imageUrl no es una URL http/https", async () => {
    const res = await request(app)
      .post("/api/reports")
      .set("Authorization", `Bearer ${token}`)
      .send({ userId, ...baseReportData, imageUrl: "javascript:alert(1)" });

    expect(res.status).toBe(400);
  });

  test("GET /api/reports/:id/matches responde 200 con la lista de matches sugeridos", async () => {
    const lost = await createPublishedReport(token, { userId, ...baseReportData, reportType: "lost", title: "Perdido cerca de Once" });
    createdReportIds.push(lost.id);
    const found = await createPublishedReport(token, { userId, ...baseReportData, reportType: "found", title: "Encontrado en Once" });
    createdReportIds.push(found.id);

    await prisma.reportMatch.create({
      data: { reportLostId: lost.id, reportFoundId: found.id, similarityScore: 0.81, status: "pending" },
    });

    const res = await request(app).get(`/api/reports/${lost.id}/matches`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      reportId: found.id,
      title: "Encontrado en Once",
      reportType: "found",
      similarityScore: 0.81,
      status: "pending",
    });

    await prisma.reportMatch.deleteMany({ where: { reportLostId: lost.id, reportFoundId: found.id } });
  });

  test("GET /api/reports/:id/matches responde 200 con un array vacío si no hay matches", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).get(`/api/reports/${created.id}/matches`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test("GET /api/reports/:id/matches responde 401 sin token (no scrapeable por anónimos)", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).get(`/api/reports/${created.id}/matches`);
    expect(res.status).toBe(401);
  });

  test("GET /api/reports/:id/matches responde 404 si el reporte no existe", async () => {
    const res = await request(app).get("/api/reports/999999999/matches").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  test("GET /api/reports sin filtros solo trae reportes activos (published)", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);
    await request(app).put(`/api/reports/${created.id}`).set("Authorization", `Bearer ${token}`).send({ status: "resolved" });

    const res = await request(app).get("/api/reports");
    expect(res.status).toBe(200);
    expect(res.body.items.some((r: { id: number }) => r.id === created.id)).toBe(false);
  });

  test("GET /api/reports?zone= filtra por zona", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData, locationAddress: "Plaza de Mayo, CABA" });
    createdReportIds.push(created.id);

    const res = await request(app).get("/api/reports?zone=Plaza de Mayo");
    expect(res.status).toBe(200);
    expect(res.body.items.some((r: { id: number }) => r.id === created.id)).toBe(true);
  });

  test("GET /api/reports?order=asc responde 200 y acepta el parámetro", async () => {
    const res = await request(app).get("/api/reports?order=asc");
    expect(res.status).toBe(200);
  });

  test("POST /api/reports/:id/close responde 200 con status resolved", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).post(`/api/reports/${created.id}/close`).set("Authorization", `Bearer ${token}`).send({ userId });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("resolved");
    expect(res.body.tag.label).toBe("RESUELTO");
  });

  test("POST /api/reports/:id/close responde 404 si el reporte no existe", async () => {
    const res = await request(app).post("/api/reports/999999999/close").set("Authorization", `Bearer ${token}`).send({ userId });
    expect(res.status).toBe(404);
  });

  test("POST /api/reports/:id/close responde 403 si el usuario no es el autor", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);

    const res = await request(app).post(`/api/reports/${created.id}/close`).set("Authorization", `Bearer ${otherToken}`).send({});
    expect(res.status).toBe(403);
  });

  test("POST /api/reports/:id/close responde 409 si el reporte ya está resuelto", async () => {
    const created = await createPublishedReport(token, { userId, ...baseReportData });
    createdReportIds.push(created.id);
    await request(app).post(`/api/reports/${created.id}/close`).set("Authorization", `Bearer ${token}`).send({ userId });

    const res = await request(app).post(`/api/reports/${created.id}/close`).set("Authorization", `Bearer ${token}`).send({ userId });
    expect(res.status).toBe(409);
  });

  test.each(["pending", "rejected"] as const)(
    "POST /api/reports/:id/close responde 409 si el reporte está %s",
    async (status) => {
      const created = await createPublishedReport(token, { userId, ...baseReportData });
      createdReportIds.push(created.id);
      await prisma.report.update({ where: { id: created.id }, data: { status } });

      const res = await request(app).post(`/api/reports/${created.id}/close`).set("Authorization", `Bearer ${token}`).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe("Solo se pueden cerrar reportes publicados");
    }
  );

  test.each(["pending", "rejected"] as const)(
    "PUT /api/reports/:id con status resolved responde 409 si el reporte está %s",
    async (status) => {
      const created = await createPublishedReport(token, { userId, ...baseReportData });
      createdReportIds.push(created.id);
      await prisma.report.update({ where: { id: created.id }, data: { status } });

      const res = await request(app).put(`/api/reports/${created.id}`).set("Authorization", `Bearer ${token}`).send({ status: "resolved" });
      expect(res.status).toBe(409);
    }
  );

  test("POST /api/reports con imageUrl crea el reporte con status pending y GET /api/reports?status=pending lo incluye", async () => {
    const created = await request(app)
      .post("/api/reports").set("Authorization", `Bearer ${token}`)
      .send({ userId, ...baseReportData, imageUrl: TEST_IMAGE_URL });
    createdReportIds.push(created.body.id);

    expect(created.status).toBe(201);
    expect(created.body.status).toBe("pending");

    const feed = await request(app).get("/api/reports");
    expect(feed.body.items.some((r: { id: number }) => r.id === created.body.id)).toBe(false);

    const queue = await request(app)
      .get("/api/reports?status=pending")
      .set("Authorization", `Bearer ${token}`);
    expect(queue.status).toBe(200);
    expect(queue.body.items.some((r: { id: number }) => r.id === created.body.id)).toBe(true);
  });

  describe("visibilidad de pending/rejected (#180)", () => {
    async function createHiddenReport(status: "pending" | "rejected") {
      const created = await request(app)
        .post("/api/reports")
        .set("Authorization", `Bearer ${token}`)
        .send({ userId, ...baseReportData, imageUrl: TEST_IMAGE_URL });
      createdReportIds.push(created.body.id);
      if (status === "rejected") {
        await prisma.report.update({ where: { id: created.body.id }, data: { status: "rejected" } });
      }
      return created.body.id as number;
    }

    test.each(["pending", "rejected"] as const)(
      "GET /api/reports/:id con status %s responde 404 para anonimo",
      async (status) => {
        const id = await createHiddenReport(status);
        const res = await request(app).get(`/api/reports/${id}`);
        expect(res.status).toBe(404);
      }
    );

    test.each(["pending", "rejected"] as const)(
      "GET /api/reports/:id con status %s responde 404 para otro usuario autenticado",
      async (status) => {
        const id = await createHiddenReport(status);
        const res = await request(app).get(`/api/reports/${id}`).set("Authorization", `Bearer ${otherToken}`);
        expect(res.status).toBe(404);
      }
    );

    test.each(["pending", "rejected"] as const)(
      "GET /api/reports/:id con status %s responde 200 para el dueño",
      async (status) => {
        const id = await createHiddenReport(status);
        const res = await request(app).get(`/api/reports/${id}`).set("Authorization", `Bearer ${token}`);
        expect(res.status).toBe(200);
        expect(res.body.status).toBe(status);
      }
    );

    test("GET /api/reports?status=pending responde 200 sin reportes para anonimo", async () => {
      const id = await createHiddenReport("pending");
      const res = await request(app).get("/api/reports?status=pending");
      expect(res.status).toBe(200);
      expect(res.body.items.some((r: { id: number }) => r.id === id)).toBe(false);
    });

    test("GET /api/reports?status=pending no incluye el pending de otro usuario", async () => {
      const id = await createHiddenReport("pending");
      const res = await request(app)
        .get("/api/reports?status=pending")
        .set("Authorization", `Bearer ${otherToken}`);
      expect(res.status).toBe(200);
      expect(res.body.items.some((r: { id: number }) => r.id === id)).toBe(false);
    });
  });

  // "Mis reportes" (#225): el dueño ve los suyos en cualquier estado.
  describe("GET /api/reports/mine", () => {
    test("responde 401 sin sesión", async () => {
      const res = await request(app).get("/api/reports/mine");
      expect(res.status).toBe(401);
    });

    test("devuelve los reportes propios en todos los estados, del más nuevo al más viejo", async () => {
      const ids: number[] = [];
      for (const status of ["pending", "published", "rejected", "resolved"] as const) {
        const created = await request(app)
          .post("/api/reports")
          .set("Authorization", `Bearer ${token}`)
          .send({ userId, ...baseReportData, imageUrl: TEST_IMAGE_URL });
        createdReportIds.push(created.body.id);
        ids.push(created.body.id);
        if (status !== "pending") {
          await prisma.report.update({ where: { id: created.body.id }, data: { status } });
        }
      }

      const res = await request(app).get("/api/reports/mine").set("Authorization", `Bearer ${token}`);

      expect(res.status).toBe(200);
      const mine = res.body.items.filter((r: { id: number }) => ids.includes(r.id));
      expect(mine.map((r: { status: string }) => r.status)).toEqual(["resolved", "rejected", "published", "pending"]);
      expect(res.body.items.every((r: { userId: number }) => r.userId === userId)).toBe(true);
    });

    test("no incluye reportes de otro usuario", async () => {
      const other = await createPublishedReport(otherToken, { userId: otherUserId, ...baseReportData });
      createdReportIds.push(other.id);

      const res = await request(app).get("/api/reports/mine").set("Authorization", `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.items.some((r: { id: number }) => r.id === other.id)).toBe(false);
    });
  });
});
