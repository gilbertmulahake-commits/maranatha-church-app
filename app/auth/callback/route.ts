import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/actions/audit-actions'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/dashboard'

  if (code) {
    const response = NextResponse.redirect(`${origin}${next}`)

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            const cookieHeader = request.headers.get('cookie') || ''
            return cookieHeader.split('; ').filter(Boolean).map(c => {
              const [name, ...rest] = c.split('=')
              return { name, value: rest.join('=') }
            })
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options)
            })
          },
        },
      }
    )

    const { error, data } = await supabase.auth.exchangeCodeForSession(code)

    if (error || !data.user) {
      return NextResponse.redirect(`${origin}/login?error=auth_failed`)
    }

    // SANITIZE THE EMAIL
    const rawEmail = data.user.email || ''
    const email = rawEmail.trim().toLowerCase()

    const allowedDomain = process.env.AUTH_ALLOWED_DOMAIN
    const devBypass = process.env.DEV_BYPASS_DOMAIN === 'true'

    // Domain Restriction Check
    if (!email || (!email.endsWith(`@${allowedDomain}`) && !devBypass)) {
      return NextResponse.redirect(`${origin}/login?error=invalid_domain`)
    }

    // Provisioning Check
    const dbUser = await prisma.user.findUnique({
      where: { email },
    })

    if (!dbUser) {
      // Let's log exactly what we searched for to the terminal
      console.log('AUTH FAILED: Could not find user in DB with email:', `"${email}"`)
      return NextResponse.redirect(`${origin}/login?error=not_provisioned`)
    }

    if (!dbUser.is_active) {
      return NextResponse.redirect(`${origin}/login?error=account_disabled`)
    }

    if (!dbUser.google_workspace_id) {
      await prisma.user.update({
        where: { id: dbUser.id },
        data: { google_workspace_id: data.user.id },
      })
    }

    await logAudit({
      action: 'USER_LOGGED_IN_VIA_GOOGLE',
      entity: 'User',
      entityId: dbUser.id,
      beforeData: null,
      afterData: { email, method: 'google_oauth' },
    })

    return response
  }

  return NextResponse.redirect(`${origin}/login?error=auth_failed`)
}