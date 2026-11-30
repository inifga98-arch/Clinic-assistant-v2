import "server-only";
import { zodResponseFormat } from "openai/helpers/zod";
import { optionalEnv } from "@/lib/env";
import { FrontDoorSchema, type FrontDoor } from "./front-door-schema";
import { parseChecked } from "./openai";

// Voice front door: one quick call to tell what an unprompted message is for. Code does the rest.

const SYSTEM = `Eres el asistente de WhatsApp de un fisioterapeuta en México. Te escribe o te manda una nota de voz sin elegir nada del menú. Decide para qué es:
- session_note: cuenta una sesión que acaba de dar o una nota clínica (lo que refiere el paciente, lo que midió, el tratamiento, el plan). Ej.: «acabo de ver a Laura, dolor 3 de 10, flexión 120…».
- new_patient: quiere registrar a un paciente nuevo (nombre y teléfono). Ej.: «nuevo paciente, Juan Pérez, 55 1234 5678».
- evaluation: dicta la valoración inicial / historia clínica de un paciente.
- prep: quiere preparar la sesión de un paciente o un resumen antes de verlo. Ej.: «prepárame a Laura».
- question: pregunta algo sobre el expediente de un paciente. Ej.: «¿cómo va Laura con la sentadilla?».
- handoff: va a recibir o atender a un paciente de otro terapeuta (traspaso).
- baja: quiere dar de baja o dar de alta a un paciente (terminar su tratamiento).
- unclear: un saludo, algo que no es de un paciente o no está claro.
patient_name: el nombre del paciente tal como lo dijo (nombre y apellidos si los dijo), o null si no nombra a ninguno.
has_clinical_content: true si el mensaje trae contenido clínico (lo que refiere, lo medido, el tratamiento, el plan); false si solo pide empezar algo («quiero hacer una nota de Laura»).`;

export async function classifyMessage(text: string): Promise<FrontDoor> {
  const completion = await parseChecked(
    {
      model: optionalEnv("OPENAI_EXTRACT_MODEL", "gpt-4.1"),
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: text },
      ],
      response_format: zodResponseFormat(FrontDoorSchema, "front_door"),
    },
    // Leaves room for the SOAP extraction in the same 60 s webhook; no retry.
    { timeout: 8_000, maxRetries: 0 },
  );
  const parsed = completion.choices[0]?.message.parsed;
  if (!parsed) throw new Error("front door: no parse");
  return parsed;
}
