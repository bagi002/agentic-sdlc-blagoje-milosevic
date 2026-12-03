import { clearSession, getToken, getUsername, setSession } from './auth.js'

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.1-S1
// Given: the session module is empty
// When:  setSession('<jwt>', 'alice') is called
// Then:  getToken() returns '<jwt>' and getUsername() returns 'alice'
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_1_s1_given_empty_session_when_set_session_then_token_and_username_kept',
  () => {
    // GIVEN
    clearSession()

    // WHEN
    setSession('header.payload.signature', 'alice')

    // THEN
    expect(getToken()).toBe('header.payload.signature')
    expect(getUsername()).toBe('alice')
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.1-S2
// Given: the session holds a token and the username alice
// When:  clearSession() is called
// Then:  getToken() and getUsername() both return null
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_1_s2_given_session_with_token_and_alice_when_clear_session_then_both_null',
  () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')

    // WHEN
    clearSession()

    // THEN
    expect(getToken()).toBeNull()
    expect(getUsername()).toBeNull()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.1-S3
// Given: localStorage, sessionStorage and document.cookie are empty
// When:  setSession('<jwt>', 'alice') is called
// Then:  both storages have length 0 and document.cookie is still empty (QS-S5)
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_1_s3_given_empty_browser_storage_when_set_session_then_nothing_written_to_storage',
  () => {
    // GIVEN
    localStorage.clear()
    sessionStorage.clear()
    expect(document.cookie).toBe('')

    // WHEN
    setSession('header.payload.signature', 'alice')

    // THEN
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
  }
)
