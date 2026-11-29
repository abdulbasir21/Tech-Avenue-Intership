import { NotificationType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { sendEmail } from './email';

export interface NotifyUserInput {
  userId: string;
  toEmail: string;
  leaveRequestId?: string;
  type: NotificationType;
  title: string;
  message: string;
  emailSubject?: string;
  emailText?: string;
  event: string;
}

export async function notifyAndEmailUser(input: NotifyUserInput): Promise<void> {
  let notificationId: string | undefined;

  try {
    const created = await prisma.notification.create({
      data: {
        userId: input.userId,
        leaveRequestId: input.leaveRequestId ?? null,
        type: input.type,
        title: input.title,
        message: input.message,
      },
      select: { id: true },
    });
    notificationId = created.id;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Failed to persist notification:', err);
    }
  }

  await sendEmail({
    to: input.toEmail,
    subject: input.emailSubject ?? input.title,
    text: input.emailText ?? input.message,
    event: input.event,
    userId: input.userId,
    notificationId,
  });
}
