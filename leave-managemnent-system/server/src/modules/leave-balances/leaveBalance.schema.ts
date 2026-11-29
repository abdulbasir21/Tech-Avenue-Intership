import { z } from 'zod';

export const balanceIdParamSchema = z.object({
  id: z.string().uuid('Invalid leave balance ID format'),
});

export const myBalanceQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const listBalancesQuerySchema = z.object({
  employeeId: z.string().uuid('Invalid employee ID').optional(),
  departmentId: z.string().uuid('Invalid department ID').optional(),
  leaveTypeId: z.string().uuid('Invalid leave type ID').optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const initYearBalancesSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
});

export const adjustBalanceSchema = z
  .object({
    allocated: z.coerce.number().min(0, 'allocated must be >= 0').max(999.9).optional(),
    used: z.coerce.number().min(0, 'used must be >= 0').max(999.9).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((data) => data.allocated !== undefined || data.used !== undefined, {
    message: 'At least one of allocated or used must be provided',
  });

export type MyBalanceQuery = z.infer<typeof myBalanceQuerySchema>;
export type ListBalancesQuery = z.infer<typeof listBalancesQuerySchema>;
export type InitYearBalancesInput = z.infer<typeof initYearBalancesSchema>;
export type AdjustBalanceInput = z.infer<typeof adjustBalanceSchema>;
