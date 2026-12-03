import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { setSession } from '../auth.js'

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

    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    if (response.status === 200) {
      const data = await response.json()
      setSession(data.token, username)
      navigate(location.state?.from?.pathname ?? '/matches')
      return
    }
    if (response.status === 401) {
      setError('Invalid username or password.')
    }
  }

  return (
    <form onSubmit={handleSubmit}>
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
        {passwordError && <span>{passwordError}</span>}
      </div>
      {error && <p>{error}</p>}
      <button type="submit">Login</button>
      <p>
        No account yet? <Link to="/register">Register</Link>
      </p>
    </form>
  )
}
