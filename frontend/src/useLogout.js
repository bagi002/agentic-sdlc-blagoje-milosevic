import { useNavigate } from 'react-router-dom'
import { clearSession } from './auth.js'

// Logout only forgets the session in the SPA; the JWT is not revoked on the
// server (R-02).
export function useLogout() {
  const navigate = useNavigate()
  return () => {
    clearSession()
    navigate('/login', { replace: true })
  }
}
