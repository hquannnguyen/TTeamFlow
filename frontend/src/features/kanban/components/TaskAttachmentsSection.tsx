import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addTaskLinkAttachment,
  deleteTaskAttachment,
  downloadTaskAttachment,
  uploadTaskAttachments,
  type TaskAttachmentItem,
} from '../api/kanban.api';
import { getMediaUrl } from '../../../api/http';
import { toast, getBackendErrorMessage } from '../../../components/ui/toast.store';
import { extractClipboardImages } from '../utils/clipboard.util';

interface TaskAttachmentsSectionProps {
  taskId: string;
  projectId: string;
  attachments: TaskAttachmentItem[];
  isArchived?: boolean;
}

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileBadge(mimeType?: string | null, title?: string): string {
  const lower = (title || '').toLowerCase();
  if (mimeType?.includes('pdf') || lower.endsWith('.pdf')) return 'PDF';
  if (mimeType?.includes('word') || lower.endsWith('.doc') || lower.endsWith('.docx')) return 'DOC';
  if (mimeType?.includes('excel') || mimeType?.includes('spreadsheet') || lower.endsWith('.xls') || lower.endsWith('.xlsx')) return 'XLS';
  if (mimeType?.includes('powerpoint') || mimeType?.includes('presentation') || lower.endsWith('.ppt') || lower.endsWith('.pptx')) return 'PPT';
  if (mimeType?.includes('zip') || lower.endsWith('.zip')) return 'ZIP';
  if (lower.endsWith('.csv')) return 'CSV';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'TXT';
  return 'FILE';
}

