import { NotificationType } from "@prisma/client";

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface DynamicNotificationMailContext {
  type: NotificationType;
  recipientName: string;
  recipientEmail: string;
  actorName?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  projectKey?: string | null;
  taskId?: string | null;
  taskNumber?: number | null;
  taskTitle?: string | null;
  taskPriority?: string | null;
  columnName?: string | null;
  dueDate?: Date | string | null;
  roleName?: string | null;
  commentId?: string | null;
  commentContent?: string | null;
  title?: string | null;
  content?: string | null;
  isTransfer?: boolean;
  transferredFromName?: string | null;
}

export interface RegistrationOtpMailContext {
  recipientName: string;
  recipientEmail: string;
  otpCode: string;
  expiresInMinutes: number;
}

export interface PasswordChangedMailContext {
  recipientName: string;
  recipientEmail: string;
  changedAt: Date;
}
