// Session token kept in memory only (architecture §8.1 Session tokens):
// never written to localStorage or a cookie.
let token = null

export function getToken() {
  return token
}

export function setToken(value) {
  token = value
}
