# v43 — Full conversation training mode

## Manager: Training Content → Edit Scenario

- Above Scenario Settings there is now an Individual / Full mode selector.
- **Individual** is the legacy scenario player and retains all three switches (allow re-recording, show script, require completion). Existing scenarios default to Individual.
- **Full** hides the three switches, disables the client-voice selector panel while in Full mode, and shows the script-locked Jessica audio generator. Switching modes does not erase the switches or edits.
- Generate Jessica customer clips once per scripted customer line, then save the scenario. A changed caption makes the clip stale; regenerate it to restore Jessica voice. Saving preserves the training mode and generated voice metadata in Firestore.

## Agent: Full mode

- The first trainee turn is the opening line. The trainee speaks; microphone voice activity sensing detects when they finish (1.3 seconds of quiet) and advances automatically.
- The next *exact* customer caption is played by the generated Jessica MP3 (if present and current). After playback completes, the trainee's mic is recorded, then the next exact caption plays automatically. This repeats through the final agent reply.
- No generative LLM improvisation, no semantic recognition, and no hidden script changes. Optional transcript reveal and manual Done Speaking are available for accessibility/recovery.
- Existing agent recording/submission and reflection workflow remains unchanged. A full call is a continuous experience in the UI, but recordings are still stored per agent turn so managers can review them.

## Voice setup (required for genuine Jessica audio)

Configure **both** Netlify environment variables and redeploy:
- `ELEVENLABS_API_KEY`: a valid ElevenLabs key with access to speech generation.
- `ELEVENLABS_JESSICA_VOICE_ID`: the ElevenLabs voice ID of the desired Jessica voice. Names alone cannot verify the voice is the identical one offered in GoHighLevel; confirm the exact provider/voice ID or select the closest licensed Jessica voice in your account.

Only authenticated manager accounts may generate client audio through `/api/full-jessica/tts`. The API key and ID are never sent in the browser bundle, and the API never accepts an arbitrary voice ID from a client request. Until generated clips are available, Full mode uses the browser's available English-US voice as a fallback **and does not claim it is Jessica**. There is no live GoHighLevel/ElevenLabs voice service inside the downloaded ZIP without those server credentials.

Voice generation uses `eleven_flash_v2_5`, output MP3, stored in the existing Firebase audio storage. Exact reading is requested by submitting only the caption text, with no LLM response generation.
