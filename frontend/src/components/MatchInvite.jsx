import { useState } from 'react'

// MatchInvite (§5.4 MatchPage — waiting for an opponent): the match ID the
// creator shares, as selectable text in its own element, and a copy button.
export default function MatchInvite({ matchId }) {
  const [copyResult, setCopyResult] = useState('')

  async function copyMatchId() {
    try {
      await navigator.clipboard.writeText(matchId)
      setCopyResult('Match ID copied.')
    } catch {
      // No clipboard (the page is not on a secure origin) or access refused.
      setCopyResult('Select the match ID and copy it.')
    }
  }

  return (
    <div className="invite">
      <p className="invite__hint">Share this match ID with your opponent:</p>
      <code className="invite__id">{matchId}</code>
      <button type="button" onClick={copyMatchId}>
        Copy match ID
      </button>
      <p role="status" className="invite__result">
        {copyResult}
      </p>
    </div>
  )
}
