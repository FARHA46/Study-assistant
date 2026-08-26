import { useMemo, useState } from "react";
import FlashcardDeck from "./FlashcardDeck.jsx";
import Quiz from "./Quiz.jsx";
import Checklist from "./Checklist.jsx";

// The model returns a flat `blocks` array mixing types. We group them so the
// UI can render one coherent flashcard deck, one coherent (retestable) quiz,
// and N standalone checklists, regardless of the order the model emitted them in.
function groupBlocks(blocks) {
  const flashcards = [];
  const quizQuestions = [];
  const checklists = [];

  for (const block of blocks) {
    if (block.type === "flashcard") flashcards.push(block);
    else if (block.type === "quiz_question") quizQuestions.push(block);
    else if (block.type === "checklist") checklists.push(block);
    // Unknown block types are silently dropped rather than crashing the
    // render — zod already rejected genuinely malformed blocks server-side,
    // but this is a second line of defense.
  }

  return { flashcards, quizQuestions, checklists };
}

export default function StudySetViewer({ studySet }) {
  const { flashcards, quizQuestions, checklists } = useMemo(
    () => groupBlocks(studySet.blocks || []),
    [studySet]
  );

  const tabs = [
    flashcards.length > 0 && "cards",
    quizQuestions.length > 0 && "quiz",
    checklists.length > 0 && "checklists",
  ].filter(Boolean);

  const [activeTab, setActiveTab] = useState(tabs[0] || null);

  if (tabs.length === 0) {
    return (
      <div className="empty-state">
        <p>The study set came back empty.</p>
        <p className="muted">Try adding more detail to your notes and generating again.</p>
      </div>
    );
  }

  return (
    <section className="study-set" aria-label={studySet.title}>
      <h2 className="study-set-title">{studySet.title}</h2>

      {tabs.length > 1 && (
        <div className="tabs" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab}
              role="tab"
              aria-selected={activeTab === tab}
              className={`tab ${activeTab === tab ? "tab-active" : ""}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === "cards" && `Flashcards (${flashcards.length})`}
              {tab === "quiz" && `Quiz (${quizQuestions.length})`}
              {tab === "checklists" && `Checklists (${checklists.length})`}
            </button>
          ))}
        </div>
      )}

      <div className="tab-panel">
        {activeTab === "cards" && <FlashcardDeck cards={flashcards} />}
        {activeTab === "quiz" && <Quiz questions={quizQuestions} />}
        {activeTab === "checklists" && (
          <div className="checklist-stack">
            {checklists.map((c, i) => (
              <Checklist key={i} title={c.title} items={c.items} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
