# mokaccino — ideas for later

Features worth building one day, agreed with the user as "not now".
Not a plan: an idea moves to `PLAN.md` when the user picks it.

## Remote projects: mokaccino forwards the model calls

(2026-12-08, while deciding how remote moka gets its API keys.)

moka on a remote host calls the model through mokaccino: an SSH reverse
tunnel (`ssh -R`) from the host back to this machine, where mokaccino adds
the API key and passes the request on, streaming the reply back.

- The keys never leave this machine, not even in moka's memory on the host.
- A model served on this machine (`localhost`) becomes reachable from the
  host: local models for remote projects.
- Costs: mokaccino becomes a streaming HTTP proxy; all model traffic goes
  through this machine. Does not cover keys that MCP servers need.
