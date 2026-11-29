import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { CreateHolidayInput, ListHolidaysQuery, UpdateHolidayInput } from './holiday.schema';

function formatHoliday(row: {
  id: string;
  holidayDate: Date;
  name: string;
  createdById: string;
  createdAt: Date;
  createdBy?: { id: string; email: string };
}) {
  return {
    id: row.id,
    holidayDate: row.holidayDate.toISOString().slice(0, 10),
    name: row.name,
    createdById: row.createdById,
    ...(row.createdBy ? { createdBy: row.createdBy } : {}),
    createdAt: row.createdAt,
  };
}

export async function listHolidays(query: ListHolidaysQuery) {
  const where: Prisma.PublicHolidayWhereInput = {};
  if (query.year) {
    where.holidayDate = {
      gte: new Date(Date.UTC(query.year, 0, 1)),
      lte: new Date(Date.UTC(query.year, 11, 31)),
    };
  }

  const rows = await prisma.publicHoliday.findMany({
    where,
    orderBy: { holidayDate: 'asc' },
    include: {
      createdBy: { select: { id: true, email: true } },
    },
  });

  return rows.map(formatHoliday);
}

export async function createHoliday(input: CreateHolidayInput, actorUserId: string) {
  const holidayDate = new Date(`${input.holidayDate}T00:00:00.000Z`);
  const existing = await prisma.publicHoliday.findUnique({
    where: { holidayDate },
    select: { id: true },
  });
  if (existing) {
    throw new AppError(409, `A public holiday on ${input.holidayDate} already exists`);
  }

  const created = await prisma.publicHoliday.create({
    data: {
      holidayDate,
      name: input.name,
      createdById: actorUserId,
    },
    include: {
      createdBy: { select: { id: true, email: true } },
    },
  });

  return formatHoliday(created);
}

export async function updateHoliday(id: string, input: UpdateHolidayInput) {
  const existing = await prisma.publicHoliday.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'Public holiday not found');
  }

  let nextDate: Date | undefined;
  if (input.holidayDate) {
    nextDate = new Date(`${input.holidayDate}T00:00:00.000Z`);
    if (nextDate.getTime() !== existing.holidayDate.getTime()) {
      const duplicate = await prisma.publicHoliday.findUnique({
        where: { holidayDate: nextDate },
        select: { id: true },
      });
      if (duplicate) {
        throw new AppError(409, `A public holiday on ${input.holidayDate} already exists`);
      }
    }
  }

  const updated = await prisma.publicHoliday.update({
    where: { id },
    data: {
      ...(nextDate ? { holidayDate: nextDate } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
    },
    include: {
      createdBy: { select: { id: true, email: true } },
    },
  });

  return formatHoliday(updated);
}

export async function deleteHoliday(id: string) {
  const existing = await prisma.publicHoliday.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError(404, 'Public holiday not found');
  }

  await prisma.publicHoliday.delete({ where: { id } });
}
