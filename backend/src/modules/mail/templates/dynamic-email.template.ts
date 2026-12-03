import { NotificationType } from "@prisma/client";
import type {
  DynamicNotificationMailContext,
  MailMessage,
  PasswordChangedMailContext,
  RegistrationOtpMailContext,
} from "../interfaces/mail-template.interface";

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeBaseUrl(appUrl: string): string {
  return (appUrl || "http://localhost:5173").replace(/\/+$/, "");
}

function formatDateTimeVn(value?: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  }).format(date);
}

const PRIORITY_LABELS: Record<string, string> = {
  LOW: "Thấp",
  MEDIUM: "Trung bình",
  HIGH: "Cao",
  URGENT: "Khẩn cấp",
};

const ROLE_LABELS: Record<string, string> = {
  OWNER: "Chủ sở hữu (Owner)",
  MANAGER: "Quản lý (Manager)",
  MEMBER: "Thành viên (Member)",
  VIEWER: "Người xem (Viewer)",
};

interface EmailDetailRow {
  label: string;
  value: string;
}

interface BaseLayoutOptions {
  brandName?: string;
  badgeLabel: string;
  badgeColor: string;
  heading: string;
  greetingName: string;
  summaryHtml: string;
  summaryText: string;
  details?: EmailDetailRow[];
  quoteLabel?: string;
  quoteText?: string | null;
  highlightBoxText?: string | null;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}

