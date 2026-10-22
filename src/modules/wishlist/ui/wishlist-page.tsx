'use client';
import { useMemo, useState } from 'react';
import { ExternalLink, Heart, Plus, RotateCcw } from 'lucide-react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { formatKrw, sumMoney } from '@/modules/ledger/money';
import type { WishlistItem, WishlistStatus } from '../types';
import { useWishlist } from './use-wishlist';
import { ItemForm, toInput } from './item-form';
import { Thumbnail } from './thumbnail';
const tabs: { status: WishlistStatus; label: string; empty: string }[] = [
  { status: 'planned', label: '구매예정', empty: '사고 싶은 물건을 추가해 보세요.' },
  { status: 'purchased', label: '구매완료', empty: '구매완료에 체크한 상품이 여기에 모여요.' },
  { status: 'cancelled', label: '구매취소', empty: '취소한 상품과 취소 사유가 여기에 남아요.' },
];
function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
export function WishlistPage({ userId }: { userId: string }) {
  const { items, error, refresh } = useWishlist(userId),
    { run, busy, error: mutationError } = useMutation();
  const [tab, setTab] = useState<WishlistStatus>('planned'),
    [editing, setEditing] = useState<WishlistItem | null | undefined>(),
    [cancelling, setCancelling] = useState<WishlistItem | null>(null),
    [reason, setReason] = useState(''),
    [message, setMessage] = useState('');
  const groups = useMemo(() => {
    const by: Record<WishlistStatus, WishlistItem[]> = {
      planned: [],
      purchased: [],
      cancelled: [],
    };
    for (const item of items ?? []) by[item.status].push(item);
    by.purchased.sort((a, b) => b.statusChangedAt.localeCompare(a.statusChangedAt));
    by.cancelled.sort((a, b) => b.statusChangedAt.localeCompare(a.statusChangedAt));
    return by;
  }, [items]);
  const rows = groups[tab];
  const priced = rows.filter((i) => i.price),
    total = sumMoney(priced.map((i) => i.price!));
  async function changeStatus(item: WishlistItem, status: WishlistStatus, cancelReason?: string) {
    const saved = await run(
      '/api/wishlist',
      { ...toInput(item), status, cancelReason: cancelReason ?? null },
      item.version,
    );
    if (saved) {
      await refresh();
      setMessage(
        status === 'purchased'
          ? `‘${item.name}’을(를) 구매완료로 옮겼어요.`
          : status === 'cancelled'
            ? `‘${item.name}’을(를) 구매취소로 옮겼어요.`
            : `‘${item.name}’을(를) 구매예정으로 되돌렸어요.`,
      );
    }
    return !!saved;
  }
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">THINGS WORTH WAITING FOR</div>
          <h1>위시리스트</h1>
          <p className="muted">사고 싶은 것, 산 것, 마음을 바꾼 것까지 한곳에.</p>
        </div>
        <button disabled={!items} className="button primary" onClick={() => setEditing(null)}>
          <Plus size={16} />
          상품 추가
        </button>
      </div>
      {(error || mutationError) && (
        <p role="alert" className="notice error">
          {error ?? mutationError}
        </p>
      )}
      <div className="tabs" role="tablist" aria-label="위시리스트 구분">
        {tabs.map((t) => (
          <button
            key={t.status}
            role="tab"
            aria-selected={tab === t.status}
            className={tab === t.status ? 'active' : ''}
            onClick={() => setTab(t.status)}
          >
            {t.label} <span className="wish-count">{groups[t.status].length}</span>
          </button>
        ))}
      </div>
      <section className="card wish-card">
        {rows.length > 0 && (
          <div className="wish-summary">
            <span>
              {tabs.find((t) => t.status === tab)!.label} {rows.length}개
            </span>
            <strong className="mono">
              합계 {formatKrw(total)}
              {priced.length < rows.length && (
                <small> · 가격 미입력 {rows.length - priced.length}개 제외</small>
              )}
            </strong>
          </div>
        )}
        {!items && !error && <p className="empty">불러오는 중…</p>}
        {items && !rows.length && (
          <div className="empty">
            <div className="empty-icon">
              <Heart />
            </div>
            <p>{tabs.find((t) => t.status === tab)!.empty}</p>
          </div>
        )}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table className="wish-table" data-status={tab}>
              <thead>
                <tr>
                  <th>썸네일</th>
                  <th>상품명</th>
                  <th>카테고리</th>
                  <th className="amount">가격</th>
                  <th>출시일</th>
                  <th>구매 완료</th>
                  <th>링크</th>
                  <th>비고</th>
                  {tab === 'cancelled' && <th>취소 사유</th>}
                  <th>{tab === 'cancelled' ? '복원' : '취소'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id} data-testid="wish-row">
                    <td className="wish-cell-thumb">
                      <Thumbnail src={item.imageUrl} alt={item.name} />
                    </td>
                    <td className="wish-cell-name">
                      <button
                        className="wish-name"
                        title="눌러서 수정"
                        onClick={() => setEditing(item)}
                      >
                        {item.name}
                      </button>
                    </td>
                    <td data-label="카테고리">
                      {item.category ? <span className="tag">{item.category}</span> : '–'}
                    </td>
                    <td data-label="가격" className="amount">
                      {item.price ? formatKrw(item.price) : '–'}
                    </td>
                    <td data-label="출시일" className="mono">
                      {item.releaseOn ?? '–'}
                    </td>
                    <td data-label="구매 완료" className="wish-cell-check">
                      <input
                        type="checkbox"
                        aria-label={`${item.name} 구매 완료`}
                        checked={item.status === 'purchased'}
                        disabled={busy}
                        onChange={(e) =>
                          void changeStatus(item, e.target.checked ? 'purchased' : 'planned')
                        }
                      />
                    </td>
                    <td data-label="링크">
                      {item.url ? (
                        <a
                          className="text-action"
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={item.url}
                        >
                          {hostOf(item.url)}
                          <ExternalLink size={12} />
                        </a>
                      ) : (
                        '–'
                      )}
                    </td>
                    <td data-label="비고" className="wish-note" title={item.note ?? undefined}>
                      {item.note ?? '–'}
                    </td>
                    {tab === 'cancelled' && (
                      <td data-label="취소 사유" className="wish-note">
                        {item.cancelReason}
                      </td>
                    )}
                    <td className="wish-cell-action">
                      {item.status === 'cancelled' ? (
                        <button
                          className="text-action"
                          disabled={busy}
                          onClick={() => void changeStatus(item, 'planned')}
                        >
                          <RotateCcw size={12} />
                          구매예정으로
                        </button>
                      ) : (
                        <button
                          className="button secondary compact wish-cancel"
                          disabled={busy}
                          onClick={() => {
                            setReason('');
                            setCancelling(item);
                          }}
                        >
                          취소
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editing !== undefined && (
        <ItemForm
          value={editing ?? undefined}
          onClose={() => setEditing(undefined)}
          onSaved={async (text) => {
            await refresh();
            setEditing(undefined);
            setMessage(text);
          }}
        />
      )}
      {cancelling && (
        <Modal title="구매 취소" onClose={() => setCancelling(null)}>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await changeStatus(cancelling, 'cancelled', reason.trim())) setCancelling(null);
            }}
          >
            <div className="wish-cancel-target">
              <Thumbnail src={cancelling.imageUrl} alt={cancelling.name} />
              <strong>{cancelling.name}</strong>
            </div>
            <label>
              취소 사유
              <textarea
                required
                autoFocus
                rows={3}
                maxLength={500}
                placeholder="예: 가격이 너무 올랐어요, 비슷한 제품이 이미 있어요"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {mutationError && (
              <p role="alert" className="notice error">
                {mutationError}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setCancelling(null)}
              >
                닫기
              </button>
              <button disabled={busy || !reason.trim()} className="button danger">
                확인
              </button>
            </div>
          </form>
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          <span>{message}</span>
          <button aria-label="알림 닫기" onClick={() => setMessage('')}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
