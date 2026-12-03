import { getToken, getUsername, setSession } from './auth.js'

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
    setSession(null, null)

    // WHEN
    setSession('header.payload.signature', 'alice')

    // THEN
    expect(getToken()).toBe('header.payload.signature')
    expect(getUsername()).toBe('alice')
  }
)
