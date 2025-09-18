'use server';

import { createSupabaseAdminClient, createSupabaseServerClient } from '@/lib/supabase/server';
import { flagAnomalousActivity, FlagAnomalousActivityInput } from '@/ai/flows/flag-anomalous-activity';
import { Database, Tables, TablesInsert } from '@/lib/types';
import { revalidatePath } from 'next/cache';

type UserWithTeam = Tables<'users'> & { teams: Tables<'teams'> | null };

export async function recordAttendance(cardId: string): Promise<{ success: boolean; message: string; user: UserWithTeam | null; type: 'in' | 'out' | null; anomalyReason?: string }> {
  const supabase = await createSupabaseAdminClient();

  const { data: user, error: userError } = await supabase
    .from('users')
    .select('*, teams(*)')
    .eq('card_id', cardId)
    .single();

  if (userError || !user) {
    return { success: false, message: '未登録のカードです。', user: null, type: null };
  }

  const { data: lastAttendance, error: lastAttendanceError } = await supabase
    .from('attendances')
    .select('type')
    .eq('user_id', user.id)
    .order('timestamp', { ascending: false })
    .limit(1)
    .single();

  const attendanceType = lastAttendance?.type === 'in' ? 'out' : 'in';

  const { error: insertError } = await supabase
    .from('attendances')
    .insert({ user_id: user.id, type: attendanceType });

  if (insertError) {
    console.error('Attendance insert error:', insertError);
    return { success: false, message: '打刻処理中にエラーが発生しました。', user, type: null };
  }
  
  // AI Anomaly Detection
  let anomalyReason: string | undefined = undefined;
  try {
    const { data: recentActivity, error: activityError } = await supabase
      .from('attendances')
      .select('activityType:type, timestamp')
      .eq('user_id', user.id)
      .order('timestamp', { ascending: false })
      .limit(10);
  
    if (activityError) throw activityError;

    const aiInput: FlagAnomalousActivityInput = {
      userId: user.id,
      activityType: attendanceType,
      timestamp: new Date().toISOString(),
      recentActivity: recentActivity || [],
    };

    const result = await flagAnomalousActivity(aiInput);
    if(result.isAnomalous) {
      console.log(`Anomalous activity detected for user ${user.display_name}: ${result.reason}`);
      anomalyReason = result.reason;
    }
  } catch (e) {
    console.error("Error during AI anomaly detection:", e);
  }

  return { 
    success: true, 
    message: attendanceType === 'in' ? '出勤しました' : '退勤しました',
    user,
    type: attendanceType,
    anomalyReason
  };
}


export async function createTempRegistration(cardId: string): Promise<{ success: boolean; token?: string; message: string }> {
  const supabase = await createSupabaseAdminClient();
  const token = `qr_${crypto.randomUUID()}`;
  const expires_at = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  // Check if card is already registered
  const { data: existingUser } = await supabase.from('users').select('id').eq('card_id', cardId).single();
  if (existingUser) {
    return { success: false, message: 'このカードは既に登録されています。' };
  }
  
  // Upsert temp registration
  const { error } = await supabase.from('temp_registrations').upsert(
    { card_id: cardId, qr_token: token, expires_at: expires_at, is_used: false },
    { onConflict: 'card_id' }
  );
  
  if (error) {
    console.error("Temp registration error:", error);
    return { success: false, message: "仮登録中にエラーが発生しました。" };
  }

  return { success: true, token, message: "QRコードを生成しました。" };
}

export async function getTempRegistration(token: string) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
        .from('temp_registrations')
        .select('*')
        .eq('qr_token', token)
        .single();
    if (error || !data) return null;

    // Mark as accessed
    if (!data.accessed_at) {
        const admin = await createSupabaseAdminClient();
        await admin.from('temp_registrations').update({ accessed_at: new Date().toISOString() }).eq('id', data.id);
    }

    return data;
}

export async function completeRegistration(
  token: string,
  formData: { displayName: string; generation: number; teamId: number }
): Promise<{ success: boolean; message: string }> {
  const supabase = await createSupabaseServerClient();
  const adminSupabase = await createSupabaseAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !user.user_metadata.provider_id) {
    return { success: false, message: "認証されていません。" };
  }
  
  const { data: tempReg, error: tempRegError } = await adminSupabase
    .from('temp_registrations')
    .select('*')
    .eq('qr_token', token)
    .single();

  if (tempRegError || !tempReg) {
    return { success: false, message: "無効な登録セッションです。" };
  }
  if (tempReg.is_used) {
    return { success: false, message: "この登録セッションは既に使用されています。" };
  }
  if (new Date(tempReg.expires_at) < new Date()) {
    return { success: false, message: "登録セッションの有効期限が切れています。" };
  }

  const userData: TablesInsert<'users'> = {
    id: user.id,
    display_name: formData.displayName,
    discord_id: user.user_metadata.provider_id,
    generation: formData.generation,
    team_id: formData.teamId,
    card_id: tempReg.card_id,
    role: 0, // Default role
    is_active: true,
  };

  const { error: insertUserError } = await adminSupabase.from('users').insert(userData);

  if (insertUserError) {
    console.error("Error inserting user:", insertUserError);
    if(insertUserError.code === '23505') { // unique violation
      if (insertUserError.details.includes('display_name')) {
        return { success: false, message: "この表示名は既に使用されています。" };
      }
      if (insertUserError.details.includes('discord_id')) {
        return { success: false, message: "このDiscordアカウントは既に登録されています。" };
      }
    }
    return { success: false, message: "ユーザー登録に失敗しました。" };
  }
  
  await adminSupabase.from('temp_registrations').update({ is_used: true }).eq('id', tempReg.id);

  revalidatePath('/admin');
  return { success: true, message: "登録が完了しました！" };
}

export async function signInWithDiscord() {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'discord',
        options: {
            redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback`,
        },
    });

    return { data, error };
}
