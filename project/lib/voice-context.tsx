'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
  RemoteTrackPublication,
  RemoteVideoTrack,
  ConnectionState,
} from 'livekit-client';
import { supabase } from '@/lib/supabase';
import { VoicePresence } from '@/lib/types';

export interface RemoteScreen {
  participantIdentity: string;
  name: string;
  videoTrack: RemoteVideoTrack | null;
}

interface VoiceContextValue {
  // состояние
  activeRoomId: string | null;
  connectionState: 'disconnected' | 'connecting' | 'connected';
  micEnabled: boolean;
  deafened: boolean;
  screenSharing: boolean;
  remoteScreen: RemoteScreen | null;
  screenShareError: string | null;
  presence: VoicePresence[];
  error: string | null;

  // действия
  joinRoom: (roomId: string, roomName: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleDeafen: () => Promise<void>;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
}

const VoiceContext = createContext<VoiceContextValue | undefined>(undefined);

export function VoiceProvider({ children }: { children: React.ReactNode }) {
  const roomRef = useRef<Room | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<
    'disconnected' | 'connecting' | 'connected'
  >('disconnected');
  const [micEnabled, setMicEnabled] = useState(true);
  const [deafened, setDeafened] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [remoteScreen, setRemoteScreen] = useState<RemoteScreen | null>(null);
  const [screenShareError, setScreenShareError] = useState<string | null>(null);
  const [presence, setPresence] = useState<VoicePresence[]>([]);
  const [error, setError] = useState<string | null>(null);

  // подписка на голосовое присутствие
  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('voice_presence')
        .select('*, profile:profiles(*)')
        .gte('updated_at', new Date(Date.now() - 120_000).toISOString());
      if (data) setPresence(data as unknown as VoicePresence[]);
    }
    load();
    const interval = setInterval(load, 15_000);

