import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { request } from '../api.js'
import { setSession } from '../auth.js'
import ErrorMessage from '../components/ErrorMessage.jsx'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [passwordError, setPasswordError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setPasswordError('')

    if (!password) {
      setPasswordError('Password is required')
      return
    }

    try {
      const data = await request('POST', '/auth/login', { username, password })
      setSession(data.token, username)
      navigate(location.state?.from?.pathname ?? '/menu')
    } catch (apiError) {
      // Same message for a wrong password and an unknown username.
      setError(apiError.status === 401 ? 'Invalid username or password.' : apiError.message)
    }
  }

  return (
    <main className="page">
      <form className="panel" onSubmit={handleSubmit}>
        <h1>Login</h1>
        <div>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {passwordError && <span className="field-error">{passwordError}</span>}
        </div>
        <ErrorMessage message={error} />
        <button type="submit">Login</button>
        <p>
          No account yet? <Link to="/register">Register</Link>
        </p>
        <p>
          New to the game? <Link to="/guide">Guide</Link>
        </p>
      </form>
    </main>
  )
}
