import '../../types/express';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/AppError';
import { sendSuccess } from '../../utils/response';
import * as leaveRequestService from './leaveRequest.service';
import {
  ApplyLeaveInput,
  HrReviewInput,
  ListLeaveRequestsQuery,
  ManagerReviewInput,
} from './leaveRequest.schema';

function requireAuthenticatedActor(req: Request): leaveRequestService.LeaveActor {
  if (!req.user) {
    throw new AppError(401, 'Authentication required');
  }
  return {
    id: req.user.id,
    email: req.user.email,
    role: req.user.role,
    employee: req.user.employee,
  };
}

export async function apply(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const leaveRequest = await leaveRequestService.applyLeave(
      actor,
      req.body as ApplyLeaveInput,
      req.file,
    );
    sendSuccess(res, 201, 'Leave request submitted successfully', { leaveRequest });
  } catch (err) {
    next(err);
  }
}

export async function listMine(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const result = await leaveRequestService.listMyLeaveRequests(
      actor,
      req.query as unknown as ListLeaveRequestsQuery,
    );
    sendSuccess(res, 200, 'Leave requests fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listTeam(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const result = await leaveRequestService.listTeamLeaveRequests(
      actor,
      req.query as unknown as ListLeaveRequestsQuery,
    );
    sendSuccess(res, 200, 'Team leave requests fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function listAll(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const result = await leaveRequestService.listAllLeaveRequests(
      actor,
      req.query as unknown as ListLeaveRequestsQuery,
    );
    sendSuccess(res, 200, 'All leave requests fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const leaveRequest = await leaveRequestService.getLeaveRequestById(
      actor,
      String(req.params.id),
    );
    sendSuccess(res, 200, 'Leave request fetched successfully', { leaveRequest });
  } catch (err) {
    next(err);
  }
}

export async function managerReview(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const leaveRequest = await leaveRequestService.managerReviewLeave(
      actor,
      String(req.params.id),
      req.body as ManagerReviewInput,
    );
    const actionLabel =
      (req.body as ManagerReviewInput).action === 'APPROVE' ? 'approved' : 'rejected';
    sendSuccess(res, 200, `Leave request ${actionLabel} by manager`, { leaveRequest });
  } catch (err) {
    next(err);
  }
}

export async function hrReview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const leaveRequest = await leaveRequestService.hrReviewLeave(
      actor,
      String(req.params.id),
      req.body as HrReviewInput,
    );
    const actionLabel = (req.body as HrReviewInput).action === 'APPROVE' ? 'approved' : 'rejected';
    sendSuccess(res, 200, `Leave request ${actionLabel}`, { leaveRequest });
  } catch (err) {
    next(err);
  }
}

export async function cancel(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = requireAuthenticatedActor(req);
    const leaveRequest = await leaveRequestService.cancelLeaveRequest(actor, String(req.params.id));
    sendSuccess(res, 200, 'Leave request cancelled successfully', { leaveRequest });
  } catch (err) {
    next(err);
  }
}
