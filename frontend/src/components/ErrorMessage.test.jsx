import { render, screen } from '@testing-library/react'
import ErrorMessage from './ErrorMessage.jsx'

// ---------------------------------------------------------------------------
// GAME-FE-013.1-S3
// Given: ErrorMessage is rendered with the message "It is not your turn."
// When:  the test queries by role
// Then:  getByRole('alert') has the text; with an empty message nothing is
//        rendered
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_1_s3_given_error_message_with_text_when_query_by_role_then_alert_shows_text_and_empty_renders_nothing',
  () => {
    // GIVEN
    const { rerender, container } = render(<ErrorMessage message="It is not your turn." />)

    // WHEN
    const alert = screen.getByRole('alert')

    // THEN
    expect(alert).toHaveTextContent('It is not your turn.')
    rerender(<ErrorMessage message="" />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(container).toBeEmptyDOMElement()
  }
)
