/** Header sync dot: hollow ring when offline, visible pending count, rejected count, Vietnamese label. */
export function syncDot(online: boolean, pending: number, rejected: number) {
  const label = [online ? '' : 'Offline', pending ? `${pending} chờ đồng bộ` : '', rejected ? `${rejected} bị từ chối` : ''].filter(Boolean).join(' · ') || 'Đã đồng bộ';
  return { hollow: !online, pending: pending ? String(pending) : '', rejected: rejected ? `${rejected} lỗi` : '', label };
}
