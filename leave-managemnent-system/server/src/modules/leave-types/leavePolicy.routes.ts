import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import * as leaveTypeController from './leaveType.controller';
import {
  createLeavePolicySchema,
  leaveTypeIdParamSchema,
  listLeavePoliciesQuerySchema,
  updateLeavePolicySchema,
} from './leaveType.schema';

const router = Router();

/**
 * @openapi
 * /api/v1/leave-policies:
 *   get:
 *     tags: [Leave Types & Policies]
 *     summary: List leave policies
 *     description: Accessible to any authenticated active user.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: leaveTypeId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: isActive
 *         schema:
 *           type: string
 *           enum: ['true', 'false']
 *     responses:
 *       200:
 *         description: Leave policies fetched successfully
 */
router.get(
  '/',
  authenticate,
  validate({ query: listLeavePoliciesQuerySchema }),
  leaveTypeController.listPolicies,
);

/**
 * @openapi
 * /api/v1/leave-policies:
 *   post:
 *     tags: [Leave Types & Policies]
 *     summary: Create a leave policy for a leave type
 *     description: Sets yearly quota, monthly limit (e.g. 2 for Sick leave), document requirement, and working day flags. Requires `leave_types.manage`.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [leaveTypeId, yearlyQuota, effectiveFrom]
 *             properties:
 *               leaveTypeId:
 *                 type: string
 *                 format: uuid
 *               yearlyQuota:
 *                 type: number
 *                 example: 10
 *               monthlyLimit:
 *                 type: number
 *                 nullable: true
 *                 example: 2
 *               allowHalfDay:
 *                 type: boolean
 *                 default: true
 *               requiresDocument:
 *                 type: boolean
 *                 default: false
 *               excludeWeekends:
 *                 type: boolean
 *                 default: true
 *               excludePublicHolidays:
 *                 type: boolean
 *                 default: true
 *               allowNegativeBalance:
 *                 type: boolean
 *                 default: false
 *               effectiveFrom:
 *                 type: string
 *                 format: date
 *                 example: '2026-01-01'
 *     responses:
 *       201:
 *         description: Leave policy created successfully
 *       409:
 *         description: Duplicate leave policy for that effectiveFrom date
 */
router.post(
  '/',
  authenticate,
  requirePermission('leave_types.manage'),
  validate({ body: createLeavePolicySchema }),
  leaveTypeController.createPolicy,
);

/**
 * @openapi
 * /api/v1/leave-policies/{id}:
 *   patch:
 *     tags: [Leave Types & Policies]
 *     summary: Update an existing leave policy
 *     description: Updates yearly quota, monthly limit, document rules, or active status. Requires `leave_types.manage`.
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
 *               yearlyQuota:
 *                 type: number
 *               monthlyLimit:
 *                 type: number
 *                 nullable: true
 *               requiresDocument:
 *                 type: boolean
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Leave policy updated successfully
 *       404:
 *         description: Leave policy not found
 */
router.patch(
  '/:id',
  authenticate,
  requirePermission('leave_types.manage'),
  validate({ params: leaveTypeIdParamSchema, body: updateLeavePolicySchema }),
  leaveTypeController.updatePolicy,
);

export default router;
