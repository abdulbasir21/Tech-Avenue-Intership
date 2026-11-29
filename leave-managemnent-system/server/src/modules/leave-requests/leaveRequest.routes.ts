import { Router } from 'express';
import { authenticate, requirePermission } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { documentUpload } from '../../utils/upload';
import * as leaveRequestController from './leaveRequest.controller';
import {
  applyLeaveSchema,
  hrReviewSchema,
  leaveRequestIdParamSchema,
  listLeaveRequestsQuerySchema,
  managerReviewSchema,
} from './leaveRequest.schema';

const router = Router();

/**
 * @openapi
 * /api/v1/leave-requests:
 *   post:
 *     tags: [Leave Requests]
 *     summary: Apply for leave (supports JSON or multipart/form-data PDF upload)
 *     description: Submits a leave request. Supports PDF medical document upload (`document` field, max 5 MB) uploaded to ImageKit. Routes to `PENDING_MANAGER` for employees with a reporting manager, `PENDING_HR` for managers or unassigned employees, and `PENDING_ADMIN` for HR users. Overlaps do not block submission and set `hasOverlapWarning = true`. Requires `leave.apply`.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [leaveTypeId, startDate, endDate]
 *             properties:
 *               leaveTypeId:
 *                 type: string
 *                 format: uuid
 *               startDate:
 *                 type: string
 *                 format: date
 *                 example: '2026-08-10'
 *               endDate:
 *                 type: string
 *                 format: date
 *                 example: '2026-08-12'
 *               isHalfDay:
 *                 type: boolean
 *                 default: false
 *               halfDaySession:
 *                 type: string
 *                 enum: [FIRST_HALF, SECOND_HALF]
 *               reason:
 *                 type: string
 *               document:
 *                 type: string
 *                 format: binary
 *                 description: PDF medical document (max 5 MB, required for Sick Leave)
 *         application/json:
 *           schema:
 *             type: object
 *             required: [leaveTypeId, startDate, endDate]
 *             properties:
 *               leaveTypeId:
 *                 type: string
 *                 format: uuid
 *               startDate:
 *                 type: string
 *                 format: date
 *                 example: '2026-08-10'
 *               endDate:
 *                 type: string
 *                 format: date
 *                 example: '2026-08-12'
 *               isHalfDay:
 *                 type: boolean
 *               halfDaySession:
 *                 type: string
 *                 enum: [FIRST_HALF, SECOND_HALF]
 *               reason:
 *                 type: string
 *     responses:
 *       201:
 *         description: Leave request submitted successfully
 *       400:
 *         description: Validation error, missing PDF, monthly limit exceeded, or insufficient balance
 *       401:
 *         description: Authentication required
 */
router.post(
  '/',
  authenticate,
  requirePermission('leave.apply'),
  documentUpload.single('document'),
  validate({ body: applyLeaveSchema }),
  leaveRequestController.apply,
);

/**
 * @openapi
 * /api/v1/leave-requests/my:
 *   get:
 *     tags: [Leave Requests]
 *     summary: List current employee's own leave requests
 *     description: Filterable by status, leaveTypeId, and year. Requires `leave.view_own`.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           $ref: '#/components/schemas/LeaveStatus'
 *       - in: query
 *         name: leaveTypeId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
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
 *         description: Leave requests fetched successfully
 */
router.get(
  '/my',
  authenticate,
  requirePermission('leave.view_own'),
  validate({ query: listLeaveRequestsQuerySchema }),
  leaveRequestController.listMine,
);

/**
 * @openapi
 * /api/v1/leave-requests/team:
 *   get:
 *     tags: [Leave Requests]
 *     summary: List leave requests of direct reports (Manager team queue)
 *     description: Returns leave requests submitted by employees whose `reportingManagerId` matches the caller. Requires `leave.view_team`.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           $ref: '#/components/schemas/LeaveStatus'
 *       - in: query
 *         name: leaveTypeId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: employeeId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: year
 *         schema:
 *           type: integer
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
 *         description: Team leave requests fetched successfully
 */
router.get(
  '/team',
  authenticate,
  requirePermission('leave.view_team'),
  validate({ query: listLeaveRequestsQuerySchema }),
  leaveRequestController.listTeam,
);

