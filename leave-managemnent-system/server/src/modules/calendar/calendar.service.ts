import { LeaveStatus, Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AuthenticatedUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { CalendarQuery } from './calendar.schema';

export async function getTeamCalendar(query: CalendarQuery, actor: AuthenticatedUser) {
  let start: Date;
  let end: Date;

  if (query.startDate && query.endDate) {
    start = new Date(`${query.startDate}T00:00:00.000Z`);
    end = new Date(`${query.endDate}T00:00:00.000Z`);
    if (end < start) {
      throw new AppError(400, 'endDate must be on or after startDate');
    }
  } else {
    const now = new Date();
    const targetYear = query.year ?? now.getUTCFullYear();
    const targetMonth = query.month ?? now.getUTCMonth() + 1;
    start = new Date(Date.UTC(targetYear, targetMonth - 1, 1));
    end = new Date(Date.UTC(targetYear, targetMonth, 0));
  }

  const employeeFilter: Prisma.EmployeeWhereInput = {};
  if (actor.role === UserRole.EMPLOYEE) {
    if (actor.employee?.departmentId) {
      employeeFilter.departmentId = actor.employee.departmentId;
    } else if (actor.employee?.id) {
      employeeFilter.id = actor.employee.id;
    }
  } else if (actor.role === UserRole.MANAGER && actor.employee) {
    employeeFilter.OR = [
      { reportingManagerId: actor.employee.id },
      { id: actor.employee.id },
    ];
  } else if (query.departmentId) {
    employeeFilter.departmentId = query.departmentId;
  }

  const [leaveRows, holidayRows] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: {
        status: {
          in: [
            LeaveStatus.PENDING_MANAGER,
            LeaveStatus.PENDING_HR,
            LeaveStatus.PENDING_ADMIN,
            LeaveStatus.APPROVED,
          ],
        },
        startDate: { lte: end },
        endDate: { gte: start },
        ...(Object.keys(employeeFilter).length > 0 ? { employee: employeeFilter } : {}),
      },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        startDate: true,
        endDate: true,
        isHalfDay: true,
        halfDaySession: true,
        totalDays: true,
        status: true,
        leaveType: { select: { id: true, name: true } },
        employee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            department: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.publicHoliday.findMany({
      where: {
        holidayDate: {
          gte: start,
          lte: end,
        },
      },
      orderBy: { holidayDate: 'asc' },
      select: {
        id: true,
        holidayDate: true,
        name: true,
      },
    }),
  ]);

  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    leaves: leaveRows.map((row) => ({
      id: row.id,
      startDate: row.startDate.toISOString().slice(0, 10),
      endDate: row.endDate.toISOString().slice(0, 10),
      isHalfDay: row.isHalfDay,
      halfDaySession: row.halfDaySession,
      totalDays: Number(row.totalDays),
      status: row.status,
      leaveType: row.leaveType,
      employee: row.employee,
    })),
    holidays: holidayRows.map((h) => ({
      id: h.id,
      holidayDate: h.holidayDate.toISOString().slice(0, 10),
      name: h.name,
    })),
  };
}
