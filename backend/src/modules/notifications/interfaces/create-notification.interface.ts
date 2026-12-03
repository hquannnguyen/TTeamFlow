import { NotificationType } from "@prisma/client";

export interface NotificationEmailContext {
  roleName?: string | null;
  columnName?: string | null;
  dueDate?: Date | string | null;
  commentId?: string | null;
  commentContent?: string | null;
  isTransfer?: boolean;
  transferredFromName?: string | null;
}

export interface CreateNotificationPayload {
  userId: string;
  actorId?: string | null;
  projectId?: string | null;
  taskId?: string | null;
  type: NotificationType;
  title: string;
  content: string;
  data?: Record<string, unknown> | null;
  emailContext?: NotificationEmailContext;
}
