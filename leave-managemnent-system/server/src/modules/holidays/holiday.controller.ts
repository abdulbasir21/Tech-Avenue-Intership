import '../../types/express';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/AppError';
import { sendSuccess } from '../../utils/response';
import * as holidayService from './holiday.service';
import { CreateHolidayInput, ListHolidaysQuery, UpdateHolidayInput } from './holiday.schema';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const holidays = await holidayService.listHolidays(
      req.query as unknown as ListHolidaysQuery,
    );
    sendSuccess(res, 200, 'Public holidays fetched successfully', { holidays });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, 'Authentication required');
    }
    const holiday = await holidayService.createHoliday(
      req.body as CreateHolidayInput,
      req.user.id,
    );
    sendSuccess(res, 201, 'Public holiday created successfully', { holiday });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const holiday = await holidayService.updateHoliday(
      String(req.params.id),
      req.body as UpdateHolidayInput,
    );
    sendSuccess(res, 200, 'Public holiday updated successfully', { holiday });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await holidayService.deleteHoliday(String(req.params.id));
    sendSuccess(res, 200, 'Public holiday deleted successfully', null);
  } catch (err) {
    next(err);
  }
}
