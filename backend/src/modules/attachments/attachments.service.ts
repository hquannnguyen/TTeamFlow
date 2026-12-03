import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  AttachmentType,
  ProjectRole,
  ProjectStatus,
  SystemRole,
} from "@prisma/client";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { Response } from "express";
import { PrismaService } from "../../prisma/prisma.service";
import { StorageService } from "../storage/storage.service";
import { CreateLinkAttachmentDto } from "./dto/create-link-attachment.dto";

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB

const IMAGE_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const DOC_MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "text/plain": "txt",
  "text/csv": "csv",
  "text/markdown": "md",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
};

function matchesFileSignature(buffer: Buffer, mimetype: string): boolean {
  if (!buffer || buffer.length === 0) return false;
  switch (mimetype) {
    case "image/jpeg":
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    case "image/png":
      return (
        buffer.length >= 8 &&
        buffer
          .subarray(0, 8)
          .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      );
    case "image/gif":
      return (
        buffer.length >= 6 &&
        ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))
      );
    case "image/webp":
      return (
        buffer.length >= 12 &&
        buffer.toString("ascii", 0, 4) === "RIFF" &&
        buffer.toString("ascii", 8, 12) === "WEBP"
      );
    case "application/pdf":
      return buffer.length >= 4 && buffer.toString("ascii", 0, 4) === "%PDF";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    case "application/zip":
    case "application/x-zip-compressed":
      return (
        buffer.length >= 4 &&
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)
      );
    case "application/msword":
    case "application/vnd.ms-excel":
    case "application/vnd.ms-powerpoint":
      return (
        buffer.length >= 8 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0
      );
    case "text/plain":
    case "text/csv":
    case "text/markdown":
      return !buffer.subarray(0, 512).includes(0x00);
    default:
      return false;
  }
}

