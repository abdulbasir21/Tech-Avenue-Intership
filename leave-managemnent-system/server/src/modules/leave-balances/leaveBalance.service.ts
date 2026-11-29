import { NotificationType, Prisma, UserStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { notifyAndEmailUser } from '../../utils/notifications';
import { AdjustBalanceInput, ListBalancesQuery } from './leaveBalance.schema';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface ActiveLeavePolicySummary {
  id: string;
  leaveTypeId: string;
  yearlyQuota: number;
  monthlyLimit: number | null;
  allowHalfDay: boolean;
  requiresDocument: boolean;
  excludeWeekends: boolean;
  excludePublicHolidays: boolean;
  allowNegativeBalance: boolean;
  allowCarryForward: boolean;
  leaveYearStartMonth: number;
  effectiveFrom: Date;
}

export async function getLatestActivePolicies(
  organizationId: string,
  year: number,
  db: DbClient = prisma,
): Promise<ActiveLeavePolicySummary[]> {
  const endOfYear = new Date(Date.UTC(year, 11, 31));
  const policies = await db.leavePolicy.findMany({
    where: {
      organizationId,
      isActive: true,
      effectiveFrom: { lte: endOfYear },
      leaveType: { isActive: true },
    },
    orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
  });

  const latestByType = new Map<string, ActiveLeavePolicySummary>();
  for (const p of policies) {
    if (!latestByType.has(p.leaveTypeId)) {
      latestByType.set(p.leaveTypeId, {
        id: p.id,
        leaveTypeId: p.leaveTypeId,
        yearlyQuota: Number(p.yearlyQuota),
        monthlyLimit: p.monthlyLimit !== null ? Number(p.monthlyLimit) : null,
        allowHalfDay: p.allowHalfDay,
        requiresDocument: p.requiresDocument,
        excludeWeekends: p.excludeWeekends,
        excludePublicHolidays: p.excludePublicHolidays,
        allowNegativeBalance: p.allowNegativeBalance,
        allowCarryForward: p.allowCarryForward,
        leaveYearStartMonth: p.leaveYearStartMonth,
        effectiveFrom: p.effectiveFrom,
      });
    }
  }

  return Array.from(latestByType.values());
}

export async function ensureEmployeeYearBalances(
  employeeId: string,
  organizationId: string,
  year: number,
  db: DbClient = prisma,
): Promise<void> {
  const policies = await getLatestActivePolicies(organizationId, year, db);
  if (policies.length === 0) return;

  await db.leaveBalance.createMany({
    data: policies.map((pol) => ({
      employeeId,
      leaveTypeId: pol.leaveTypeId,
      year,
      allocated: pol.yearlyQuota,
      used: 0,
    })),
    skipDuplicates: true,
  });
}

const balanceSelect = {
  id: true,
  employeeId: true,
  leaveTypeId: true,
  year: true,
  allocated: true,
  used: true,
  createdAt: true,
  updatedAt: true,
  employee: {
    select: {
      id: true,
      employeeCode: true,
      name: true,
      department: { select: { id: true, name: true } },
    },
  },
  leaveType: {
    select: {
      id: true,
      name: true,
      isPaid: true,
      isActive: true,
    },
  },
} satisfies Prisma.LeaveBalanceSelect;

type BalanceRow = Prisma.LeaveBalanceGetPayload<{ select: typeof balanceSelect }>;

function formatBalance(row: BalanceRow) {
  const allocated = Number(row.allocated);
  const used = Number(row.used);
  return {
    id: row.id,
    employeeId: row.employeeId,
    leaveTypeId: row.leaveTypeId,
    year: row.year,
    allocated,
    used,
    remaining: Number((allocated - used).toFixed(1)),
    employee: row.employee,
    leaveType: row.leaveType,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getMyLeaveBalances(
  employeeId: string,
  organizationId: string,
  year?: number,
) {
  const targetYear = year ?? new Date().getUTCFullYear();
  await ensureEmployeeYearBalances(employeeId, organizationId, targetYear);

  const rows = await prisma.leaveBalance.findMany({
    where: {
      employeeId,
      year: targetYear,
    },
    select: balanceSelect,
    orderBy: { leaveType: { name: 'asc' } },
  });

  return {
    year: targetYear,
    items: rows.map(formatBalance),
  };
}

export async function listLeaveBalances(query: ListBalancesQuery) {
  const targetYear = query.year ?? new Date().getUTCFullYear();
  const { employeeId, departmentId, leaveTypeId, page, limit } = query;

  const where: Prisma.LeaveBalanceWhereInput = { year: targetYear };
  if (employeeId) where.employeeId = employeeId;
  if (leaveTypeId) where.leaveTypeId = leaveTypeId;
  if (departmentId) {
    where.employee = { departmentId };
  }

  const skip = (page - 1) * limit;
  const [total, rows] = await Promise.all([
    prisma.leaveBalance.count({ where }),
    prisma.leaveBalance.findMany({
      where,
      select: balanceSelect,
      orderBy: [{ employee: { name: 'asc' } }, { leaveType: { name: 'asc' } }],
      skip,
      take: limit,
    }),
  ]);

  return {
    year: targetYear,
    items: rows.map(formatBalance),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function initYearBalancesForOrg(year: number) {
  const organization = await prisma.organization.findFirst({
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!organization) {
    throw new AppError(500, 'Organization is not configured');
  }

  const policies = await getLatestActivePolicies(organization.id, year);
  if (policies.length === 0) {
    throw new AppError(400, `No active leave policies found effective for year ${year}`);
  }

  const activeEmployees = await prisma.employee.findMany({
    where: {
      organizationId: organization.id,
      user: { status: UserStatus.ACTIVE },
    },
    select: { id: true },
  });

  const rowsToCreate: Prisma.LeaveBalanceCreateManyInput[] = [];
  for (const emp of activeEmployees) {
    for (const pol of policies) {
      rowsToCreate.push({
        employeeId: emp.id,
        leaveTypeId: pol.leaveTypeId,
        year,
        allocated: pol.yearlyQuota,
        used: 0,
      });
    }
  }

  const result = await prisma.leaveBalance.createMany({
    data: rowsToCreate,
    skipDuplicates: true,
  });

  return {
    year,
    employeesProcessed: activeEmployees.length,
    balancesCreated: result.count,
  };
}

export async function adjustLeaveBalance(id: string, input: AdjustBalanceInput) {
  const existing = await prisma.leaveBalance.findUnique({
    where: { id },
    include: {
      leaveType: { select: { name: true } },
      employee: {
        select: {
          name: true,
          user: { select: { id: true, email: true } },
        },
      },
    },
  });

  if (!existing) {
    throw new AppError(404, 'Leave balance record not found');
  }

  const nextAllocated =
    input.allocated !== undefined ? input.allocated : Number(existing.allocated);
  const nextUsed = input.used !== undefined ? input.used : Number(existing.used);

  const updated = await prisma.leaveBalance.update({
    where: { id },
    data: {
      allocated: nextAllocated,
      used: nextUsed,
    },
    select: balanceSelect,
  });

  const formatted = formatBalance(updated);
  const reasonNote = input.reason ? ` Reason: ${input.reason}` : '';
  await notifyAndEmailUser({
    userId: existing.employee.user.id,
    toEmail: existing.employee.user.email,
    type: NotificationType.BALANCE_UPDATED,
    title: `${existing.leaveType.name} Leave Balance Updated`,
    message: `Your ${existing.leaveType.name} leave balance for ${existing.year} was updated to Allocated: ${formatted.allocated}, Used: ${formatted.used}, Remaining: ${formatted.remaining}.${reasonNote}`,
    event: 'BALANCE_UPDATED',
  });

  return formatted;
}
