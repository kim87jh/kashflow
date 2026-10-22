'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import type { Category } from '../types';
import { useWorkspace } from './use-ledger';
/** Deleted categories that still label records, which must be renamed back before adding new ones. */
export function pendingDeleted(
  categories: Category[],
  transactions: { categoryId: string | null }[],
  kind: Category['kind'],
) {
  return categories
    .filter((c) => c.archived && c.kind === kind)
    .map((c) => ({ category: c, count: transactions.filter((t) => t.categoryId === c.id).length }))
    .filter((x) => x.count > 0);
}
export function CategoryForm({
  initialKind = 'expense',
  onClose,
}: {
  initialKind?: Category['kind'];
  onClose: () => void;
}) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const [kind, setKind] = useState<Category['kind']>(initialKind),
    [name, setName] = useState(''),
    [favorite, setFavorite] = useState(false),
    [essential, setEssential] = useState(false),
    [restoreId, setRestoreId] = useState('');
  const deleted = pendingDeleted(data?.categories ?? [], data?.transactions ?? [], kind);
  const restoring = deleted.find((d) => d.category.id === restoreId) ?? deleted[0];
  return (
    <Modal title="카테고리 추가" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const input = restoring
            ? { ...restoring.category, name, favorite, essential, archived: false }
            : { name, kind, favorite, essential, archived: false };
          if (await run('/api/categories', input, restoring?.category.version)) {
            await refresh();
            onClose();
          }
        }}
      >
        <label>
          구분
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Category['kind']);
              setRestoreId('');
            }}
          >
            <option value="expense">지출</option>
            <option value="income">수입</option>
          </select>
        </label>
        {restoring ? (
          <>
            <div className="notice warning" role="status">
              삭제된 {kind === 'income' ? '수입' : '지출'} 카테고리에 연결된 기록이 남아 있어요. 새
              카테고리를 만들기 전에, 먼저 새 이름을 붙여 되살려 주세요. 되살리면 그 기록들에 새
              이름이 바로 붙어요.
            </div>
            <label>
              되살릴 카테고리
              <select value={restoring.category.id} onChange={(e) => setRestoreId(e.target.value)}>
                {deleted.map((d) => (
                  <option key={d.category.id} value={d.category.id}>
                    {d.category.name} (삭제됨) · 기록 {d.count}건
                  </option>
                ))}
              </select>
            </label>
            <label>
              새 이름
              <input
                required
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder={restoring.category.name}
              />
            </label>
          </>
        ) : (
          <label>
            카테고리 이름
            <input
              required
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === 'income' ? '예: 급여, 부수입' : '예: 식비, 교통'}
            />
          </label>
        )}
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={essential}
            onChange={(e) => setEssential(e.target.checked)}
          />
          필수 카테고리
          <span className="muted">· 매달 꼭 나가는 지출 (식비, 주거비 등)</span>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={favorite}
            onChange={(e) => setFavorite(e.target.checked)}
          />
          즐겨찾기
        </label>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            취소
          </button>
          <button disabled={busy} className="button primary">
            {busy ? '저장 중…' : restoring ? '새 이름으로 되살리기' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
