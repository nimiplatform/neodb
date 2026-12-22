import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Save,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  getCategoryLabel,
  getItemBrief,
  getItemCreators,
  getItemTitle,
  getItemYear,
  NEODB_SHELF_TABS,
  NEODB_VISIBILITY_OPTIONS,
  type NeoDbApiClient,
  type NeoDbCatalogItem,
  type NeoDbShelfMark,
  type NeoDbShelfType,
  type NeoDbVisibility,
} from '@/api/neodb-client';
import { CoverArtwork } from './CoverArtwork';
import { StarRatingPicker } from './StarRatingControl';

interface ItemDetailModalProps {
  readonly apiClient: NeoDbApiClient;
  readonly item: NeoDbCatalogItem;
  readonly initialMark?: NeoDbShelfMark | null;
  readonly draftedComment?: string | null;
  readonly onConsumeDraftedComment?: () => void;
  readonly onOpenCriticForItem: (item: NeoDbCatalogItem, mark: NeoDbShelfMark | null) => void;
  readonly onSaved: (update?: { readonly uuid: string; readonly mark: NeoDbShelfMark | null }) => void;
  readonly onClose: () => void;
}

export const ItemDetailModal: React.FC<ItemDetailModalProps> = ({
  apiClient,
  item,
  initialMark = null,
  draftedComment,
  onConsumeDraftedComment,
  onOpenCriticForItem,
  onSaved,
  onClose,
}) => {
  const [detail, setDetail] = useState<NeoDbCatalogItem>(item);
  const [existingMark, setExistingMark] = useState<NeoDbShelfMark | null>(initialMark);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [shelfType, setShelfType] = useState<NeoDbShelfType>(
    initialMark?.shelf_type ?? 'complete',
  );
  const [ratingGrade, setRatingGrade] = useState<number>(initialMark?.rating_grade ?? 0);
  const [commentText, setCommentText] = useState<string>(initialMark?.comment_text ?? '');
  const [tagsInput, setTagsInput] = useState<string>(initialMark?.tags?.join(', ') ?? '');
  const [visibility, setVisibility] = useState<NeoDbVisibility>(initialMark?.visibility ?? 0);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (draftedComment && draftedComment.trim()) {
      setCommentText(draftedComment.trim());
      setSaveMessage('Draft copied into comment editor — review and click Save Mark to publish.');
      onConsumeDraftedComment?.();
    }
  }, [draftedComment, onConsumeDraftedComment]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);

    Promise.allSettled([
      apiClient.getItemDetail({
        category: item.category,
        uuid: item.uuid,
        apiUrl: item.api_url,
        signal: controller.signal,
      }),
      apiClient.getItemMark(item.uuid, controller.signal),
    ]).then(([detailResult, markResult]) => {
      if (controller.signal.aborted) return;

      if (detailResult.status === 'fulfilled') {
        setDetail(detailResult.value);
      } else {
        setLoadError(
          detailResult.reason instanceof Error
            ? detailResult.reason.message
            : 'Unable to load full item details from NeoDB.',
        );
      }

      if (markResult.status === 'fulfilled') {
        const fetchedMark = markResult.value;
        setExistingMark(fetchedMark);
        if (fetchedMark) {
          setShelfType(fetchedMark.shelf_type);
          setRatingGrade(fetchedMark.rating_grade ?? 0);
          setCommentText(fetchedMark.comment_text ?? '');
          setTagsInput(fetchedMark.tags.join(', '));
          setVisibility(fetchedMark.visibility);
        }
      }

      setLoading(false);
    });

    return () => controller.abort();
  }, [apiClient, item]);

  const title = getItemTitle(detail);
  const brief = getItemBrief(detail);
  const year = getItemYear(detail);
  const creators = getItemCreators(detail);
  const coverUrl = apiClient.resolveProxiedAssetUrl(detail.cover_image_url);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || deleting) return;
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);

    const parsedTags = tagsInput
      .split(/[,，]/u)
      .map((part) => part.trim())
      .filter(Boolean);

    try {
      await apiClient.saveItemMark(item.uuid, {
        shelf_type: shelfType,
        visibility,
        rating_grade: ratingGrade,
        comment_text: commentText,
        tags: parsedTags,
        post_to_fediverse: false,
      });

      const refreshed = await apiClient.getItemMark(item.uuid).catch(() => null);
      if (refreshed) {
        setExistingMark(refreshed);
      }
      setSaveMessage('Saved directly to your NeoDB shelf.');
      onSaved({ uuid: item.uuid, mark: refreshed });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Failed to save NeoDB shelf mark.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (saving || deleting) return;
    setDeleting(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      await apiClient.deleteItemMark(item.uuid);
      setExistingMark(null);
      setConfirmDelete(false);
      setSaveMessage('Removed mark from your NeoDB shelf.');
      onSaved({ uuid: item.uuid, mark: null });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Failed to remove mark.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 sm:p-6"
      style={{ backgroundColor: 'rgba(10, 14, 22, 0.56)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={`Item details and mark editor for ${title}`}
        className="nd-card w-full max-w-2xl max-h-[90vh] overflow-y-auto nd-scrollbar p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div className="flex items-start gap-4 min-w-0">
            <CoverArtwork src={coverUrl} title={title} category={detail.category} size="detail" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                <span
                  className="px-2 py-0.5 rounded-full text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--nd-accent-soft)',
                    color: 'var(--nd-accent)',
                  }}
                >
                  {getCategoryLabel(detail.category)}
                </span>
                {year && (
                  <span className="text-xs" style={{ color: 'var(--nd-text-subtle)' }}>
                    {year}
                  </span>
                )}
                {typeof detail.rating === 'number' && Number.isFinite(detail.rating) && (
                  <span
                    className="inline-flex items-center gap-1 text-xs font-medium"
                    style={{ color: 'var(--nd-amber)' }}
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                    {detail.rating.toFixed(1)}
                    {typeof detail.rating_count === 'number' ? ` (${detail.rating_count})` : ''}
                  </span>
                )}
              </div>

              <h2
                className="nd-editorial text-xl font-bold m-0 leading-snug break-words"
                style={{ color: 'var(--nd-text)' }}
              >
                {title}
              </h2>
              {detail.orig_title && detail.orig_title !== title && (
                <p className="text-xs m-0 mt-0.5" style={{ color: 'var(--nd-text-subtle)' }}>
                  {detail.orig_title}
                </p>
              )}
              {creators.length > 0 && (
                <p className="text-sm m-0 mt-1.5" style={{ color: 'var(--nd-text-muted)' }}>
                  {creators.join(' · ')}
                </p>
              )}
              {Array.isArray(detail.genre) && detail.genre.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {detail.genre.slice(0, 6).map((g) => (
                    <span
                      key={g}
                      className="px-2 py-0.5 rounded text-[11px]"
                      style={{
                        backgroundColor: 'var(--nd-surface-muted)',
                        color: 'var(--nd-text-muted)',
                      }}
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close item detail"
            className="p-1.5 rounded-lg cursor-pointer border-0 bg-transparent shrink-0"
            style={{ color: 'var(--nd-text-muted)' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading && (
          <div
            className="flex items-center gap-2 text-xs mb-4 px-3 py-2 rounded-lg"
            style={{
              backgroundColor: 'var(--nd-surface-muted)',
              color: 'var(--nd-text-muted)',
            }}
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Syncing live metadata and current shelf mark from NeoDB…
          </div>
        )}

        {loadError && (
          <div
            className="flex items-center gap-2 text-xs mb-4 px-3 py-2 rounded-lg"
            style={{
              backgroundColor: 'var(--nd-amber-soft)',
              color: 'var(--nd-amber)',
            }}
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {loadError}
          </div>
        )}

        {brief && (
          <div
            className="text-sm leading-relaxed mb-5 p-3.5 rounded-lg"
            style={{
              backgroundColor: 'var(--nd-surface-muted)',
              color: 'var(--nd-text-muted)',
              border: '1px solid var(--nd-border)',
            }}
          >
            {brief}
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="space-y-4 pt-4"
          style={{ borderTop: '1px solid var(--nd-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold m-0" style={{ color: 'var(--nd-text)' }}>
              {existingMark ? 'Update Your NeoDB Mark & Review' : 'Add to Your NeoDB Shelf'}
            </h3>
            <button
              type="button"
              onClick={() => onOpenCriticForItem(detail, existingMark)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer bg-transparent"
              style={{
                color: 'var(--nd-accent)',
                border: '1px solid var(--nd-accent-border)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Draft Review with Critic
            </button>
          </div>

          <div>
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--nd-text-muted)' }}
            >
              Shelf Status
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {NEODB_SHELF_TABS.map((tab) => {
                const active = shelfType === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={saving || deleting}
                    onClick={() => setShelfType(tab.id)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active
                        ? 'var(--nd-accent-soft)'
                        : 'var(--nd-surface-muted)',
                      color: active ? 'var(--nd-accent)' : 'var(--nd-text-muted)',
                      border: active
                        ? '1px solid var(--nd-accent-border)'
                        : '1px solid var(--nd-border)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--nd-text-muted)' }}
            >
              Rating (0–10 NeoDB Scale)
            </span>
            <StarRatingPicker
              value={ratingGrade}
              onChange={setRatingGrade}
              disabled={saving || deleting}
            />
          </div>

          <div>
            <label
              htmlFor="neodb-mark-comment"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--nd-text-muted)' }}
            >
              Comment / Short Review
            </label>
            <textarea
              id="neodb-mark-comment"
              rows={4}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              disabled={saving || deleting}
              placeholder="Write your thoughts, reading notes, or short review…"
              className="nd-input w-full p-3 text-sm resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="neodb-mark-tags"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--nd-text-muted)' }}
              >
                Tags (comma-separated)
              </label>
              <input
                id="neodb-mark-tags"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                disabled={saving || deleting}
                placeholder="sci-fi, classic, favorite"
                className="nd-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="neodb-mark-visibility"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--nd-text-muted)' }}
              >
                Visibility
              </label>
              <select
                id="neodb-mark-visibility"
                value={visibility}
                onChange={(e) => setVisibility(Number(e.target.value) as NeoDbVisibility)}
                disabled={saving || deleting}
                className="nd-input w-full px-3 py-2 text-sm"
              >
                {NEODB_VISIBILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.description}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {saveMessage && (
            <div
              className="flex items-center gap-2 p-3 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--nd-sage-soft)',
                color: 'var(--nd-sage)',
                border: '1px solid color-mix(in srgb, var(--nd-sage) 35%, transparent)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {saveMessage}
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="flex items-center gap-2 p-3 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--nd-coral-soft)',
                color: 'var(--nd-coral)',
                border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              {saveError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div>
              {existingMark && !confirmDelete && (
                <button
                  type="button"
                  disabled={saving || deleting}
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer bg-transparent"
                  style={{
                    color: 'var(--nd-coral)',
                    border: '1px solid color-mix(in srgb, var(--nd-coral) 35%, transparent)',
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Mark
                </button>
              )}
              {existingMark && confirmDelete && (
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDelete}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer border-0"
                    style={{ backgroundColor: 'var(--nd-coral)' }}
                  >
                    {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Confirm Remove
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-2 rounded-lg text-xs cursor-pointer bg-transparent"
                    style={{
                      color: 'var(--nd-text-muted)',
                      border: '1px solid var(--nd-border)',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving || deleting}
                className="px-4 py-2 rounded-lg text-sm cursor-pointer bg-transparent"
                style={{
                  color: 'var(--nd-text-muted)',
                  border: '1px solid var(--nd-border)',
                }}
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer border-0 disabled:opacity-50"
                style={{ backgroundColor: 'var(--nd-accent)' }}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {saving ? 'Saving…' : 'Save Mark'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
