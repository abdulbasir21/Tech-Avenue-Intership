import '../../types/express';
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/AppError';
import { sendSuccess } from '../../utils/response';
import * as calendarService from './calendar.service';
import { CalendarQuery } from './calendar.schema';

export async function getCalendar(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, 'Authentication required');
    }
    const result = await calendarService.getTeamCalendar(
      req.query as unknown as CalendarQuery,
      req.user,
    );
    sendSuccess(res, 200, 'Team calendar fetched successfully', result);
  } catch (err) {
    next(err);
  }
}
