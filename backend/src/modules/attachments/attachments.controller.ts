import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { AttachmentsService } from "./attachments.service";
import { CreateLinkAttachmentDto } from "./dto/create-link-attachment.dto";

@Controller()
export class AttachmentsController {
  constructor(private readonly service: AttachmentsService) {}

  @Get("tasks/:taskId/attachments")
  listByTask(@Param("taskId") taskId: string, @CurrentUser() user: AuthUser) {
    return this.service.listByTask(taskId, user.id, user.systemRole);
  }

  @Post("tasks/:taskId/attachments/link")
  addLink(
    @Param("taskId") taskId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateLinkAttachmentDto,
  ) {
    return this.service.addLink(taskId, user.id, dto, user.systemRole);
  }

  @Post("tasks/:taskId/attachments/upload")
  @UseInterceptors(
    FilesInterceptor("files", 5, {
      storage: undefined,
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
  )
  uploadFiles(
    @Param("taskId") taskId: string,
    @CurrentUser() user: AuthUser,
    @UploadedFiles() files: Express.Multer.File[],
    @Query("commentId") commentId?: string,
  ) {
    return this.service.uploadFiles(
      taskId,
      user.id,
      files,
      user.systemRole,
      commentId,
    );
  }

  @Get("attachments/:id/download")
  download(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    return this.service.download(id, user.id, user.systemRole, res);
  }

  @Delete("attachments/:id")
  remove(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.service.remove(id, user.id, user.systemRole);
  }
}
