import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../../auth/store/auth.store';
import {
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../api/notifications.api';
import type { NotificationItemData } from '../types/notification.types';
import { NotificationItem } from './NotificationItem';
import { broadcastNotificationUpdate } from '../utils/broadcast.util';
import { toast } from '../../../components/ui/toast.store';

export const NotificationBell: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'unread'>('all');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();

  // 1. Unread count query (polling fast and in background, staleTime: 0)
  const { data: unreadData, refetch: refetchUnreadCount } = useQuery({
    queryKey: ['notifications', 'unread-count', user?.id],
    queryFn: () => getUnreadNotificationCount(),
    enabled: Boolean(user?.id),
    staleTime: 0,
    refetchInterval: 3000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
  });

  const unreadCount =
    typeof unreadData?.unreadCount === 'number'
      ? unreadData.unreadCount
      : typeof (unreadData as { data?: { unreadCount?: number } })?.data?.unreadCount === 'number'
        ? (unreadData as { data?: { unreadCount?: number } }).data!.unreadCount!
        : 0;

  const prevUnreadCountRef = useRef<number | null>(null);

  useEffect(() => {
    if (!user?.id || unreadData === undefined) return;
    const prev = prevUnreadCountRef.current;
    prevUnreadCountRef.current = unreadCount;

    if (prev !== null && unreadCount > prev) {
      queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] });
      void getNotifications({ unreadOnly: true, limit: 1 })
        .then((res) => {
          const items = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
          const latest = items[0];
          if (latest) {
            toast.info(`${latest.title}: ${latest.content}`);
          } else {
            toast.info('Bạn có thông báo mới');
          }
        })
        .catch(() => {
          // ignore transient fetch errors
        });
    }
  }, [unreadCount, unreadData, user?.id, queryClient]);

  // 2. Notifications list query
  const { data: notifResponse, isLoading } = useQuery({
    queryKey: ['notifications', 'list', user?.id, { unreadOnly: activeTab === 'unread' }],
    queryFn: () => getNotifications({ unreadOnly: activeTab === 'unread', limit: 20 }),
    enabled: isOpen && Boolean(user?.id),
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });

  const notifications: NotificationItemData[] = Array.isArray(notifResponse)
    ? notifResponse
    : Array.isArray(notifResponse?.data)
      ? notifResponse.data
      : [];

  // Listen to cross-tab updates via BroadcastChannel
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('tteamflow_notifications');
    channel.onmessage = () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };
    return () => {
      channel.close();
    };
  }, [queryClient]);

  // 3. Mark as read mutation
  const markAsReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationAsRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      broadcastNotificationUpdate();
    },
  });

  // 4. Mark all as read mutation
  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsAsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      broadcastNotificationUpdate();
    },
  });

  // Click outside & Escape listener
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleItemClick = (item: NotificationItemData) => {
    if (!item.isRead) {
      markAsReadMutation.mutate(item.id);
    }
    setIsOpen(false);

    // Deep navigation: mở trang chi tiết task nếu có taskId
    const targetTaskId = item.taskId || item.data?.taskId;
    const targetProjectId = item.projectId || item.data?.projectId;
    const targetCommentId = item.data?.commentId;
    const commentHash =
      typeof targetCommentId === 'string' && targetCommentId
        ? `#comment-${targetCommentId}`
        : '';

    if (targetTaskId) {
      if (targetProjectId) {
        navigate(`/projects/${targetProjectId}/tasks/${targetTaskId}${commentHash}`);
      } else {
        navigate(`/tasks/${targetTaskId}${commentHash}`);
      }
    } else if (targetProjectId) {
      navigate(`/projects/${targetProjectId}/board`);
    } else {
      navigate('/dashboard');
    }
  };

  return (
    <div className="notif-bell-container" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        className={`top-icon-btn with-badge ${isOpen ? 'active' : ''}`}
        title="Thông báo"
        onClick={() => {
          setIsOpen((prev) => {
            const next = !prev;
            if (next) {
              void refetchUnreadCount();
            }
            return next;
          });
        }}
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>

        {unreadCount > 0 && (
          <span className="notif-badge-count">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="notif-dropdown-menu">
          {/* Header */}
          <div className="notif-dropdown-header">
            <div className="notif-header-title-row">
              <span className="notif-header-title">Thông báo</span>
              {unreadCount > 0 && (
                <span className="notif-header-unread-tag">{unreadCount} mới</span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                className="notif-mark-all-btn"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
                title="Đánh dấu tất cả là đã đọc"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="20 6 9 17 4 12" />
                  <polyline points="15 6 9 12 7 10" />
                </svg>
                <span>Đã đọc tất cả</span>
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="notif-filter-tabs">
            <button
              type="button"
              className={`notif-tab-btn ${activeTab === 'all' ? 'active' : ''}`}
              onClick={() => setActiveTab('all')}
            >
              Tất cả
            </button>
            <button
              type="button"
              className={`notif-tab-btn ${activeTab === 'unread' ? 'active' : ''}`}
              onClick={() => setActiveTab('unread')}
            >
              Chưa đọc {unreadCount > 0 && `(${unreadCount})`}
            </button>
          </div>

          {/* List Content */}
          <div className="notif-dropdown-body">
            {isLoading ? (
              <div className="notif-loading-state">
                <div className="spinner-ring-sm" />
                <span>Đang tải thông báo...</span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="notif-empty-state">
                <div className="notif-empty-icon">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </div>
                <p className="notif-empty-title">
                  {activeTab === 'unread' ? 'Không có thông báo chưa đọc' : 'Chưa có thông báo nào'}
                </p>
                <p className="notif-empty-desc">
                  Các thông tin cập nhật về nhiệm vụ và dự án sẽ xuất hiện tại đây.
                </p>
              </div>
            ) : (
              <div className="notif-items-list">
                {notifications.map((item) => (
                  <NotificationItem
                    key={item.id}
                    item={item}
                    onClick={handleItemClick}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
