import { useState } from 'react'

// MatchInvite (§5.4 MatchPage — waiting for an opponent): the match ID the
// creator shares, as selectable text in its own element, and a copy button.
export default function MatchInvite({ matchId }) {
  const [copyResult, setCopyResult] = useState('')

  async function copyMatchId() {
    await navigator.clipboard.writeText(matchId)
    setCopyResult('Match ID copied.')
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
