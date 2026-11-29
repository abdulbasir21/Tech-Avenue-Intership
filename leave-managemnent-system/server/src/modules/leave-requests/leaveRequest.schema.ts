import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

function parseBooleanInput(val: unknown): unknown {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const trimmed = val.trim().toLowerCase();
    if (trimmed === 'true' || trimmed === '1') return true;
    if (trimmed === 'false' || trimmed === '0' || trimmed === '') return false;
  }
  return val;
}

export const applyLeaveSchema = z
  .object({
    leaveTypeId: z.string().uuid('Invalid leaveTypeId'),
    startDate: z.string().regex(isoDateRegex, 'startDate must be YYYY-MM-DD'),
    endDate: z.string().regex(isoDateRegex, 'endDate must be YYYY-MM-DD'),
    isHalfDay: z.preprocess(parseBooleanInput, z.boolean()).optional().default(false),
    halfDaySession: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['FIRST_HALF', 'SECOND_HALF']).optional(),
    ),
    reason: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().max(1000, 'Reason must be at most 1000 characters').optional(),
    ),
  })
  .superRefine((data, ctx) => {
    const start = new Date(`${data.startDate}T00:00:00.000Z`);
    const end = new Date(`${data.endDate}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'Invalid startDate calendar value',
      });
      return;
    }
    if (Number.isNaN(end.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'Invalid endDate calendar value',
      });
      return;
    }
    if (end.getTime() < start.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'endDate must be on or after startDate',
      });
    }
    if (start.getUTCFullYear() !== end.getUTCFullYear()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'Leave requests must fall within a single calendar year',
      });
    }
    if (data.isHalfDay && data.startDate !== data.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isHalfDay'],
        message: 'Half-day leave can only be requested for a single day (startDate must equal endDate)',
      });
    }
    if (data.isHalfDay && !data.halfDaySession) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['halfDaySession'],
        message: 'halfDaySession (FIRST_HALF or SECOND_HALF) is required for half-day leave',
      });
    }
  });

export const leaveRequestIdParamSchema = z.object({
  id: z.string().uuid('Invalid leave request ID'),
});

const leaveStatusEnum = z.enum([
  'PENDING_MANAGER',
  'PENDING_HR',
  'PENDING_ADMIN',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

export const listLeaveRequestsQuerySchema = z.object({
  status: leaveStatusEnum.optional(),
  leaveTypeId: z.string().uuid('Invalid leaveTypeId').optional(),
  employeeId: z.string().uuid('Invalid employeeId').optional(),
  departmentId: z.string().uuid('Invalid departmentId').optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const managerReviewSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  comment: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(1000, 'Comment must be at most 1000 characters').optional(),
  ),
});

export const hrReviewSchema = z
  .object({
    action: z.enum(['APPROVE', 'REJECT']),
    comment: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().max(1000, 'Comment must be at most 1000 characters').optional(),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'REJECT' && (!data.comment || data.comment.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['comment'],
        message: 'A rejection reason (comment) is required when rejecting a leave request',
      });
    }
  });

export type ApplyLeaveInput = z.infer<typeof applyLeaveSchema>;
export type ListLeaveRequestsQuery = z.infer<typeof listLeaveRequestsQuerySchema>;
export type ManagerReviewInput = z.infer<typeof managerReviewSchema>;
export type HrReviewInput = z.infer<typeof hrReviewSchema>;
