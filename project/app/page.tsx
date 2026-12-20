'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Hash,
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  MonitorUp,
  PhoneOff,
  Plus,
  User,
  Users,
  Settings,
  Send,
  Paperclip,
  Smile,
  Loader2,
  X,
  Download,
  Maximize2,
  LogOut,
  Copy,
  Check,
  Radio,
  Volume2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth-context';
import { VoiceProvider, useVoice } from '@/lib/voice-context';
import { uploadAttachment } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import { useMessages } from '@/hooks/use-messages';
import { useSpaceData, inviteLink } from '@/hooks/use-space-data';
import { useDirectMessages } from '@/hooks/use-direct-messages';
import { Channel, DM, Message, PresenceStatus, Profile, Space } from '@/lib/types';
import { cn } from '@/lib/utils';

const STATUS_META: Record<PresenceStatus, { label: string; dot: string }> = {
  online: { label: 'В сети', dot: 'bg-emerald-400' },
  idle: { label: 'Отошёл', dot: 'bg-amber-400' },
  dnd: { label: 'Не беспокоить', dot: 'bg-rose-400' },
  offline: { label: 'Не в сети', dot: 'bg-zinc-500' },
};

const QUICK_EMOJI = ['👍', '😂', '🔥', '❤️', '😮', '🎉', '😢', '🤔'];
const EMOJI_PALETTE = [
  '😀','😂','🥹','😍','😎','🤩','🥳','😴',
  '👍','👎','👏','🙏','💪','🤝','👌','🫡',
  '❤️','🔥','⭐','🎉','🎮','🍿','☕','🍕',
  '😢','😡','😱','🤯','🤗','🫠','😴','🤔',
];

type Selection =
  | { kind: 'channel'; channel: Channel }
  | { kind: 'dm'; user: Profile };

export default function AppPage() {
  const router = useRouter();
  const { user, profile, loading: authLoading, signOut, refreshProfile } = useAuth();
  const { space, channels, members, loading, noSpace, createSpace, joinSpace, createChannel } = useSpaceData();
  const dms = useDirectMessages(user?.id, members);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [showMembers, setShowMembers] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.replace('/login');
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!selection && channels.length > 0) {
      const firstText = channels.find((c) => c.type === 'text');
      if (firstText) setSelection({ kind: 'channel', channel: firstText });
    }
  }, [channels, selection]);

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user || !profile) return null;

  if (noSpace) {
    return <Onboarding onCreate={createSpace} onJoin={joinSpace} />;
  }

  return (
    <VoiceProvider>
    <div className="h-screen flex bg-background text-foreground overflow-hidden">
      {/* левая колонка */}
      <Sidebar
        spaceName={space?.name ?? ''}
        inviteCode={space?.invite_code ?? ''}
        channels={channels}
        dms={dms}
        members={members}
        selection={selection}
        onSelect={setSelection}
        onCreateChannel={createChannel}
        profile={profile}
        onSignOut={signOut}
      />

      {/* центр */}
      <main className="flex-1 flex flex-col min-w-0">
        {selection?.kind === 'channel' && (
          <ChannelView
            key={selection.channel.id}
            channel={selection.channel}
            members={members}
            onToggleMembers={() => setShowMembers((v) => !v)}
          />
        )}
        {selection?.kind === 'dm' && (
          <DMView
            key={selection.user.id}
            partner={selection.user}
            onBack={() => setSelection(null)}
          />
        )}
        {!selection && (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            Выберите канал слева
          </div>
        )}
      </main>

      {showMembers && selection?.kind === 'channel' && (
        <MemberList members={members} onClose={() => setShowMembers(false)} />
      )}

      <VoiceDock selection={selection} />
    </div>
    </VoiceProvider>
  );
}

/* ---------------- Голосовая панель (снизу) ---------------- */

