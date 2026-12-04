// Session kept in memory only (architecture §8.1 Session tokens, §8.6):
// never written to localStorage, sessionStorage or a cookie.
let token = null
let username = null

export function getToken() {
  return token
}

export function setToken(value) {
  token = value
}

export function getUsername() {
  return username
}

export function setSession(newToken, newUsername) {
  token = newToken
  username = newUsername
}

export function clearSession() {
  setSession(null, null)
}
