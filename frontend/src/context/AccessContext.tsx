import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { checkAccessStatus, revokeAccessSession, setAccessSessionToken, verifyAccessPassword } from '../lib/api'

interface AccessContextType {
  isUnlocked: boolean
  hasChecked: boolean
  loading: boolean
  error: string | null
  rateLimitedSeconds: number | null
  ensureAccessChecked: () => Promise<boolean>
  unlock: (password: string) => Promise<boolean>
  lock: () => Promise<void>
  clearError: () => void
}

const AccessContext = createContext<AccessContextType | undefined>(undefined)

const IS_TEST = import.meta.env.MODE === 'test'

export function AccessProvider({
  children,
  initialUnlocked,
}: {
  children: ReactNode
  initialUnlocked?: boolean
}) {
  const resolvedInitialUnlocked = initialUnlocked !== undefined ? initialUnlocked : IS_TEST
  const [isUnlocked, setIsUnlocked] = useState<boolean>(resolvedInitialUnlocked)
  const [hasChecked, setHasChecked] = useState<boolean>(resolvedInitialUnlocked)
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [rateLimitedSeconds, setRateLimitedSeconds] = useState<number | null>(null)

  const hasCheckedRef = useRef<boolean>(resolvedInitialUnlocked)
  const isUnlockedRef = useRef<boolean>(resolvedInitialUnlocked)
  const authEpochRef = useRef<number>(0)
  const inFlightCheckRef = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    isUnlockedRef.current = isUnlocked
  }, [isUnlocked])

  // Immediately lock AMQUANT INDIA if an /api/india/* response returns 401
  useEffect(() => {
    const handleIndiaUnauthorized = () => {
      authEpochRef.current += 1
      hasCheckedRef.current = true
      isUnlockedRef.current = false
      setAccessSessionToken(null)
      setIsUnlocked(false)
      setHasChecked(true)
      setLoading(false)
    }
    window.addEventListener('amquant:india-unauthorized', handleIndiaUnauthorized)
    return () => {
      window.removeEventListener('amquant:india-unauthorized', handleIndiaUnauthorized)
    }
  }, [])

  // Lazily verify existing Indian Markets session ONLY when Indian routes are accessed
  const ensureAccessChecked = useCallback(async (): Promise<boolean> => {
    if (hasCheckedRef.current) {
      return isUnlockedRef.current
    }
    if (inFlightCheckRef.current) {
      return inFlightCheckRef.current
    }

    const startEpoch = authEpochRef.current
    setLoading(true)

    const promise = (async () => {
      try {
        const res = await checkAccessStatus?.()
        if (authEpochRef.current !== startEpoch) {
          return isUnlockedRef.current
        }
        const authenticated = Boolean(res?.authenticated)
        hasCheckedRef.current = true
        isUnlockedRef.current = authenticated
        setIsUnlocked(authenticated)
        setHasChecked(true)
        setLoading(false)
        return authenticated
      } catch {
        if (authEpochRef.current !== startEpoch) {
          return isUnlockedRef.current
        }
        hasCheckedRef.current = true
        isUnlockedRef.current = false
        setIsUnlocked(false)
        setHasChecked(true)
        setLoading(false)
        return false
      } finally {
        inFlightCheckRef.current = null
      }
    })()

    inFlightCheckRef.current = promise
    return promise
  }, [])

  // Timer countdown for rate-limit cooldown
  useEffect(() => {
    if (rateLimitedSeconds === null || rateLimitedSeconds <= 0) return
    const interval = setInterval(() => {
      setRateLimitedSeconds(prev => {
        if (prev === null || prev <= 1) {
          clearInterval(interval)
          return null
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [rateLimitedSeconds])

  const unlock = async (password: string): Promise<boolean> => {
    setError(null)
    try {
      const res = await verifyAccessPassword(password)
      if (res.ok) {
        authEpochRef.current += 1
        hasCheckedRef.current = true
        isUnlockedRef.current = true
        setIsUnlocked(true)
        setHasChecked(true)
        setError(null)
        setRateLimitedSeconds(null)
        return true
      }
      return false
    } catch (err: any) {
      authEpochRef.current += 1
      hasCheckedRef.current = true
      isUnlockedRef.current = false
      setIsUnlocked(false)
      setHasChecked(true)
      setError(err.message || 'Incorrect access password.')
      if (err.status === 429 && err.retryAfter) {
        setRateLimitedSeconds(err.retryAfter)
      }
      return false
    }
  }

  const lock = async () => {
    authEpochRef.current += 1
    hasCheckedRef.current = true
    isUnlockedRef.current = false
    setIsUnlocked(false)
    setHasChecked(true)
    setError(null)
    try {
      await revokeAccessSession()
    } catch {
      setAccessSessionToken(null)
    }
  }

  const clearError = () => setError(null)

  return (
    <AccessContext.Provider
      value={{
        isUnlocked,
        hasChecked,
        loading,
        error,
        rateLimitedSeconds,
        ensureAccessChecked,
        unlock,
        lock,
        clearError,
      }}
    >
      {children}
    </AccessContext.Provider>
  )
}

export function useAccess() {
  const context = useContext(AccessContext)
  if (!context) {
    throw new Error('useAccess must be used within an AccessProvider')
  }
  return context
}
