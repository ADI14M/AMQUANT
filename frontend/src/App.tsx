import { useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import AuthModal from './components/AuthModal'
import PasswordGate from './components/PasswordGate'
import { AccessProvider, useAccess } from './context/AccessContext'
import { AuthProvider } from './context/AuthContext'
import LandingPage from './pages/LandingPage'
import NotFoundPage from './pages/NotFoundPage'
import GlobalApp from './global/GlobalApp'
import IndiaApp from './india/IndiaApp'

function AccessLoadingScreen() {
  return (
    <div className="min-h-screen bg-[#080b11] text-[#94a3b8] flex flex-col items-center justify-center p-4">
      <div className="w-10 h-10 border-2 border-[#1e293b] border-t-[#38bdf8] rounded-full animate-spin mb-4" />
      <span className="text-xs font-mono tracking-widest uppercase">Verifying Authorization…</span>
    </div>
  )
}

function IndiaProtectedRoute({ children }: { children: ReactNode }) {
  const { isUnlocked, hasChecked, loading, ensureAccessChecked } = useAccess()
  const location = useLocation()

  useEffect(() => {
    void ensureAccessChecked()
  }, [ensureAccessChecked])

  if (loading || !hasChecked) {
    return <AccessLoadingScreen />
  }

  if (!isUnlocked) {
    const requestedPath = `${location.pathname}${location.search}${location.hash}`
    return <Navigate to="/india/access" state={{ from: requestedPath }} replace />
  }

  return <>{children}</>
}

function IndiaAccessRoute() {
  const { isUnlocked, hasChecked, loading, ensureAccessChecked } = useAccess()
  const location = useLocation()
  const state = location.state as { from?: string } | null
  const redirectTarget =
    state?.from && state.from.startsWith('/india') && state.from !== '/india/access'
      ? state.from
      : '/india'

  useEffect(() => {
    void ensureAccessChecked()
  }, [ensureAccessChecked])

  if (loading || !hasChecked) {
    return <AccessLoadingScreen />
  }

  if (isUnlocked) {
    return <Navigate to={redirectTarget} replace />
  }

  return (
    <PasswordGate>
      <Navigate to={redirectTarget} replace />
    </PasswordGate>
  )
}

export default function App({ initialAccessUnlocked }: { initialAccessUnlocked?: boolean } = {}) {
  return (
    <AccessProvider initialUnlocked={initialAccessUnlocked}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/global" element={<GlobalApp />} />
            <Route path="/global/*" element={<GlobalApp />} />
            <Route path="/india/access" element={<IndiaAccessRoute />} />
            <Route
              path="/india"
              element={
                <IndiaProtectedRoute>
                  <IndiaApp />
                </IndiaProtectedRoute>
              }
            />
            <Route
              path="/india/*"
              element={
                <IndiaProtectedRoute>
                  <IndiaApp />
                </IndiaProtectedRoute>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
        <AuthModal />
      </AuthProvider>
    </AccessProvider>
  )
}
