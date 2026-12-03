/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await */
import assert from "node:assert";
import { NotificationType, ProjectRole, ProjectStatus } from "@prisma/client";
import { CommentsService } from "../src/modules/comments/comments.service";
import { MailService } from "../src/modules/mail/mail.service";
import { buildDynamicNotificationEmail } from "../src/modules/mail/templates/dynamic-email.template";
import { NotificationsService } from "../src/modules/notifications/notifications.service";

async function runTests() {
  console.log("🚀 Bắt đầu kiểm thử Dynamic Email & Notification Dispatch...\n");

  // 1. Dynamic email template builds dynamic URL + escapes HTML
  {
    const mail = buildDynamicNotificationEmail(
      {
        type: NotificationType.TASK_MENTIONED,
        recipientName: "Nguyễn Văn B",
        recipientEmail: "b@example.com",
        actorName: "Trần <Script> A",
        projectId: "proj-9",
        projectName: "Dự án Alpha",
        projectKey: "ALP",
        taskId: "task-42",
        taskNumber: 42,
        taskTitle: "Tích hợp thanh toán",
        commentId: "cmt-7",
        commentContent: "Nhờ @Nguyễn Văn B kiểm tra <img src=x>",
      },
      "https://app.tteamflow.vn/",
    );

    assert.ok(mail.subject.includes("ALP-42"));
    assert.ok(mail.subject.includes("Dự án Alpha"));
    assert.ok(
      mail.html.includes(
        "https://app.tteamflow.vn/projects/proj-9/tasks/task-42#comment-cmt-7",
      ),
    );
    assert.ok(!mail.html.includes("<Script>"));
    assert.ok(!mail.html.includes("<img src=x>"));
    console.log(
      "✔ Test 1: Template động sinh đúng deep-link và escape HTML an toàn",
    );
  }

  // 2. NotificationsService blocks self-notification and dispatches email to valid recipients
  {
    const queued: any[] = [];
    const mockMail: any = {
      enqueueNotification: (ctx: any) => {
        queued.push(ctx);
      },
    };
    const mockPrisma: any = {
      notification: {
        createMany: async ({ data }: any) => ({ count: data.length }),
      },
      user: {
        findMany: async () => [
          {
            id: "actor-1",
            email: "actor@example.com",
            fullName: "Actor",
            isActive: true,
            emailNotifications: true,
          },
          {
            id: "user-2",
            email: "user2@example.com",
            fullName: "User Hai",
            isActive: true,
            emailNotifications: true,
          },
          {
            id: "user-3",
            email: "user3@example.com",
            fullName: "User Ba",
            isActive: true,
            emailNotifications: false,
          },
        ],
      },
      project: {
        findMany: async () => [
          { id: "proj-1", name: "Website", projectKey: "WEB" },
        ],
      },
      task: {
        findMany: async () => [
          {
            id: "task-1",
            taskNumber: 5,
            title: "Thiết kế UI",
            priority: "HIGH",
            dueDate: null,
            column: { name: "Đang làm" },
          },
        ],
      },
    };

    const service = new NotificationsService(mockPrisma, mockMail);
    const res = await service.createMany([
      {
        userId: "actor-1",
        actorId: "actor-1",
        projectId: "proj-1",
        taskId: "task-1",
        type: NotificationType.TASK_ASSIGNED,
        title: "Phân công",
        content: "Self",
      },
      {
        userId: "user-2",
        actorId: "actor-1",
        projectId: "proj-1",
        taskId: "task-1",
        type: NotificationType.TASK_ASSIGNED,
        title: "Phân công",
        content: "Assigned to user 2",
      },
      {
        userId: "user-3",
        actorId: "actor-1",
        projectId: "proj-1",
        taskId: "task-1",
        type: NotificationType.TASK_ASSIGNED,
        title: "Phân công",
        content: "User 3 muted email",
      },
    ]);

    // Chờ microtask async dispatchEmails hoàn tất
    await new Promise((r) => setTimeout(r, 20));

    assert.strictEqual(res.count, 3);
    assert.strictEqual(queued.length, 1);
    assert.strictEqual(queued[0].recipientEmail, "user2@example.com");
    assert.strictEqual(queued[0].projectKey, "WEB");
    console.log(
      "✔ Test 2: Chặn tự gửi email cho chính mình và chỉ gửi email cho người bật emailNotifications",
    );
  }

  // 3. CommentsService Vietnamese prefix mention doesn't match wrong user
  {
    const createdPayloads: any[] = [];
    const mockNotif: any = {
      createMany: async (payloads: any[]) => {
        createdPayloads.push(...payloads);
        return { count: payloads.length };
      },
    };
    const mockPrisma: any = {
      task: {
        findFirst: async () => ({
          id: "task-1",
          projectId: "proj-1",
          creatorId: "actor-1",
          title: "Kiểm thử",
          deletedAt: null,
          project: { id: "proj-1", status: ProjectStatus.ACTIVE },
          assignments: [],
        }),
      },
      projectMember: {
        findUnique: async () => ({ role: ProjectRole.MEMBER }),
        findMany: async () => [
          {
            userId: "u-short",
            user: { id: "u-short", fullName: "Nguyễn Văn A" },
          },
          {
            userId: "u-long",
            user: { id: "u-long", fullName: "Nguyễn Văn An" },
          },
        ],
      },
      comment: {
        create: async ({ data }: any) => ({
          id: "cmt-1",
          taskId: data.taskId,
          userId: data.userId,
          content: data.content,
          createdAt: new Date(),
          user: {
            id: "actor-1",
            fullName: "Người Gửi",
            avatarUrl: null,
            email: "sender@example.com",
          },
        }),
      },
    };

    const commentsService = new CommentsService(mockPrisma, mockNotif);
    await commentsService.create("task-1", "actor-1", {
      content: "Nhờ @Nguyễn Văn An xem giúp nhé!",
    });

    assert.strictEqual(createdPayloads.length, 1);
    assert.strictEqual(createdPayloads[0].userId, "u-long");
    assert.strictEqual(
      createdPayloads[0].type,
      NotificationType.TASK_MENTIONED,
    );
    console.log(
      "✔ Test 3: Tag @Nguyễn Văn An không khớp nhầm sang @Nguyễn Văn A",
    );
  }

  // 4. MailService sends OTP via Brevo HTTPS API when BREVO_API_KEY is configured
  {
    const envMap: Record<string, string> = {
      MAIL_ENABLED: "true",
      BREVO_API_KEY: "xkeysib-test-key",
      MAIL_FROM: "TTEAMFLOW <sender@example.com>",
      APP_URL: "https://tteamflow.pages.dev",
    };
    const mockConfig: any = {
      get: (key: string) => envMap[key],
    };

    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    let capturedApiKey = "";
    let capturedBody: any = null;

    globalThis.fetch = (async (url: any, init: any) => {
      capturedUrl = String(url);
      capturedApiKey = init?.headers?.["api-key"] ?? "";
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ messageId: "<msg-1>" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const mailService = new MailService(mockConfig);
      mailService.onModuleInit();
      const result = await mailService.sendRegistrationOtp({
        recipientName: "Quan",
        recipientEmail: "user@example.com",
        otpCode: "123456",
        expiresInMinutes: 10,
      });

      assert.strictEqual(result.configured, true);
      assert.strictEqual(result.delivered, true);
      assert.strictEqual(capturedUrl, "https://api.brevo.com/v3/smtp/email");
      assert.strictEqual(capturedApiKey, "xkeysib-test-key");
      assert.deepStrictEqual(capturedBody.sender, {
        name: "TTEAMFLOW",
        email: "sender@example.com",
      });
      assert.deepStrictEqual(capturedBody.to, [{ email: "user@example.com" }]);
      assert.ok(String(capturedBody.subject).includes("123456"));
      console.log(
        "✔ Test 4: MailService gửi OTP qua Brevo HTTPS API khi cấu hình BREVO_API_KEY",
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  console.log("\n🎉 Tất cả unit test Dynamic Email & Notifications đều PASS!");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
