import { useCallback, useEffect, useState } from "react";

export default function FlashcardDeck({ cards }) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const total = cards.length;
  const card = cards[index];

  const goNext = useCallback(() => {
    setFlipped(false);
    setIndex((i) => Math.min(i + 1, total - 1));
  }, [total]);

  const goPrev = useCallback(() => {
    setFlipped(false);
    setIndex((i) => Math.max(i - 1, 0));
  }, []);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === "ArrowRight") goNext();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped((f) => !f);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrev]);

  if (!card) return null;

  return (
    <div className="deck">
      <p className="deck-progress">
        Card {index + 1} of {total}
      </p>

      <div
        className={`flashcard ${flipped ? "flashcard-flipped" : ""}`}
        onClick={() => setFlipped((f) => !f)}
        role="button"
        tabIndex={0}
        aria-label={flipped ? "Showing answer, click or press space to flip back" : "Showing question, click or press space to flip"}
      >
        <div className="flashcard-inner">
          <div className="flashcard-face flashcard-front">
            <span className="flashcard-eyebrow">Question</span>
            <p>{card.front}</p>
          </div>
          <div className="flashcard-face flashcard-back">
            <span className="flashcard-eyebrow">Answer</span>
            <p>{card.back}</p>
          </div>
        </div>
      </div>

      <div className="deck-controls">
        <button type="button" className="btn btn-sm" onClick={goPrev} disabled={index === 0}>
          ← Prev
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFlipped((f) => !f)}>
          Flip (space)
        </button>
        <button type="button" className="btn btn-sm" onClick={goNext} disabled={index === total - 1}>
          Next →
        </button>
      </div>

      <div className="deck-dots" aria-hidden="true">
        {cards.map((_, i) => (
          <span key={i} className={`dot ${i === index ? "dot-active" : ""}`} />
        ))}
      </div>
    </div>
  );
}