function renderBaseEmailLayout(
  opts: BaseLayoutOptions,
): Pick<MailMessage, "html" | "text"> {
  const brand = escapeHtml(opts.brandName || "TTeamFlow");
  const details = (opts.details ?? []).filter((d) => d.value.trim().length > 0);

  const detailsHtml =
    details.length > 0
      ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:18px 0;border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;overflow:hidden;background:#f8fafc;">
          ${details
            .map(
              (row, idx) => `
            <tr>
              <td style="padding:10px 14px;font-size:13px;color:#64748b;width:140px;vertical-align:top;${idx > 0 ? "border-top:1px solid #e2e8f0;" : ""}">${escapeHtml(row.label)}</td>
              <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-weight:600;vertical-align:top;${idx > 0 ? "border-top:1px solid #e2e8f0;" : ""}">${escapeHtml(row.value)}</td>
            </tr>`,
            )
            .join("")}
        </table>`
      : "";

  const quoteHtml = opts.quoteText
    ? `<div style="margin:16px 0;padding:14px 16px;border-left:4px solid ${opts.badgeColor};background:#f8fafc;border-radius:0 8px 8px 0;">
        ${opts.quoteLabel ? `<div style="font-size:12px;font-weight:600;color:#64748b;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(opts.quoteLabel)}</div>` : ""}
        <div style="font-size:14px;line-height:1.6;color:#1e293b;white-space:pre-line;">${escapeHtml(opts.quoteText)}</div>
      </div>`
    : "";

  const highlightHtml = opts.highlightBoxText
    ? `<div style="margin:22px 0;padding:18px;text-align:center;background:#eef2ff;border:1px dashed #6366f1;border-radius:12px;">
        <div style="font-size:32px;font-weight:800;letter-spacing:0.28em;color:#312e81;font-family:'Courier New',monospace;">${escapeHtml(opts.highlightBoxText)}</div>
      </div>`
    : "";

  const ctaHtml =
    opts.ctaLabel && opts.ctaUrl
      ? `<div style="margin:24px 0 8px;">
          <a href="${escapeHtml(opts.ctaUrl)}" target="_blank" rel="noopener noreferrer"
             style="display:inline-block;padding:12px 24px;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:10px;">
            ${escapeHtml(opts.ctaLabel)}
          </a>
        </div>
        <p style="margin:10px 0 0;font-size:12px;color:#64748b;word-break:break-all;">
          Nếu nút không hoạt động, mở liên kết sau: <a href="${escapeHtml(opts.ctaUrl)}" style="color:#4f46e5;">${escapeHtml(opts.ctaUrl)}</a>
        </p>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <tr>
            <td style="padding:20px 28px;background:linear-gradient(135deg,#312e81,#4f46e5);color:#ffffff;">
              <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;">${brand}</div>
              <div style="margin-top:8px;display:inline-block;padding:4px 10px;border-radius:999px;background:${opts.badgeColor};color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.03em;">
                ${escapeHtml(opts.badgeLabel)}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;">
              <h1 style="margin:0 0 12px;font-size:20px;line-height:1.35;color:#0f172a;">${escapeHtml(opts.heading)}</h1>
              <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
                Xin chào <strong>${escapeHtml(opts.greetingName || "bạn")}</strong>,
              </p>
              <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#334155;">
                ${opts.summaryHtml}
              </p>
              ${highlightHtml}
              ${detailsHtml}
              ${quoteHtml}
              ${ctaHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b;">
              ${escapeHtml(opts.footerNote || "Email này được gửi tự động từ hệ thống quản lý công việc TTeamFlow.")}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines: string[] = [
    `${opts.heading}`,
    `Xin chào ${opts.greetingName || "bạn"},`,
    "",
    opts.summaryText,
  ];
  if (opts.highlightBoxText) {
    textLines.push("", `Mã xác nhận: ${opts.highlightBoxText}`);
  }
  if (details.length > 0) {
    textLines.push("", ...details.map((d) => `- ${d.label}: ${d.value}`));
  }
  if (opts.quoteText) {
    textLines.push("", `${opts.quoteLabel || "Nội dung"}: ${opts.quoteText}`);
  }
  if (opts.ctaUrl) {
    textLines.push("", `${opts.ctaLabel || "Xem chi tiết"}: ${opts.ctaUrl}`);
  }

  return { html, text: textLines.join("\n") };
}

export function buildNotificationActionUrl(
  ctx: Pick<
    DynamicNotificationMailContext,
    "projectId" | "taskId" | "commentId"
  >,
  appUrl: string,
): string {
  const base = normalizeBaseUrl(appUrl);
  if (ctx.taskId && ctx.projectId) {
    const anchor = ctx.commentId ? `#comment-${ctx.commentId}` : "";
    return `${base}/projects/${ctx.projectId}/tasks/${ctx.taskId}${anchor}`;
  }
  if (ctx.taskId) {
    return `${base}/tasks/${ctx.taskId}`;
  }
  if (ctx.projectId) {
    return `${base}/projects/${ctx.projectId}/board`;
  }
  return `${base}/dashboard`;
}

export function buildDynamicNotificationEmail(
  ctx: DynamicNotificationMailContext,
  appUrl: string,
): MailMessage {
  const actor = ctx.actorName?.trim() || "Thành viên dự án";
  const projectLabel = ctx.projectName?.trim() || "Dự án";
  const taskCode =
    ctx.projectKey && ctx.taskNumber
      ? `${ctx.projectKey}-${ctx.taskNumber}`
      : null;
  const taskDisplay = taskCode
    ? `[${taskCode}] ${ctx.taskTitle || ""}`.trim()
    : ctx.taskTitle || "";
  const actionUrl = buildNotificationActionUrl(ctx, appUrl);
  const dueFormatted = formatDateTimeVn(ctx.dueDate);
  const priorityLabel = ctx.taskPriority
    ? PRIORITY_LABELS[ctx.taskPriority] || ctx.taskPriority
    : "";
  const roleLabel = ctx.roleName
    ? ROLE_LABELS[ctx.roleName] || ctx.roleName
    : "";

  const details: EmailDetailRow[] = [];
  if (ctx.projectName) details.push({ label: "Dự án", value: projectLabel });
  if (taskDisplay) details.push({ label: "Công việc", value: taskDisplay });
  if (ctx.columnName)
    details.push({ label: "Trạng thái", value: ctx.columnName });
  if (priorityLabel)
    details.push({ label: "Độ ưu tiên", value: priorityLabel });
  if (dueFormatted)
    details.push({ label: "Hạn hoàn thành", value: dueFormatted });
  if (roleLabel) details.push({ label: "Vai trò", value: roleLabel });

  let subject = ctx.title?.trim() || `[${projectLabel}] Thông báo mới`;
  let badgeLabel = "THÔNG BÁO";
  let badgeColor = "#4f46e5";
  let heading = ctx.title?.trim() || "Cập nhật công việc mới";
  let summaryHtml = escapeHtml(ctx.content?.trim() || "");
  let summaryText = ctx.content?.trim() || "";
  let quoteLabel: string | undefined;
  let quoteText: string | null | undefined;
  let ctaLabel = ctx.taskId ? "Xem công việc" : "Mở dự án";

  switch (ctx.type) {
    case NotificationType.TASK_ASSIGNED: {
      badgeLabel = ctx.isTransfer ? "CHUYỂN GIAO VIỆC" : "PHÂN CÔNG VIỆC";
      badgeColor = "#2563eb";
      subject = `[${projectLabel}] ${taskCode ? `${taskCode}: ` : ""}${ctx.isTransfer ? "Bạn được chuyển giao công việc" : "Bạn được giao công việc mới"}`;
      heading = ctx.isTransfer
        ? "Bạn vừa được chuyển giao một công việc"
        : "Bạn vừa được phân công vào công việc";
      if (ctx.isTransfer && ctx.transferredFromName) {
        summaryHtml = `<strong>${escapeHtml(actor)}</strong> đã chuyển giao công việc <strong>${escapeHtml(taskDisplay)}</strong> từ <strong>${escapeHtml(ctx.transferredFromName)}</strong> sang cho bạn.`;
        summaryText = `${actor} đã chuyển giao công việc ${taskDisplay} từ ${ctx.transferredFromName} sang cho bạn.`;
      } else {
        summaryHtml = `<strong>${escapeHtml(actor)}</strong> đã phân công công việc <strong>${escapeHtml(taskDisplay)}</strong> cho bạn.`;
        summaryText = `${actor} đã phân công công việc ${taskDisplay} cho bạn.`;
      }
      ctaLabel = "Xem công việc";
      break;
    }

    case NotificationType.PROJECT_INVITED: {
      badgeLabel = "THAM GIA DỰ ÁN";
      badgeColor = "#7c3aed";
      subject = `[${projectLabel}] Bạn đã được thêm vào dự án`;
      heading = `Chào mừng bạn đến với dự án ${projectLabel}`;
      summaryHtml = `<strong>${escapeHtml(actor)}</strong> đã thêm bạn vào dự án <strong>${escapeHtml(projectLabel)}</strong>${roleLabel ? ` với vai trò <strong>${escapeHtml(roleLabel)}</strong>` : ""}.`;
      summaryText = `${actor} đã thêm bạn vào dự án ${projectLabel}${roleLabel ? ` với vai trò ${roleLabel}` : ""}.`;
      ctaLabel = "Mở bảng Kanban dự án";
      break;
    }

    case NotificationType.TASK_MENTIONED: {
      badgeLabel = "NHẮC TÊN BẠN";
      badgeColor = "#d97706";
      subject = `[${projectLabel}] ${actor} đã nhắc đến bạn${taskCode ? ` trong ${taskCode}` : ""}`;
      heading = `${actor} đã nhắc đến bạn trong một bình luận`;
      summaryHtml = `<strong>${escapeHtml(actor)}</strong> đã tag tên bạn trong bình luận tại công việc <strong>${escapeHtml(taskDisplay)}</strong>.`;
      summaryText = `${actor} đã tag tên bạn trong bình luận tại công việc ${taskDisplay}.`;
      quoteLabel = "Nội dung bình luận";
      quoteText = ctx.commentContent || ctx.content;
      ctaLabel = "Xem bình luận & công việc";
      break;
    }

    case NotificationType.TASK_COMMENTED: {
      badgeLabel = "BÌNH LUẬN MỚI";
      badgeColor = "#0891b2";
      subject =
        `[${projectLabel}] Bình luận mới${taskCode ? ` tại ${taskCode}` : ""}: ${ctx.taskTitle || ""}`.trim();
      heading = `Có bình luận mới trong công việc bạn tham gia`;
      summaryHtml = `<strong>${escapeHtml(actor)}</strong> vừa bình luận dưới công việc <strong>${escapeHtml(taskDisplay)}</strong>.`;
      summaryText = `${actor} vừa bình luận dưới công việc ${taskDisplay}.`;
      quoteLabel = "Nội dung bình luận";
      quoteText = ctx.commentContent || ctx.content;
      ctaLabel = "Xem & phản hồi";
      break;
    }

    case NotificationType.TASK_STATUS_CHANGED: {
      badgeLabel = "CẬP NHẬT TRẠNG THÁI";
      badgeColor = "#059669";
      subject = `[${projectLabel}] ${taskDisplay} → ${ctx.columnName || "Cập nhật trạng thái"}`;
      heading = "Trạng thái công việc đã thay đổi";
      summaryHtml = `<strong>${escapeHtml(actor)}</strong> đã chuyển công việc <strong>${escapeHtml(taskDisplay)}</strong>${ctx.columnName ? ` sang trạng thái <strong>${escapeHtml(ctx.columnName)}</strong>` : ""}.`;
      summaryText = `${actor} đã chuyển công việc ${taskDisplay}${ctx.columnName ? ` sang ${ctx.columnName}` : ""}.`;
      ctaLabel = "Xem công việc";
      break;
    }

    case NotificationType.TASK_DUE_DATE_CHANGED: {
      badgeLabel = "CẬP NHẬT THỜI HẠN";
      badgeColor = "#dc2626";
      subject = `[${projectLabel}] Thay đổi thời hạn: ${taskDisplay}`;
      heading = "Thời hạn hoàn thành công việc đã được cập nhật";
      summaryHtml = `<strong>${escapeHtml(actor)}</strong> đã cập nhật hạn hoàn thành cho công việc <strong>${escapeHtml(taskDisplay)}</strong>${dueFormatted ? ` thành <strong>${escapeHtml(dueFormatted)}</strong>` : ""}.`;
      summaryText = `${actor} đã cập nhật hạn hoàn thành cho công việc ${taskDisplay}${dueFormatted ? ` thành ${dueFormatted}` : ""}.`;
      ctaLabel = "Xem công việc";
      break;
    }

    default:
      break;
  }

  const { html, text } = renderBaseEmailLayout({
    badgeLabel,
    badgeColor,
    heading,
    greetingName: ctx.recipientName,
    summaryHtml,
    summaryText,
    details,
    quoteLabel,
    quoteText,
    ctaLabel,
    ctaUrl: actionUrl,
  });

  return {
    to: ctx.recipientEmail,
    subject,
    html,
    text,
  };
}

export function buildRegistrationOtpEmail(
  ctx: RegistrationOtpMailContext,
  appUrl: string,
): MailMessage {
  const { html, text } = renderBaseEmailLayout({
    badgeLabel: "XÁC THỰC TÀI KHOẢN",
    badgeColor: "#4f46e5",
    heading: "Mã xác nhận đăng ký tài khoản TTeamFlow",
    greetingName: ctx.recipientName,
    summaryHtml: `Cảm ơn bạn đã đăng ký sử dụng <strong>TTeamFlow</strong>. Vui lòng nhập mã xác nhận gồm 6 chữ số bên dưới để hoàn tất kích hoạt tài khoản. Mã có hiệu lực trong <strong>${ctx.expiresInMinutes} phút</strong>.`,
    summaryText: `Mã xác nhận đăng ký TTeamFlow của bạn là ${ctx.otpCode}. Mã có hiệu lực trong ${ctx.expiresInMinutes} phút.`,
    highlightBoxText: ctx.otpCode,
    details: [
      { label: "Email đăng ký", value: ctx.recipientEmail },
      { label: "Thời hạn mã", value: `${ctx.expiresInMinutes} phút` },
    ],
    footerNote: `Nếu bạn không thực hiện yêu cầu đăng ký này tại ${normalizeBaseUrl(appUrl)}, vui lòng bỏ qua email.`,
  });

  return {
    to: ctx.recipientEmail,
    subject: `[TTeamFlow] Mã xác nhận đăng ký của bạn: ${ctx.otpCode}`,
    html,
    text,
  };
}

export function buildPasswordChangedEmail(
  ctx: PasswordChangedMailContext,
  appUrl: string,
): MailMessage {
  const timeText =
    formatDateTimeVn(ctx.changedAt) || ctx.changedAt.toISOString();
  const base = normalizeBaseUrl(appUrl);
  const { html, text } = renderBaseEmailLayout({
    badgeLabel: "CẢNH BÁO BẢO MẬT",
    badgeColor: "#dc2626",
    heading: "Mật khẩu tài khoản của bạn vừa được thay đổi",
    greetingName: ctx.recipientName,
    summaryHtml: `Mật khẩu đăng nhập cho tài khoản <strong>${escapeHtml(ctx.recipientEmail)}</strong> vừa được thay đổi thành công. Toàn bộ phiên đăng nhập cũ đã bị đăng xuất để đảm bảo an toàn.`,
    summaryText: `Mật khẩu tài khoản ${ctx.recipientEmail} vừa được thay đổi vào lúc ${timeText}.`,
    details: [
      { label: "Tài khoản", value: ctx.recipientEmail },
      { label: "Thời gian", value: timeText },
    ],
    ctaLabel: "Đăng nhập lại",
    ctaUrl: `${base}/login`,
    footerNote:
      "Nếu bạn không thực hiện thay đổi này, hãy liên hệ ngay với quản trị viên hệ thống.",
  });

  return {
    to: ctx.recipientEmail,
    subject: "[TTeamFlow] Thông báo thay đổi mật khẩu tài khoản",
    html,
    text,
  };
}
