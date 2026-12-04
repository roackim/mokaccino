# moka issues

moka bugs and rough edges found while building mokaccino. Not fixed here:
moka is changed in its own repo.

## `retry_attempts = 0` sends nothing

`servers.toml` `retry_attempts = 0` makes `Endpoint.stream` loop over
`range(0)`: no request is sent, and the turn ends with "LLM returned empty
response - no content and no tool calls! Received 0 chunks" and outcome
`done`. The key reads as the number of attempts, not of retries. Either the
name or the loop is wrong; `0` should mean one attempt, no retry.

## `TurnEnded` comes before the save

`Driver._run_turn` emits `TurnEnded`, then calls `on_turn_end` (the
`--save`). A driver reading the conversation file right after `TurnEnded` can
see the previous turn. Saving first would make `TurnEnded` mean "the turn is
over and on disk".
