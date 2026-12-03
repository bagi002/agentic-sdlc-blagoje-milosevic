import { useEffect } from 'react'
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import RegisterPage from './pages/RegisterPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import MatchesPage from './pages/MatchesPage.jsx'
import MatchPage from './pages/MatchPage.jsx'
import AppHeader from './components/AppHeader.jsx'
import { onUnauthorized } from './api.js'
import { getToken } from './auth.js'

// Route guard (§8.6): a navigation aid only, the API still rejects
// unauthenticated requests. The requested location is kept for the login.
function RequireSession() {
  const location = useLocation()
  if (getToken() === null) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  return (
    <>
      <AppHeader />
      <Outlet />
    </>
  )
}

export default function App() {
  const navigate = useNavigate()

  // A 401 from the API client ends the session and shows the login page.
  useEffect(() => {
    onUnauthorized(() => navigate('/login', { replace: true }))
  }, [navigate])

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireSession />}>
        <Route path="/matches" element={<MatchesPage />} />
        <Route path="/matches/:id" element={<MatchPage />} />
      </Route>
    </Routes>
  )
}
