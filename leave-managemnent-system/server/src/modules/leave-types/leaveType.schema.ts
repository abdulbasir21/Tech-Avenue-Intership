import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const leaveTypeIdParamSchema = z.object({
  id: z.string().uuid('Invalid ID format'),
});

export const createLeaveTypeSchema = z.object({
  name: z.string().trim().min(2, 'Leave type name must be at least 2 characters').max(100),
  isPaid: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

export const updateLeaveTypeSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    isPaid: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const listLeavePoliciesQuerySchema = z.object({
  leaveTypeId: z.string().uuid('Invalid leaveTypeId').optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const createLeavePolicySchema = z.object({
  leaveTypeId: z.string().uuid('Invalid leaveTypeId'),
  yearlyQuota: z.coerce.number().min(0.5, 'yearlyQuota must be at least 0.5').max(365),
  monthlyLimit: z.coerce.number().positive('monthlyLimit must be > 0').max(31).nullable().optional(),
  allowHalfDay: z.boolean().optional().default(true),
  requiresDocument: z.boolean().optional().default(false),
  excludeWeekends: z.boolean().optional().default(true),
  excludePublicHolidays: z.boolean().optional().default(true),
  allowNegativeBalance: z.boolean().optional().default(false),
  allowCarryForward: z.boolean().optional().default(false),
  leaveYearStartMonth: z.coerce.number().int().min(1).max(12).optional().default(1),
  effectiveFrom: z.string().trim().regex(isoDateRegex, 'effectiveFrom must be YYYY-MM-DD'),
  isActive: z.boolean().optional().default(true),
});

export const updateLeavePolicySchema = z
  .object({
    yearlyQuota: z.coerce.number().min(0.5).max(365).optional(),
    monthlyLimit: z.coerce.number().positive('monthlyLimit must be > 0').max(31).nullable().optional(),
    allowHalfDay: z.boolean().optional(),
    requiresDocument: z.boolean().optional(),
    excludeWeekends: z.boolean().optional(),
    excludePublicHolidays: z.boolean().optional(),
    allowNegativeBalance: z.boolean().optional(),
    allowCarryForward: z.boolean().optional(),
    leaveYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type CreateLeaveTypeInput = z.infer<typeof createLeaveTypeSchema>;
export type UpdateLeaveTypeInput = z.infer<typeof updateLeaveTypeSchema>;
export type ListLeavePoliciesQuery = z.infer<typeof listLeavePoliciesQuerySchema>;
export type CreateLeavePolicyInput = z.infer<typeof createLeavePolicySchema>;
export type UpdateLeavePolicyInput = z.infer<typeof updateLeavePolicySchema>;
