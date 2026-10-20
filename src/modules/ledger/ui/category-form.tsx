'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import type { Category } from '../types';
import { useWorkspace } from './use-ledger';
export function CategoryForm({ value, onClose }: { value?: Category; onClose: () => void }) {
  const { refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const [name, setName] = useState(value?.name ?? ''),
    [kind, setKind] = useState(value?.kind ?? 'expense'),
    [favorite, setFavorite] = useState(value?.favorite ?? true),
    [archived, setArchived] = useState(value?.archived ?? false);
  return (
    <Modal title={value ? '카테고리 수정' : '카테고리 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/categories',
              { id: value?.id, name, kind, favorite, archived },
              value?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <label>
          카테고리 이름
          <input
            required
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 식비, 교통, 급여"
          />
        </label>
        <label>
          구분
          <select value={kind} onChange={(e) => setKind(e.target.value as 'income' | 'expense')}>
            <option value="expense">지출</option>
            <option value="income">수입</option>
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={favorite}
            onChange={(e) => setFavorite(e.target.checked)}
          />
          즐겨찾기
        </label>
        {value && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            카테고리 보관
          </label>
        )}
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
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
