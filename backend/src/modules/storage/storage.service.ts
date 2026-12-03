import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as fs from "fs";
import * as path from "path";

export type StorageDriver = "supabase" | "s3" | "local";

export interface UploadObjectInput {
  objectKey: string;
  buffer: Buffer;
  mimeType: string;
}

export interface UploadedObjectResult {
  driver: StorageDriver;
  objectKey: string;
  url: string;
}

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private driver: StorageDriver = "local";

  // Supabase Storage config
  private supabaseUrl = "";
  private supabaseKey = "";
  private supabaseBucket = "tteamflow";
  private supabasePublicBucket = true;

  // S3 / Cloudflare R2 config
  private s3Client: S3Client | null = null;
  private s3Bucket = "tteamflow";
  private s3PublicUrl = "";

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const requested = (this.config.get<string>("STORAGE_DRIVER") || "auto")
      .trim()
      .toLowerCase();

    const sbUrl = this.config.get<string>("SUPABASE_URL")?.trim();
    const sbKey = (
      this.config.get<string>("SUPABASE_SERVICE_ROLE_KEY") ||
      this.config.get<string>("SUPABASE_KEY")
    )?.trim();
    const sbBucket =
      this.config.get<string>("SUPABASE_BUCKET")?.trim() || "tteamflow";
    const sbPublic =
      this.config.get<string>("SUPABASE_PUBLIC_BUCKET")?.trim() !== "false";

    const s3Endpoint = this.config.get<string>("S3_ENDPOINT")?.trim();
    const s3AccessKey = (
      this.config.get<string>("S3_ACCESS_KEY_ID") ||
      this.config.get<string>("MINIO_ROOT_USER")
    )?.trim();
    const s3SecretKey = (
      this.config.get<string>("S3_SECRET_ACCESS_KEY") ||
      this.config.get<string>("MINIO_ROOT_PASSWORD")
    )?.trim();
    const s3Region = this.config.get<string>("S3_REGION")?.trim() || "auto";
    const s3Bucket =
      this.config.get<string>("S3_BUCKET")?.trim() || "tteamflow";
    const s3PublicUrl = (this.config.get<string>("S3_PUBLIC_URL") || "")
      .trim()
      .replace(/\/+$/, "");

    const hasSupabase = Boolean(sbUrl && sbKey);
    const hasS3 = Boolean(s3Endpoint && s3AccessKey && s3SecretKey);

    if (
      (requested === "supabase" && hasSupabase) ||
      (requested === "auto" && hasSupabase)
    ) {
      this.driver = "supabase";
      this.supabaseUrl = sbUrl!.replace(/\/+$/, "");
      this.supabaseKey = sbKey!;
      this.supabaseBucket = sbBucket;
      this.supabasePublicBucket = sbPublic;
      this.logger.log(
        `Storage driver: Supabase Storage (bucket=${this.supabaseBucket})`,
      );
      return;
    }

    if ((requested === "s3" && hasS3) || (requested === "auto" && hasS3)) {
      this.driver = "s3";
      this.s3Bucket = s3Bucket;
      this.s3PublicUrl = s3PublicUrl;
      this.s3Client = new S3Client({
        region: s3Region,
        endpoint: s3Endpoint,
        forcePathStyle: true,
        credentials: {
          accessKeyId: s3AccessKey!,
          secretAccessKey: s3SecretKey!,
        },
      });
      this.logger.log(
        `Storage driver: S3-compatible (${s3Endpoint}, bucket=${this.s3Bucket})`,
      );
      return;
    }

    if (requested === "supabase" && !hasSupabase) {
      this.logger.warn(
        "STORAGE_DRIVER=supabase nhưng thiếu SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY — fallback về local disk.",
      );
    } else if (requested === "s3" && !hasS3) {
      this.logger.warn(
        "STORAGE_DRIVER=s3 nhưng thiếu S3_ENDPOINT / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY — fallback về local disk.",
      );
    } else {
      this.logger.log(
        "Storage driver: local disk (uploads/) — đặt SUPABASE_URL hoặc S3_* để lưu lên cloud khi deploy.",
      );
    }
    this.driver = "local";
  }

  getDriver(): StorageDriver {
    return this.driver;
  }

  async upload(input: UploadObjectInput): Promise<UploadedObjectResult> {
    const cleanKey = input.objectKey.replace(/^\/+/, "");

    if (this.driver === "supabase") {
      const endpoint = `${this.supabaseUrl}/storage/v1/object/${encodeURIComponent(this.supabaseBucket)}/${cleanKey}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.supabaseKey}`,
          apikey: this.supabaseKey,
          "Content-Type": input.mimeType,
          "x-upsert": "true",
        },
        body: new Uint8Array(input.buffer),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => res.statusText);
        this.logger.error(`Supabase upload failed (${res.status}): ${detail}`);
        throw new InternalServerErrorException(
          "Không thể tải tệp lên dịch vụ lưu trữ",
        );
      }

      const url = this.supabasePublicBucket
        ? `${this.supabaseUrl}/storage/v1/object/public/${encodeURIComponent(this.supabaseBucket)}/${cleanKey}`
        : `supabase://${this.supabaseBucket}/${cleanKey}`;

      return { driver: "supabase", objectKey: cleanKey, url };
    }

    if (this.driver === "s3" && this.s3Client) {
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.s3Bucket,
          Key: cleanKey,
          Body: input.buffer,
          ContentType: input.mimeType,
        }),
      );

      const url = this.s3PublicUrl
        ? `${this.s3PublicUrl}/${cleanKey}`
        : `s3://${this.s3Bucket}/${cleanKey}`;

      return { driver: "s3", objectKey: cleanKey, url };
    }

    // Local disk fallback
    const diskPath = path.resolve(process.cwd(), "uploads", cleanKey);
    const baseUploadsDir = path.resolve(process.cwd(), "uploads");
    if (!diskPath.startsWith(baseUploadsDir)) {
      throw new InternalServerErrorException("Đường dẫn lưu trữ không hợp lệ");
    }
    const dir = path.dirname(diskPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(diskPath, input.buffer);

    return {
      driver: "local",
      objectKey: cleanKey,
      url: `/uploads/${cleanKey}`,
    };
  }

  async readBuffer(storedUrl: string): Promise<Buffer> {
    if (storedUrl.startsWith("/uploads/")) {
      const baseUploadsDir = path.resolve(process.cwd(), "uploads");
      const diskPath = path.resolve(
        process.cwd(),
        storedUrl.replace(/^\/+/, ""),
      );
      if (!diskPath.startsWith(baseUploadsDir) || !fs.existsSync(diskPath)) {
        throw new NotFoundException("Không tìm thấy tệp trên máy chủ");
      }
      return fs.readFileSync(diskPath);
    }

    const supabaseKey = this.extractSupabaseObjectKey(storedUrl);
    if (supabaseKey && this.supabaseUrl && this.supabaseKey) {
      const endpoint = `${this.supabaseUrl}/storage/v1/object/${encodeURIComponent(this.supabaseBucket)}/${supabaseKey}`;
      const res = await fetch(endpoint, {
        headers: {
          Authorization: `Bearer ${this.supabaseKey}`,
          apikey: this.supabaseKey,
        },
      });
      if (!res.ok) {
        throw new NotFoundException("Không tìm thấy tệp trên Supabase Storage");
      }
      const arrBuf = await res.arrayBuffer();
      return Buffer.from(arrBuf);
    }

    const s3Key = this.extractS3ObjectKey(storedUrl);
    if (s3Key && this.s3Client) {
      const out = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.s3Bucket,
          Key: s3Key,
        }),
      );
      if (!out.Body) {
        throw new NotFoundException("Không tìm thấy tệp trên S3/R2");
      }
      const bytes = await out.Body.transformToByteArray();
      return Buffer.from(bytes);
    }

    if (storedUrl.startsWith("http://") || storedUrl.startsWith("https://")) {
      const res = await fetch(storedUrl);
      if (!res.ok) {
        throw new NotFoundException("Không thể tải tệp từ URL lưu trữ");
      }
      return Buffer.from(await res.arrayBuffer());
    }

    throw new NotFoundException("Không tìm thấy tệp");
  }

  async deleteByUrl(storedUrl: string): Promise<void> {
    if (!storedUrl) return;

    if (storedUrl.startsWith("/uploads/")) {
      const baseUploadsDir = path.resolve(process.cwd(), "uploads");
      const diskPath = path.resolve(
        process.cwd(),
        storedUrl.replace(/^\/+/, ""),
      );
      if (diskPath.startsWith(baseUploadsDir) && fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
      }
      return;
    }

    const supabaseKey = this.extractSupabaseObjectKey(storedUrl);
    if (supabaseKey && this.supabaseUrl && this.supabaseKey) {
      const endpoint = `${this.supabaseUrl}/storage/v1/object/${encodeURIComponent(this.supabaseBucket)}/${supabaseKey}`;
      await fetch(endpoint, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${this.supabaseKey}`,
          apikey: this.supabaseKey,
        },
      }).catch((err) => {
        this.logger.warn(
          `Không thể xóa tệp Supabase (${supabaseKey}): ${err instanceof Error ? err.message : String(err)}`,
        );
      });
      return;
    }

    const s3Key = this.extractS3ObjectKey(storedUrl);
    if (s3Key && this.s3Client) {
      await this.s3Client
        .send(
          new DeleteObjectCommand({
            Bucket: this.s3Bucket,
            Key: s3Key,
          }),
        )
        .catch((err) => {
          this.logger.warn(
            `Không thể xóa tệp S3 (${s3Key}): ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }
  }

  private extractSupabaseObjectKey(storedUrl: string): string | null {
    if (storedUrl.startsWith("supabase://")) {
      const rest = storedUrl.slice("supabase://".length);
      const slashIdx = rest.indexOf("/");
      return slashIdx >= 0 ? rest.slice(slashIdx + 1) : null;
    }
    const marker = `/storage/v1/object/public/${encodeURIComponent(this.supabaseBucket)}/`;
    const idx = storedUrl.indexOf(marker);
    if (idx >= 0) {
      return storedUrl.slice(idx + marker.length);
    }
    const rawMarker = `/storage/v1/object/public/${this.supabaseBucket}/`;
    const rawIdx = storedUrl.indexOf(rawMarker);
    if (rawIdx >= 0) {
      return storedUrl.slice(rawIdx + rawMarker.length);
    }
    return null;
  }

  private extractS3ObjectKey(storedUrl: string): string | null {
    if (storedUrl.startsWith("s3://")) {
      const rest = storedUrl.slice("s3://".length);
      const slashIdx = rest.indexOf("/");
      return slashIdx >= 0 ? rest.slice(slashIdx + 1) : null;
    }
    if (this.s3PublicUrl && storedUrl.startsWith(`${this.s3PublicUrl}/`)) {
      return storedUrl.slice(this.s3PublicUrl.length + 1);
    }
    return null;
  }
}
