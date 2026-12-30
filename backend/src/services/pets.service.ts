import { Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import { AppError } from "../errors/app-error";
import { releaseImages } from "./image-cleanup.service";
import { assertImagesHaveAnimals } from "./image-screening.service";
import { CreatePetInput, UpdatePetInput } from "../validators/pets.validator";

function isPrismaKnownError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

export function list(userId: number) {
  return prisma.pet.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
}

export async function create(data: CreatePetInput & { userId: number }) {
  await assertImagesHaveAnimals(data.photoUrls);

  try {
    return await prisma.pet.create({ data });
  } catch (error) {
    if (isPrismaKnownError(error, "P2003")) {
      throw new AppError(400, "userId no corresponde a un usuario existente");
    }
    throw error;
  }
}

export async function getById(id: number) {
  const pet = await prisma.pet.findUnique({ where: { id } });
  if (!pet) {
    throw new AppError(404, "Mascota no encontrada");
  }
  return pet;
}

export async function getOwnedById(id: number, userId: number) {
  const pet = await getById(id);
  if (pet.userId !== userId) {
    throw new AppError(403, "No tenés permiso para ver esta mascota");
  }
  return pet;
}

export async function update(id: number, userId: number, data: UpdatePetInput) {
  const pet = await getById(id);
  if (pet.userId !== userId) {
    throw new AppError(403, "No tenés permiso para modificar esta mascota");
  }
  // solo las fotos nuevas: las guardadas ya pasaron el screening
  if (data.photoUrls) {
    await assertImagesHaveAnimals(data.photoUrls.filter((url) => !pet.photoUrls.includes(url)));
  }

  let updated;
  try {
    updated = await prisma.pet.update({ where: { id }, data });
  } catch (error) {
    if (isPrismaKnownError(error, "P2025")) {
      throw new AppError(404, "Mascota no encontrada");
    }
    throw error;
  }
  const { photoUrls } = data;
  if (photoUrls) releaseImages({ urls: pet.photoUrls.filter((url) => !photoUrls.includes(url)) });
  return updated;
}

export async function remove(id: number, userId: number) {
  const pet = await getById(id);
  if (pet.userId !== userId) {
    throw new AppError(403, "No tenés permiso para eliminar esta mascota");
  }

  try {
    await prisma.pet.delete({ where: { id } });
  } catch (error) {
    if (isPrismaKnownError(error, "P2025")) {
      throw new AppError(404, "Mascota no encontrada");
    }
    throw error;
  }
  releaseImages({ urls: pet.photoUrls });
}
