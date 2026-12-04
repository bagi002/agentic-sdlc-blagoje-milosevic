import { clearSession, getToken } from './auth.js'

// API client (§5.4, §8.6): the one place where the SPA calls fetch.
const BASE_URL = '/api'

const GENERIC_MESSAGE = 'Something went wrong. Please try again.'

// User-readable messages per error.code (§8.6); the player never sees a raw
// status code or the API's own message.
const MESSAGES = {
  NOT_YOUR_TURN: 'It is not your turn.',
  NOT_PARTICIPANT: 'You are not a player in this match.',
  MATCH_NOT_FOUND: 'Match not found. Check the match ID.',
  MATCH_FULL: 'This match already has two players.',
  MATCH_FINISHED: 'This match is already finished.',
  MATCH_NOT_FINISHED: 'This match is not finished yet.',
  WAITING_FOR_OPPONENT: 'Your opponent has not joined yet.',
  CANNOT_JOIN_OWN_MATCH:
    'You cannot join your own match — share the match ID with your opponent.',
  USERNAME_TAKEN: 'Username already taken.',
}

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

// Parses the §8.2 error envelope; a body that is not JSON maps to the
// generic message.
async function readableMessage(response) {
  try {
    const { error } = await response.json()
    if (error.code === 'INVALID_FIELD' || error.code === 'MISSING_FIELD') {
      return `Please check ${error.field}.`
    }
    return MESSAGES[error.code] ?? GENERIC_MESSAGE
  } catch {
    return GENERIC_MESSAGE
  }
}

function headers() {
  const token = getToken()
  if (token === null) return { 'Content-Type': 'application/json' }
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
}

// A 401 from the login itself means wrong credentials, not an ended session.
function isLoginRequest(method, path) {
  return method === 'POST' && path === '/auth/login'
}

// A request that never reaches the API (network failure) maps to the
// generic message (§8.6).
async function send(method, path, body) {
  try {
    return await fetch(`${BASE_URL}${path}`, {
      method,
      headers: headers(),
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, GENERIC_MESSAGE)
  }
}

export async function request(method, path, body) {
  const response = await send(method, path, body)
  if (response.status === 401 && !isLoginRequest(method, path)) {
    // Never retried (QS-S4): the session ends and the player logs in again.
    clearSession()
    unauthorizedHandler()
    throw new ApiError(response.status, 'Your session has ended. Please log in again.')
  }
  if (!response.ok) {
    throw new ApiError(response.status, await readableMessage(response))
  }
  return response.json()
}
