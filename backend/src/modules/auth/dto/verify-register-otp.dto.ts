import { Transform } from "class-transformer";
import { IsEmail, IsString, Matches } from "class-validator";

export class VerifyRegisterOtpDto {
  @IsEmail({}, { message: "Email không hợp lệ" })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @Matches(/^\d{6}$/, { message: "Mã xác nhận phải gồm đúng 6 chữ số" })
  otp: string;
}
