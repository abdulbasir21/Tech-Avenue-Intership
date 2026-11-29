import { LeaveStatus, NotificationType, Prisma, UserRole, UserStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { notifyAndEmailUser } from '../../utils/notifications';
import { uploadPdfToImageKit } from '../../utils/upload';
import {
  ActiveLeavePolicySummary,
  ensureEmployeeYearBalances,
  getLatestActivePolicies,
} from '../leave-balances/leaveBalance.service';
import {
  ApplyLeaveInput,
  HrReviewInput,
  ListLeaveRequestsQuery,
  ManagerReviewInput,
} from './leaveRequest.schema';

export interface LeaveActor {
  id: string;
  email: string;
  role: UserRole;
  employee: {
    id: string;
    organizationId: string;
    departmentId: string | null;
    reportingManagerId: string | null;
    employeeCode: string;
    name: string;
  } | null;
}

const ACTIVE_REQUEST_STATUSES: LeaveStatus[] = [
  LeaveStatus.PENDING_MANAGER,
  LeaveStatus.PENDING_HR,
  LeaveStatus.PENDING_ADMIN,
  LeaveStatus.APPROVED,
];

function parseDateOnlyUtc(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthKeyFromDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function countWorkingDaysInRange(
  startDate: Date,
  endDate: Date,
  excludeWeekends: boolean,
  excludePublicHolidays: boolean,
  holidayDates: Set<string>,
): { workingDates: string[]; daysByMonth: Map<string, number> } {
  const workingDates: string[] = [];
  const daysByMonth = new Map<string, number>();

  const cursor = new Date(startDate.getTime());
  while (cursor.getTime() <= endDate.getTime()) {
    const key = formatDateOnly(cursor);
    const dayOfWeek = cursor.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isHoliday = holidayDates.has(key);

    if ((!excludeWeekends || !isWeekend) && (!excludePublicHolidays || !isHoliday)) {
      workingDates.push(key);
      const mk = monthKeyFromDate(cursor);
      daysByMonth.set(mk, (daysByMonth.get(mk) ?? 0) + 1);
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return { workingDates, daysByMonth };
}

export async function calculateWorkingDays(
  _organizationId: string,
  startDate: Date,
  endDate: Date,
  policy: Pick<
    ActiveLeavePolicySummary,
    'allowHalfDay' | 'excludeWeekends' | 'excludePublicHolidays'
  >,
  isHalfDay: boolean,
): Promise<{ totalDays: number; daysByMonth: Map<string, number>; holidayDates: Set<string> }> {
  const holidayDates = new Set<string>();

  if (policy.excludePublicHolidays) {
    const holidays = await prisma.publicHoliday.findMany({
      where: {
        holidayDate: { gte: startDate, lte: endDate },
      },
      select: { holidayDate: true },
    });
    for (const h of holidays) {
      holidayDates.add(formatDateOnly(h.holidayDate));
    }
  }

  const { workingDates, daysByMonth } = countWorkingDaysInRange(
    startDate,
    endDate,
    policy.excludeWeekends,
    policy.excludePublicHolidays,
    holidayDates,
  );

  if (isHalfDay) {
    if (!policy.allowHalfDay) {
      throw new AppError(400, 'Half-day leave is not allowed for this leave type');
    }
    if (workingDates.length === 0) {
      throw new AppError(400, 'Selected date is not a working day (weekend or public holiday)');
    }
    const singleMonthKey = workingDates[0].slice(0, 7);
    return {
      totalDays: 0.5,
      daysByMonth: new Map([[singleMonthKey, 0.5]]),
      holidayDates,
    };
  }

  if (workingDates.length === 0) {
    throw new AppError(400, 'Selected date range contains no working days');
  }

  return {
    totalDays: workingDates.length,
    daysByMonth,
    holidayDates,
  };
}

const leaveRequestInclude = {
  employee: {
    select: {
      id: true,
      employeeCode: true,
      name: true,
      departmentId: true,
      reportingManagerId: true,
      department: { select: { id: true, name: true } },
      user: { select: { id: true, email: true, role: true } },
    },
  },
  leaveType: {
    select: { id: true, name: true, isPaid: true },
  },
  managerReviewer: {
    select: { id: true, name: true, employeeCode: true },
  },
  reviewer: {
    select: { id: true, name: true, employeeCode: true },
  },
} satisfies Prisma.LeaveRequestInclude;

type LeaveRequestWithRelations = Prisma.LeaveRequestGetPayload<{
  include: typeof leaveRequestInclude;
}>;

export interface OverlapSummaryDto {
  id: string;
  leaveTypeId: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  status: LeaveStatus;
}

export interface LeaveRequestDto {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  isHalfDay: boolean;
  halfDaySession: string | null;
  reason: string | null;
  documentUrl: string | null;
  status: LeaveStatus;
  hasOverlapWarning: boolean;
  managerReviewedById: string | null;
  managerComment: string | null;
  managerReviewedAt: string | null;
  reviewedById: string | null;
  reviewComment: string | null;
  reviewedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  employee: {
    id: string;
    employeeCode: string;
    name: string;
    email: string;
    role: UserRole;
    department: { id: string; name: string } | null;
    reportingManagerId: string | null;
  };
  leaveType: {
    id: string;
    name: string;
    isPaid: boolean;
  };
  managerReviewedBy: { id: string; name: string; employeeCode: string } | null;
  reviewedBy: { id: string; name: string; employeeCode: string } | null;
  overlappingRequests?: OverlapSummaryDto[];
}

function serializeLeaveRequest(
  req: LeaveRequestWithRelations,
  overlappingRequests?: OverlapSummaryDto[],
): LeaveRequestDto {
  return {
    id: req.id,
    employeeId: req.employeeId,
    leaveTypeId: req.leaveTypeId,
    startDate: formatDateOnly(req.startDate),
    endDate: formatDateOnly(req.endDate),
    totalDays: Number(req.totalDays),
    isHalfDay: req.isHalfDay,
    halfDaySession: req.halfDaySession,
    reason: req.reason,
    documentUrl: req.documentPath,
    status: req.status,
    hasOverlapWarning: req.hasOverlapWarning,
    managerReviewedById: req.managerReviewedById,
    managerComment: req.managerComment,
    managerReviewedAt: req.managerReviewedAt ? req.managerReviewedAt.toISOString() : null,
    reviewedById: req.reviewedById,
    reviewComment: req.reviewComment,
    reviewedAt: req.reviewedAt ? req.reviewedAt.toISOString() : null,
    cancelledAt: req.cancelledAt ? req.cancelledAt.toISOString() : null,
    createdAt: req.createdAt.toISOString(),
    updatedAt: req.updatedAt.toISOString(),
    employee: {
      id: req.employee.id,
      employeeCode: req.employee.employeeCode,
      name: req.employee.name,
      email: req.employee.user.email,
      role: req.employee.user.role,
      department: req.employee.department,
      reportingManagerId: req.employee.reportingManagerId,
    },
    leaveType: req.leaveType,
    managerReviewedBy: req.managerReviewer,
    reviewedBy: req.reviewer,
    ...(overlappingRequests ? { overlappingRequests } : {}),
  };
}

async function findOverlappingRequests(
  employeeId: string,
  startDate: Date,
  endDate: Date,
  excludeRequestId?: string,
): Promise<OverlapSummaryDto[]> {
  const rows = await prisma.leaveRequest.findMany({
    where: {
      employeeId,
      ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
      status: { in: ACTIVE_REQUEST_STATUSES },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
    select: {
      id: true,
      leaveTypeId: true,
      startDate: true,
      endDate: true,
      totalDays: true,
      status: true,
      leaveType: { select: { name: true } },
    },
    orderBy: { startDate: 'asc' },
  });

  return rows.map((row) => ({
    id: row.id,
    leaveTypeId: row.leaveTypeId,
    leaveTypeName: row.leaveType.name,
    startDate: formatDateOnly(row.startDate),
    endDate: formatDateOnly(row.endDate),
    totalDays: Number(row.totalDays),
    status: row.status,
  }));
}

async function getActiveOrgRoleUsers(
  organizationId: string,
  role: UserRole,
  excludeUserId?: string,
): Promise<Array<{ id: string; email: string; name: string }>> {
  const employees = await prisma.employee.findMany({
    where: {
      organizationId,
      user: {
        role,
        status: UserStatus.ACTIVE,
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      },
    },
    select: {
      name: true,
      user: { select: { id: true, email: true } },
    },
  });

  return employees.map((e) => ({
    id: e.user.id,
    email: e.user.email,
    name: e.name,
  }));
}

export async function applyLeave(
  actor: LeaveActor,
  input: ApplyLeaveInput,
  file?: Express.Multer.File,
): Promise<LeaveRequestDto> {
  if (!actor.employee) {
    throw new AppError(400, 'Employee profile is required to apply for leave');
  }
  const actorEmployee = actor.employee;

  const leaveType = await prisma.leaveType.findUnique({
    where: { id: input.leaveTypeId },
    select: { id: true, name: true, isActive: true },
  });
  if (!leaveType || !leaveType.isActive) {
    throw new AppError(404, 'Active leave type not found');
  }

  const startDate = parseDateOnlyUtc(input.startDate);
  const endDate = parseDateOnlyUtc(input.endDate);
  const year = startDate.getUTCFullYear();

  const policies = await getLatestActivePolicies(actorEmployee.organizationId, year);
  const policy = policies.find((p) => p.leaveTypeId === leaveType.id);
  if (!policy) {
    throw new AppError(400, `No active leave policy configured for ${leaveType.name} in ${year}`);
  }

  if (policy.requiresDocument && !file) {
    throw new AppError(
      400,
      `A supporting PDF medical document is required when applying for ${leaveType.name}`,
    );
  }

  const { totalDays, daysByMonth } = await calculateWorkingDays(
    actorEmployee.organizationId,
    startDate,
    endDate,
    policy,
    input.isHalfDay,
  );

  // Enforce monthly limit across active (pending + approved) requests for each touched calendar month
  if (policy.monthlyLimit !== null) {
    for (const [monthKey, requestedInMonth] of daysByMonth.entries()) {
      const [yStr, mStr] = monthKey.split('-');
      const mYear = Number(yStr);
      const mIdx = Number(mStr) - 1;
      const monthStart = new Date(Date.UTC(mYear, mIdx, 1));
      const monthEnd = new Date(Date.UTC(mYear, mIdx + 1, 0));

      const existingMonthRequests = await prisma.leaveRequest.findMany({
        where: {
          employeeId: actorEmployee.id,
          leaveTypeId: leaveType.id,
          status: { in: ACTIVE_REQUEST_STATUSES },
          startDate: { lte: monthEnd },
          endDate: { gte: monthStart },
        },
        select: {
          startDate: true,
          endDate: true,
          totalDays: true,
          isHalfDay: true,
        },
      });

      const monthHolidays = new Set<string>();
      if (policy.excludePublicHolidays && existingMonthRequests.length > 0) {
        const holidays = await prisma.publicHoliday.findMany({
          where: {
            holidayDate: { gte: monthStart, lte: monthEnd },
          },
          select: { holidayDate: true },
        });
        for (const h of holidays) {
          monthHolidays.add(formatDateOnly(h.holidayDate));
        }
      }

      let usedInMonth = 0;
      for (const reqRow of existingMonthRequests) {
        if (reqRow.isHalfDay) {
          usedInMonth += Number(reqRow.totalDays);
        } else {
          const overlapStart =
            reqRow.startDate.getTime() > monthStart.getTime() ? reqRow.startDate : monthStart;
          const overlapEnd =
            reqRow.endDate.getTime() < monthEnd.getTime() ? reqRow.endDate : monthEnd;
          const overlapDays = countWorkingDaysInRange(
            overlapStart,
            overlapEnd,
            policy.excludeWeekends,
            policy.excludePublicHolidays,
            monthHolidays,
          );
          usedInMonth += overlapDays.workingDates.length;
        }
      }

      if (usedInMonth + requestedInMonth > policy.monthlyLimit) {
        throw new AppError(
          400,
          `Monthly limit exceeded for ${leaveType.name}: maximum ${policy.monthlyLimit} day(s) allowed in ${monthKey} (already used/pending: ${usedInMonth}, requested: ${requestedInMonth})`,
        );
      }
    }
  }

  // Ensure balance exists and check available yearly quota
  await ensureEmployeeYearBalances(actorEmployee.id, actorEmployee.organizationId, year);
  const balance = await prisma.leaveBalance.findUnique({
    where: {
      employeeId_leaveTypeId_year: {
        employeeId: actorEmployee.id,
        leaveTypeId: leaveType.id,
        year,
      },
    },
    select: { allocated: true, used: true },
  });

  if (!balance) {
    throw new AppError(400, 'Leave balance record is not initialized for this year');
  }

  const remaining = Number(balance.allocated) - Number(balance.used);
  if (!policy.allowNegativeBalance && remaining < totalDays) {
    throw new AppError(
      400,
      `Insufficient ${leaveType.name} balance for ${year}. Remaining: ${remaining}, requested: ${totalDays}`,
    );
  }

  // Check overlapping requests (do not block; flag warning for approvers)
  const overlappingRequests = await findOverlappingRequests(actorEmployee.id, startDate, endDate);
  const hasOverlapWarning = overlappingRequests.length > 0;

  // Determine initial approval step based on applicant role and reporting manager
  let initialStatus: LeaveStatus;
  let reportingManagerUser: { id: string; email: string; name: string } | null = null;

  if (actor.role === UserRole.HR) {
    initialStatus = LeaveStatus.PENDING_ADMIN;
  } else if (actor.role === UserRole.MANAGER || !actorEmployee.reportingManagerId) {
    initialStatus = LeaveStatus.PENDING_HR;
  } else {
    const rm = await prisma.employee.findUnique({
      where: { id: actorEmployee.reportingManagerId },
      select: {
        name: true,
        user: { select: { id: true, email: true, status: true } },
      },
    });
    if (rm && rm.user.status === UserStatus.ACTIVE) {
      initialStatus = LeaveStatus.PENDING_MANAGER;
      reportingManagerUser = { id: rm.user.id, email: rm.user.email, name: rm.name };
    } else {
      initialStatus = LeaveStatus.PENDING_HR;
    }
  }

  // Upload PDF to ImageKit after all validation passes
  let documentPath: string | null = null;
  if (file) {
    const uploaded = await uploadPdfToImageKit(file);
    documentPath = uploaded.url;
  }

  const created = await prisma.leaveRequest.create({
    data: {
      employeeId: actorEmployee.id,
      leaveTypeId: leaveType.id,
      startDate,
      endDate,
      totalDays,
      isHalfDay: input.isHalfDay,
      halfDaySession: input.isHalfDay ? (input.halfDaySession ?? null) : null,
      reason: input.reason ?? null,
      documentPath,
      status: initialStatus,
      hasOverlapWarning,
    },
    include: leaveRequestInclude,
  });

  // Send notifications & emails to applicant and next reviewer(s)
  await notifyAndEmailUser({
    userId: actor.id,
    toEmail: actor.email,
    leaveRequestId: created.id,
    type: NotificationType.LEAVE_SUBMITTED,
    title: 'Leave Request Submitted',
    message: `Your ${leaveType.name} request (${input.startDate} to ${input.endDate}, ${totalDays} day(s)) was submitted with status ${initialStatus}.`,
    event: 'leave_submitted',
  });

  if (initialStatus === LeaveStatus.PENDING_MANAGER && reportingManagerUser) {
    await notifyAndEmailUser({
      userId: reportingManagerUser.id,
      toEmail: reportingManagerUser.email,
      leaveRequestId: created.id,
      type: NotificationType.LEAVE_SUBMITTED,
      title: 'Team Leave Request Pending Review',
      message: `${actorEmployee.name} submitted a ${leaveType.name} request (${input.startDate} to ${input.endDate}, ${totalDays} day(s)) awaiting your approval.`,
      event: 'leave_submitted_to_manager',
    });
  } else if (initialStatus === LeaveStatus.PENDING_HR) {
    const hrUsers = await getActiveOrgRoleUsers(actorEmployee.organizationId, UserRole.HR, actor.id);
    for (const hrUser of hrUsers) {
      await notifyAndEmailUser({
        userId: hrUser.id,
        toEmail: hrUser.email,
        leaveRequestId: created.id,
        type: NotificationType.LEAVE_SUBMITTED,
        title: 'Leave Request Pending HR Approval',
        message: `${actorEmployee.name} submitted a ${leaveType.name} request (${input.startDate} to ${input.endDate}, ${totalDays} day(s)) awaiting HR review.`,
        event: 'leave_submitted_to_hr',
      });
    }
  } else if (initialStatus === LeaveStatus.PENDING_ADMIN) {
    const adminUsers = await getActiveOrgRoleUsers(
      actorEmployee.organizationId,
      UserRole.ADMIN,
      actor.id,
    );
    for (const adminUser of adminUsers) {
      await notifyAndEmailUser({
        userId: adminUser.id,
        toEmail: adminUser.email,
        leaveRequestId: created.id,
        type: NotificationType.LEAVE_SUBMITTED,
        title: 'HR Leave Request Pending Admin Approval',
        message: `${actorEmployee.name} (HR) submitted a ${leaveType.name} request (${input.startDate} to ${input.endDate}, ${totalDays} day(s)) awaiting Admin review.`,
        event: 'leave_submitted_to_admin',
      });
    }
  }

  return serializeLeaveRequest(created, overlappingRequests);
}

async function queryLeaveRequestsPaginated(
  where: Prisma.LeaveRequestWhereInput,
  query: ListLeaveRequestsQuery,
): Promise<{
  requests: LeaveRequestDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const skip = (query.page - 1) * query.limit;

  const [rows, total] = await Promise.all([
    prisma.leaveRequest.findMany({
      where,
      include: leaveRequestInclude,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
    prisma.leaveRequest.count({ where }),
  ]);

  return {
    requests: rows.map((r) => serializeLeaveRequest(r)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

function buildYearFilter(year?: number): Prisma.LeaveRequestWhereInput {
  if (!year) return {};
  return {
    startDate: {
      gte: new Date(Date.UTC(year, 0, 1)),
      lte: new Date(Date.UTC(year, 11, 31)),
    },
  };
}

export async function listMyLeaveRequests(actor: LeaveActor, query: ListLeaveRequestsQuery) {
  if (!actor.employee) {
    throw new AppError(400, 'Employee profile is required to view your leave requests');
  }

  const where: Prisma.LeaveRequestWhereInput = {
    employeeId: actor.employee.id,
    ...(query.status ? { status: query.status } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...buildYearFilter(query.year),
  };

  return queryLeaveRequestsPaginated(where, query);
}

export async function listTeamLeaveRequests(actor: LeaveActor, query: ListLeaveRequestsQuery) {
  if (!actor.employee) {
    throw new AppError(400, 'Employee profile is required to view team leave requests');
  }

  const where: Prisma.LeaveRequestWhereInput = {
    employee: {
      organizationId: actor.employee.organizationId,
      reportingManagerId: actor.employee.id,
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    },
    ...(query.status ? { status: query.status } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...buildYearFilter(query.year),
  };

  return queryLeaveRequestsPaginated(where, query);
}

export async function listAllLeaveRequests(actor: LeaveActor, query: ListLeaveRequestsQuery) {
  const organizationId = actor.employee?.organizationId;
  const employeeFilter: Prisma.EmployeeWhereInput = {
    ...(organizationId ? { organizationId } : {}),
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    // Admin does not handle day-to-day leave; Admin sees only HR users' leave requests
    ...(actor.role === UserRole.ADMIN ? { user: { role: UserRole.HR } } : {}),
  };

  const where: Prisma.LeaveRequestWhereInput = {
    employee: employeeFilter,
    ...(query.status ? { status: query.status } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...buildYearFilter(query.year),
  };

  return queryLeaveRequestsPaginated(where, query);
}

export async function getLeaveRequestById(
  actor: LeaveActor,
  requestId: string,
): Promise<LeaveRequestDto> {
  const request = await prisma.leaveRequest.findUnique({
    where: { id: requestId },
    include: leaveRequestInclude,
  });

  if (!request) {
    throw new AppError(404, 'Leave request not found');
  }

  const isOwner = actor.employee?.id === request.employeeId;
  const isHr = actor.role === UserRole.HR;
  const isReportingManager =
    actor.role === UserRole.MANAGER &&
    Boolean(actor.employee) &&
    request.employee.reportingManagerId === actor.employee?.id;
  const isAdminForHrLeave =
    actor.role === UserRole.ADMIN && request.employee.user.role === UserRole.HR;

  if (!isOwner && !isHr && !isReportingManager && !isAdminForHrLeave) {
    throw new AppError(403, 'You do not have permission to view this leave request', 'FORBIDDEN');
  }

  const overlappingRequests = await findOverlappingRequests(
    request.employeeId,
    request.startDate,
    request.endDate,
    request.id,
  );

  return serializeLeaveRequest(request, overlappingRequests);
}

export async function managerReviewLeave(
  actor: LeaveActor,
  requestId: string,
  input: ManagerReviewInput,
): Promise<LeaveRequestDto> {
  if (actor.role === UserRole.ADMIN) {
    throw new AppError(
      403,
      'Administrators cannot perform first-level manager leave approvals',
      'FORBIDDEN',
    );
  }
  if (!actor.employee) {
    throw new AppError(400, 'Employee profile is required to review leave requests');
  }

  const request = await prisma.leaveRequest.findUnique({
    where: { id: requestId },
    include: leaveRequestInclude,
  });
  if (!request) {
    throw new AppError(404, 'Leave request not found');
  }

  if (request.employee.user.id === actor.id) {
    throw new AppError(403, 'You cannot approve or reject your own leave request', 'FORBIDDEN');
  }

  if (request.employee.reportingManagerId !== actor.employee.id) {
    throw new AppError(
      403,
      'Only the assigned reporting manager can perform the first-level review',
      'FORBIDDEN',
    );
  }

  if (request.status !== LeaveStatus.PENDING_MANAGER) {
    throw new AppError(
      400,
      `Cannot perform manager review when request status is ${request.status}`,
    );
  }

  const nextStatus =
    input.action === 'APPROVE' ? LeaveStatus.PENDING_HR : LeaveStatus.REJECTED;

  const updated = await prisma.leaveRequest.update({
    where: { id: requestId },
    data: {
      status: nextStatus,
      managerReviewedById: actor.employee.id,
      managerComment: input.comment ?? null,
      managerReviewedAt: new Date(),
    },
    include: leaveRequestInclude,
  });

  const dateSpan = `${formatDateOnly(request.startDate)} to ${formatDateOnly(request.endDate)}`;
  if (input.action === 'APPROVE') {
    await notifyAndEmailUser({
      userId: request.employee.user.id,
      toEmail: request.employee.user.email,
      leaveRequestId: request.id,
      type: NotificationType.LEAVE_MANAGER_APPROVED,
      title: 'Manager Approved Your Leave Request',
      message: `${actor.employee.name} approved your ${request.leaveType.name} request (${dateSpan}). It is now pending HR final approval.`,
      event: 'leave_manager_approved',
    });

    const orgId = actor.employee.organizationId;
    const hrUsers = await getActiveOrgRoleUsers(orgId, UserRole.HR, request.employee.user.id);
    for (const hrUser of hrUsers) {
      await notifyAndEmailUser({
        userId: hrUser.id,
        toEmail: hrUser.email,
        leaveRequestId: request.id,
        type: NotificationType.LEAVE_MANAGER_APPROVED,
        title: 'Leave Request Pending HR Final Approval',
        message: `${request.employee.name}'s ${request.leaveType.name} request (${dateSpan}) was approved by ${actor.employee.name} and awaits HR review.`,
        event: 'leave_pending_hr',
      });
    }
  } else {
    const commentSuffix = input.comment ? ` Reason: ${input.comment}` : '';
    await notifyAndEmailUser({
      userId: request.employee.user.id,
      toEmail: request.employee.user.email,
      leaveRequestId: request.id,
      type: NotificationType.LEAVE_REJECTED,
      title: 'Leave Request Rejected by Manager',
      message: `Your ${request.leaveType.name} request (${dateSpan}) was rejected by ${actor.employee.name}.${commentSuffix}`,
      event: 'leave_rejected_by_manager',
    });
  }

  const overlappingRequests = await findOverlappingRequests(
    updated.employeeId,
    updated.startDate,
    updated.endDate,
    updated.id,
  );

  return serializeLeaveRequest(updated, overlappingRequests);
}

export async function hrReviewLeave(
  actor: LeaveActor,
  requestId: string,
  input: HrReviewInput,
): Promise<LeaveRequestDto> {
  if (!actor.employee) {
    throw new AppError(400, 'Employee profile is required to perform final leave review');
  }
  const actorEmployee = actor.employee;

  const existing = await prisma.leaveRequest.findUnique({
    where: { id: requestId },
    include: leaveRequestInclude,
  });
  if (!existing) {
    throw new AppError(404, 'Leave request not found');
  }

  if (existing.employee.user.id === actor.id) {
    throw new AppError(403, 'You cannot approve or reject your own leave request', 'FORBIDDEN');
  }

  if (existing.status === LeaveStatus.PENDING_MANAGER) {
    if (actor.role === UserRole.ADMIN) {
      throw new AppError(
        403,
        'Administrators cannot approve or reject non-HR leave requests',
        'FORBIDDEN',
      );
    }
    throw new AppError(400, 'Reporting manager approval is required before HR final review');
  }

  if (existing.status === LeaveStatus.PENDING_HR) {
    if (actor.role !== UserRole.HR) {
      throw new AppError(
        403,
        'Administrators cannot approve or reject regular leave requests; only HR can finalize PENDING_HR requests',
        'FORBIDDEN',
      );
    }
  } else if (existing.status === LeaveStatus.PENDING_ADMIN) {
    if (actor.role !== UserRole.ADMIN) {
      throw new AppError(
        403,
        'Only an Administrator can review an HR user leave request',
        'FORBIDDEN',
      );
    }
  } else {
    if (actor.role === UserRole.ADMIN && existing.employee.user.role !== UserRole.HR) {
      throw new AppError(
        403,
        'Administrators cannot approve or reject non-HR leave requests',
        'FORBIDDEN',
      );
    }
    throw new AppError(
      400,
      `Cannot perform final review when request status is ${existing.status}`,
    );
  }

  const expectedPendingStatus = existing.status;
  let updated: LeaveRequestWithRelations;

  if (input.action === 'REJECT') {
    if (!input.comment || input.comment.trim().length === 0) {
      throw new AppError(400, 'A rejection reason (comment) is required');
    }

    updated = await prisma.leaveRequest.update({
      where: { id: requestId },
      data: {
        status: LeaveStatus.REJECTED,
        reviewedById: actorEmployee.id,
        reviewComment: input.comment.trim(),
        reviewedAt: new Date(),
      },
      include: leaveRequestInclude,
    });
  } else {
    const year = existing.startDate.getUTCFullYear();
    const policies = await getLatestActivePolicies(actorEmployee.organizationId, year);
    const policy = policies.find((p) => p.leaveTypeId === existing.leaveTypeId);
    const allowNegativeBalance = policy?.allowNegativeBalance ?? false;

    await ensureEmployeeYearBalances(existing.employeeId, actorEmployee.organizationId, year);

    updated = await prisma.$transaction(
      async (tx) => {
        const current = await tx.leaveRequest.findUnique({
          where: { id: requestId },
          select: { status: true, totalDays: true, employeeId: true, leaveTypeId: true },
        });
        if (!current || current.status !== expectedPendingStatus) {
          throw new AppError(409, 'Leave request status changed concurrently; please refresh');
        }

        const balance = await tx.leaveBalance.findUnique({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: current.employeeId,
              leaveTypeId: current.leaveTypeId,
              year,
            },
          },
          select: { id: true, allocated: true, used: true },
        });
        if (!balance) {
          throw new AppError(400, 'Leave balance record is missing for this year');
        }

        const daysToDeduct = Number(current.totalDays);
        const remaining = Number(balance.allocated) - Number(balance.used);
        if (!allowNegativeBalance && remaining < daysToDeduct) {
          throw new AppError(
            400,
            `Insufficient leave balance to approve request. Remaining: ${remaining}, required: ${daysToDeduct}`,
          );
        }

        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: { used: Number(balance.used) + daysToDeduct },
        });

        return tx.leaveRequest.update({
          where: { id: requestId },
          data: {
            status: LeaveStatus.APPROVED,
            reviewedById: actorEmployee.id,
            reviewComment: input.comment ?? null,
            reviewedAt: new Date(),
          },
          include: leaveRequestInclude,
        });
      },
      { maxWait: 10000, timeout: 25000 },
    );
  }

  const dateSpan = `${formatDateOnly(updated.startDate)} to ${formatDateOnly(updated.endDate)}`;
  if (input.action === 'APPROVE') {
    await notifyAndEmailUser({
      userId: updated.employee.user.id,
      toEmail: updated.employee.user.email,
      leaveRequestId: updated.id,
      type: NotificationType.LEAVE_APPROVED,
      title: 'Leave Request Approved',
      message: `Your ${updated.leaveType.name} request (${dateSpan}, ${Number(updated.totalDays)} day(s)) was approved by ${actorEmployee.name}. Your leave balance has been updated.`,
      event: 'leave_approved',
    });
  } else {
    await notifyAndEmailUser({
      userId: updated.employee.user.id,
      toEmail: updated.employee.user.email,
      leaveRequestId: updated.id,
      type: NotificationType.LEAVE_REJECTED,
      title: 'Leave Request Rejected',
      message: `Your ${updated.leaveType.name} request (${dateSpan}) was rejected by ${actorEmployee.name}. Reason: ${updated.reviewComment}`,
      event: 'leave_rejected',
    });
  }

  const overlappingRequests = await findOverlappingRequests(
    updated.employeeId,
    updated.startDate,
    updated.endDate,
    updated.id,
  );

  return serializeLeaveRequest(updated, overlappingRequests);
}

export async function cancelLeaveRequest(
  actor: LeaveActor,
  requestId: string,
): Promise<LeaveRequestDto> {
  if (!actor.employee) {
    throw new AppError(400, 'Employee profile is required to cancel a leave request');
  }

  const existing = await prisma.leaveRequest.findUnique({
    where: { id: requestId },
    include: leaveRequestInclude,
  });
  if (!existing) {
    throw new AppError(404, 'Leave request not found');
  }

  if (existing.employee.user.id !== actor.id) {
    throw new AppError(403, 'You can only cancel your own leave requests', 'FORBIDDEN');
  }

  if (
    existing.status === LeaveStatus.CANCELLED ||
    existing.status === LeaveStatus.REJECTED
  ) {
    throw new AppError(
      400,
      `Cannot cancel a leave request that is already ${existing.status}`,
    );
  }

  const previousStatus = existing.status;

  const updated = await prisma.$transaction(
    async (tx) => {
      const current = await tx.leaveRequest.findUnique({
        where: { id: requestId },
        select: {
          status: true,
          startDate: true,
          totalDays: true,
          employeeId: true,
          leaveTypeId: true,
        },
      });
      if (
        !current ||
        current.status === LeaveStatus.CANCELLED ||
        current.status === LeaveStatus.REJECTED
      ) {
        throw new AppError(409, 'Leave request cannot be cancelled in its current state');
      }

      if (current.status === LeaveStatus.APPROVED) {
        const year = current.startDate.getUTCFullYear();
        const balance = await tx.leaveBalance.findUnique({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: current.employeeId,
              leaveTypeId: current.leaveTypeId,
              year,
            },
          },
          select: { id: true, used: true },
        });

        if (balance) {
          const restoredUsed = Math.max(0, Number(balance.used) - Number(current.totalDays));
          await tx.leaveBalance.update({
            where: { id: balance.id },
            data: { used: restoredUsed },
          });
        }
      }

      return tx.leaveRequest.update({
        where: { id: requestId },
        data: { status: LeaveStatus.CANCELLED, cancelledAt: new Date() },
        include: leaveRequestInclude,
      });
    },
    { maxWait: 10000, timeout: 25000 },
  );

  const dateSpan = `${formatDateOnly(updated.startDate)} to ${formatDateOnly(updated.endDate)}`;
  const restoredNote =
    previousStatus === LeaveStatus.APPROVED ? ' Your leave balance has been restored.' : '';

  await notifyAndEmailUser({
    userId: actor.id,
    toEmail: actor.email,
    leaveRequestId: updated.id,
    type: NotificationType.LEAVE_CANCELLED,
    title: 'Leave Request Cancelled',
    message: `Your ${updated.leaveType.name} request (${dateSpan}) has been cancelled.${restoredNote}`,
    event: 'leave_cancelled',
  });

  // Notify reporting manager or HR/Admin reviewer if applicable
  if (
    updated.employee.reportingManagerId &&
    (previousStatus === LeaveStatus.PENDING_MANAGER || previousStatus === LeaveStatus.APPROVED)
  ) {
    const rm = await prisma.employee.findUnique({
      where: { id: updated.employee.reportingManagerId },
      select: { user: { select: { id: true, email: true, status: true } } },
    });
    if (rm && rm.user.status === UserStatus.ACTIVE) {
      await notifyAndEmailUser({
        userId: rm.user.id,
        toEmail: rm.user.email,
        leaveRequestId: updated.id,
        type: NotificationType.LEAVE_CANCELLED,
        title: 'Team Leave Request Cancelled',
        message: `${updated.employee.name} cancelled their ${updated.leaveType.name} request (${dateSpan}).`,
        event: 'leave_cancelled_notice',
      });
    }
  }

  if (
    previousStatus === LeaveStatus.PENDING_HR ||
    (previousStatus === LeaveStatus.APPROVED && updated.employee.user.role !== UserRole.HR)
  ) {
    const hrUsers = await getActiveOrgRoleUsers(
      actor.employee.organizationId,
      UserRole.HR,
      actor.id,
    );
    for (const hrUser of hrUsers) {
      await notifyAndEmailUser({
        userId: hrUser.id,
        toEmail: hrUser.email,
        leaveRequestId: updated.id,
        type: NotificationType.LEAVE_CANCELLED,
        title: 'Employee Leave Request Cancelled',
        message: `${updated.employee.name} cancelled their ${updated.leaveType.name} request (${dateSpan}).`,
        event: 'leave_cancelled_notice',
      });
    }
  } else if (
    previousStatus === LeaveStatus.PENDING_ADMIN ||
    (previousStatus === LeaveStatus.APPROVED && updated.employee.user.role === UserRole.HR)
  ) {
    const adminUsers = await getActiveOrgRoleUsers(
      actor.employee.organizationId,
      UserRole.ADMIN,
      actor.id,
    );
    for (const adminUser of adminUsers) {
      await notifyAndEmailUser({
        userId: adminUser.id,
        toEmail: adminUser.email,
        leaveRequestId: updated.id,
        type: NotificationType.LEAVE_CANCELLED,
        title: 'HR Leave Request Cancelled',
        message: `${updated.employee.name} (HR) cancelled their ${updated.leaveType.name} request (${dateSpan}).`,
        event: 'leave_cancelled_notice',
      });
    }
  }

  return serializeLeaveRequest(updated);
}
