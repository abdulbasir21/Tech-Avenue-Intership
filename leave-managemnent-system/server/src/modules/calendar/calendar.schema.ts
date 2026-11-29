import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const calendarQuerySchema = z.object({
  startDate: z.string().trim().regex(isoDateRegex, 'startDate must be YYYY-MM-DD').optional(),
  endDate: z.string().trim().regex(isoDateRegex, 'endDate must be YYYY-MM-DD').optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  departmentId: z.string().uuid('Invalid departmentId').optional(),
});

export type CalendarQuery = z.infer<typeof calendarQuerySchema>;
