/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await */
import assert from "node:assert";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import {
  AttachmentType,
  ProjectRole,
  ProjectStatus,
  SystemRole,
} from "@prisma/client";
import { AttachmentsService } from "../src/modules/attachments/attachments.service";

async function runTests() {
  console.log("🚀 Bắt đầu kiểm thử Attachments Service...\n");

  // 1. Add valid https link
  {
    let logCreated = false;
    const mockPrisma: any = {
      task: {
        findFirst: async () => ({
          id: "task-1",
          projectId: "proj-1",
          deletedAt: null,
          project: { id: "proj-1", status: ProjectStatus.ACTIVE },
        }),
      },
      projectMember: {
        findUnique: async () => ({ role: ProjectRole.MEMBER }),
      },
      $transaction: async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          taskAttachment: {
            create: async ({ data }: any) => ({
              id: "att-1",
              ...data,
              createdAt: new Date(),
            }),
          },
          activityLog: {
            create: async () => {
              logCreated = true;
            },
          },
        };
        return cb(tx);
      },
    };

    const service = new AttachmentsService(mockPrisma);
    const created = await service.addLink(
      "task-1",
      "user-1",
      { url: "https://docs.google.com/document/d/abc", title: "Spec tài liệu" },
      SystemRole.USER,
    );

    assert.strictEqual(created.type, AttachmentType.LINK);
    assert.strictEqual(created.title, "Spec tài liệu");
    assert.strictEqual(logCreated, true);
    console.log("✔ Test 1: Thêm link tài liệu hợp lệ và ghi ActivityLog");
  }

  // 2. Reject javascript: URL
  {
    const mockPrisma: any = {
      task: {
        findFirst: async () => ({
          id: "task-1",
          projectId: "proj-1",
          deletedAt: null,
          project: { id: "proj-1", status: ProjectStatus.ACTIVE },
        }),
      },
      projectMember: {
        findUnique: async () => ({ role: ProjectRole.MEMBER }),
      },
    };

    const service = new AttachmentsService(mockPrisma);
    await assert.rejects(
      () =>
        service.addLink(
          "task-1",
          "user-1",
          { url: "javascript:alert(1)" },
          SystemRole.USER,
        ),
      BadRequestException,
    );
    console.log("✔ Test 2: Chặn link giao thức nguy hiểm javascript:");
  }

  // 3. Reject VIEWER upload/link
  {
    const mockPrisma: any = {
      task: {
        findFirst: async () => ({
          id: "task-1",
          projectId: "proj-1",
          deletedAt: null,
          project: { id: "proj-1", status: ProjectStatus.ACTIVE },
        }),
      },
      projectMember: {
        findUnique: async () => ({ role: ProjectRole.VIEWER }),
      },
    };

    const service = new AttachmentsService(mockPrisma);
    await assert.rejects(
      () =>
        service.addLink(
          "task-1",
          "viewer-1",
          { url: "https://example.com" },
          SystemRole.USER,
        ),
      ForbiddenException,
    );
    console.log("✔ Test 3: Chặn role VIEWER thêm tệp/link");
  }

  // 4. Reject invalid magic bytes when uploading fake PNG
  {
    const mockPrisma: any = {
      task: {
        findFirst: async () => ({
          id: "task-1",
          projectId: "proj-1",
          deletedAt: null,
          project: { id: "proj-1", status: ProjectStatus.ACTIVE },
        }),
      },
      projectMember: {
        findUnique: async () => ({ role: ProjectRole.MEMBER }),
      },
    };

    const service = new AttachmentsService(mockPrisma);
    const fakeFile: any = {
      originalname: "evil.png",
      mimetype: "image/png",
      size: 20,
      buffer: Buffer.from("<script>alert(1)</script>"),
    };

    await assert.rejects(
      () =>
        service.uploadFiles("task-1", "user-1", [fakeFile], SystemRole.USER),
      BadRequestException,
    );
    console.log("✔ Test 4: Chặn file giả mạo chữ ký magic bytes");
  }

  // 5. Upload valid PNG via cloud StorageService and delete via StorageService
  {
    let uploadedKey = "";
    let deletedUrl = "";
    const mockStorage: any = {
      upload: async ({ objectKey }: { objectKey: string }) => {
        uploadedKey = objectKey;
        return {
          driver: "supabase",
          objectKey,
          url: `https://demo.supabase.co/storage/v1/object/public/tteamflow/${objectKey}`,
        };
      },
      deleteByUrl: async (url: string) => {
        deletedUrl = url;
      },
    };

    const mockPrisma: any = {
      task: {
        findFirst: async () => ({
          id: "task-1",
          projectId: "proj-1",
          deletedAt: null,
          project: { id: "proj-1", status: ProjectStatus.ACTIVE },
        }),
      },
      projectMember: {
        findUnique: async () => ({ role: ProjectRole.MEMBER }),
      },
      taskAttachment: {
        findUnique: async () => ({
          id: "att-cloud-1",
          taskId: "task-1",
          uploadedById: "user-1",
          type: AttachmentType.IMAGE,
          title: "screen.png",
          url: `https://demo.supabase.co/storage/v1/object/public/tteamflow/${uploadedKey}`,
          task: {
            id: "task-1",
            projectId: "proj-1",
            deletedAt: null,
            project: { id: "proj-1", status: ProjectStatus.ACTIVE },
          },
        }),
      },
      $transaction: async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          taskAttachment: {
            create: async ({ data }: any) => ({
              id: "att-cloud-1",
              ...data,
              createdAt: new Date(),
            }),
            delete: async () => ({ id: "att-cloud-1" }),
          },
          activityLog: {
            create: async () => ({}),
          },
        };
        return cb(tx);
      },
    };

    const service = new AttachmentsService(mockPrisma, mockStorage);
    const validPng: any = {
      originalname: "screen.png",
      mimetype: "image/png",
      size: 16,
      buffer: Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        0x49, 0x48, 0x44, 0x52,
      ]),
    };

    const uploaded = await service.uploadFiles(
      "task-1",
      "user-1",
      [validPng],
      SystemRole.USER,
    );
    assert.strictEqual(uploaded.length, 1);
    assert.ok(uploaded[0].url.startsWith("https://demo.supabase.co/"));
    assert.ok(uploadedKey.startsWith("tasks/task-1/"));

    await service.remove("att-cloud-1", "user-1", SystemRole.USER);
    assert.strictEqual(deletedUrl, uploaded[0].url);
    console.log(
      "✔ Test 5: Upload và xóa tệp qua cloud StorageService thành công",
    );
  }

  console.log("\n🎉 Tất cả unit test Attachments đều PASS!");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
