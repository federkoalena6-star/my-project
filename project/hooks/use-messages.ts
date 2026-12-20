import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Message, Reaction } from '@/lib/types';

export function useMessages(channelId: string | null, recipientId: string | null) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const channelRef = useRef(channelId);
  const recipientRef = useRef(recipientId);

  channelRef.current = channelId;
  recipientRef.current = recipientId;

  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    setLoading(true);
    setError(null);

    async function load() {
      let query = supabase
        .from('messages')
        .select(
          `*,
          author:profiles!messages_author_id_fkey(*),
          reactions(*)`
        )
        .order('created_at', { ascending: true })
        .limit(200);

      if (channelRef.current) {
        query = query.eq('channel_id', channelRef.current);
      } else if (recipientRef.current) {
        query = query.or(
          `and(author_id.eq.${(await supabase.auth.getUser()).data.user?.id},recipient_id.eq.${recipientRef.current}),and(author_id.eq.${recipientRef.current},recipient_id.eq.${(await supabase.auth.getUser()).data.user?.id})`
        );
      } else {
        setMessages([]);
        setLoading(false);
        return;
      }

      const { data, error: err } = await query;
      if (cancelled) return;
      if (err) {
        setError('Не удалось загрузить сообщения');
        setLoading(false);
        return;
      }
      setMessages((data as unknown as Message[]) ?? []);
      setLoading(false);
    }

    load();

    const realtime = supabase
      .channel(`messages-${channelId ?? recipientId ?? 'none'}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        async (payload) => {
          const row = payload.new as Message;
          const matchesChannel =
            (channelRef.current && row.channel_id === channelRef.current) ||
            (!channelRef.current &&
              recipientRef.current &&
              ((row.author_id === recipientRef.current && row.recipient_id !== null) ||
                row.recipient_id === recipientRef.current));
          if (!matchesChannel) return;

          // дозагружаем профиль автора и реакции
          const { data: full } = await supabase
            .from('messages')
            .select(
              `*,
              author:profiles!messages_author_id_fkey(*),
              reactions(*)`
            )
            .eq('id', row.id)
            .maybeSingle();
          if (cancelled || !full) return;
          setMessages((prev) =>
            prev.some((m) => m.id === row.id)
              ? prev
              : [...prev, full as unknown as Message]
          );
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'reactions' },
        (payload) => {
          const row = payload.new as Reaction;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === row.message_id
                ? { ...m, reactions: [...(m.reactions ?? []), row] }
                : m
            )
          );
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'reactions' },
        (payload) => {
          const old = payload.old as { id?: string };
          if (!old?.id) return;
          setMessages((prev) =>
            prev.map((m) => ({
              ...m,
              reactions: (m.reactions ?? []).filter((r) => r.id !== old.id),
            }))
          );
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(realtime);
    };
  }, [channelId, recipientId]);

  async function sendMessage(input: {
    content: string;
    attachmentUrl?: string | null;
    attachmentName?: string | null;
    attachmentType?: string | null;
    attachmentSize?: number | null;
  }) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Not signed in');

    const row: Record<string, unknown> = {
      author_id: userData.user.id,
      content: input.content,
      attachment_url: input.attachmentUrl ?? null,
      attachment_name: input.attachmentName ?? null,
      attachment_type: input.attachmentType ?? null,
      attachment_size: input.attachmentSize ?? null,
    };
    if (channelId) row.channel_id = channelId;
    if (recipientId) row.recipient_id = recipientId;

    const { data, error: err } = await supabase
      .from('messages')
      .insert(row)
      .select(
        `*,
        author:profiles!messages_author_id_fkey(*),
        reactions(*)`
      )
      .maybeSingle();

    if (err) throw new Error('Не удалось отправить сообщение');
    const msg = data as unknown as Message;
    setMessages((prev) =>
      prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
    );
    return msg;
  }

  async function toggleReaction(messageId: string, emoji: string) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const existing = messages
      .find((m) => m.id === messageId)
      ?.reactions?.find((r) => r.user_id === userData.user.id && r.emoji === emoji);

    if (existing) {
      await supabase.from('reactions').delete().eq('id', existing.id);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                reactions: (m.reactions ?? []).filter((r) => r.id !== existing.id),
              }
            : m
        )
      );
    } else {
      const { data, error: err } = await supabase
        .from('reactions')
        .insert({ message_id: messageId, emoji })
        .select()
        .maybeSingle();
      if (err || !data) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, reactions: [...(m.reactions ?? []), data as Reaction] }
            : m
        )
      );
    }
  }

  return { messages, loading, error, sendMessage, toggleReaction };
}
