'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Channel, Profile, Space, SpaceMember } from '@/lib/types';

export function useSpaceData() {
  const [space, setSpace] = useState<Space | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [members, setMembers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [noSpace, setNoSpace] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }

    // мои участия
    const { data: myMemberships, error: memErr } = await supabase
      .from('space_members')
      .select('*, space:spaces(*)')
      .eq('user_id', userData.user.id);

    if (memErr || !myMemberships || myMemberships.length === 0) {
      setNoSpace(true);
      setSpace(null);
      setChannels([]);
      setMembers([]);
      setLoading(false);
      return;
    }

    const first = myMemberships[0] as unknown as {
      space: Space;
    };
    setNoSpace(false);
    setSpace(first.space);

    const [channelsRes, membersRes] = await Promise.all([
      supabase
        .from('channels')
        .select('*')
        .eq('space_id', first.space.id)
        .order('position', { ascending: true }),
      supabase
        .from('space_members')
        .select('profile:profiles(*)')
        .eq('space_id', first.space.id),
    ]);

    if (!channelsRes.error) setChannels((channelsRes.data as Channel[]) ?? []);
    if (!membersRes.error) {
      setMembers(
        (membersRes.data as unknown as { profile: Profile }[])
          ?.map((m) => m.profile)
          .filter(Boolean) ?? []
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function createSpace(name: string) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Not signed in');
    const { data, error } = await supabase
      .from('spaces')
      .insert({ name, owner_id: userData.user.id })
      .select()
      .maybeSingle();
    if (error) throw error;
    await supabase
      .from('space_members')
      .insert({ space_id: data!.id, user_id: userData.user.id, role: 'owner' });

    // каналы по умолчанию
    await supabase.from('channels').insert([
      { space_id: data!.id, name: 'общий', type: 'text', position: 0, created_by: userData.user.id },
      { space_id: data!.id, name: 'флудилка', type: 'text', position: 1, created_by: userData.user.id },
      { space_id: data!.id, name: 'Голосовая', type: 'voice', position: 2, created_by: userData.user.id },
      { space_id: data!.id, name: 'Кино-вечер', type: 'voice', position: 3, created_by: userData.user.id },
    ]);

    await load();
    return data as Space;
  }

  async function joinSpace(code: string) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Not signed in');
    const { data: found } = await supabase
      .from('spaces')
      .select('id')
      .eq('invite_code', code.trim().toUpperCase())
      .maybeSingle();
    if (!found) throw new Error('Пространство с таким кодом не найдено');
    const { error } = await supabase
      .from('space_members')
      .insert({ space_id: found.id, user_id: userData.user.id });
    if (error) throw error;
    await load();
  }

  async function createChannel(name: string, type: 'text' | 'voice') {
    if (!space) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data, error } = await supabase
      .from('channels')
      .insert({
        space_id: space.id,
        name,
        type,
        position: channels.length,
        created_by: userData.user.id,
      })
      .select()
      .maybeSingle();
    if (error) throw error;
    setChannels((prev) => [...prev, data as Channel]);
    return data as Channel;
  }

  return { space, channels, members, loading, noSpace, load, createSpace, joinSpace, createChannel };
}

export function inviteLink(code: string): string {
  if (typeof window === 'undefined') return code;
  return `${window.location.origin}/join/${code}`;
}
