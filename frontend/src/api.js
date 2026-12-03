import { getToken } from './auth.js'

// API client (§5.4, §8.6): the one place where the SPA calls fetch.
const BASE_URL = '/api'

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
  return response.json()
}