    const sub = supabase
      .channel('voice-presence-ctx')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'voice_presence' },
        () => load()
      )
      .subscribe();

    return () => {
      clearInterval(interval);
      supabase.removeChannel(sub);
    };
  }, []);

  async function joinRoom(roomId: string, roomName: string) {
    if (roomRef.current && activeRoomId === roomId) return;
    await leaveRoomInternal();
    setError(null);
    setConnectionState('connecting');

    try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error('Нет активной сессии');

        const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
        const res = await fetch(`${url}/functions/v1/livekit-token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ room: roomName }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? 'Не удалось получить токен голосовой комнаты');
        }
        const { token: jwt } = await res.json();
        if (!jwt) throw new Error('Пустой токен голосовой комнаты');

        const wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL;
        if (!wsUrl) throw new Error('Голосовые комнаты ещё не настроены');

        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
        });

        room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
          if (track.kind === Track.Kind.Video && pub.trackName === 'screen') {
            setRemoteScreen({
              participantIdentity: participant.identity,
              name: participant.name ?? participant.identity,
              videoTrack: track as RemoteVideoTrack,
            });
          }
        });

        room.on(RoomEvent.TrackUnsubscribed, (track, _pub, participant) => {
          if (track.kind === Track.Kind.Video) {
            setRemoteScreen((cur) =>
              cur?.participantIdentity === participant.identity ? null : cur
            );
          }
        });

        room.on(RoomEvent.LocalTrackPublished, (pub) => {
          if (pub.source === Track.Source.ScreenShare) {
            setScreenSharing(true);
          }
        });

        room.on(RoomEvent.LocalTrackUnpublished, (pub) => {
          if (pub.source === Track.Source.ScreenShare) {
            setScreenSharing(false);
          }
        });

        room.on(RoomEvent.Disconnected, () => {
          setConnectionState('disconnected');
          setActiveRoomId(null);
          setScreenSharing(false);
          setRemoteScreen(null);
        });

        roomRef.current = room;
        await room.connect(wsUrl, jwt);
        await room.localParticipant.setMicrophoneEnabled(true);
        setMicEnabled(true);
        setConnectionState('connected');
        setActiveRoomId(roomId);

        const { data: userData } = await supabase.auth.getUser();
        if (userData.user) {
          await supabase.from('voice_presence').upsert({
            user_id: userData.user.id,
            room_id: roomId,
            mic_on: true,
            screen_sharing: false,
            updated_at: new Date().toISOString(),
          });
        }

        room.remoteParticipants.forEach((p) => {
          p.trackPublications.forEach((pub) => {
            if (pub.track?.kind === Track.Kind.Video && pub.trackName === 'screen') {
              setRemoteScreen({
                participantIdentity: p.identity,
                name: p.name ?? p.identity,
                videoTrack: (pub.track as RemoteVideoTrack) ?? null,
              });
            }
          });
        });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Не удалось подключиться к голосовой комнате'
        );
        setConnectionState('disconnected');
        setActiveRoomId(null);
      }
  }

  async function leaveRoomInternal() {
    const room = roomRef.current;
    if (room) {
      try {
        await room.disconnect();
      } catch {
        // ignore
      }
    }
    roomRef.current = null;
    setConnectionState('disconnected');
    setActiveRoomId(null);
    setScreenSharing(false);
    setRemoteScreen(null);

    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      await supabase.from('voice_presence').delete().eq('user_id', userData.user.id);
    }
  }

  async function leaveRoom() {
    await leaveRoomInternal();
  }

  async function toggleMic() {
    const room = roomRef.current;
    if (!room) return;
    const next = !micEnabled;
    await room.localParticipant.setMicrophoneEnabled(next);
    setMicEnabled(next);
    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      await supabase
        .from('voice_presence')
        .upsert({
          user_id: userData.user.id,
          room_id: activeRoomId,
          mic_on: next,
          screen_sharing: screenSharing,
          updated_at: new Date().toISOString(),
        });
    }
  }

  async function toggleDeafen() {
    const room = roomRef.current;
    if (!room) return;
    const next = !deafened;
    room.remoteParticipants.forEach((p) => {
      p.trackPublications.forEach((pub) => {
        if (pub.track?.kind === Track.Kind.Audio) {
          pub.track.mediaStreamTrack.enabled = !next;
        }
      });
    });
    setDeafened(next);
  }

  async function startScreenShare() {
    const room = roomRef.current;
    if (!room) {
      setScreenShareError('Сначала подключитесь к голосовой комнате');
      return;
    }
    setScreenShareError(null);
    try {
      await room.localParticipant.setScreenShareEnabled(true, {
        audio: true, // звук демонстрируемой вкладки
        video: true,
      });
      setScreenSharing(true);
      await supabase
        .from('voice_presence')
        .upsert({
          user_id: (await supabase.auth.getUser()).data.user!.id,
          room_id: activeRoomId,
          mic_on: micEnabled,
          screen_sharing: true,
          updated_at: new Date().toISOString(),
        });
    } catch (err) {
      setScreenShareError(
        err instanceof Error
          ? 'Браузер отклонил демонстрацию экрана. Разрешите доступ и попробуйте снова.'
          : 'Не удалось начать демонстрацию экрана'
      );
    }
  }

  async function stopScreenShare() {
    const room = roomRef.current;
    if (!room) return;
    await room.localParticipant.setScreenShareEnabled(false);
    setScreenSharing(false);
    await supabase
      .from('voice_presence')
      .upsert({
        user_id: (await supabase.auth.getUser()).data.user!.id,
        room_id: activeRoomId,
        mic_on: micEnabled,
        screen_sharing: false,
        updated_at: new Date().toISOString(),
      });
  }

  const value = useMemo(
    () => ({
      activeRoomId,
      connectionState,
      micEnabled,
      deafened,
      screenSharing,
      remoteScreen,
      screenShareError,
      presence,
      error,
      joinRoom,
      leaveRoom,
      toggleMic,
      toggleDeafen,
      startScreenShare,
      stopScreenShare,
    }),
    [
      activeRoomId,
      connectionState,
      micEnabled,
      deafened,
      screenSharing,
      remoteScreen,
      screenShareError,
      presence,
      error,
    ]
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice() {
  const ctx = useContext(VoiceContext);
  if (!ctx) throw new Error('useVoice must be used within VoiceProvider');
  return ctx;
}
