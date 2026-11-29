import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import * as leaveTypeController from './leaveType.controller';
import {
  createLeaveTypeSchema,
  leaveTypeIdParamSchema,
  updateLeaveTypeSchema,
} from './leaveType.schema';

const router = Router();

/**
 * @openapi
 * /api/v1/leave-types:
 *   get:
 *     tags: [Leave Types & Policies]
 *     summary: List all leave types with their policies
 *     description: Accessible to any authenticated active user (for leave application dropdowns).
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Leave types fetched successfully
 *       401:
 *         description: Authentication required
 */
router.get('/', authenticate, leaveTypeController.listTypes);

/**
 * @openapi
 * /api/v1/leave-types:
 *   post:
 *     tags: [Leave Types & Policies]
 *     summary: Create a new leave type
 *     description: Requires `leave_types.manage` (HR / Admin).
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 example: Maternity
 *               isPaid:
 *                 type: boolean
 *                 default: true
 *               isActive:
 *                 type: boolean
 *                 default: true
 *     responses:
 *       201:
 *         description: Leave type created successfully
 *       403:
 *         description: Forbidden
 *       409:
 *         description: Leave type already exists
 */
router.post(
  '/',
  authenticate,
  requirePermission('leave_types.manage'),
  validate({ body: createLeaveTypeSchema }),
  leaveTypeController.createType,
);

/**
 * @openapi
 * /api/v1/leave-types/{id}:
 *   patch:
 *     tags: [Leave Types & Policies]
 *     summary: Update a leave type
 *     description: Requires `leave_types.manage` (HR / Admin).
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
 *               name:
 *                 type: string
 *               isPaid:
 *                 type: boolean
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Leave type updated successfully
 *       404:
 *         description: Leave type not found
 */
router.patch(
  '/:id',
  authenticate,
  requirePermission('leave_types.manage'),
  validate({ params: leaveTypeIdParamSchema, body: updateLeaveTypeSchema }),
  leaveTypeController.updateType,
);

/**
 * @openapi
 * /api/v1/leave-types/{id}:
 *   delete:
 *     tags: [Leave Types & Policies]
 *     summary: Delete an unused leave type
 *     description: Requires `leave_types.manage`. Returns 409 if leave requests reference it.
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
 *         description: Leave type deleted successfully
 *       409:
 *         description: Leave type is referenced by existing leave requests
 */
router.delete(
  '/:id',
  authenticate,
  requirePermission('leave_types.manage'),
  validate({ params: leaveTypeIdParamSchema }),
  leaveTypeController.removeType,
);

export default router;
