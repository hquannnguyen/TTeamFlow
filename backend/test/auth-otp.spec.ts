/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await */
import assert from "node:assert";
import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from "@nestjs/common";
import * as bcrypt from "bcrypt";
import { AuthService } from "../src/modules/auth/auth.service";

async function runTests() {
  console.log("🚀 Bắt đầu kiểm thử Auth OTP & Change Password...\n");

  // 1. requestRegisterOtp stores pending record WITHOUT creating User
  {
    let userCreated = false;
    let pendingUpserted = false;
    let sentOtp = "";

    const mockPrisma: any = {
      user: {
        findUnique: async () => null,
        create: async () => {
          userCreated = true;
          return {};
        },
      },
      pendingRegistration: {
        findUnique: async () => null,
        upsert: async ({ create }: any) => {
          pendingUpserted = true;
          assert.notStrictEqual(create.passwordHash, "Secret@123");
          return create;
        },
        deleteMany: async () => ({ count: 0 }),
      },
    };

    const mockMail: any = {
      sendRegistrationOtp: async ({ otpCode }: { otpCode: string }) => {
        sentOtp = otpCode;
        return { delivered: false };
      },
    };

    const service = new AuthService(mockPrisma, {} as any, {} as any, mockMail);

    const res = await service.requestRegisterOtp({
      fullName: "Nguyen Van A",
      email: "Test@Example.com",
      password: "Secret@123",
    });

    assert.strictEqual(userCreated, false);
    assert.strictEqual(pendingUpserted, true);
    assert.match(sentOtp, /^\d{6}$/);
    assert.strictEqual(res.email, "test@example.com");
    console.log(
      "✔ Test 1: Gửi OTP chưa tạo user ngay, chỉ lưu pending và hash mật khẩu/OTP",
    );
  }

  // 2. verifyRegisterOtp creates user and deletes pending when OTP matches
  {
    const otpHash = await bcrypt.hash("654321", 10);
    const passwordHash = await bcrypt.hash("Secret@123", 10);
    let userCreated = false;
    let pendingDeleted = false;

    const fakePending = {
      email: "test@example.com",
      fullName: "Nguyen Van A",
      passwordHash,
      otpHash,
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      lastSentAt: new Date(),
    };

    const mockPrisma: any = {
      pendingRegistration: {
        findUnique: async () => fakePending,
      },
      $transaction: async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          user: {
            findUnique: async () => null,
            create: async ({ data }: any) => {
              userCreated = true;
              assert.ok(data.emailVerifiedAt instanceof Date);
              return { id: "u-1", ...data };
            },
          },
          pendingRegistration: {
            delete: async () => {
              pendingDeleted = true;
            },
          },
        };
        return cb(tx);
      },
    };

    const service = new AuthService(mockPrisma, {} as any, {} as any);
    const user = await service.verifyRegisterOtp({
      email: "test@example.com",
      otp: "654321",
    });

    assert.strictEqual(userCreated, true);
    assert.strictEqual(pendingDeleted, true);
    assert.strictEqual(user.email, "test@example.com");
    console.log("✔ Test 2: Xác thực OTP đúng tạo user mới và xóa pending");
  }

  // 3. verifyRegisterOtp increments attempts on wrong OTP and blocks >= 5
  {
    const otpHash = await bcrypt.hash("111111", 10);
    let attemptsUpdatedTo = 0;

    const mockPrisma: any = {
      pendingRegistration: {
        findUnique: async () => ({
          email: "test@example.com",
          otpHash,
          expiresAt: new Date(Date.now() + 60_000),
          attempts: 2,
        }),
        update: async ({ data }: any) => {
          attemptsUpdatedTo = data.attempts;
        },
      },
    };

    const service = new AuthService(mockPrisma, {} as any, {} as any);
    await assert.rejects(
      () =>
        service.verifyRegisterOtp({
          email: "test@example.com",
          otp: "999999",
        }),
      BadRequestException,
    );
    assert.strictEqual(attemptsUpdatedTo, 3);
    console.log("✔ Test 3: Nhập sai OTP tăng số lần thử và từ chối");
  }

  // 4. Reject duplicate email in requestRegisterOtp
  {
    const mockPrisma: any = {
      user: { findUnique: async () => ({ id: "existing" }) },
    };
    const service = new AuthService(mockPrisma, {} as any, {} as any);
    await assert.rejects(
      () =>
        service.requestRegisterOtp({
          fullName: "Existing",
          email: "existing@example.com",
          password: "Secret@123",
        }),
      ConflictException,
    );
    console.log("✔ Test 4: Từ chối gửi OTP khi email đã có tài khoản");
  }

  // 5. Rollback pending and throw 503 when configured mail delivery fails
  {
    let deletedEmail = "";
    const mockPrisma: any = {
      user: { findUnique: async () => null },
      pendingRegistration: {
        findUnique: async () => null,
        upsert: async ({ create }: any) => create,
        deleteMany: async () => ({ count: 0 }),
        delete: async ({ where }: any) => {
          deletedEmail = where.email;
        },
      },
    };
    const mockMail: any = {
      sendRegistrationOtp: async () => ({ delivered: false, configured: true }),
    };

    const service = new AuthService(mockPrisma, {} as any, {} as any, mockMail);
    await assert.rejects(
      () =>
        service.requestRegisterOtp({
          fullName: "Fail Mail",
          email: "failmail@example.com",
          password: "Secret@123",
        }),
      ServiceUnavailableException,
    );
    assert.strictEqual(deletedEmail, "failmail@example.com");
    console.log(
      "✔ Test 5: Khi dịch vụ mail cấu hình sẵn bị lỗi gửi, ném ServiceUnavailableException và rollback pending",
    );
  }

  console.log("\n🎉 Tất cả unit test Auth OTP đều PASS!");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
