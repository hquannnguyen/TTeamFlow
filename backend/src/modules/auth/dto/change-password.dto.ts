import { IsString, MaxLength, MinLength, Matches } from "class-validator";

export class ChangePasswordDto {
  @IsString()
  @MinLength(1, { message: "Mật khẩu hiện tại không được để trống" })
  currentPassword: string;

  @IsString()
  @MinLength(8, { message: "Mật khẩu mới phải có ít nhất 8 ký tự" })
  @MaxLength(72, { message: "Mật khẩu mới tối đa 72 ký tự" })
  @Matches(/[a-z]/, { message: "Mật khẩu mới phải có chữ thường" })
  @Matches(/[A-Z]/, { message: "Mật khẩu mới phải có chữ hoa" })
  @Matches(/\d/, { message: "Mật khẩu mới phải có chữ số" })
  @Matches(/[^A-Za-z0-9]/, {
    message: "Mật khẩu mới phải có ký tự đặc biệt",
  })
  newPassword: string;
}
