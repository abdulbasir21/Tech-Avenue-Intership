import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import * as calendarController from './calendar.controller';
import { calendarQuerySchema } from './calendar.schema';

const router = Router();

/**
 * @openapi
 * /api/v1/calendar:
 *   get:
 *     tags: [Team Calendar]
 *     summary: Get team leave calendar and public holidays
 *     description: Returns active/pending/approved leave requests and public holidays in the requested date range or month/year. Scoped by role (Employee sees department, Manager sees team + self, HR/Admin see organization). Requires `team.calendar`.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: month
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 12
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *       - in: query
 *         name: departmentId
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Team calendar fetched successfully
 *       400:
 *         description: Invalid date range
 */
router.get(
  '/',
  authenticate,
  requirePermission('team.calendar'),
  validate({ query: calendarQuerySchema }),
  calendarController.getCalendar,
);

export default router;
