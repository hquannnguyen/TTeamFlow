import React, { useState } from 'react';
import type { KanbanTask } from '../api/kanban.api';
import { getMediaUrl } from '../../../api/http';

interface KanbanTaskCardProps {
  task: KanbanTask;
  projectKey?: string;
  isCompletedColumn?: boolean;
  isArchived?: boolean;
  onClick?: () => void;
  onDeleteTask?: (taskId: string) => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: (e: React.DragEvent<HTMLDivElement>) => void;
}

function getPriorityLabel(priority: string) {
  switch (priority) {
    case 'URGENT':
      return { text: 'Khẩn cấp', className: 'urgent' };
    case 'HIGH':
      return { text: 'Cao', className: 'high' };
    case 'MEDIUM':
      return { text: 'Trung bình', className: 'medium' };
    case 'LOW':
    default:
      return { text: 'Thấp', className: 'low' };
  }
}

function formatDate(dateStr?: string | null) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  const formatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: 'numeric',
    month: 'numeric',
  });
  const parts = formatter.formatToParts(d);
  const day = parts.find((p) => p.type === 'day')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return `${day} Th${month}`;
}

function isOverdue(dateStr?: string | null, isCompleted?: boolean) {
  if (!dateStr || isCompleted) return false;
  const d = new Date(dateStr);
  return d.getTime() < Date.now();
}

/** Số ngày còn lại tới hạn (làm tròn lên), âm nếu đã quá hạn. */
function daysLeft(dateStr?: string | null) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  return Math.ceil((d.getTime() - Date.now()) / 86_400_000);
}

function getInitials(name?: string) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export function KanbanTaskCard({
  task,
  projectKey = 'TTF',
  isCompletedColumn = false,
  isArchived = false,
  onClick,
  onDeleteTask,
  onDragStart,
  onDragEnd,
}: KanbanTaskCardProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  const priorityInfo = getPriorityLabel(task.priority);
  const formattedDueDate = formatDate(task.dueDate);
  const overdue = isOverdue(task.dueDate, isCompletedColumn || Boolean(task.completedAt));
  const isDone = isCompletedColumn || Boolean(task.completedAt);
  const left = daysLeft(task.dueDate);
  const dueSoon = !isDone && !overdue && left !== null && left <= 2;

  // Key representation like Stitch: TTF-104
  const taskCode = task.taskNumber ? `${projectKey}-${task.taskNumber}` : projectKey;

  // First assignee
  const firstAssignee = task.assignments && task.assignments.length > 0 ? task.assignments[0].user : null;
  const avatarUrl = getMediaUrl(firstAssignee?.avatarUrl);

  // Checklists or comment counts
  const checklistTotal = task._count?.checklistItems ?? 0;
  const hasProgress = checklistTotal > 0;
  const checklistDone = isDone ? checklistTotal : Math.min(task.checklistDone ?? 0, checklistTotal);
  const checklistPct = checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;

  return (
    <div
      className={`stitch-task-card prio-${priorityInfo.className} ${isDragging ? 'dragging' : ''} ${isDone ? 'is-done' : ''}`}
      draggable={!isArchived}
      onDragStart={(e) => {
        if (isArchived) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData('text/plain', task.id);
        e.dataTransfer.setData('application/json', JSON.stringify({ taskId: task.id, columnId: task.columnId }));
        e.dataTransfer.effectAllowed = 'move';
        setIsDragging(true);
        onDragStart?.(e);
      }}
      onDragEnd={(e) => {
        setIsDragging(false);
        onDragEnd?.(e);
      }}
      onDragOver={(e) => {
        if (!isArchived) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }
      }}
      onClick={onClick}
    >
      {/* Top Row: Task Key & Three-dots Menu */}
      <div className="stitch-card-top-row">
        <span className={`stitch-task-key-tag ${isDone ? 'completed' : ''}`}>
          {taskCode}
        </span>

        {/* Three dots menu button */}
        {!isArchived && (
          <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="stitch-card-menu-btn"
              onClick={() => setShowMenu((prev) => !prev)}
              title="Tùy chọn nhiệm vụ"
            >
              •••
            </button>

            {showMenu && (
              <div className="stitch-card-dropdown-menu">
                <button
                  type="button"
                  className="stitch-card-dropdown-item text-danger"
                  onClick={() => {
                    setShowMenu(false);
                    onDeleteTask?.(task.id);
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                  </svg>
                  <span>Xóa nhiệm vụ</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Title */}
      <h3 className={`stitch-task-title ${isDone ? 'completed' : ''}`}>
        {task.title}
      </h3>

      {/* Progress / Checklist */}
      {hasProgress && (
        <div className="stitch-progress-section">
          <div className="stitch-progress-info">
            <span>Danh sách kiểm tra</span>
            <span>{checklistDone}/{checklistTotal}</span>
          </div>
          <div className="stitch-progress-track">
            <div
              className="stitch-progress-fill"
              style={{ width: `${checklistPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Bottom Row: Due Date + Priority Badge + Assignee Avatar */}
      <div className="stitch-card-bottom-row">
        {isDone ? (
          <span className="stitch-due-date-pill done">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            Đã xong
          </span>
        ) : formattedDueDate ? (
          <span className={`stitch-due-date-pill ${overdue ? 'urgent' : dueSoon ? 'soon' : ''}`}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            {formattedDueDate}
            {overdue && <em>· Quá hạn</em>}
            {dueSoon && <em>· {left <= 0 ? 'Hôm nay' : `Còn ${left} ngày`}</em>}
          </span>
        ) : (
          <span className="stitch-due-date-pill">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" x2="16" y1="2" y2="6" />
              <line x1="8" x2="8" y1="2" y2="6" />
              <line x1="3" x2="21" y1="10" y2="10" />
            </svg>
            Không hạn
          </span>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {(task._count?.attachments ?? 0) > 0 && (
            <span
              className="stitch-card-attach-count"
              title={`${task._count?.attachments} tài liệu / tệp đính kèm`}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
              {task._count?.attachments}
            </span>
          )}
          {/* Priority label moved to bottom row */}
          <span className={`stitch-priority-badge ${priorityInfo.className}`}>
            {priorityInfo.text}
          </span>

          {/* Assignee Avatar */}
          {firstAssignee ? (
            avatarUrl ? (
              <>
                <img
                  src={avatarUrl}
                  alt={firstAssignee.fullName}
                  className="stitch-card-assignee-avatar"
                  title={firstAssignee.fullName}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fb = e.currentTarget.nextElementSibling as HTMLElement | null;
                    if (fb) fb.style.display = 'flex';
                  }}
                />
                <div
                  className="stitch-card-assignee-avatar"
                  title={firstAssignee.fullName}
                  style={{ display: 'none' }}
                >
                  {getInitials(firstAssignee.fullName)}
                </div>
              </>
            ) : (
              <div
                className="stitch-card-assignee-avatar"
                title={firstAssignee.fullName}
              >
                {getInitials(firstAssignee.fullName)}
              </div>
            )
          ) : (
            <div className="stitch-card-assignee-avatar" title="Chưa phân công">
              ?
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
