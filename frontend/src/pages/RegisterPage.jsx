import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { request } from '../api.js'
import ErrorMessage from '../components/ErrorMessage.jsx'

export default function RegisterPage() {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [usernameError, setUsernameError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setUsernameError('')

    if (!username) {
      setUsernameError('Username is required')
      return
    }

    try {
      await request('POST', '/auth/register', { username, password })
      navigate('/login')
    } catch (apiError) {
      setError(apiError.message)
    }
  }

  return (
    <main className="page">
      <form className="panel" onSubmit={handleSubmit}>
        <h1>Register</h1>
        <div>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          {usernameError && <span className="field-error">{usernameError}</span>}
        </div>
        <div>
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <ErrorMessage message={error} />
        <button type="submit">Submit</button>
        <p>
          Already registered? <Link to="/login">Log in</Link>
        </p>
      </form>
    </main>
  )
}