/**
 * @openapi
 * /api/v1/leave-requests:
 *   get:
 *     tags: [Leave Requests]
 *     summary: List all organization leave requests (HR sees all; Admin sees HR requests only)
 *     description: HR views all requests across the organization. Admin only sees leave requests submitted by HR users. Requires `leave.view_all`.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           $ref: '#/components/schemas/LeaveStatus'
 *       - in: query
 *         name: leaveTypeId
 *         schema:
 *           type: string
 *           format: uuid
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
 *         name: year
 *         schema:
 *           type: integer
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
 *         description: All leave requests fetched successfully
 */
router.get(
  '/',
  authenticate,
  requirePermission('leave.view_all'),
  validate({ query: listLeaveRequestsQuerySchema }),
  leaveRequestController.listAll,
);

/**
 * @openapi
 * /api/v1/leave-requests/{id}:
 *   get:
 *     tags: [Leave Requests]
 *     summary: Get single leave request details with overlap warning list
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
 *         description: Leave request fetched successfully
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Leave request not found
 */
router.get(
  '/:id',
  authenticate,
  validate({ params: leaveRequestIdParamSchema }),
  leaveRequestController.getById,
);

/**
 * @openapi
 * /api/v1/leave-requests/{id}/manager-review:
 *   patch:
 *     tags: [Leave Requests]
 *     summary: Step 1 approval or rejection by reporting manager
 *     description: Moves `PENDING_MANAGER` requests to `PENDING_HR` (on `APPROVE`) or `REJECTED` (on `REJECT`, comment optional). Blocked for `ADMIN` and self-reviews. Requires `leave.approve`.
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
 *             required: [action]
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [APPROVE, REJECT]
 *               comment:
 *                 type: string
 *     responses:
 *       200:
 *         description: Leave request reviewed by manager
 *       400:
 *         description: Invalid workflow state
 *       403:
 *         description: Forbidden (not reporting manager, self-review, or ADMIN blocked)
 */
router.patch(
  '/:id/manager-review',
  authenticate,
  requirePermission('leave.approve'),
  validate({ params: leaveRequestIdParamSchema, body: managerReviewSchema }),
  leaveRequestController.managerReview,
);

/**
 * @openapi
 * /api/v1/leave-requests/{id}/hr-review:
 *   patch:
 *     tags: [Leave Requests]
 *     summary: Step 2 final approval or rejection (HR for PENDING_HR, Admin for PENDING_ADMIN HR requests)
 *     description: Approves (deducting yearly balance atomically) or rejects (`comment` required). Admin is blocked from reviewing regular `PENDING_HR` or `PENDING_MANAGER` requests, and can only review `PENDING_ADMIN` requests submitted by HR users. Self-review is blocked. Requires `leave.approve`.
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
 *             required: [action]
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [APPROVE, REJECT]
 *               comment:
 *                 type: string
 *                 description: Required when action is REJECT
 *     responses:
 *       200:
 *         description: Leave request finalized
 *       400:
 *         description: Invalid status, missing rejection reason, or insufficient balance
 *       403:
 *         description: Forbidden
 */
router.patch(
  '/:id/hr-review',
  authenticate,
  requirePermission('leave.approve'),
  validate({ params: leaveRequestIdParamSchema, body: hrReviewSchema }),
  leaveRequestController.hrReview,
);

/**
 * @openapi
 * /api/v1/leave-requests/{id}/cancel:
 *   patch:
 *     tags: [Leave Requests]
 *     summary: Cancel own leave request at any stage (including after approval)
 *     description: Employee can cancel from `PENDING_MANAGER`, `PENDING_HR`, `PENDING_ADMIN`, or `APPROVED` (even after `startDate` has passed). Cancelling an `APPROVED` request restores the deducted leave balance. Requires `leave.cancel_own`.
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
 *         description: Leave request cancelled successfully
 *       400:
 *         description: Already cancelled or rejected
 *       403:
 *         description: Not request owner
 */
router.patch(
  '/:id/cancel',
  authenticate,
  requirePermission('leave.cancel_own'),
  validate({ params: leaveRequestIdParamSchema }),
  leaveRequestController.cancel,
);

export default router;
