// Shared error alert (GAME-FE-013.1): one role="alert" element for every
// page; an empty message renders nothing.
export default function ErrorMessage({ message }) {
  if (!message) return null
  return (
    <p role="alert" className="error-message">
      {message}
    </p>
  )
}
