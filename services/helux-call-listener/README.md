# Helux call listener

AI-assisted business calls for Helux (skeleton). A listen-only participant joins one call when the phone asks,
transcribes both sides in short pieces, gets one coaching tip + calendar dates + key points every ~40 s from
`helux-crm` (DPAHelpCenter Supabase), and returns call notes when the call ends. No secrets live here: the phone
sends a listen-only LiveKit pass (`phone_issue_listener_token`) and the owner's Helux sign-in per call.
Separate from the Interpreter translator (`src/server/translator`) — never shares its server.

Render: free web service, root `services/helux-call-listener`, branch `helux/call-listener`, `npm install` / `npm start`.
