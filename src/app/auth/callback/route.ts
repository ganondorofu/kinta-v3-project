import { createSupabaseServerClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/dashboard'

  if (code) {
    const supabase = await createSupabaseServerClient()
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error && data.session) {
      const discordToken = data.session.provider_token;
      const requiredServerId = '863396708583342081';

      if (discordToken) {
        try {
          const response = await fetch('https://discord.com/api/users/@me/guilds', {
            headers: {
              'Authorization': `Bearer ${discordToken}`,
            },
          });

          if (response.ok) {
            const guilds = await response.json();
            const isMember = guilds.some((guild: any) => guild.id === requiredServerId);

            if (isMember) {
              // メンバーなので、リダイレクト
              return NextResponse.redirect(`${origin}${next}`);
            } else {
              // メンバーではないので、ログアウトさせてエラーページへ
              await supabase.auth.signOut();
              return NextResponse.redirect(`${origin}/login?error=指定されたDiscordサーバーのメンバーではありません。`);
            }
          } else {
             await supabase.auth.signOut();
             return NextResponse.redirect(`${origin}/login?error=Discordサーバーの情報を取得できませんでした。`);
          }
        } catch (e) {
          await supabase.auth.signOut();
          return NextResponse.redirect(`${origin}/login?error=Discordとの通信中にエラーが発生しました。`);
        }
      }
    }
  }

  // 認証失敗
  return NextResponse.redirect(`${origin}/login?error=ユーザーを認証できませんでした。`)
}
