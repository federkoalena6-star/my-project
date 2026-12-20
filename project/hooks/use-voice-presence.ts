'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { PresenceStatus, VoicePresence } from '@/lib/types';

export function useVoicePresence() {
  // заглушка — реальная логика в голосовом контексте
  return null;
}

export async function setMyPresence(
  userId: string,
  patch: { room_id: string | null; mic_on?: boolean; screen_sharing?: boolean }
) {
  await supabase.from('voice_presence').upsert({
    user_id: userId,
    room_id: patch.room_id,
    mic_on: patch.mic_on ?? true,
    screen_sharing: patch.screen_sharing ?? false,
    updated_at: new Date().toISOString(),
  });
}

export async function clearMyPresence(userId: string) {
  await supabase.from('voice_presence').delete().eq('user_id', userId);
}

export function useVoicePresenceRealtime(
  onPresence: (presence: VoicePresence[]) => void
) {
  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('voice_presence')
        .select('*, profile:profiles(*)')
        .gte('updated_at', new Date(Date.now() - 60_000).toISOString());
      onPresence((data as unknown as VoicePresence[]) ?? []);
    }
    load();

    const sub = supabase
      .channel('voice-presence')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'voice_presence' },
        () => load()
      )
      .subscribe();

    const interval = setInterval(load, 30_000);

    return () => {
      supabase.removeChannel(sub);
      clearInterval(interval);
    };
  }, [onPresence]);
}
