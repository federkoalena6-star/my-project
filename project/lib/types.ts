export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  status: PresenceStatus;
  last_seen: string;
}

export interface Space {
  id: string;
  name: string;
  invite_code: string;
  owner_id: string;
  created_at: string;
}

export interface SpaceMember {
  id: string;
  space_id: string;
  user_id: string;
  role: 'owner' | 'member';
  joined_at: string;
}

export interface Channel {
  id: string;
  space_id: string;
  name: string;
  type: 'text' | 'voice';
  position: number;
  created_by: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  channel_id: string | null;
  recipient_id: string | null;
  author_id: string;
  content: string;
  attachment_url: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  attachment_size: number | null;
  created_at: string;
  author?: Profile;
  reactions?: Reaction[];
}

export interface Reaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface VoicePresence {
  user_id: string;
  room_id: string | null;
  mic_on: boolean;
  screen_sharing: boolean;
  updated_at: string;
  profile?: Profile;
}

export interface DM {
  user: Profile;
  last_message: Message | null;
  last_message_at: string | null;
}
