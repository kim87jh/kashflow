'use client';
import { useId, useRef, useState } from 'react';
import { Link2, LoaderCircle } from 'lucide-react';
import { Modal } from '@/components/modal';
import { RequestError, requestJson, useMutation } from '@/lib/client-request';
import { wishlistCategories } from '../schema';
import type { LinkPreview, WishlistItem } from '../types';
import { Thumbnail } from './thumbnail';
export function toInput(item: WishlistItem) {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    price: item.price,
    releaseOn: item.releaseOn,
    url: item.url,
    imageUrl: item.imageUrl,
    note: item.note,
    status: item.status,
    cancelReason: item.cancelReason,
  };
}
function looksLikeUrl(value: string) {
  try {
    return ['http:', 'https:'].includes(new URL(value.trim()).protocol);
  } catch {
    return false;
  }
}
export function ItemForm({
  value,
  onClose,
  onSaved,
}: {
  value?: WishlistItem;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}) {
  const { run, busy, error } = useMutation(),
    remove = useMutation(),
    categoryList = useId();
  const [url, setUrl] = useState(value?.url ?? ''),
    [imageUrl, setImageUrl] = useState(value?.imageUrl ?? ''),
    [name, setName] = useState(value?.name ?? ''),
    [category, setCategory] = useState(value?.category ?? ''),
    [price, setPrice] = useState(value?.price ?? ''),
    [releaseOn, setReleaseOn] = useState(value?.releaseOn ?? ''),
    [note, setNote] = useState(value?.note ?? ''),
    [cancelReason, setCancelReason] = useState(value?.cancelReason ?? ''),
    [preview, setPreview] = useState<{
      state: 'idle' | 'loading' | 'done' | 'error';
      text?: string;
    }>({ state: 'idle' }),
    [confirmDelete, setConfirmDelete] = useState(false);
  const fetched = useRef(value?.url ?? ''),
    latest = useRef({ name, price });
  latest.current = { name, price };
  async function loadPreview(target = url) {
    const link = target.trim();
    if (!looksLikeUrl(link)) {
      setPreview({ state: 'error', text: 'http 또는 https로 시작하는 링크를 입력해 주세요.' });
      return;
    }
    fetched.current = link;
    setPreview({ state: 'loading' });
    try {
      const result = await requestJson<LinkPreview>('/api/wishlist/preview', {
        method: 'POST',
        body: JSON.stringify({ input: { url: link } }),
      });
      if (fetched.current !== link) return;
      if (result.imageUrl) setImageUrl(result.imageUrl);
      if (result.title && !latest.current.name.trim()) setName(result.title);
      if (result.price && !latest.current.price.trim()) setPrice(result.price);
      setPreview({
        state: 'done',
        text: result.imageUrl
          ? '링크에서 썸네일을 가져왔어요.'
          : '상품 정보는 가져왔지만 썸네일 이미지는 찾지 못했어요.',
      });
    } catch (e) {
      if (fetched.current !== link) return;
      setPreview({
        state: 'error',
        text:
          e instanceof RequestError
            ? e.message
            : '썸네일을 가져오지 못했어요. 이미지 주소를 직접 입력할 수 있어요.',
      });
    }
  }
  return (
    <Modal title={value ? '상품 수정' : '위시리스트에 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            '/api/wishlist',
            {
              ...(value ? toInput(value) : { status: 'planned' }),
              name,
              category: category || null,
              price: price ? price.replace(/[,\s]/g, '') : null,
              releaseOn: releaseOn || null,
              url: url.trim() || null,
              imageUrl: imageUrl.trim() || null,
              note: note || null,
              cancelReason: value?.status === 'cancelled' ? cancelReason : null,
            },
            value?.version,
          );
          if (saved) await onSaved(value ? '상품 정보를 저장했어요.' : '위시리스트에 추가했어요.');
        }}
      >
        <label>
          상품 링크
          <span className="wish-link-field">
            <input
              type="url"
              inputMode="url"
              placeholder="https://"
              maxLength={2000}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={() => {
                if (url.trim() && url.trim() !== fetched.current && looksLikeUrl(url))
                  void loadPreview();
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text').trim();
                if (looksLikeUrl(pasted)) {
                  e.preventDefault();
                  setUrl(pasted);
                  void loadPreview(pasted);
                }
              }}
            />
            <button
              type="button"
              className="button secondary"
              disabled={!url.trim() || preview.state === 'loading'}
              onClick={() => void loadPreview()}
            >
              {preview.state === 'loading' ? (
                <LoaderCircle size={15} className="spinning" />
              ) : (
                <Link2 size={15} />
              )}
              썸네일 가져오기
            </button>
          </span>
        </label>
        <div className="wish-preview">
          <Thumbnail src={imageUrl.trim() || null} alt={name || '상품 썸네일'} size="large" />
          <div>
            <p
              className={`wish-preview-status ${preview.state === 'error' ? 'negative' : ''}`}
              role="status"
            >
              {preview.state === 'loading'
                ? '링크에서 썸네일을 찾고 있어요…'
                : (preview.text ?? '링크를 붙여 넣으면 썸네일을 자동으로 가져와요.')}
            </p>
            <label className="wish-image-field">
              이미지 주소 (직접 입력)
              <input
                type="url"
                inputMode="url"
                placeholder="https://… .jpg"
                maxLength={2000}
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </label>
          </div>
        </div>
        <label>
          상품명
          <input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="form-grid">
          <label>
            카테고리
            <input
              list={categoryList}
              maxLength={40}
              placeholder="전자제품, 신발 등"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <datalist id={categoryList}>
              {wishlistCategories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            가격 (원)
            <input
              inputMode="numeric"
              pattern="[0-9,]*"
              placeholder="예: 359000"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
        </div>
        <label>
          출시일
          <input type="date" value={releaseOn} onChange={(e) => setReleaseOn(e.target.value)} />
        </label>
        <label>
          비고
          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {value?.status === 'cancelled' && (
          <label>
            취소 사유
            <textarea
              required
              rows={2}
              maxLength={500}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </label>
        )}
        {(error || remove.error) && (
          <p role="alert" className="notice error">
            {error ?? remove.error}
          </p>
        )}
        {confirmDelete && value ? (
          <div className="notice warning wish-delete-confirm">
            <span>이 상품을 위시리스트에서 완전히 삭제할까요? 되돌릴 수 없어요.</span>
            <div className="row">
              <button
                type="button"
                className="button secondary"
                onClick={() => setConfirmDelete(false)}
              >
                아니요
              </button>
              <button
                type="button"
                className="button danger"
                disabled={remove.busy}
                onClick={async () => {
                  if (
                    await remove.run(
                      `/api/wishlist/${value.id}`,
                      undefined,
                      value.version,
                      'DELETE',
                    )
                  )
                    await onSaved('상품을 삭제했어요.');
                }}
              >
                삭제
              </button>
            </div>
          </div>
        ) : (
          <div className="modal-actions">
            {value && (
              <button
                type="button"
                className="button secondary negative wish-delete"
                onClick={() => setConfirmDelete(true)}
              >
                삭제
              </button>
            )}
            <button type="button" className="button secondary" onClick={onClose}>
              닫기
            </button>
            <button disabled={busy} className="button primary">
              {busy ? '저장 중…' : '저장'}
            </button>
          </div>
        )}
      </form>
    </Modal>
  );
}
