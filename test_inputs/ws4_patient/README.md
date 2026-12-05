# Patient agent test inputs

Synthetic voice notes for the patient agent (Flows C and D). Generated with OpenAI
text-to-speech; no real patient's voice.

| File | What it says | Expected |
| --- | --- | --- |
| `audio/corri_casi_al_final.mp3` | "Hoy salí a correr como veinticinco minutos. Ya casi al final me empezó a doler la rodilla derecha, como un cuatro." | "🎙️ Esto entendí" with Correr, 25 min, 4/10, rodilla derecha and **no** "Empezó: minuto …" (no minute was said; the agent asks for it). Then ✅ Guardar / ✏️ Corregir. |

    npm run simulate -- --as "laura mendez" --audio test_inputs/ws4_patient/audio/corri_casi_al_final.mp3
