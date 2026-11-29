import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import {
  CreateLeavePolicyInput,
  CreateLeaveTypeInput,
  ListLeavePoliciesQuery,
  UpdateLeavePolicyInput,
  UpdateLeaveTypeInput,
} from './leaveType.schema';

function formatPolicy(policy: {
  id: string;
  organizationId: string;
  leaveTypeId: string;
  yearlyQuota: Prisma.Decimal;
  monthlyLimit: Prisma.Decimal | null;
  allowHalfDay: boolean;
  requiresDocument: boolean;
  excludeWeekends: boolean;
  excludePublicHolidays: boolean;
  allowNegativeBalance: boolean;
  allowCarryForward: boolean;
  leaveYearStartMonth: number;
  effectiveFrom: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  leaveType?: { id: string; name: string; isPaid: boolean; isActive: boolean };
}) {
  return {
    id: policy.id,
    organizationId: policy.organizationId,
    leaveTypeId: policy.leaveTypeId,
    yearlyQuota: Number(policy.yearlyQuota),
    monthlyLimit: policy.monthlyLimit !== null ? Number(policy.monthlyLimit) : null,
    allowHalfDay: policy.allowHalfDay,
    requiresDocument: policy.requiresDocument,
    excludeWeekends: policy.excludeWeekends,
    excludePublicHolidays: policy.excludePublicHolidays,
    allowNegativeBalance: policy.allowNegativeBalance,
    allowCarryForward: policy.allowCarryForward,
    leaveYearStartMonth: policy.leaveYearStartMonth,
    effectiveFrom: policy.effectiveFrom.toISOString().slice(0, 10),
    isActive: policy.isActive,
    ...(policy.leaveType ? { leaveType: policy.leaveType } : {}),
    createdAt: policy.createdAt,
    updatedAt: policy.updatedAt,
  };
}

export async function listLeaveTypes() {
  const types = await prisma.leaveType.findMany({
    orderBy: { name: 'asc' },
    include: {
      leavePolicies: {
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      },
    },
  });

  return types.map((lt) => ({
    id: lt.id,
    name: lt.name,
    isPaid: lt.isPaid,
    isActive: lt.isActive,
    policies: lt.leavePolicies.map(formatPolicy),
    createdAt: lt.createdAt,
    updatedAt: lt.updatedAt,
  }));
}

export async function createLeaveType(input: CreateLeaveTypeInput) {
  const duplicate = await prisma.leaveType.findFirst({
    where: { name: { equals: input.name, mode: 'insensitive' } },
    select: { id: true },
  });
  if (duplicate) {
    throw new AppError(409, `Leave type "${input.name}" already exists`);
  }

  return prisma.leaveType.create({
    data: {
      name: input.name,
      isPaid: input.isPaid,
      isActive: input.isActive,
    },
  });
}

