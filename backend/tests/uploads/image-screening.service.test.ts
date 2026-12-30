import * as matchingService from "../../src/services/matching.service";
import {
  APPROVED_MAX_ENTRIES,
  APPROVED_TTL_MS,
  assertImageHasAnimal,
  screenUploadedImage,
} from "../../src/services/image-screening.service";

const NO_ANIMAL = { statusCode: 422 };

describe("image-screening.service", () => {
  const originalR2Url = process.env.R2_PUBLIC_URL;
  let analyzeSpy: jest.SpyInstance;
  let photoCount = 0;
  let photo: string;

  beforeEach(() => {
    process.env.R2_PUBLIC_URL = "https://pub-test.r2.dev";
    analyzeSpy = jest.spyOn(matchingService, "analyzeImage");
    // URL nueva por prueba: lo aprobado se recuerda en el módulo
    photo = `https://pub-test.r2.dev/pets/screening-${photoCount++}.jpg`;
  });

  afterEach(() => {
    if (originalR2Url === undefined) delete process.env.R2_PUBLIC_URL;
    else process.env.R2_PUBLIC_URL = originalR2Url;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test.each(["animal", "animal_low_quality"] as const)("no repite el análisis de una foto aprobada (%s)", async (verdict) => {
    analyzeSpy.mockResolvedValueOnce(verdict);
    await expect(screenUploadedImage(photo)).resolves.toBe(verdict);

    await assertImageHasAnimal(photo);

    expect(analyzeSpy).toHaveBeenCalledTimes(1);
  });

  test.each(["no_animal", "unavailable"] as const)("vuelve a analizar si la subida dio %s", async (verdict) => {
    analyzeSpy.mockResolvedValueOnce(verdict).mockResolvedValueOnce("no_animal");
    await screenUploadedImage(photo);

    await expect(assertImageHasAnimal(photo)).rejects.toMatchObject(NO_ANIMAL);
    expect(analyzeSpy).toHaveBeenCalledTimes(2);
  });

  test("analiza una foto que nunca pasó por el análisis de la subida", async () => {
    analyzeSpy.mockResolvedValueOnce("animal").mockResolvedValueOnce("no_animal");
    await screenUploadedImage(photo);

    await expect(assertImageHasAnimal(`${photo}?v=2`)).rejects.toMatchObject(NO_ANIMAL);
  });

  test("un nuevo análisis sin animal anula la aprobación anterior", async () => {
    analyzeSpy.mockResolvedValueOnce("animal").mockResolvedValue("no_animal");
    await screenUploadedImage(photo);
    await screenUploadedImage(photo);

    await expect(assertImageHasAnimal(photo)).rejects.toMatchObject(NO_ANIMAL);
  });

  test("la aprobación vence", async () => {
    jest.useFakeTimers({ now: 0 });
    analyzeSpy.mockResolvedValueOnce("animal").mockResolvedValue("no_animal");
    await screenUploadedImage(photo);

    jest.setSystemTime(APPROVED_TTL_MS - 1);
    await assertImageHasAnimal(photo);
    jest.setSystemTime(APPROVED_TTL_MS);

    await expect(assertImageHasAnimal(photo)).rejects.toMatchObject(NO_ANIMAL);
  });

  test("al llegar al máximo descarta la más vieja", async () => {
    analyzeSpy.mockResolvedValue("animal");
    await screenUploadedImage(photo);
    for (let i = 0; i < APPROVED_MAX_ENTRIES; i++) await screenUploadedImage(`${photo}?n=${i}`);
    analyzeSpy.mockResolvedValue("no_animal");

    await assertImageHasAnimal(`${photo}?n=${APPROVED_MAX_ENTRIES - 1}`);
    await expect(assertImageHasAnimal(photo)).rejects.toMatchObject(NO_ANIMAL);
  });
});