function VoiceDock({ selection }: { selection: Selection | null }) {
  const voice = useVoice();
  const [fullPreview, setFullPreview] = useState(false);

  const currentVoiceRoom =
    selection?.kind === 'channel' && selection.channel.type === 'voice'
      ? selection.channel
      : null;

  const connected = voice.connectionState === 'connected';
  const inCurrentVoiceRoom =
    currentVoiceRoom && voice.activeRoomId === currentVoiceRoom.id;

  return (
    <>
      {/* Просмотр чужой трансляции */}
      {voice.remoteScreen && (
        <ScreenViewer
          onFullscreen={() => setFullPreview(true)}
          full={fullPreview}
          onCloseFullscreen={() => setFullPreview(false)}
        />
      )}

      <div className="h-16 shrink-0 bg-panel border-t border-border flex items-center px-4 gap-2">
        {/* статус подключения */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn(
              'w-2 h-2 rounded-full shrink-0',
              voice.connectionState === 'connected'
                ? 'bg-emerald-400 voice-pulse'
                : voice.connectionState === 'connecting'
                ? 'bg-amber-400 animate-pulse'
                : 'bg-zinc-600'
            )}
          />
          <span className="text-xs text-muted-foreground truncate">
            {voice.connectionState === 'connected'
              ? 'Голос подключён'
              : voice.connectionState === 'connecting'
              ? 'Подключение…'
              : 'Голос выключен'}
          </span>
        </div>

        <div className="flex-1" />

        {voice.error && (
          <span className="text-xs text-destructive truncate max-w-64" title={voice.error}>
            {voice.error}
          </span>
        )}

        {/* кнопки управления */}
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className={cn('h-9 w-9', !voice.micEnabled && connected && 'text-destructive')}
            disabled={!connected}
            onClick={voice.toggleMic}
            title={voice.micEnabled ? 'Выключить микрофон' : 'Включить микрофон'}
          >
            {voice.micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn('h-9 w-9', voice.deafened && connected && 'text-destructive')}
            disabled={!connected}
            onClick={voice.toggleDeafen}
            title={voice.deafened ? 'Включить звук' : 'Выключить звук'}
          >
            {voice.deafened ? <HeadphoneOff className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn('h-9 w-9', voice.screenSharing && 'text-primary')}
            disabled={!connected}
            onClick={voice.screenSharing ? voice.stopScreenShare : voice.startScreenShare}
            title={voice.screenSharing ? 'Остановить демонстрацию' : 'Демонстрация экрана со звуком'}
          >
            <MonitorUp className="w-4 h-4" />
          </Button>
          {connected && (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-destructive"
              onClick={voice.leaveRoom}
              title="Покинуть голосовую комнату"
            >
              <PhoneOff className="w-4 h-4" />
            </Button>
          )}

          {currentVoiceRoom && (
            <Button
              size="sm"
              variant={inCurrentVoiceRoom ? 'secondary' : 'default'}
              disabled={voice.connectionState === 'connecting'}
              onClick={() =>
                inCurrentVoiceRoom
                  ? voice.leaveRoom()
                  : voice.joinRoom(currentVoiceRoom.id, `voice-${currentVoiceRoom.id}`)
              }
            >
              {inCurrentVoiceRoom ? 'Отключиться' : 'Подключиться'}
            </Button>
          )}
        </div>
      </div>

      {voice.screenShareError && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 bg-destructive text-destructive-foreground text-sm px-4 py-2 rounded-lg shadow-lg">
          {voice.screenShareError}
        </div>
      )}
    </>
  );
}

