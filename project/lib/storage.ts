import { supabase } from '@/lib/supabase';

export async function uploadAttachment(file: File): Promise<{
  url: string;
  name: string;
  type: string;
  size: number;
}> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Not signed in');

  const ext = file.name.split('.').pop() ?? 'bin';
  const path = `${userData.user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

  const { error } = await supabase.storage.from('attachments').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  });
  if (error) throw new Error('Не удалось загрузить файл');

  const { data } = supabase.storage.from('attachments').getPublicUrl(path);
  return { url: data.publicUrl, name: file.name, type: file.type, size: file.size };
}