function decodeOriginalName(rawName: string): string {
  const cleaned = (rawName || "attachment").trim();
  try {
    const decoded = Buffer.from(cleaned, "latin1").toString("utf8");
    const hasNonAscii = Array.from(decoded).some(
      (ch) => ch.charCodeAt(0) > 127,
    );
    if (!decoded.includes("\ufffd") && hasNonAscii) {
      return decoded.slice(0, 255);
    }
  } catch {
    // fallback to original
  }
  return cleaned.slice(0, 255);
}

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private async assertTaskAccess(
    taskId: string,
    actorId: string,
    systemRole: SystemRole,
    requireWrite: boolean,
  ) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, deletedAt: null },
      include: { project: true },
    });

    if (!task) {
      throw new NotFoundException("Task không tồn tại");
    }

    if (requireWrite && task.project.status === ProjectStatus.ARCHIVED) {
      throw new BadRequestException(
        "Dự án đã lưu trữ, không thể chỉnh sửa tệp đính kèm",
      );
    }

    let memberRole: ProjectRole | null = null;
    if (systemRole !== SystemRole.ADMIN) {
      const member = await this.prisma.projectMember.findUnique({
        where: {
          projectId_userId: { projectId: task.projectId, userId: actorId },
        },
      });
      if (!member) {
        throw new ForbiddenException("Bạn không có quyền truy cập dự án này");
      }
      if (requireWrite && member.role === ProjectRole.VIEWER) {
        throw new ForbiddenException(
          "Người xem (VIEWER) không có quyền chỉnh sửa tệp đính kèm",
        );
      }
      memberRole = member.role;
    }

    return { task, memberRole };
  }

  async listByTask(
    taskId: string,
    actorId: string,
    systemRole: SystemRole = SystemRole.USER,
  ) {
    await this.assertTaskAccess(taskId, actorId, systemRole, false);

    return this.prisma.taskAttachment.findMany({
      where: { taskId },
      orderBy: { createdAt: "desc" },
      include: {
        uploadedBy: {
          select: { id: true, fullName: true, avatarUrl: true },
        },
      },
    });
  }

  async addLink(
    taskId: string,
    actorId: string,
    dto: CreateLinkAttachmentDto,
    systemRole: SystemRole = SystemRole.USER,
  ) {
    const { task } = await this.assertTaskAccess(
      taskId,
      actorId,
      systemRole,
      true,
    );

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(dto.url);
    } catch {
      throw new BadRequestException("URL tài liệu không hợp lệ");
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new BadRequestException(
        "Chỉ chấp nhận liên kết http:// hoặc https://",
      );
    }

    if (dto.commentId) {
      const comment = await this.prisma.comment.findFirst({
        where: { id: dto.commentId, taskId },
      });
      if (!comment) {
        throw new BadRequestException("Bình luận không thuộc nhiệm vụ này");
      }
    }

    const displayTitle =
      dto.title?.trim() ||
      `${parsedUrl.hostname}${parsedUrl.pathname !== "/" ? parsedUrl.pathname : ""}`.slice(
        0,
        255,
      );

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.taskAttachment.create({
        data: {
          taskId,
          commentId: dto.commentId ?? null,
          uploadedById: actorId,
          type: AttachmentType.LINK,
          title: displayTitle,
          url: parsedUrl.toString(),
        },
        include: {
          uploadedBy: {
            select: { id: true, fullName: true, avatarUrl: true },
          },
        },
      });

      await tx.activityLog.create({
        data: {
          projectId: task.projectId,
          actorId,
          action: "TASK_ATTACHMENT_ADDED",
          entityType: "TASK",
          entityId: taskId,
          metadata: {
            attachmentId: created.id,
            attachmentType: AttachmentType.LINK,
            title: created.title,
          },
        },
      });

      return created;
    });
  }

  async uploadFiles(
    taskId: string,
    actorId: string,
    files: Express.Multer.File[],
    systemRole: SystemRole = SystemRole.USER,
    commentId?: string,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException("Vui lòng chọn hoặc dán ít nhất 1 tệp");
    }

    const { task } = await this.assertTaskAccess(
      taskId,
      actorId,
      systemRole,
      true,
    );

    if (commentId) {
      const comment = await this.prisma.comment.findFirst({
        where: { id: commentId, taskId },
      });
      if (!comment) {
        throw new BadRequestException("Bình luận không thuộc nhiệm vụ này");
      }
    }

    const validatedFiles = files.map((file) => {
      if (file.size > MAX_FILE_SIZE) {
        throw new BadRequestException(
          `Tệp "${decodeOriginalName(file.originalname)}" vượt quá giới hạn 15MB`,
        );
      }

      const isImage = Boolean(IMAGE_MIME_EXT[file.mimetype]);
      const ext = IMAGE_MIME_EXT[file.mimetype] || DOC_MIME_EXT[file.mimetype];
      if (!ext || !matchesFileSignature(file.buffer, file.mimetype)) {
        throw new BadRequestException(
          `Định dạng tệp "${decodeOriginalName(file.originalname)}" không được hỗ trợ hoặc nội dung không hợp lệ`,
        );
      }

      return {
        file,
        ext,
        type: isImage ? AttachmentType.IMAGE : AttachmentType.FILE,
        title: decodeOriginalName(file.originalname),
      };
    });

    const uploadedUrls: string[] = [];
    try {
      const prepared: Array<(typeof validatedFiles)[number] & { url: string }> =
        [];
      for (const item of validatedFiles) {
        const storedName = `${crypto.randomUUID()}.${item.ext}`;
        const objectKey = `tasks/${taskId}/${storedName}`;

        let url: string;
        if (this.storage) {
          const res = await this.storage.upload({
            objectKey,
            buffer: item.file.buffer,
            mimeType: item.file.mimetype,
          });
          url = res.url;
        } else {
          const uploadDir = path.join(
            process.cwd(),
            "uploads",
            "tasks",
            taskId,
          );
          if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
          }
          fs.writeFileSync(path.join(uploadDir, storedName), item.file.buffer);
          url = `/uploads/tasks/${taskId}/${storedName}`;
        }

        uploadedUrls.push(url);
        prepared.push({ ...item, url });
      }

      return await this.prisma.$transaction(async (tx) => {
        const createdItems = [];
        for (const item of prepared) {
          const created = await tx.taskAttachment.create({
            data: {
              taskId,
              commentId: commentId ?? null,
              uploadedById: actorId,
              type: item.type,
              title: item.title,
              url: item.url,
              mimeType: item.file.mimetype,
              fileSize: item.file.size,
            },
            include: {
              uploadedBy: {
                select: { id: true, fullName: true, avatarUrl: true },
              },
            },
          });

          await tx.activityLog.create({
            data: {
              projectId: task.projectId,
              actorId,
              action: "TASK_ATTACHMENT_ADDED",
              entityType: "TASK",
              entityId: taskId,
              metadata: {
                attachmentId: created.id,
                attachmentType: item.type,
                title: created.title,
              },
            },
          });

          createdItems.push(created);
        }

        return createdItems;
      });
    } catch (err) {
      for (const u of uploadedUrls) {
        await this.deleteStoredFile(u);
      }
      throw err;
    }
  }

  private async deleteStoredFile(storedUrl: string): Promise<void> {
    if (this.storage) {
      await this.storage.deleteByUrl(storedUrl);
      return;
    }
    if (storedUrl.startsWith("/uploads/tasks/")) {
      const baseTasksDir = path.resolve(process.cwd(), "uploads", "tasks");
      const diskPath = path.resolve(
        process.cwd(),
        storedUrl.replace(/^\/+/, ""),
      );
      if (diskPath.startsWith(baseTasksDir) && fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
      }
    }
  }

  async download(
    attachmentId: string,
    actorId: string,
    systemRole: SystemRole,
    res: Response,
  ) {
    const attachment = await this.prisma.taskAttachment.findUnique({
      where: { id: attachmentId },
      include: { task: true },
    });

    if (!attachment || attachment.task.deletedAt !== null) {
      throw new NotFoundException("Tệp đính kèm không tồn tại");
    }

    await this.assertTaskAccess(attachment.taskId, actorId, systemRole, false);

    if (attachment.type === AttachmentType.LINK) {
      throw new BadRequestException(
        "Liên kết ngoài không hỗ trợ tải xuống trực tiếp",
      );
    }

    let fileBuffer: Buffer;
    if (this.storage) {
      fileBuffer = await this.storage.readBuffer(attachment.url);
    } else {
      const baseTasksDir = path.resolve(process.cwd(), "uploads", "tasks");
      const relativePath = attachment.url.replace(/^\/+/, "");
      const diskPath = path.resolve(process.cwd(), relativePath);
      if (!diskPath.startsWith(baseTasksDir) || !fs.existsSync(diskPath)) {
        throw new NotFoundException("Không tìm thấy tệp trên máy chủ");
      }
      fileBuffer = fs.readFileSync(diskPath);
    }

    const encodedName = encodeURIComponent(attachment.title || "attachment");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Type",
      attachment.mimeType || "application/octet-stream",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="attachment"; filename*=UTF-8''${encodedName}`,
    );
    res.send(fileBuffer);
  }

  async remove(
    attachmentId: string,
    actorId: string,
    systemRole: SystemRole = SystemRole.USER,
  ) {
    const attachment = await this.prisma.taskAttachment.findUnique({
      where: { id: attachmentId },
      include: { task: { include: { project: true } } },
    });

    if (!attachment || attachment.task.deletedAt !== null) {
      throw new NotFoundException("Tệp đính kèm không tồn tại");
    }

    const { task, memberRole } = await this.assertTaskAccess(
      attachment.taskId,
      actorId,
      systemRole,
      true,
    );

    const isPrivileged =
      systemRole === SystemRole.ADMIN ||
      memberRole === ProjectRole.OWNER ||
      memberRole === ProjectRole.MANAGER;

    if (attachment.uploadedById !== actorId && !isPrivileged) {
      throw new ForbiddenException(
        "Chỉ người tải lên hoặc Quản lý/Chủ sở hữu mới có quyền xóa",
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.taskAttachment.delete({ where: { id: attachmentId } });
      await tx.activityLog.create({
        data: {
          projectId: task.projectId,
          actorId,
          action: "TASK_ATTACHMENT_REMOVED",
          entityType: "TASK",
          entityId: task.id,
          metadata: {
            attachmentId: attachment.id,
            attachmentType: attachment.type,
            title: attachment.title,
          },
        },
      });
    });

    if (attachment.type !== AttachmentType.LINK) {
      await this.deleteStoredFile(attachment.url);
    }

    return { success: true };
  }
}
