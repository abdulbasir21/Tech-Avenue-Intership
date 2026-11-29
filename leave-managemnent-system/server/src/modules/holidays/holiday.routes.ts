import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import * as holidayController from './holiday.controller';
import {
  createHolidaySchema,
  holidayIdParamSchema,
  listHolidaysQuerySchema,
  updateHolidaySchema,
} from './holiday.schema';

const router = Router();

/**
 * @openapi
 * /api/v1/holidays:
 *   get:
 *     tags: [Public Holidays]
 *     summary: List public holidays
 *     description: Accessible to any authenticated active user. Optionally filter by year.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *           example: 2026
 *     responses:
 *       200:
 *         description: Public holidays fetched successfully
 */
router.get('/', authenticate, validate({ query: listHolidaysQuerySchema }), holidayController.list);

/**
 * @openapi
 * /api/v1/holidays:
 *   post:
 *     tags: [Public Holidays]
 *     summary: Create a public holiday
 *     description: Requires `holidays.manage` (Admin). Public holidays are excluded from working-day leave counts when excludePublicHolidays=true.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [holidayDate, name]
 *             properties:
 *               holidayDate:
 *                 type: string
 *                 format: date
 *                 example: '2026-12-25'
 *               name:
 *                 type: string
 *                 example: Quaid-e-Azam Day
 *     responses:
 *       201:
 *         description: Public holiday created successfully
 *       403:
 *         description: Forbidden
 *       409:
 *         description: A public holiday on that date already exists
 */
router.post(
  '/',
  authenticate,
  requirePermission('holidays.manage'),
  validate({ body: createHolidaySchema }),
  holidayController.create,
);

/**
 * @openapi
 * /api/v1/holidays/{id}:
 *   patch:
 *     tags: [Public Holidays]
 *     summary: Update a public holiday
 *     description: Requires `holidays.manage` (Admin).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               holidayDate:
 *                 type: string
 *                 format: date
 *               name:
 *                 type: string
 *     responses:
 *       200:
 *         description: Public holiday updated successfully
 *       404:
 *         description: Public holiday not found
 */
router.patch(
  '/:id',
  authenticate,
  requirePermission('holidays.manage'),
  validate({ params: holidayIdParamSchema, body: updateHolidaySchema }),
  holidayController.update,
);

/**
 * @openapi
 * /api/v1/holidays/{id}:
 *   delete:
 *     tags: [Public Holidays]
 *     summary: Delete a public holiday
 *     description: Requires `holidays.manage` (Admin).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Public holiday deleted successfully
 *       404:
 *         description: Public holiday not found
 */
router.delete(
  '/:id',
  authenticate,
  requirePermission('holidays.manage'),
  validate({ params: holidayIdParamSchema }),
  holidayController.remove,
);

export default router;
