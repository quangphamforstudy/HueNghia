import { describe, expect, it } from 'vitest';
import type { TripManifest } from '@/entities/closing';
import { buildManifestPrintHtml } from './printManifest';

const manifest = (returned: { returnedAmount: number; shortfallReason: string } | null) =>
  ({
    tripLabel: 'A - B',
    plate: '50H-1',
    driverName: 'T',
    helperName: '',
    departDate: '2026-11-02',
    departTime: '07:00',
    departedAt: 0,
    frozenAt: null,
    summary: {
      totals: { ticketCount: 0, unpaidAmount: 0, roadsidePassengerCount: 0, paidAmount: 0, stationTicketCount: 0, agentTicketCount: 0, agentAmount: 0 },
      denominations: [],
      roadside: [],
    },
    advance: {
      givenAmount: 500000,
      givenRevision: 1,
      givenByName: '',
      returned: returned && { ...returned, note: '', receivedByName: '', receivedAt: null, revision: 1 },
    },
  }) as unknown as TripManifest;

describe('buildManifestPrintHtml', () => {
  it('in tiền ứng nhận lại một phần: giao lại + thiếu + lý do', () => {
    const html = buildManifestPrintHtml(manifest({ returnedAmount: 300000, shortfallReason: 'Đổ xăng' }));
    expect(html).toContain('Tài xế giao lại');
    expect(html).toContain('Thiếu (chi thực của phơi)');
    expect(html).toContain('Đổ xăng');
  });
  it('tiền ứng nằm bảng riêng, không lẫn trong bảng Tóm tắt có Tổng tiền', () => {
    const html = buildManifestPrintHtml(manifest(null));
    const [summary, advance] = html.split('Tiền ứng cho tài xế (không tính vào Tổng tiền)');
    expect(summary).toContain('Tổng tiền');
    expect(summary).not.toContain('Đã đưa tài xế');
    expect(advance).toContain('Đã đưa tài xế');
  });
  it('chưa nhận lại thì không in các dòng nhận lại', () => {
    expect(buildManifestPrintHtml(manifest(null))).not.toContain('Tài xế giao lại');
  });
});
