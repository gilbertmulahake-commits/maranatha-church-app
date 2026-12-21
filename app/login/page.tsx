'use client'

import { useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Link from 'next/link'

function LoginForm() {
  const searchParams = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingGoogle, setLoadingGoogle] = useState(false)
  const supabase = createClient()

  // Derive URL error during render (fixes react-hooks/set-state-in-effect)
  const errorParam = searchParams.get('error')
  let urlError = null
  if (errorParam === 'not_provisioned') {
    urlError = 'Your account is not provisioned. Please contact National HQ.'
  } else if (errorParam === 'account_disabled') {
    urlError = 'Your account is disabled. Please contact National HQ.'
  } else if (errorParam === 'invalid_domain') {
    urlError = 'Please use your official Maranatha Google Workspace email.'
  } else if (errorParam === 'auth_failed') {
    urlError = 'Authentication failed. Please try again.'
  }

  const error = localError || urlError

  const handleGoogleLogin = async () => {
    setLoadingGoogle(true)
    setLocalError(null)
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    })
    if (error) {
      setLocalError(error.message)
      setLoadingGoogle(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setLocalError(null)

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      setLocalError(error.message)
      setLoading(false)
    } else {
      window.location.replace('/dashboard')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-[28rem] space-y-6 rounded-xl bg-card p-6 sm:p-8 shadow-sm border border-border">
        <div className="text-center">
          <h2 className="text-heading-2 font-bold tracking-tight text-foreground">
            Maranatha Faith Assemblies
          </h2>
          <p className="mt-2 text-paragraph-small text-muted-foreground">
            Sign in to your collection dashboard
          </p>
        </div>

        {error && (
          <div className="rounded-md bg-destructive/10 p-3 text-paragraph-small text-destructive border border-destructive/20">
            {error}
          </div>
        )}

        {/* Primary Login: Google Workspace */}
        <div className="space-y-4">
          <Button
            type="button"
            variant="outline"
            disabled={loadingGoogle || loading}
            onClick={handleGoogleLogin}
            className="w-full h-11 bg-white hover:bg-gray-50 text-gray-900 border-gray-300 font-semibold"
          >
            {loadingGoogle ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <svg className="mr-2 h-5 w-5" viewBox="0 0 24 24">
                <path
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  fill="#4285F4"
                />
                <path
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  fill="#34A853"
                />
                <path
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  fill="#EA4335"
                />
              </svg>
            )}
            Sign in with Google
          </Button>
        </div>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">
              Admin Fallback
            </span>
          </div>
        </div>

        {/* Fallback Login: Email/Password (SYSTEM_ADMIN) */}
        <form className="space-y-6" onSubmit={handleLogin}>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@maranathafaithassemblies-ke.org"
                className="h-10 bg-card"
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link 
                  href="/login/forgot-password" 
                  className="text-sm font-medium text-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-10 bg-card"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading || loadingGoogle}
            className="w-full h-10 font-semibold"
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {loading ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>}>
      <LoginForm />
    </Suspense>
  )
}