export function TaskAttachmentsSection({
  taskId,
  projectId,
  attachments,
  isArchived = false,
}: TaskAttachmentsSectionProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<TaskAttachmentItem | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setLightboxImage(null);
      }
    }
    if (lightboxImage) {
      document.addEventListener('keydown', onKeyDown);
      return () => document.removeEventListener('keydown', onKeyDown);
    }
  }, [lightboxImage]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['taskDetail', taskId] });
    queryClient.invalidateQueries({ queryKey: ['kanban', projectId] });
    queryClient.invalidateQueries({ queryKey: ['activityLogs', projectId, taskId] });
  };

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadTaskAttachments(taskId, files),
    onSuccess: (created) => {
      invalidateAll();
      toast.success(`Đã tải lên ${created.length} tệp đính kèm`);
    },
    onError: (err: unknown) => {
      toast.error(getBackendErrorMessage(err, 'Không thể tải tệp lên'));
    },
  });

  const addLinkMutation = useMutation({
    mutationFn: (dto: { url: string; title?: string }) =>
      addTaskLinkAttachment(taskId, dto),
    onSuccess: () => {
      setLinkUrl('');
      setLinkTitle('');
      setShowLinkForm(false);
      invalidateAll();
      toast.success('Đã thêm liên kết tài liệu');
    },
    onError: (err: unknown) => {
      toast.error(getBackendErrorMessage(err, 'Liên kết tài liệu không hợp lệ'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: string) => deleteTaskAttachment(attachmentId),
    onSuccess: () => {
      invalidateAll();
      toast.success('Đã xóa tệp đính kèm');
    },
    onError: (err: unknown) => {
      toast.error(getBackendErrorMessage(err, 'Không thể xóa tệp đính kèm'));
    },
  });

  function handleSelectedFiles(fileList: FileList | File[] | null) {
    if (!fileList || isArchived) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;
    uploadMutation.mutate(files.slice(0, 5));
  }

  function handlePasteInZone(e: React.ClipboardEvent) {
    if (isArchived) return;
    const pastedImages = extractClipboardImages(e.clipboardData);
    if (pastedImages.length > 0) {
      e.preventDefault();
      uploadMutation.mutate(pastedImages);
    }
  }

  const images = attachments.filter((a) => a.type === 'IMAGE');
  const docsAndLinks = attachments.filter((a) => a.type !== 'IMAGE');

  return (
    <div className="task-attachments-section" onPaste={handlePasteInZone}>
      <div className="task-attachments-header">
        <div className="task-attachments-title-wrap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>
          <span>Tài liệu, Liên kết &amp; Hình ảnh ({attachments.length})</span>
        </div>

        {!isArchived && (
          <div className="task-attachments-actions">
            <button
              type="button"
              className="btn-secondary task-attach-btn"
              onClick={() => setShowLinkForm((v) => !v)}
            >
              + Thêm link tài liệu
            </button>
            <button
              type="button"
              className="btn-secondary task-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadMutation.isPending}
            >
              {uploadMutation.isPending ? 'Đang tải lên…' : '+ Tải file / ảnh'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.zip"
              style={{ display: 'none' }}
              onChange={(e) => {
                handleSelectedFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>

      {/* Form thêm link tài liệu */}
      {!isArchived && showLinkForm && (
        <form
          className="task-link-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!linkUrl.trim()) return;
            addLinkMutation.mutate({
              url: linkUrl.trim(),
              title: linkTitle.trim() || undefined,
            });
          }}
        >
          <input
            type="url"
            className="form-input"
            placeholder="https://docs.google.com/... hoặc link Figma, Notion..."
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            required
            autoFocus
          />
          <input
            type="text"
            className="form-input"
            placeholder="Tên hiển thị (tùy chọn)"
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="submit"
              className="btn-primary"
              disabled={addLinkMutation.isPending || !linkUrl.trim()}
            >
              {addLinkMutation.isPending ? 'Đang lưu...' : 'Lưu link'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowLinkForm(false)}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {/* Vùng kéo thả & paste ảnh */}
      {!isArchived && (
        <div
          className={`task-dropzone ${isDragOver ? 'drag-over' : ''}`}
          tabIndex={0}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            handleSelectedFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
        >
          <span>
            {uploadMutation.isPending
              ? 'Đang tải tệp lên máy chủ...'
              : 'Kéo thả file/ảnh vào đây, click để chọn tệp, hoặc nhấn Ctrl+V để dán ảnh trực tiếp (tối đa 15MB/file)'}
          </span>
        </div>
      )}

      {/* Gallery hình ảnh */}
      {images.length > 0 && (
        <div className="task-image-gallery">
          {images.map((img) => {
            const imgSrc = getMediaUrl(img.url) || img.url;
            return (
              <div key={img.id} className="task-image-card">
                <button
                  type="button"
                  className="task-image-thumb-btn"
                  onClick={() => setLightboxImage(img)}
                  title={`Xem ảnh ${img.title}`}
                >
                  <img src={imgSrc} alt={img.title} className="task-image-thumb" />
                </button>
                <div className="task-image-meta">
                  <span className="task-image-name" title={img.title}>
                    {img.title}
                  </span>
                  {!isArchived && (
                    <button
                      type="button"
                      className="task-attach-del-btn"
                      title="Xóa ảnh"
                      onClick={() => deleteMutation.mutate(img.id)}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Danh sách tài liệu & link */}
      {docsAndLinks.length > 0 && (
        <div className="task-files-list">
          {docsAndLinks.map((item) => {
            const isLink = item.type === 'LINK';
            const badge = isLink ? 'LINK' : getFileBadge(item.mimeType, item.title);
            return (
              <div key={item.id} className="task-file-row">
                <span className={`task-file-badge ${isLink ? 'is-link' : ''}`}>
                  {badge}
                </span>

                <div className="task-file-info">
                  {isLink ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="task-file-link"
                      title={item.url}
                    >
                      {item.title} ↗
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="task-file-link as-btn"
                      onClick={() => void downloadTaskAttachment(item.id, item.title)}
                      title={`Tải xuống ${item.title}`}
                    >
                      {item.title}
                    </button>
                  )}
                  <div className="task-file-sub">
                    {isLink ? item.url : formatFileSize(item.fileSize)}
                    {item.uploadedBy?.fullName ? ` · ${item.uploadedBy.fullName}` : ''}
                  </div>
                </div>

                <div className="task-file-row-actions">
                  {isLink ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary task-attach-sm-btn"
                    >
                      Mở link
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn-secondary task-attach-sm-btn"
                      onClick={() => void downloadTaskAttachment(item.id, item.title)}
                    >
                      Tải về
                    </button>
                  )}
                  {!isArchived && (
                    <button
                      type="button"
                      className="task-attach-del-btn"
                      title="Xóa"
                      onClick={() => deleteMutation.mutate(item.id)}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox xem ảnh lớn */}
      {lightboxImage && (
        <div
          className="task-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxImage(null)}
        >
          <div className="task-lightbox-content" onClick={(e) => e.stopPropagation()}>
            <div className="task-lightbox-bar">
              <span>{lightboxImage.title}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary task-attach-sm-btn"
                  onClick={() =>
                    void downloadTaskAttachment(lightboxImage.id, lightboxImage.title)
                  }
                >
                  Tải về
                </button>
                <button
                  type="button"
                  className="btn-secondary task-attach-sm-btn"
                  onClick={() => setLightboxImage(null)}
                >
                  Đóng
                </button>
              </div>
            </div>
            <img
              src={getMediaUrl(lightboxImage.url) || lightboxImage.url}
              alt={lightboxImage.title}
              className="task-lightbox-img"
            />
          </div>
        </div>
      )}
    </div>
  );
}
