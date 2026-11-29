import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import * as leaveTypeService from './leaveType.service';
import {
  CreateLeavePolicyInput,
  CreateLeaveTypeInput,
  ListLeavePoliciesQuery,
  UpdateLeavePolicyInput,
  UpdateLeaveTypeInput,
} from './leaveType.schema';

export async function listTypes(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const leaveTypes = await leaveTypeService.listLeaveTypes();
    sendSuccess(res, 200, 'Leave types fetched successfully', { leaveTypes });
  } catch (err) {
    next(err);
  }
}

export async function createType(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const leaveType = await leaveTypeService.createLeaveType(req.body as CreateLeaveTypeInput);
    sendSuccess(res, 201, 'Leave type created successfully', { leaveType });
  } catch (err) {
    next(err);
  }
}

export async function updateType(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const leaveType = await leaveTypeService.updateLeaveType(
      String(req.params.id),
      req.body as UpdateLeaveTypeInput,
    );
    sendSuccess(res, 200, 'Leave type updated successfully', { leaveType });
  } catch (err) {
    next(err);
  }
}

export async function removeType(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await leaveTypeService.deleteLeaveType(String(req.params.id));
    sendSuccess(res, 200, 'Leave type deleted successfully', null);
  } catch (err) {
    next(err);
  }
}

export async function listPolicies(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const policies = await leaveTypeService.listLeavePolicies(
      req.query as unknown as ListLeavePoliciesQuery,
    );
    sendSuccess(res, 200, 'Leave policies fetched successfully', { policies });
  } catch (err) {
    next(err);
  }
}

export async function createPolicy(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const policy = await leaveTypeService.createLeavePolicy(req.body as CreateLeavePolicyInput);
    sendSuccess(res, 201, 'Leave policy created successfully', { policy });
  } catch (err) {
    next(err);
  }
}

export async function updatePolicy(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const policy = await leaveTypeService.updateLeavePolicy(
      String(req.params.id),
      req.body as UpdateLeavePolicyInput,
    );
    sendSuccess(res, 200, 'Leave policy updated successfully', { policy });
  } catch (err) {
    next(err);
  }
}
