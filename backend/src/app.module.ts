import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ActivityLogsModule } from "./modules/activity-logs/activity-logs.module";
import { AuthModule } from "./modules/auth/auth.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { HealthModule } from "./modules/health/health.module";
import { KanbanModule } from "./modules/kanban/kanban.module";
import { ProjectMembersModule } from "./modules/project-members/project-members.module";
import { ProjectsModule } from "./modules/projects/projects.module";
import { TasksModule } from "./modules/tasks/tasks.module";
import { UsersModule } from "./modules/users/users.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ChecklistsModule } from "./modules/checklists/checklists.module";
import { CommentsModule } from "./modules/comments/comments.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AttachmentsModule } from "./modules/attachments/attachments.module";
import { MailModule } from "./modules/mail/mail.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { StorageModule } from "./modules/storage/storage.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    StorageModule,
    MailModule,
    HealthModule,
    AuthModule,
    UsersModule,
    ProjectsModule,
    ProjectMembersModule,
    KanbanModule,
    TasksModule,
    AttachmentsModule,
    DashboardModule,
    ActivityLogsModule,
    ChecklistsModule,
    CommentsModule,
    AdminModule,
    NotificationsModule,
  ],
})
export class AppModule {}
