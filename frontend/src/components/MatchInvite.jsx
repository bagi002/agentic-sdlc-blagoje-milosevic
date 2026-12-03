// MatchInvite (§5.4 MatchPage — waiting for an opponent): the match ID the
// creator shares, as selectable text in its own element.
export default function MatchInvite({ matchId }) {
  return (
    <div className="invite">
      <p className="invite__hint">Share this match ID with your opponent:</p>
      <code className="invite__id">{matchId}</code>
    </div>
  )
}
