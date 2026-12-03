import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { QueryNotificationsDto } from "./dto/query-notifications.dto";
import { CreateNotificationPayload } from "./interfaces/create-notification.interface";

const DEFAULT_EMAIL_TYPES = new Set<NotificationType>([
  NotificationType.TASK_ASSIGNED,
  NotificationType.PROJECT_INVITED,
  NotificationType.TASK_MENTIONED,
  NotificationType.TASK_COMMENTED,
]);

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly mailService?: MailService,
  ) {}

  async getUserNotifications(userId: string, query: QueryNotificationsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.unreadOnly ? { isRead: false } : {}),
    };

    const [total, unreadCount, items] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, isRead: false } }),
      this.prisma.notification.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          actor: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              email: true,
            },
          },
          project: {
            select: {
              id: true,
              projectKey: true,
              name: true,
            },
          },
          task: {
            select: {
              id: true,
              taskNumber: true,
              title: true,
            },
          },
        },
      }),
    ]);

    return {
      data: items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        unreadCount,
      },
    };
  }

  async getUnreadCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { unreadCount };
  }

  async markAsRead(notificationId: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      throw new NotFoundException("Thông báo không tồn tại");
    }

    if (notification.userId !== userId) {
      throw new ForbiddenException(
        "Bạn không có quyền thao tác trên thông báo này",
      );
    }

    if (notification.isRead) {
      return notification;
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });
  }

  async markAllAsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: {
        userId,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    return {
      success: true,
      updatedCount: result.count,
    };
  }

  async remove(notificationId: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notification) {
      throw new NotFoundException("Thông báo không tồn tại");
    }

    if (notification.userId !== userId) {
      throw new ForbiddenException("Bạn không có quyền xóa thông báo này");
    }

    await this.prisma.notification.delete({
      where: { id: notificationId },
    });

    return { success: true };
  }

  private shouldSkipSelfNotification(
    payload: CreateNotificationPayload,
  ): boolean {
    if (!payload.actorId || payload.actorId !== payload.userId) {
      return false;
    }
    return (
      payload.type === NotificationType.TASK_COMMENTED ||
      payload.type === NotificationType.TASK_MENTIONED
    );
  }

  async create(payload: CreateNotificationPayload) {
    if (this.shouldSkipSelfNotification(payload)) {
      return null;
    }

    const created = await this.prisma.notification.create({
      data: {
        userId: payload.userId,
        actorId: payload.actorId ?? null,
        projectId: payload.projectId ?? null,
        taskId: payload.taskId ?? null,
        type: payload.type,
        title: payload.title,
        content: payload.content,
        data: (payload.data as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      },
    });

    if (this.mailService) {
      void this.dispatchEmails([payload]);
    }

    return created;
  }

  async createMany(payloads: CreateNotificationPayload[]) {
    const validPayloads = payloads.filter(
      (p) => !this.shouldSkipSelfNotification(p),
    );

    if (validPayloads.length === 0) {
      return { count: 0 };
    }

    const result = await this.prisma.notification.createMany({
      data: validPayloads.map((p) => ({
        userId: p.userId,
        actorId: p.actorId ?? null,
        projectId: p.projectId ?? null,
        taskId: p.taskId ?? null,
        type: p.type,
        title: p.title,
        content: p.content,
        data: (p.data as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      })),
    });

    if (this.mailService) {
      void this.dispatchEmails(validPayloads);
    }

    return result;
  }

  private async dispatchEmails(payloads: CreateNotificationPayload[]) {
    if (!this.mailService) return;

    const sendTaskUpdates = process.env.MAIL_NOTIFY_TASK_UPDATES === "true";
    const emailPayloads = payloads.filter(
      (p) =>
        DEFAULT_EMAIL_TYPES.has(p.type) ||
        (sendTaskUpdates &&
          (p.type === NotificationType.TASK_STATUS_CHANGED ||
            p.type === NotificationType.TASK_DUE_DATE_CHANGED)),
    );
    if (emailPayloads.length === 0) return;

    try {
      const userIds = Array.from(
        new Set(
          emailPayloads.flatMap((p) =>
            p.actorId ? [p.userId, p.actorId] : [p.userId],
          ),
        ),
      );
      const projectIds = Array.from(
        new Set(
          emailPayloads
            .map((p) => p.projectId)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      const taskIds = Array.from(
        new Set(
          emailPayloads
            .map((p) => p.taskId)
            .filter((id): id is string => Boolean(id)),
        ),
      );

      const [users, projects, tasks] = await Promise.all([
        this.prisma.user?.findMany
          ? this.prisma.user.findMany({
              where: { id: { in: userIds } },
              select: {
                id: true,
                email: true,
                fullName: true,
                isActive: true,
                emailNotifications: true,
              },
            })
          : Promise.resolve([]),
        projectIds.length > 0 && this.prisma.project?.findMany
          ? this.prisma.project.findMany({
              where: { id: { in: projectIds } },
              select: { id: true, name: true, projectKey: true },
            })
          : Promise.resolve([]),
        taskIds.length > 0 && this.prisma.task?.findMany
          ? this.prisma.task.findMany({
              where: { id: { in: taskIds } },
              select: {
                id: true,
                taskNumber: true,
                title: true,
                priority: true,
                dueDate: true,
                column: { select: { name: true } },
              },
            })
          : Promise.resolve([]),
      ]);

      const userMap = new Map(users.map((u) => [u.id, u]));
      const projectMap = new Map(projects.map((p) => [p.id, p]));
      const taskMap = new Map(tasks.map((t) => [t.id, t]));

      // Tránh gửi 2 email cho cùng 1 người trong cùng một lượt thao tác trên cùng task
      const deduped = new Set<string>();

      for (const p of emailPayloads) {
        // Không gửi email thông báo cho chính người thực hiện hành động
        if (p.actorId && p.actorId === p.userId) continue;

        const dedupKey = `${p.userId}:${p.type}:${p.taskId ?? p.projectId ?? "none"}`;
        if (deduped.has(dedupKey)) continue;
        deduped.add(dedupKey);

        const recipient = userMap.get(p.userId);
        if (
          !recipient ||
          !recipient.isActive ||
          recipient.emailNotifications === false
        ) {
          continue;
        }

        const actor = p.actorId ? userMap.get(p.actorId) : null;
        const project = p.projectId ? projectMap.get(p.projectId) : null;
        const task = p.taskId ? taskMap.get(p.taskId) : null;

        this.mailService.enqueueNotification({
          type: p.type,
          recipientName: recipient.fullName,
          recipientEmail: recipient.email,
          actorName: actor?.fullName ?? null,
          projectId: p.projectId ?? null,
          projectName: project?.name ?? null,
          projectKey: project?.projectKey ?? null,
          taskId: p.taskId ?? null,
          taskNumber: task?.taskNumber ?? null,
          taskTitle: task?.title ?? null,
          taskPriority: task?.priority ?? null,
          columnName:
            p.emailContext?.columnName ??
            (typeof p.data?.targetColumnName === "string"
              ? p.data.targetColumnName
              : (task?.column?.name ?? null)),
          dueDate: p.emailContext?.dueDate ?? task?.dueDate ?? null,
          roleName:
            p.emailContext?.roleName ??
            (typeof p.data?.role === "string" ? p.data.role : null),
          commentId:
            p.emailContext?.commentId ??
            (typeof p.data?.commentId === "string" ? p.data.commentId : null),
          commentContent: p.emailContext?.commentContent ?? null,
          isTransfer: p.emailContext?.isTransfer,
          transferredFromName: p.emailContext?.transferredFromName ?? null,
          title: p.title,
          content: p.content,
        });
      }
    } catch (err) {
      this.logger.error(
        `Không thể chuẩn bị gửi email thông báo: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