export async function updateLeaveType(id: string, input: UpdateLeaveTypeInput) {
  const existing = await prisma.leaveType.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'Leave type not found');
  }

  if (input.name && input.name.toLowerCase() !== existing.name.toLowerCase()) {
    const duplicate = await prisma.leaveType.findFirst({
      where: {
        name: { equals: input.name, mode: 'insensitive' },
        id: { not: id },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppError(409, `Leave type "${input.name}" already exists`);
    }
  }

  return prisma.leaveType.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.isPaid !== undefined ? { isPaid: input.isPaid } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
}

export async function deleteLeaveType(id: string) {
  const existing = await prisma.leaveType.findUnique({
    where: { id },
    include: {
      _count: {
        select: { leaveRequests: true },
      },
    },
  });

  if (!existing) {
    throw new AppError(404, 'Leave type not found');
  }

  if (existing._count.leaveRequests > 0) {
    throw new AppError(
      409,
      `Cannot delete leave type "${existing.name}" because ${existing._count.leaveRequests} leave request(s) reference it`,
    );
  }

  await prisma.leaveType.delete({ where: { id } });
}

export async function listLeavePolicies(query: ListLeavePoliciesQuery) {
  const where: Prisma.LeavePolicyWhereInput = {};
  if (query.leaveTypeId) where.leaveTypeId = query.leaveTypeId;
  if (query.isActive !== undefined) where.isActive = query.isActive;

  const policies = await prisma.leavePolicy.findMany({
    where,
    include: {
      leaveType: {
        select: { id: true, name: true, isPaid: true, isActive: true },
      },
    },
    orderBy: [{ leaveType: { name: 'asc' } }, { effectiveFrom: 'desc' }],
  });

  return policies.map(formatPolicy);
}

export async function createLeavePolicy(input: CreateLeavePolicyInput) {
  const [organization, leaveType] = await Promise.all([
    prisma.organization.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    }),
    prisma.leaveType.findUnique({
      where: { id: input.leaveTypeId },
      select: { id: true },
    }),
  ]);

  if (!organization) {
    throw new AppError(500, 'Organization is not configured');
  }
  if (!leaveType) {
    throw new AppError(404, 'Leave type not found');
  }

  const effectiveFrom = new Date(`${input.effectiveFrom}T00:00:00.000Z`);
  const duplicate = await prisma.leavePolicy.findUnique({
    where: {
      leaveTypeId_effectiveFrom: {
        leaveTypeId: input.leaveTypeId,
        effectiveFrom,
      },
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new AppError(
      409,
      `A policy for this leave type effective from ${input.effectiveFrom} already exists`,
    );
  }

  const created = await prisma.leavePolicy.create({
    data: {
      organizationId: organization.id,
      leaveTypeId: input.leaveTypeId,
      yearlyQuota: input.yearlyQuota,
      monthlyLimit: input.monthlyLimit ?? null,
      allowHalfDay: input.allowHalfDay,
      requiresDocument: input.requiresDocument,
      excludeWeekends: input.excludeWeekends,
      excludePublicHolidays: input.excludePublicHolidays,
      allowNegativeBalance: input.allowNegativeBalance,
      allowCarryForward: input.allowCarryForward,
      leaveYearStartMonth: input.leaveYearStartMonth,
      effectiveFrom,
      isActive: input.isActive,
    },
    include: {
      leaveType: { select: { id: true, name: true, isPaid: true, isActive: true } },
    },
  });

  return formatPolicy(created);
}

export async function updateLeavePolicy(id: string, input: UpdateLeavePolicyInput) {
  const existing = await prisma.leavePolicy.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'Leave policy not found');
  }

  const updated = await prisma.leavePolicy.update({
    where: { id },
    data: {
      ...(input.yearlyQuota !== undefined ? { yearlyQuota: input.yearlyQuota } : {}),
      ...(input.monthlyLimit !== undefined ? { monthlyLimit: input.monthlyLimit } : {}),
      ...(input.allowHalfDay !== undefined ? { allowHalfDay: input.allowHalfDay } : {}),
      ...(input.requiresDocument !== undefined
        ? { requiresDocument: input.requiresDocument }
        : {}),
      ...(input.excludeWeekends !== undefined ? { excludeWeekends: input.excludeWeekends } : {}),
      ...(input.excludePublicHolidays !== undefined
        ? { excludePublicHolidays: input.excludePublicHolidays }
        : {}),
      ...(input.allowNegativeBalance !== undefined
        ? { allowNegativeBalance: input.allowNegativeBalance }
        : {}),
      ...(input.allowCarryForward !== undefined
        ? { allowCarryForward: input.allowCarryForward }
        : {}),
      ...(input.leaveYearStartMonth !== undefined
        ? { leaveYearStartMonth: input.leaveYearStartMonth }
        : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
    include: {
      leaveType: { select: { id: true, name: true, isPaid: true, isActive: true } },
    },
  });

  return formatPolicy(updated);
}
