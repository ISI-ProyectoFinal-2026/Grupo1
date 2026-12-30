import { randomUUID } from "crypto";
import request from "supertest";
import { app } from "../../src/app";
import { prisma } from "../../src/db/client";
import * as adminSanctionsService from "../../src/services/admin-sanctions.service";
import { nextSweepAt, startImageSweep, sweepUnusedImages } from "../../src/services/image-cleanup.service";
import * as mailService from "../../src/services/mail.service";
import * as storageService from "../../src/services/storage.service";
import { mockImageModeration, publishReport, TEST_R2_PUBLIC_URL } from "../helpers/reports";
import { waitFor } from "../e2e/helpers/wait-for";
import { createTestUser } from "../helpers/users";

const R2_ENV = {
  R2_ENDPOINT: "https://test-account.r2.cloudflarestorage.com",
  R2_BUCKET_NAME: "test-bucket",
  R2_PUBLIC_URL: TEST_R2_PUBLIC_URL,
  R2_ACCESS_KEY_ID: "test-access-key-id",
  R2_SECRET_ACCESS_KEY: "test-secret-access-key",
};
const PASSWORD = "Password123";

const newKey = () => `pets/${randomUUID()}.jpg`;
const urlOf = (key: string) => `${TEST_R2_PUBLIC_URL}/${key}`;

