import '../../types/express';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/AppError';
import { sendSuccess } from '../../utils/response';
import * as leaveBalanceService from './leaveBalance.service';
import {
  AdjustBalanceInput,
  InitYearBalancesInput,
  ListBalancesQuery,
  MyBalanceQuery,
} from './leaveBalance.schema';

export async function getMyBalances(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user?.employee) {
      throw new AppError(400, 'Employee profile is required to view leave balances');
    }
    const query = req.query as unknown as MyBalanceQuery;
    const result = await leaveBalanceService.getMyLeaveBalances(
      req.user.employee.id,
      req.user.employee.organizationId,
      query.year,
    );
    sendSuccess(res, 200, 'Leave balances fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await leaveBalanceService.listLeaveBalances(
      req.query as unknown as ListBalancesQuery,
    );
    sendSuccess(res, 200, 'Leave balances fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function initYear(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { year } = req.body as InitYearBalancesInput;
    const result = await leaveBalanceService.initYearBalancesForOrg(year);
    sendSuccess(res, 201, `Leave balances initialized for year ${year}`, result);
  } catch (err) {
    next(err);
  }
}

export async function adjust(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const balance = await leaveBalanceService.adjustLeaveBalance(
      String(req.params.id),
      req.body as AdjustBalanceInput,
    );
    sendSuccess(res, 200, 'Leave balance adjusted successfully', { balance });
  } catch (err) {
    next(err);
  }
}
