import { describe, expect, it } from 'vitest';
import { syncDot } from '../lib/syncdot';

describe('syncDot', () => {
  it('synced: green, no text', () => expect(syncDot(true, 0, 0)).toMatchObject({ hollow: false, pending: '', rejected: '', label: 'Đã đồng bộ' }));
  it('offline: hollow ring, pending count shown', () => {
    expect(syncDot(false, 0, 0)).toMatchObject({ hollow: true, label: 'Offline' });
    expect(syncDot(false, 6, 0)).toMatchObject({ hollow: true, pending: '6', label: 'Offline · 6 chờ đồng bộ' });
  });
  it('online with pending: filled off-colour dot + count', () => expect(syncDot(true, 6, 0)).toMatchObject({ hollow: false, pending: '6', label: '6 chờ đồng bộ' }));
  it('rejected rows get their own text and label', () => {
    expect(syncDot(true, 0, 2)).toMatchObject({ rejected: '2 lỗi', label: '2 bị từ chối' });
    expect(syncDot(true, 3, 2).label).toBe('3 chờ đồng bộ · 2 bị từ chối');
  });
});