// borrado de fotos en R2 (#288): base real, R2 simulado
describe("borrado de fotos sin uso", () => {
  const originalEnv = { ...process.env };
  const userIds: number[] = [];
  let deleteObjects: jest.SpyInstance;

  beforeEach(() => {
    Object.assign(process.env, R2_ENV);
    mockImageModeration();
    deleteObjects = jest.spyOn(storageService, "deleteObjects").mockResolvedValue();
    jest.spyOn(mailService, "sendAccountDeleted").mockResolvedValue();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  async function newUser(prefix: string, role?: "admin") {
    const created = await createTestUser({ prefix, password: PASSWORD, role });
    userIds.push(created.user.id);
    return { id: created.user.id, auth: { Authorization: `Bearer ${created.token}` } };
  }

  async function newBusiness(userId: number) {
    return prisma.business.create({
      data: {
        userId,
        name: "Veterinaria",
        cuit: `img-${randomUUID()}`,
        address: "Calle 1",
        phone: "123",
        category: "VETERINARIA",
      },
    });
  }

  const newAd = (businessId: number, key: string) =>
    prisma.ad.create({ data: { businessId, title: "Anuncio", body: "Texto", imageUrl: urlOf(key), radiusKm: 5 } });

  // el borrado corre después de responder
  async function deletedKeys(): Promise<string[]> {
    await waitFor(async () => deleteObjects.mock.calls.length > 0 || undefined);
    return deleteObjects.mock.calls.flatMap(([keys]) => keys as string[]).sort();
  }

  test("eliminar una mascota borra sus fotos", async () => {
    const user = await newUser("img-pet");
    const keys = [newKey(), newKey()];
    const pet = await prisma.pet.create({ data: { userId: user.id, photoUrls: keys.map(urlOf) } });

    await request(app).delete(`/api/pets/${pet.id}`).set(user.auth).expect(204);

    expect(await deletedKeys()).toEqual([...keys].sort());
  });

  test("cambiar las fotos de una mascota borra solo la que se quitó", async () => {
    const user = await newUser("img-pet-edit");
    const [kept, removed, added] = [newKey(), newKey(), newKey()];
    const pet = await prisma.pet.create({ data: { userId: user.id, photoUrls: [urlOf(kept), urlOf(removed)] } });

    await request(app)
      .put(`/api/pets/${pet.id}`)
      .set(user.auth)
      .send({ photoUrls: [urlOf(kept), urlOf(added)] })
      .expect(200);

    expect(await deletedKeys()).toEqual([removed]);
  });

  test("una foto compartida se borra recién cuando nadie más la usa", async () => {
    const user = await newUser("img-shared");
    const [shared, own] = [newKey(), newKey()];
    const pet = await prisma.pet.create({ data: { userId: user.id, photoUrls: [urlOf(shared), urlOf(own)] } });
    const report = await prisma.report.create({
      data: { userId: user.id, reportType: "lost", title: "Perdido", imageUrl: urlOf(shared) },
    });

    await request(app).delete(`/api/pets/${pet.id}`).set(user.auth).expect(204);
    expect(await deletedKeys()).toEqual([own]);

    deleteObjects.mockClear();
    await request(app).delete(`/api/reports/${report.id}`).set(user.auth).expect(204);
    expect(await deletedKeys()).toEqual([`flyers/report-${report.id}.png`, shared].sort());
  });

  test("otra forma de escribir la dirección no permite borrar la foto de otra persona", async () => {
    const victim = await newUser("img-victim");
    const attacker = await newUser("img-attacker");
    const [key, own] = [newKey(), newKey()];
    await prisma.pet.create({ data: { userId: victim.id, photoUrls: [urlOf(key)] } });
    const pet = await prisma.pet.create({
      data: { userId: attacker.id, photoUrls: [`${urlOf(key)}?v=1`, urlOf(key.replace("pets", "%70ets")), urlOf(own)] },
    });

    await request(app).delete(`/api/pets/${pet.id}`).set(attacker.auth).expect(204);

    expect(await deletedKeys()).toEqual([own]);
  });

  test("solo se borran fotos subidas por usuarios: demo, flyers ajenos y otros sitios no", async () => {
    const user = await newUser("img-foreign");
    const own = newKey();
    const pet = await prisma.pet.create({
      data: {
        userId: user.id,
        photoUrls: [urlOf("demo/abc.jpg"), urlOf("flyers/report-1.png"), `https://otro.example/${newKey()}`, urlOf(own)],
      },
    });

    await request(app).delete(`/api/pets/${pet.id}`).set(user.auth).expect(204);

    expect(await deletedKeys()).toEqual([own]);
  });

  test("cambiar las fotos de un reporte borra las reemplazadas y conserva las demás", async () => {
    const user = await newUser("img-report-edit");
    const [main, extra, added] = [newKey(), newKey(), newKey()];
    const report = await prisma.report.create({
      data: { userId: user.id, reportType: "lost", title: "Perdido", imageUrl: urlOf(main), extraImageUrls: [urlOf(extra)] },
    });
    await publishReport(report.id);

    // la extra pasa a principal: sigue en uso
    await request(app)
      .put(`/api/reports/${report.id}`)
      .set(user.auth)
      .send({ imageUrl: urlOf(extra), extraImageUrls: [urlOf(added)] })
      .expect(200);

    expect(await deletedKeys()).toEqual([main]);
  });

  test("cambiar o eliminar un anuncio borra su imagen", async () => {
    const user = await newUser("img-ad");
    const business = await newBusiness(user.id);
    const [first, second] = [newKey(), newKey()];
    const ad = await newAd(business.id, first);

    await request(app)
      .put(`/api/businesses/me/ads/${ad.id}`)
      .set(user.auth)
      .send({ imageUrl: urlOf(second) })
      .expect(200);
    expect(await deletedKeys()).toEqual([first]);

    deleteObjects.mockClear();
    await request(app).delete(`/api/businesses/me/ads/${ad.id}`).set(user.auth).expect(204);
    expect(await deletedKeys()).toEqual([second]);
  });

  // cuenta con una imagen en cada lugar; devuelve las claves que tienen que borrarse
  async function seedAccount(userId: number, otherId: number): Promise<string[]> {
    const [pet, main, extra, flyer, sent, received, ad] = Array.from({ length: 7 }, newKey);
    await prisma.pet.create({ data: { userId, photoUrls: [urlOf(pet)] } });
    const report = await prisma.report.create({
      data: {
        userId,
        reportType: "lost",
        title: "Perdido",
        imageUrl: urlOf(main),
        extraImageUrls: [urlOf(extra)],
        customFlyerUrl: urlOf(flyer),
      },
    });
    const chat = await prisma.chat.create({
      data: { userAId: Math.min(userId, otherId), userBId: Math.max(userId, otherId), reportId: report.id },
    });
    await prisma.message.createMany({
      data: [
        { chatId: chat.id, senderId: userId, imageUrl: urlOf(sent) },
        { chatId: chat.id, senderId: otherId, imageUrl: urlOf(received) },
        { chatId: chat.id, senderId: userId, content: "hola" },
      ],
    });
    await newAd((await newBusiness(userId)).id, ad);
    return [pet, main, extra, flyer, sent, received, ad, `flyers/report-${report.id}.png`].sort();
  }

  test("la baja propia borra todas las imágenes de la cuenta", async () => {
    const user = await newUser("img-account");
    const other = await newUser("img-account-other");
    const expected = await seedAccount(user.id, other.id);

    await request(app).delete("/api/auth/me").set(user.auth).send({ password: PASSWORD }).expect(204);

    expect(await deletedKeys()).toEqual(expected);
  });

  test("la baja definitiva por sanción también", async () => {
    const user = await newUser("img-sanction");
    const admin = await newUser("img-sanction-admin", "admin");
    const expected = await seedAccount(user.id, admin.id);
    const sanction = await prisma.accountSanction.create({
      data: {
        userId: user.id,
        severity: "severe",
        kind: "provisional",
        status: "active",
        reason: "x",
        triggeringReportIds: [],
        startsAt: new Date(),
      },
    });

    await expect(adminSanctionsService.confirm(admin.id, sanction.id, "confirmada")).resolves.toMatchObject({
      accountDeleted: true,
    });

    expect(await deletedKeys()).toEqual(expected);
  });

  test("si R2 falla, la eliminación se mantiene y el error queda registrado", async () => {
    const user = await newUser("img-r2-down");
    const pet = await prisma.pet.create({ data: { userId: user.id, photoUrls: [urlOf(newKey())] } });
    deleteObjects.mockRejectedValue(new Error("R2 caído"));
    const log = jest.spyOn(console, "error").mockImplementation();

    await request(app).delete(`/api/pets/${pet.id}`).set(user.auth).expect(204);

    await waitFor(async () => log.mock.calls.some(([message]) => String(message).startsWith("[imagenes]")) || undefined);
    expect(await prisma.pet.count({ where: { id: pet.id } })).toBe(0);
  });

  test("sin R2 configurado no intenta borrar", async () => {
    delete process.env.R2_BUCKET_NAME;
    const user = await newUser("img-no-r2");
    const pet = await prisma.pet.create({ data: { userId: user.id, photoUrls: [urlOf(newKey())] } });

    await request(app).delete(`/api/pets/${pet.id}`).set(user.auth).expect(204);

    expect(deleteObjects).not.toHaveBeenCalled();
  });

  describe("limpieza semanal", () => {
    const NOW = new Date("2026-12-27T04:00:00Z");
    const daysOld = (key: string, days: number) => ({ key, lastModified: new Date(NOW.getTime() - days * 86_400_000) });

    function mockBucket(objects: storageService.StoredObject[]) {
      jest
        .spyOn(storageService, "listObjects")
        .mockImplementation(async (prefix) => objects.filter((object) => object.key.startsWith(prefix)));
    }

    test("borra lo que nadie usa y conserva lo usado, lo reciente y lo ajeno a la app", async () => {
      const user = await newUser("img-sweep");
      const [inPet, inMessage, unused, recent] = [newKey(), newKey(), newKey(), newKey()];
      await prisma.pet.create({ data: { userId: user.id, photoUrls: [urlOf(inPet)] } });
      const other = await newUser("img-sweep-other");
      const chat = await prisma.chat.create({ data: { userAId: user.id, userBId: other.id } });
      await prisma.message.create({ data: { chatId: chat.id, senderId: user.id, imageUrl: urlOf(inMessage) } });
      const report = await prisma.report.create({ data: { userId: user.id, reportType: "lost", title: "Perdido" } });
      mockBucket([
        daysOld(inPet, 60),
        daysOld(inMessage, 60),
        daysOld(unused, 2),
        daysOld(recent, 0.5),
        daysOld("pets/otra-cosa.jpg", 60),
        daysOld(`flyers/report-${report.id}.png`, 60),
        daysOld("flyers/report-2147483647.png", 60),
      ]);

      await expect(sweepUnusedImages(NOW)).resolves.toBe(2);

      expect(deleteObjects).toHaveBeenCalledWith([unused, "flyers/report-2147483647.png"]);
    });

    test("con una base sin fotos no borra nada", async () => {
      mockBucket([daysOld(newKey(), 60)]);
      jest.spyOn(prisma, "$queryRaw").mockResolvedValue([] as never);
      jest.spyOn(console, "warn").mockImplementation();

      await expect(sweepUnusedImages(NOW)).resolves.toBe(0);

      expect(deleteObjects).not.toHaveBeenCalled();
    });

    test.each([
      ["entre semana", new Date(2026, 11, 30, 17), new Date(2027, 0, 3, 4)],
      ["domingo antes de las 4", new Date(2026, 11, 27, 3), new Date(2026, 11, 27, 4)],
      ["domingo a las 4", new Date(2026, 11, 27, 4), new Date(2027, 0, 3, 4)],
    ])("próxima ejecución %s", (_name, now, expected) => {
      expect(nextSweepAt(now)).toEqual(expected);
    });

    test("solo se programa con IMAGE_SWEEP_ENABLED=true", () => {
      const timer = jest.spyOn(global, "setTimeout").mockReturnValue({ unref: jest.fn() } as never);
      startImageSweep({});
      startImageSweep({ IMAGE_SWEEP_ENABLED: "false" });
      expect(timer).not.toHaveBeenCalled();
      startImageSweep({ IMAGE_SWEEP_ENABLED: "true" });
      expect(timer).toHaveBeenCalledTimes(1);
    });
  });
});
