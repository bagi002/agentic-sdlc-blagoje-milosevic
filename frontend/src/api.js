import { clearSession, getToken } from './auth.js'

// API client (§5.4, §8.6): the one place where the SPA calls fetch.
const BASE_URL = '/api'

// The router registers how the player is sent to /login after a 401.
let unauthorizedHandler = () => {}

export function onUnauthorized(handler) {
  unauthorizedHandler = handler
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function headers() {
  const token = getToken()
  if (token === null) return { 'Content-Type': 'application/json' }
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
}

export async function request(method, path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: headers(),
    body: JSON.stringify(body),
  })
  if (response.status === 401) {
    // Never retried (QS-S4): the session ends and the player logs in again.
    clearSession()
    unauthorizedHandler()
    throw new ApiError(response.status, 'Your session has ended. Please log in again.')
  }
  return response.json()
}
