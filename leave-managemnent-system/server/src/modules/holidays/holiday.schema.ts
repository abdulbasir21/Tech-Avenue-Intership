import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const holidayIdParamSchema = z.object({
  id: z.string().uuid('Invalid holiday ID format'),
});

export const listHolidaysQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const createHolidaySchema = z.object({
  holidayDate: z.string().trim().regex(isoDateRegex, 'holidayDate must be in YYYY-MM-DD format'),
  name: z.string().trim().min(2, 'Holiday name must be at least 2 characters').max(255),
});

export const updateHolidaySchema = z
  .object({
    holidayDate: z
      .string()
      .trim()
      .regex(isoDateRegex, 'holidayDate must be in YYYY-MM-DD format')
      .optional(),
    name: z.string().trim().min(2).max(255).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type ListHolidaysQuery = z.infer<typeof listHolidaysQuerySchema>;
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;
