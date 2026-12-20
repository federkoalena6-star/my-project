/*
# Realtime: мгновенные обновления сообщений, реакций и голосового присутствия

1. Изменения
- Добавляем таблицы `messages`, `reactions`, `voice_presence`, `profiles` в публикацию supabase_realtime,
  чтобы клиенты получали события INSERT/UPDATE/DELETE по WebSocket без перезагрузки.

2. Безопасность
- Postgres RLS проверяется для каждого события Realtime: пользователь получит только те строки,
  которые ему разрешено читать (личные сообщения — только участники переписки).
*/

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'reactions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.reactions;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'voice_presence') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_presence;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'profiles') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;
