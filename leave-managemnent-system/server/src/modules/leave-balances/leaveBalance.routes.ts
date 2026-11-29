import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import * as leaveBalanceController from './leaveBalance.controller';
import {
  adjustBalanceSchema,
  balanceIdParamSchema,
  initYearBalancesSchema,
  listBalancesQuerySchema,
  myBalanceQuerySchema,
} from './leaveBalance.schema';

const router = Router();

/**
 * @openapi
 * /api/v1/leave-balances/me:
 *   get:
 *     tags: [Leave Balances]
 *     summary: Get current employee's leave balances
 *     description: Auto-initializes missing current-year balances from active leave policies if needed, and returns allocated, used, and remaining days. Requires `leave.view_own`.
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
 *         description: Leave balances fetched successfully
 *       401:
 *         description: Authentication required
 *       403:
 *         description: Forbidden
 */
router.get(
  '/me',
  authenticate,
  requirePermission('leave.view_own'),
  validate({ query: myBalanceQuerySchema }),
  leaveBalanceController.getMyBalances,
);

/**
 * @openapi
 * /api/v1/leave-balances:
 *   get:
 *     tags: [Leave Balances]
 *     summary: List all employee leave balances (HR / Admin)
 *     description: Filterable by employeeId, departmentId, leaveTypeId, and year. Requires `balances.manage`.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: employeeId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: departmentId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: leaveTypeId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
 *           example: 2026
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: Leave balances fetched successfully
 *       403:
 *         description: Forbidden
 */
router.get(
  '/',
  authenticate,
  requirePermission('balances.manage'),
  validate({ query: listBalancesQuerySchema }),
  leaveBalanceController.list,
);

/**
 * @openapi
 * /api/v1/leave-balances/init-year:
 *   post:
 *     tags: [Leave Balances]
 *     summary: Initialize yearly leave balances for all active employees
 *     description: Creates missing leave balance rows for the given year using active leave policies (full yearly quota, no carry-forward). Requires `balances.manage`.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [year]
 *             properties:
 *               year:
 *                 type: integer
 *                 example: 2027
 *     responses:
 *       201:
 *         description: Leave balances initialized
 *       403:
 *         description: Forbidden
 */
router.post(
  '/init-year',
  authenticate,
  requirePermission('balances.manage'),
  validate({ body: initYearBalancesSchema }),
  leaveBalanceController.initYear,
);

/**
 * @openapi
 * /api/v1/leave-balances/{id}:
 *   patch:
 *     tags: [Leave Balances]
 *     summary: Adjust an employee's leave balance manually
 *     description: Updates allocated and/or used days (>= 0) and notifies the employee via email and in-app notification. Requires `balances.manage`.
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
 *               allocated:
 *                 type: number
 *                 example: 22
 *               used:
 *                 type: number
 *                 example: 2
 *               reason:
 *                 type: string
 *                 example: Bonus annual allowance
 *     responses:
 *       200:
 *         description: Leave balance adjusted successfully
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Leave balance record not found
 */
router.patch(
  '/:id',
  authenticate,
  requirePermission('balances.manage'),
  validate({ params: balanceIdParamSchema, body: adjustBalanceSchema }),
  leaveBalanceController.adjust,
);

export default router;
