export type MentionCandidate = {
  id: string;
  username: string | null;
  full_name: string | null;
  display_name?: string | null;
  avatar_url: string | null;
  is_verified?: boolean;
};

export type CommentComposerProfile = {
  full_name: string;
  display_name?: string | null;
  username: string;
  avatar_url: string | null;
  is_verified?: boolean;
} | null;
