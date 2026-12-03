import { Transform } from "class-transformer";
import {
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
} from "class-validator";

export class CreateLinkAttachmentDto {
  @IsUrl(
    { protocols: ["http", "https"], require_protocol: true },
    { message: "Link tài liệu phải bắt đầu bằng http:// hoặc https://" },
  )
  @MaxLength(1000, { message: "Đường dẫn tối đa 1000 ký tự" })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  url: string;

  @IsOptional()
  @IsString()
  @MaxLength(255, { message: "Tiêu đề tối đa 255 ký tự" })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  title?: string;

  @IsOptional()
  @IsUUID()
  commentId?: string;
}
