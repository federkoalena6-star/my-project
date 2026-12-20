'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DM, Message, Profile } from '@/lib/types';

export function useDirectMessages(currentUserId: string | undefined, members: Profile[]) {
  const [dms, setDms] = useState<DM[]>([]);

  const load = useCallback(async () => {
    if (!currentUserId) return;
    const { data } = await supabase
      .from('messages')
      .select('*')
      .or(`author_id.eq.${currentUserId},recipient_id.eq.${currentUserId}`)
      .not('recipient_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(200);

    if (!data) {
      setDms([]);
      return;
    }

    const map = new Map<string, Message>();
    for (const m of data as Message[]) {
      const other = m.author_id === currentUserId ? m.recipient_id : m.author_id;
      if (!other) continue;
      if (!map.has(other)) map.set(other, m);
    }

    const list: DM[] = [];
    for (const userId of Array.from(map.keys())) {
      const last = map.get(userId)!;
      const user = members.find((p) => p.id === userId);
      if (user) list.push({ user, last_message: last, last_message_at: last?.created_at ?? null });
    }
    list.sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''));
    setDms(list);
  }, [currentUserId, members]);

  useEffect(() => {
    load();

    const sub = supabase
      .channel('dm-list')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        () => load()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [load]);

  return dms;
}
