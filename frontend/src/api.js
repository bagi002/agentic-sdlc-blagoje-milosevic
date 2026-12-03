import { getToken } from './auth.js'

// API client (§5.4, §8.6): the one place where the SPA calls fetch.
const BASE_URL = '/api'

export async function request(method, path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
    },
    body: JSON.stringify(body),
  })
  return response.json()
}
