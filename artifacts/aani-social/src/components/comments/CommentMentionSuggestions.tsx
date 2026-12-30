import React from 'react';

import UserIdentity from '../UserIdentity';
import ProfileAvatar from '@/components/ProfileAvatar';
import type { MentionCandidate } from './types';
import { displayName } from '../../lib/types';
import { useTranslation } from '@/i18n';

interface CommentMentionSuggestionsProps {
  suggestions: MentionCandidate[];
  selectedIndex: number;
  onSelect: (person: MentionCandidate) => void;
}

const CommentMentionSuggestions: React.FC<CommentMentionSuggestionsProps> = ({
  suggestions,
  selectedIndex,
  onSelect,
}) => {
  const { t } = useTranslation();
  if (suggestions.length === 0) return null;

  return (
    <div
      className="absolute bottom-full right-0 z-30 mb-3 max-h-64 w-64 max-w-[82vw] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-1 shadow-xl"
      role="listbox"
      aria-label={t('ui.mentionSuggestionsAria')}
    >
      {suggestions.map((person, index) => (
        <button
          key={person.id}
          type="button"
          role="option"
          aria-selected={index === selectedIndex}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(person)}
          className={`flex w-full items-center gap-4 rounded-xl px-2 py-1.5 text-right text-xs transition ${
            index === selectedIndex ? 'bg-zinc-800' : 'hover:bg-zinc-800/70'
          }`}
        >
          <ProfileAvatar src={person.avatar_url} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />

          <UserIdentity
            name={displayName(person)}
            username={person.username}
            verified={person.is_verified === true}
            className="min-w-0 flex-1"
            nameClassName="font-bold text-white"
            usernameClassName="text-[10px] text-zinc-500"
          />
        </button>
      ))}
    </div>
  );
};

export default CommentMentionSuggestions;
