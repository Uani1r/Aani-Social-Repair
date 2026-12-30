import React from 'react';
import { AtSign, Send, Sticker, X } from 'lucide-react';
import { useTranslation } from '@/i18n';

import type { CommentWithDetails } from '../../lib/interactions';
import type { MentionQuery } from '../../lib/mentions';
import type { CommentComposerProfile, MentionCandidate } from './types';
import { displayName } from '../../lib/types';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import CommentMediaPicker from './CommentMediaPicker';
import CommentMediaPreview from './CommentMediaPreview';
import CommentMentionSuggestions from './CommentMentionSuggestions';

interface CommentComposerProps {
  content: string;
  replyingTo: CommentWithDetails | null;
  currentUser: CommentComposerProfile;
  selectedImage: File | null;
  previewUrl: string | null;
  submitting: boolean;
  showStickerPicker: boolean;
  mentionQuery: MentionQuery | null;
  mentionSuggestions: MentionCandidate[];
  mentionIndex: number;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onSubmit: React.FormEventHandler<HTMLFormElement>;
  onContentChange: React.ChangeEventHandler<HTMLTextAreaElement>;
  onKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement>;
  onCancelReply: () => void;
  onRemoveImage: () => void;
  onMentionSelect: (person: MentionCandidate) => void;
  onInsertMention: () => void;
  onToggleStickerPicker: () => void;
  onInsertSticker: (sticker: string) => void;
  onSelectImage: (file: File) => void;
}

const stickers = ['❤️', '🥰', '😂', '👏', '🙏', '✨', '🌷', '🤍', '🫶', '🎉'];

const CommentComposer: React.FC<CommentComposerProps> = ({
  content,
  replyingTo,
  selectedImage,
  previewUrl,
  submitting,
  showStickerPicker,
  mentionQuery,
  mentionSuggestions,
  mentionIndex,
  textareaRef,
  onSubmit,
  onContentChange,
  onKeyDown,
  onCancelReply,
  onRemoveImage,
  onMentionSelect,
  onInsertMention,
  onToggleStickerPicker,
  onInsertSticker,
  onSelectImage,
}) => {
  const { t } = useTranslation();

  return (
  <footer
    className="comments-composer-footer shrink-0 space-y-2"
    style={{
      paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
    }}
  >
    {replyingTo && (
      <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1" data-name-row="true">
          <span className="shrink-0">{t('comments.replyingToLabel')}</span>
          <span
            className={`${(replyingTo.profiles as { is_verified?: boolean } | null | undefined)?.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
            data-name-row="true"
          >
            <FitSingleLineName
              text={displayName(replyingTo.profiles)}
              className={`min-w-0 max-w-full${(replyingTo.profiles as { is_verified?: boolean } | null | undefined)?.is_verified === true ? ' user-identity-name' : ''}`}
              contentClassName="text-xs text-pink-400"
              keepBadgeInline={(replyingTo.profiles as { is_verified?: boolean } | null | undefined)?.is_verified === true}
            >
              {displayName(replyingTo.profiles)}
            </FitSingleLineName>
            {(replyingTo.profiles as { is_verified?: boolean } | null | undefined)?.is_verified === true ? (
              <span className="user-identity-badge">
                <VerifiedBadge />
              </span>
            ) : null}
          </span>
        </span>

        <button
          type="button"
          onClick={onCancelReply}
          className="text-zinc-400 hover:text-white"
          aria-label={t('comments.cancelReplyAria')}
        >
          <X size={14} />
        </button>
      </div>
    )}

    {previewUrl && (
      <CommentMediaPreview previewUrl={previewUrl} onRemove={onRemoveImage} />
    )}

    <form className="flex items-center gap-2.5" onSubmit={onSubmit}>
      {/* زر الإرسال في أقصى اليمين (مكان صورة الملف الشخصي السابقة):
          طائرة ورقية بأسلوب تليجرام، ويبقى ظاهراً دائماً لكنه معطل
          حين لا يوجد نص أو صورة للإرسال. */}
      <button
        type="submit"
        disabled={submitting || (!content.trim() && !selectedImage)}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-pink-600 text-white transition hover:bg-pink-500 disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={t('comments.publishCommentAria')}
      >
        <Send size={20} className="-rotate-45" />
      </button>

      <div className="comments-composer-pill relative flex min-w-0 flex-1 items-center px-3 py-2.5">
        {mentionQuery && mentionSuggestions.length > 0 && (
          <CommentMentionSuggestions
            suggestions={mentionSuggestions}
            selectedIndex={mentionIndex}
            onSelect={onMentionSelect}
          />
        )}

        {showStickerPicker && (
          <div
            className="absolute bottom-full left-0 z-20 mb-3 grid grid-cols-5 gap-1 rounded-2xl border border-zinc-700 bg-zinc-900 p-2 shadow-xl"
            role="group"
            aria-label={t('comments.selectStickerAria')}
          >
            {stickers.map((sticker) => (
              <button
                key={sticker}
                type="button"
                onClick={() => onInsertSticker(sticker)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-xl hover:bg-zinc-800"
                aria-label={t('comments.addStickerAria', { sticker })}
              >
                {sticker}
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={content}
          onChange={onContentChange}
          onKeyDown={onKeyDown}
          placeholder={replyingTo ? t('comments.replyPlaceholder') : t('comments.composerPlaceholder')}
          maxLength={2000}
          className="max-h-32 min-h-7 flex-1 resize-none bg-transparent px-1 text-right text-sm leading-7 text-zinc-100 placeholder-zinc-400 focus:outline-none"
          dir="rtl"
          aria-label={replyingTo ? t('comments.replyInputAria') : t('comments.commentInputAria')}
        />

        <div className="mr-1 flex shrink-0 items-center gap-2 text-zinc-300">
          <button
            type="button"
            onClick={onInsertMention}
            className="rounded-full p-1.5 transition hover:bg-zinc-700 hover:text-white"
            title={t('comments.mentionTitle')}
            aria-label={t('comments.addMentionAria')}
          >
            <AtSign size={22} strokeWidth={2.4} />
          </button>

          <button
            type="button"
            onClick={onToggleStickerPicker}
            className="rounded-full p-1.5 transition hover:bg-zinc-700 hover:text-white"
            title={t('comments.stickersTitle')}
            aria-label={t('comments.selectStickerAria')}
            aria-expanded={showStickerPicker}
          >
            <Sticker size={22} strokeWidth={2.3} />
          </button>

          <CommentMediaPicker onSelectImage={onSelectImage} />
        </div>
      </div>
    </form>
  </footer>
  );
};

export default CommentComposer;
