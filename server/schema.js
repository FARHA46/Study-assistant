import { z } from "zod";

// The model is FORCED to call this tool (see index.js), which gets us JSON
// almost all the time. But "almost all the time" isn't good enough, so we
// still validate everything that comes back with zod. A tool call with the
// right shape but wrong types (e.g. correctIndex as a string) will fail this
// and trigger the repair loop in index.js.

const FlashcardBlock = z.object({
  type: z.literal("flashcard"),
  front: z.string().min(1),
  back: z.string().min(1),
});

const QuizQuestionBlock = z.object({
  type: z.literal("quiz_question"),
  question: z.string().min(1),
  options: z.array(z.string().min(1)).min(2).max(6),
  correctIndex: z.number().int(),
  explanation: z.string().min(1),
});

const ChecklistBlock = z.object({
  type: z.literal("checklist"),
  title: z.string().min(1),
  items: z.array(z.string().min(1)).min(1).max(15),
});

// discriminatedUnion requires plain ZodObjects as members (it reads the
// literal discriminator off each one), so the correctIndex-in-range check
// can't live on QuizQuestionBlock itself — it's applied below, after the
// union is built, where .refine() is just chaining onto a normal ZodType.
const Block = z
  .discriminatedUnion("type", [FlashcardBlock, QuizQuestionBlock, ChecklistBlock])
  .refine(
    (block) =>
      block.type !== "quiz_question" ||
      (block.correctIndex >= 0 && block.correctIndex < block.options.length),
    { message: "correctIndex must point at a real option" }
  );

export const StudySetSchema = z.object({
  title: z.string().min(1).max(120),
  blocks: z.array(Block).min(1).max(60),
});

// JSON Schema handed to the model as a tool input_schema. Kept in sync with
// the zod schema above by hand (small enough that drift is easy to catch in
// review; a codegen step would be overkill here).
export const studySetToolSchema = {
  name: "generate_study_set",
  description:
    "Return a structured study set built from the user's notes or topic. " +
    "Always include a mix of flashcards and quiz questions unless the user " +
    "explicitly asks for only one kind. Checklists are optional and best " +
    "used for procedures, steps, or 'things to remember' style content.",
  input_schema: {
    type: "object",
    properties: {
      title: {
        type: "string",
        description: "Short title for the study set (e.g. 'Cell Biology Basics').",
      },
      blocks: {
        type: "array",
        description: "Ordered list of study blocks.",
        items: {
          type: "object",
          properties: {
            type: {
              type: "string",
              enum: ["flashcard", "quiz_question", "checklist"],
            },
            front: { type: "string", description: "Flashcard front (question/term)." },
            back: { type: "string", description: "Flashcard back (answer/definition)." },
            question: { type: "string", description: "Quiz question text." },
            options: {
              type: "array",
              items: { type: "string" },
              description: "2-6 answer options for a quiz question.",
            },
            correctIndex: {
              type: "integer",
              description: "Zero-based index into options of the correct answer.",
            },
            explanation: {
              type: "string",
              description: "One or two sentences explaining the correct answer.",
            },
            title: { type: "string", description: "Checklist title." },
            items: {
              type: "array",
              items: { type: "string" },
              description: "Checklist items.",
            },
          },
          required: ["type"],
        },
      },
    },
    required: ["title", "blocks"],
  },
};
