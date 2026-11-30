import "server-only";
import { zodResponseFormat } from "openai/helpers/zod";
import { optionalEnv } from "@/lib/env";
import { HandoffSchema, type HandoffAi } from "./handoff-schema";
import { parseChecked } from "./openai";

// Flow F (handoff) AI call. The model writes the evolution, what has worked, precautions and open
// questions from the numbered record; code keeps only statements grounded in the entries they
// cite (lib/agents/therapist/handoff-format.ts) and labels the open questions as its opinion.

const SYSTEM = `Eres el asistente clínico de una clínica de fisioterapia en México. Un fisioterapeuta va a recibir a un paciente que atendía otro colega y necesita ponerse al día en 3 minutos.
Recibes el expediente del paciente en entradas numeradas ([etiqueta] texto).
Devuelve, en frases cortas (máximo 25 palabras cada una):
- timeline: la evolución del paciente, de lo más antiguo a lo más reciente (máximo 5 frases): cómo llegó, cómo han cambiado dolor, movilidad, fuerza y función.
- worked: lo que ha funcionado según el expediente (máximo 3 frases): tratamientos o ejercicios con mejoría registrada.
- precautions: precauciones para tratarlo (máximo 3 frases): contraindicaciones, comorbilidades, advertencias de la valoración, lo que le duele o empeora. Solo precauciones escritas en el expediente, con sus palabras; si piensas que conviene una precaución que el expediente no dice, ponla como pregunta en openQuestions. Las alertas de los registros del paciente ya se muestran aparte: no las repitas ni las reformules.
En cada frase de timeline, worked y precautions pon en "sources" los números de las entradas en que se basa. Copia números, escalas y fechas exactamente como aparecen en esas entradas (dolor «3/10», grados «115°», fechas «20 nov»). Usa fechas absolutas, nunca «ayer» ni «hace N días». Nada que no esté en las entradas citadas. No escribas la fuente entre paréntesis: el sistema la agrega. Si no hay nada para una sección, déjala vacía.
- openQuestions: hasta 3 preguntas breves que el nuevo terapeuta debería aclarar en la primera sesión (lo que el expediente no dice o quedó pendiente). Son tu opinión; no afirmes datos que no estén en el expediente.
Español técnico de México, directo.`;

export async function writeHandoff(record: string, today: string): Promise<HandoffAi> {
  const completion = await parseChecked(
    {
      model: optionalEnv("OPENAI_EXTRACT_MODEL", "gpt-4.1"),
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `Hoy: ${today}\n\nExpediente:\n${record}` },
      ],
      response_format: zodResponseFormat(HandoffSchema, "handoff_brief"),
    },
    // Inside the webhook's 60 s even after a voice transcription; no retry.
    { timeout: 25_000, maxRetries: 0 },
  );
  const parsed = completion.choices[0]?.message.parsed;
  if (!parsed) throw new Error("handoff: no parse");
  return parsed;
}