function ScreenViewer({
  onFullscreen,
  full,
  onCloseFullscreen,
}: {
  onFullscreen: () => void;
  full: boolean;
  onCloseFullscreen: () => void;
}) {
  const { remoteScreen } = useVoice();
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const track = remoteScreen?.videoTrack;
    const el = videoRef.current;
    if (!track || !el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [remoteScreen]);

  if (!remoteScreen) return null;

  return (
    <div
      className={cn(
        'bg-black/95 flex items-center justify-center relative',
        full ? 'fixed inset-0 z-50' : 'fixed top-14 bottom-16 left-64 right-0 z-40'
      )}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={full ? 'w-full h-full object-contain' : 'w-full h-full object-contain'}
      />
      <div className="absolute top-3 left-3 flex items-center gap-2 bg-black/60 rounded-lg px-3 py-1.5">
        <Radio className="w-4 h-4 text-primary" />
        <span className="text-sm text-white">Экран: {remoteScreen.name}</span>
      </div>
      <div className="absolute top-3 right-3 flex gap-2">
        <Button variant="secondary" size="icon" onClick={full ? onCloseFullscreen : onFullscreen} title="Полный экран">
          <Maximize2 className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

/* ---------------- Боковая панель ---------------- */

function Sidebar({
  spaceName,
  inviteCode,
  channels,
  dms,
  members,
  selection,
  onSelect,
  onCreateChannel,
  profile,
  onSignOut,
}: {
  spaceName: string;
  inviteCode: string;
  channels: Channel[];
  dms: DM[];
  members: Profile[];
  selection: Selection | null;
  onSelect: (s: Selection) => void;
  onCreateChannel: (name: string, type: 'text' | 'voice') => Promise<Channel | undefined>;
  profile: Profile;
  onSignOut: () => void;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState<'text' | 'voice'>('text');

  const textChannels = channels.filter((c) => c.type === 'text');
  const voiceChannels = channels.filter((c) => c.type === 'voice');

  async function copyInvite() {
    await navigator.clipboard.writeText(inviteLink(inviteCode));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <aside className="w-64 shrink-0 bg-panel border-r border-border flex flex-col">
      <div className="h-14 px-4 flex items-center justify-between border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4 text-primary" />
          </div>
          <span className="font-semibold truncate">{spaceName || 'FRIENDSPACE'}</span>
        </div>
        <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Пригласить друзей">
              <Plus className="w-4 h-4" />
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-card">
            <DialogHeader>
              <DialogTitle>Пригласить друзей</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Отправьте другу эту ссылку — по ней он присоединится к пространству.
            </p>
            <div className="flex items-center gap-2">
              <Input readOnly value={inviteLink(inviteCode)} className="bg-secondary/50 text-xs" />
              <Button size="icon" variant="secondary" onClick={copyInvite} title="Скопировать">
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Код приглашения: <span className="font-mono text-foreground">{inviteCode}</span></p>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
        <ChannelGroup
          label="Текстовые каналы"
          icon={<Hash className="w-4 h-4" />}
          channels={textChannels}
          activeId={selection?.kind === 'channel' ? selection.channel.id : undefined}
          onSelect={(c) => onSelect({ kind: 'channel', channel: c })}
        />
        <VoiceChannelGroup
          channels={voiceChannels}
          activeTextId={selection?.kind === 'channel' ? selection.channel.id : undefined}
          onSelectText={(c) => onSelect({ kind: 'channel', channel: c })}
        />

        <div>
          <div className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
            Личные сообщения
          </div>
          {dms.length === 0 && (
            <p className="px-2 py-1 text-xs text-muted-foreground">Пока нет переписок</p>
          )}
          {dms.map((dm) => (
            <button
              key={dm.user.id}
              onClick={() => onSelect({ kind: 'dm', user: dm.user })}
              className={cn(
                'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-secondary/70 transition-colors text-left',
                selection?.kind === 'dm' && selection.user.id === dm.user.id && 'bg-accent'
              )}
            >
              <AvatarWithStatus profile={dm.user} size="sm" />
              <span className="truncate">{dm.user.display_name}</span>
            </button>
          ))}
          {members.length > dms.length && (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              Начните переписку со списка участников канала
            </p>
          )}
        </div>

        <div>
          <button
            onClick={() => setCreateOpen(true)}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-muted-foreground hover:bg-secondary/70 hover:text-foreground transition-colors"
          >
            <Plus className="w-4 h-4" /> Создать канал
          </button>
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-card max-w-sm">
          <DialogHeader>
            <DialogTitle>Новый канал</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-2">
              <Button
                variant={newChannelType === 'text' ? 'default' : 'secondary'}
                size="sm"
                onClick={() => setNewChannelType('text')}
              >
                <Hash className="w-4 h-4 mr-1" /> Текстовый
              </Button>
              <Button
                variant={newChannelType === 'voice' ? 'default' : 'secondary'}
                size="sm"
                onClick={() => setNewChannelType('voice')}
              >
                <Volume2 className="w-4 h-4 mr-1" /> Голосовой
              </Button>
            </div>
            <Input
              placeholder="Название канала"
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              className="bg-secondary/50"
            />
            <Button
              className="w-full"
              disabled={!newChannelName.trim()}
              onClick={async () => {
                const ch = await onCreateChannel(newChannelName.trim(), newChannelType);
                setCreateOpen(false);
                setNewChannelName('');
                if (ch) onSelect({ kind: 'channel', channel: ch });
              }}
            >
              Создать
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="h-14 px-3 flex items-center justify-between border-t border-border bg-sidebar/60">
        <div className="flex items-center gap-2 min-w-0">
          <AvatarWithStatus profile={profile} size="sm" />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{profile.display_name}</p>
            <p className="text-xs text-muted-foreground truncate">@{profile.username}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" title="Выйти" onClick={onSignOut}>
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </aside>
  );
}

function VoiceChannelGroup({
  channels,
  activeTextId,
  onSelectText,
}: {
  channels: Channel[];
  activeTextId?: string;
  onSelectText: (c: Channel) => void;
}) {
  const voice = useVoice();

  return (
    <div>
      <div className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
        Голосовые комнаты
      </div>
      {channels.map((c) => {
        const inThis = voice.activeRoomId === c.id;
        const roomMembers = voice.presence.filter((p) => p.room_id === c.id);
        return (
          <div key={c.id}>
            <button
              onClick={() => onSelectText(c)}
              className={cn(
                'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-secondary/70 transition-colors text-left',
                activeTextId === c.id && 'bg-accent text-accent-foreground'
              )}
            >
              <Volume2 className="w-4 h-4 text-muted-foreground" />
              <span className="truncate">{c.name}</span>
              {roomMembers.length > 0 && (
                <span className="ml-auto text-xs text-muted-foreground">{roomMembers.length}</span>
              )}
            </button>
            {roomMembers.length > 0 && (
              <div className="ml-8 space-y-0.5 py-0.5">
                {roomMembers.map((p) => (
                  <div key={p.user_id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        p.mic_on ? 'bg-emerald-400' : 'bg-zinc-500'
                      )}
                    />
                    {p.profile?.display_name ?? 'Участник'}
                    {p.screen_sharing && <Radio className="w-3 h-3 text-primary" />}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ChannelGroup({
  label,
  icon,
  channels,
  activeId,
  onSelect,
}: {
  label: string;
  icon: React.ReactNode;
  channels: Channel[];
  activeId?: string;
  onSelect: (c: Channel) => void;
}) {
  return (
    <div>
      <div className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
        {label}
      </div>
      {channels.map((c) => (
        <button
          key={c.id}
          onClick={() => onSelect(c)}
          className={cn(
            'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-secondary/70 transition-colors text-left',
            activeId === c.id && 'bg-accent text-accent-foreground'
          )}
        >
          <span className="text-muted-foreground">{icon}</span>
          <span className="truncate">{c.name}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------------- Аватар со статусом ---------------- */

function AvatarWithStatus({
  profile,
  size = 'md',
}: {
  profile: Profile;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-12 h-12' : 'w-10 h-10';
  const dot = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3';
  const meta = STATUS_META[profile.status] ?? STATUS_META.offline;

  return (
    <div className="relative shrink-0">
      <div className={cn(dims, 'rounded-full bg-secondary overflow-hidden flex items-center justify-center')}>
        {profile.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" />
        ) : (
          <User className="w-1/2 h-1/2 text-muted-foreground" />
        )}
      </div>
      <span className={cn('absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-panel', dot, meta.dot)} />
    </div>
  );
}

/* ---------------- Чат канала ---------------- */

function ChannelView({
  channel,
  members,
  onToggleMembers,
}: {
  channel: Channel;
  members: Profile[];
  onToggleMembers: () => void;
}) {
  const { messages, loading, error, sendMessage, toggleReaction } = useMessages(channel.id, null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend() {
    if ((!text.trim() && !file) || sending) return;
    setSending(true);
    try {
      let attachmentUrl: string | null = null;
      let attachmentName: string | null = null;
      let attachmentType: string | null = null;
      let attachmentSize: number | null = null;

      if (file) {
        try {
          const att = await uploadAttachment(file);
          attachmentUrl = att.url;
          attachmentName = att.name;
          attachmentType = att.type;
          attachmentSize = att.size;
        } catch {
          setSending(false);
          return;
        }
      }

      await sendMessage({
        content: text.trim(),
        attachmentUrl,
        attachmentName,
        attachmentType,
        attachmentSize,
      });
      setText('');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch {
      // ошибка отправки — оставляем текст
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <header className="h-14 px-4 flex items-center justify-between border-b border-border bg-panel/50 backdrop-blur">
        <div className="flex items-center gap-2 min-w-0">
          <Hash className="w-5 h-5 text-muted-foreground shrink-0" />
          <span className="font-semibold truncate">{channel.name}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={onToggleMembers}>
          <Users className="w-4 h-4 mr-1" /> Участники
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        {loading && <p className="text-sm text-muted-foreground">Загрузка…</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!loading && messages.length === 0 && (
          <p className="text-sm text-muted-foreground py-8 text-center">
            Здесь пока пусто. Напишите первое сообщение!
          </p>
        )}
        {messages.map((m, i) => (
          <MessageRow
            key={m.id}
            message={m}
            previousAuthor={i > 0 ? messages[i - 1].author_id : null}
            onReact={(emoji) => toggleReaction(m.id, emoji)}
          />
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="px-4 pb-4">
        {file && (
          <div className="mb-2 inline-flex items-center gap-2 bg-secondary rounded-lg px-3 py-1.5 text-sm">
            <Paperclip className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="truncate max-w-48">{file.name}</span>
            <button onClick={() => setFile(null)} className="text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2 bg-secondary/60 rounded-xl px-3 py-2">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="text-muted-foreground hover:text-foreground transition-colors"
            title="Прикрепить файл"
          >
            <Paperclip className="w-5 h-5" />
          </button>
          <input
            className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground"
            placeholder={`Написать в #${channel.name}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <EmojiPicker onPick={(emoji) => setText((t) => t + emoji)} />
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={handleSend} disabled={sending}>
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          </Button>
        </div>
      </div>
    </>
  );
}

/* ---------------- Личные сообщения ---------------- */

function DMView({ partner, onBack }: { partner: Profile; onBack: () => void }) {
  const { user } = useAuth();
  const { messages, loading, error, sendMessage, toggleReaction } = useMessages(null, partner.id);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend() {
    if ((!text.trim() && !file) || sending) return;
    setSending(true);
    try {
      let attachmentUrl: string | null = null;
      let attachmentName: string | null = null;
      let attachmentType: string | null = null;
      let attachmentSize: number | null = null;

      if (file) {
        try {
          const att = await uploadAttachment(file);
          attachmentUrl = att.url;
          attachmentName = att.name;
          attachmentType = att.type;
          attachmentSize = att.size;
        } catch {
          setSending(false);
          return;
        }
      }

      await sendMessage({
        content: text.trim(),
        attachmentUrl,
        attachmentName,
        attachmentType,
        attachmentSize,
      });
      setText('');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch {
      // ошибка отправки
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <header className="h-14 px-4 flex items-center justify-between border-b border-border bg-panel/50">
        <div className="flex items-center gap-3 min-w-0">
          <AvatarWithStatus profile={partner} size="md" />
          <div className="min-w-0">
            <p className="font-semibold truncate">{partner.display_name}</p>
            <p className="text-xs text-muted-foreground">{STATUS_META[partner.status]?.label}</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <X className="w-4 h-4 mr-1" /> Закрыть
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        {loading && <p className="text-sm text-muted-foreground">Загрузка…</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!loading && messages.length === 0 && (
          <p className="text-sm text-muted-foreground py-8 text-center">
            Начните переписку с {partner.display_name}
          </p>
        )}
        {messages.map((m, i) => (
          <MessageRow
            key={m.id}
            message={m}
            previousAuthor={i > 0 ? messages[i - 1].author_id : null}
            onReact={(emoji) => toggleReaction(m.id, emoji)}
          />
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="px-4 pb-4">
        {file && (
          <div className="mb-2 inline-flex items-center gap-2 bg-secondary rounded-lg px-3 py-1.5 text-sm">
            <Paperclip className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="truncate max-w-48">{file.name}</span>
            <button onClick={() => setFile(null)} className="text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2 bg-secondary/60 rounded-xl px-3 py-2">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="text-muted-foreground hover:text-foreground transition-colors"
            title="Прикрепить файл"
          >
            <Paperclip className="w-5 h-5" />
          </button>
          <input
            className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground"
            placeholder={`Сообщение для ${partner.display_name}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <EmojiPicker onPick={(emoji) => setText((t) => t + emoji)} />
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={handleSend} disabled={sending}>
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          </Button>
        </div>
      </div>
    </>
  );
}

/* ---------------- Сообщение ---------------- */

function MessageRow({
  message,
  previousAuthor,
  onReact,
}: {
  message: Message;
  previousAuthor: string | null;
  onReact: (emoji: string) => void;
}) {
  const { user } = useAuth();
  const grouped = previousAuthor === message.author_id;
  const mine = message.author_id === user?.id;
  const isImage = message.attachment_type?.startsWith('image/');

  const groupedReactions = useMemo(() => {
    const map = new Map<string, { count: number; mine: boolean }>();
    for (const r of message.reactions ?? []) {
      const entry = map.get(r.emoji) ?? { count: 0, mine: false };
      entry.count += 1;
      if (r.user_id === user?.id) entry.mine = true;
      map.set(r.emoji, entry);
    }
    return Array.from(map.entries());
  }, [message.reactions, user?.id]);

  return (
    <div className={cn('group flex gap-3 msg-in', grouped ? 'mt-0.5' : 'mt-4')}>
      <div className="w-10 shrink-0">
        {!grouped && message.author && <AvatarWithStatus profile={message.author} size="md" />}
      </div>
      <div className="flex-1 min-w-0">
        {!grouped && (
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold">{message.author?.display_name ?? 'Неизвестный'}</span>
            <span className="text-xs text-muted-foreground">
              {new Date(message.created_at).toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        )}
        {message.content && (
          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{message.content}</p>
        )}
        {message.attachment_url && (
          <div className="mt-1.5">
            {isImage ? (
              <a href={message.attachment_url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={message.attachment_url}
                  alt={message.attachment_name ?? ''}
                  className="max-w-sm max-h-72 rounded-lg border border-border object-cover hover:opacity-90 transition-opacity"
                />
              </a>
            ) : (
              <a
                href={message.attachment_url}
                target="_blank"
                rel="noreferrer"
                download={message.attachment_name ?? undefined}
                className="inline-flex items-center gap-2 bg-secondary rounded-lg px-3 py-2 text-sm hover:bg-accent transition-colors"
              >
                <Download className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate max-w-56">{message.attachment_name}</span>
                {message.attachment_size != null && (
                  <span className="text-xs text-muted-foreground">
                    {formatSize(message.attachment_size)}
                  </span>
                )}
              </a>
            )}
          </div>
        )}

        {groupedReactions.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5">
            {groupedReactions.map(([emoji, info]) => (
              <button
                key={emoji}
                onClick={() => onReact(emoji)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors',
                  info.mine
                    ? 'border-primary/60 bg-primary/15 text-foreground'
                    : 'border-border bg-secondary/60 text-muted-foreground hover:border-primary/40'
                )}
              >
                <span>{emoji}</span>
                <span>{info.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="self-start opacity-0 group-hover:opacity-100 transition-opacity">
        <EmojiPicker
          small
          onPick={(emoji) => onReact(emoji)}
          align="end"
        />
      </div>
    </div>
  );
}

/* ---------------- Эмодзи ---------------- */

function EmojiPicker({
  onPick,
  small,
  align,
}: {
  onPick: (emoji: string) => void;
  small?: boolean;
  align?: 'start' | 'end' | 'center';
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn(
            'text-muted-foreground hover:text-foreground transition-colors',
            small ? 'opacity-0 group-hover:opacity-100' : ''
          )}
          title="Эмодзи"
        >
          <Smile className={small ? 'w-4 h-4' : 'w-5 h-5'} />
        </button>
      </PopoverTrigger>
      <PopoverContent align={align ?? 'end'} className="w-56 p-2 bg-popover" side="top">
        <div className="grid grid-cols-8 gap-1">
          {EMOJI_PALETTE.map((e) => (
            <button
              key={e}
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-secondary transition-colors text-base"
              onClick={() => {
                onPick(e);
                setOpen(false);
              }}
            >
              {e}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ---------------- Список участников ---------------- */

function MemberList({ members, onClose }: { members: Profile[]; onClose: () => void }) {
  return (
    <aside className="w-60 shrink-0 bg-panel border-l border-border flex flex-col">
      <div className="h-14 px-4 flex items-center justify-between border-b border-border">
        <span className="font-semibold text-sm">Участники — {members.length}</span>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-secondary/60">
            <AvatarWithStatus profile={m} size="sm" />
            <div className="min-w-0">
              <p className="text-sm truncate">{m.display_name}</p>
              <p className="text-xs text-muted-foreground">{STATUS_META[m.status]?.label}</p>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}

/* ---------------- Onboarding ---------------- */

function Onboarding({
  onCreate,
  onJoin,
}: {
  onCreate: (name: string) => Promise<Space>;
  onJoin: (code: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>('choose');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-8">
        {mode === 'choose' && (
          <div className="space-y-4 text-center">
            <h1 className="text-xl font-semibold">Добро пожаловать в FRIENDSPACE</h1>
            <p className="text-sm text-muted-foreground">
              Создайте пространство для компании друзей или присоединитесь по приглашению.
            </p>
            <Button className="w-full" onClick={() => setMode('create')}>
              Создать пространство
            </Button>
            <Button variant="secondary" className="w-full" onClick={() => setMode('join')}>
              Присоединиться по коду
            </Button>
          </div>
        )}

        {mode === 'create' && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await onCreate(name.trim());
              } catch {
                setError('Не удалось создать пространство');
              }
              setBusy(false);
            }}
          >
            <h1 className="text-xl font-semibold text-center">Создание пространства</h1>
            <div className="space-y-2">
              <Label>Название</Label>
              <Input
                required
                placeholder="Например: Клуб друзей"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="bg-secondary/50"
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Создать
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setMode('choose')}>
              Назад
            </Button>
          </form>
        )}

        {mode === 'join' && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await onJoin(code);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Ошибка присоединения');
              }
              setBusy(false);
            }}
          >
            <h1 className="text-xl font-semibold text-center">Присоединиться</h1>
            <div className="space-y-2">
              <Label>Код приглашения</Label>
              <Input
                required
                placeholder="ABCD1234"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="bg-secondary/50 font-mono"
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Присоединиться
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setMode('choose')}>
              Назад
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

/* ---------------- утилиты ---------------- */

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}
