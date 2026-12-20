/*
# FRIENDSPACE: базовая схема (профили, пространства, каналы, сообщения, реакции, голос)

1. Новые таблицы
- `profiles` — профили пользователей (имя, аватар, статус, время активности). Связан с auth.users.
- `spaces` — пространства (одно на компанию друзей), имя + код приглашения.
- `space_members` — участники пространств с ролью (owner/member).
- `channels` — каналы: текстовые и голосовые (type: 'text' | 'voice').
- `messages` — сообщения: в канале (channel_id) или личные (recipient_id), с вложением (файл).
- `reactions` — реакции-эмодзи на сообщениях (уникальность: сообщение+пользователь+эмодзи).
- `voice_presence` — текущее присутствие в голосовых комнатах (кто где, микрофон, экран).

2. Триггер
- `handle_new_user` — при регистрации автоматически создаёт профиль пользователя.

3. Хранилище файлов
- Публичный bucket `attachments` для картинок, файлов и аватаров.

4. Безопасность (RLS)
- RLS включён на всех таблицах. Доступ только для `authenticated` (закрытый доступ).
- Профили: читать могут все участники, редактировать — только свой.
- Сообщения: в каналах читают все участники; личные — только отправитель и получатель.
- Реакции и presence: создание/изменение только своих строк.
- Выданы GRANT для authenticated (и service_role для служебных задач).
*/

-- ---------- profiles ----------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE NOT NULL,
  display_name text NOT NULL,
  avatar_url text,
  status text NOT NULL DEFAULT 'offline' CHECK (status IN ('online','idle','dnd','offline')),
  last_seen timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT
TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE
TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- ---------- spaces ----------
CREATE TABLE IF NOT EXISTS public.spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  invite_code text UNIQUE NOT NULL DEFAULT substr(replace(gen_random_uuid()::text,'-',''),1,8),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "spaces_select" ON public.spaces;
CREATE POLICY "spaces_select" ON public.spaces FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "spaces_insert_own" ON public.spaces;
CREATE POLICY "spaces_insert_own" ON public.spaces FOR INSERT
TO authenticated WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "spaces_update_owner" ON public.spaces;
CREATE POLICY "spaces_update_owner" ON public.spaces FOR UPDATE
TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- ---------- space_members ----------
CREATE TABLE IF NOT EXISTS public.space_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (space_id, user_id)
);

ALTER TABLE public.space_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "space_members_select" ON public.space_members;
CREATE POLICY "space_members_select" ON public.space_members FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "space_members_insert_self" ON public.space_members;
CREATE POLICY "space_members_insert_self" ON public.space_members FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "space_members_leave" ON public.space_members;
CREATE POLICY "space_members_leave" ON public.space_members FOR DELETE
TO authenticated USING (auth.uid() = user_id);

-- ---------- channels ----------
CREATE TABLE IF NOT EXISTS public.channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL DEFAULT 'text' CHECK (type IN ('text','voice')),
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "channels_select" ON public.channels;
CREATE POLICY "channels_select" ON public.channels FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "channels_insert_member" ON public.channels;
CREATE POLICY "channels_insert_member" ON public.channels FOR INSERT
TO authenticated WITH CHECK (auth.uid() = created_by);

-- ---------- messages ----------
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  author_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  attachment_url text,
  attachment_name text,
  attachment_type text,
  attachment_size integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (channel_id IS NOT NULL OR recipient_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS messages_channel_created_idx ON public.messages (channel_id, created_at);
CREATE INDEX IF NOT EXISTS messages_author_idx ON public.messages (author_id, created_at);
CREATE INDEX IF NOT EXISTS messages_recipient_idx ON public.messages (recipient_id, created_at);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select" ON public.messages;
CREATE POLICY "messages_select" ON public.messages FOR SELECT
TO authenticated USING (
  channel_id IS NOT NULL
  OR author_id = auth.uid()
  OR recipient_id = auth.uid()
);

DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;
CREATE POLICY "messages_insert_own" ON public.messages FOR INSERT
TO authenticated WITH CHECK (
  auth.uid() = author_id
  AND (
    channel_id IS NOT NULL
    OR (recipient_id IS NOT NULL AND recipient_id <> auth.uid())
  )
);

DROP POLICY IF EXISTS "messages_delete_own" ON public.messages;
CREATE POLICY "messages_delete_own" ON public.messages FOR DELETE
TO authenticated USING (auth.uid() = author_id);

-- ---------- reactions ----------
CREATE TABLE IF NOT EXISTS public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS reactions_message_idx ON public.reactions (message_id);

ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reactions_select" ON public.reactions;
CREATE POLICY "reactions_select" ON public.reactions FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "reactions_insert_own" ON public.reactions;
CREATE POLICY "reactions_insert_own" ON public.reactions FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "reactions_delete_own" ON public.reactions;
CREATE POLICY "reactions_delete_own" ON public.reactions FOR DELETE
TO authenticated USING (auth.uid() = user_id);

-- ---------- voice_presence ----------
CREATE TABLE IF NOT EXISTS public.voice_presence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  room_id uuid REFERENCES public.channels(id) ON DELETE SET NULL,
  mic_on boolean NOT NULL DEFAULT true,
  screen_sharing boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.voice_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "voice_presence_select" ON public.voice_presence;
CREATE POLICY "voice_presence_select" ON public.voice_presence FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "voice_presence_insert_own" ON public.voice_presence;
CREATE POLICY "voice_presence_insert_own" ON public.voice_presence FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "voice_presence_update_own" ON public.voice_presence;
CREATE POLICY "voice_presence_update_own" ON public.voice_presence FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "voice_presence_delete_own" ON public.voice_presence;
CREATE POLICY "voice_presence_delete_own" ON public.voice_presence FOR DELETE
TO authenticated USING (auth.uid() = user_id);

-- ---------- trigger: профиль при регистрации ----------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, display_name, status, last_seen)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'username', split_part(new.email,'@',1)) || '_' || substr(new.id::text,1,4),
    COALESCE(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)),
    'online',
    now()
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------- grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.spaces TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.space_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channels TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.voice_presence TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.spaces TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.space_members TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channels TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.messages TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reactions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.voice_presence TO service_role;

-- ---------- storage bucket ----------
INSERT INTO storage.buckets (id, name, public)
VALUES ('attachments', 'attachments', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "attachments_read" ON storage.objects;
CREATE POLICY "attachments_read" ON storage.objects FOR SELECT
TO authenticated, anon
USING (bucket_id = 'attachments');

DROP POLICY IF EXISTS "attachments_upload" ON storage.objects;
CREATE POLICY "attachments_upload" ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'attachments');

DROP POLICY IF EXISTS "attachments_update_own" ON storage.objects;
CREATE POLICY "attachments_update_own" ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'attachments' AND auth.uid() = owner)
WITH CHECK (bucket_id = 'attachments' AND auth.uid() = owner);

DROP POLICY IF EXISTS "attachments_delete_own" ON storage.objects;
CREATE POLICY "attachments_delete_own" ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'attachments' AND auth.uid() = owner);
