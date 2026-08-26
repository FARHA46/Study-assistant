import { useEffect, useMemo, useState } from "react";

function OptionKey({ n }) {
  return <span className="option-key">{n}</span>;
}

/** One pass through a set of questions. Reports back which ones were missed. */
function QuizRound({ questions, roundLabel, onFinish }) {
  const [qIndex, setQIndex] = useState(0);
  const [selected, setSelected] = useState(null);
  const [checked, setChecked] = useState(false);
  const [missed, setMissed] = useState([]);

  const question = questions[qIndex];
  const isLast = qIndex === questions.length - 1;

  function selectOption(i) {
    if (checked) return;
    setSelected(i);
  }

  function check() {
    if (selected == null) return;
    setChecked(true);
    if (selected !== question.correctIndex) {
      setMissed((m) => [...m, question]);
    }
  }

  function next() {
    if (isLast) {
      const finalMissed =
        selected != null && !checked
          ? missed // shouldn't happen, guarded by button disabled state
          : missed;
      onFinish(finalMissed);
      return;
    }
    setQIndex((i) => i + 1);
    setSelected(null);
    setChecked(false);
  }

  useEffect(() => {
    function onKeyDown(e) {
      const n = Number(e.key);
      if (!checked && n >= 1 && n <= question.options.length) {
        selectOption(n - 1);
      } else if (e.key === "Enter") {
        checked ? next() : check();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, selected, qIndex]);

  const isCorrect = checked && selected === question.correctIndex;

  return (
    <div className="quiz-round">
      <p className="deck-progress">
        {roundLabel} — Question {qIndex + 1} of {questions.length}
      </p>

      <div className="quiz-question">
        <p className="quiz-question-text">{question.question}</p>

        <div className="quiz-options">
          {question.options.map((opt, i) => {
            let cls = "quiz-option";
            if (checked && i === question.correctIndex) cls += " quiz-option-correct";
            else if (checked && i === selected) cls += " quiz-option-incorrect";
            else if (!checked && i === selected) cls += " quiz-option-selected";

            return (
              <button
                type="button"
                key={i}
                className={cls}
                onClick={() => selectOption(i)}
                disabled={checked}
              >
                <OptionKey n={i + 1} />
                <span>{opt}</span>
              </button>
            );
          })}
        </div>

        {checked && (
          <div className={`quiz-feedback ${isCorrect ? "feedback-correct" : "feedback-incorrect"}`}>
            <strong>{isCorrect ? "Correct." : "Not quite."}</strong> {question.explanation}
          </div>
        )}

        <div className="quiz-actions">
          {!checked ? (
            <button type="button" className="btn btn-primary" onClick={check} disabled={selected == null}>
              Check answer
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={next}>
              {isLast ? "Finish" : "Next question →"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Quiz({ questions }) {
  // round 0 = the original full quiz, using original array reference
  const [rounds, setRounds] = useState(() => [{ label: "Full quiz", questions }]);
  const [roundIndex, setRoundIndex] = useState(0);
  const [finished, setFinished] = useState(null); // { missed, total } for the current round

  const currentRound = rounds[roundIndex];

  const summary = useMemo(() => {
    if (!finished) return null;
    const correctCount = finished.total - finished.missed.length;
    return { correctCount, total: finished.total, missed: finished.missed };
  }, [finished]);

  function handleFinish(missed) {
    setFinished({ missed, total: currentRound.questions.length });
  }

  function retestWrong() {
    const nextRound = { label: "Retest", questions: finished.missed };
    setRounds((r) => [...r.slice(0, roundIndex + 1), nextRound]);
    setRoundIndex((i) => i + 1);
    setFinished(null);
  }

  function restartAll() {
    setRounds([{ label: "Full quiz", questions }]);
    setRoundIndex(0);
    setFinished(null);
  }

  if (!currentRound.questions.length) {
    return <p className="muted">No quiz questions in this study set.</p>;
  }

  if (finished) {
    const allCorrect = summary.missed.length === 0;
    return (
      <div className="quiz-summary">
        <h3>{allCorrect ? "Nice — all correct." : "Round complete"}</h3>
        <p className="quiz-score">
          {summary.correctCount} / {summary.total} correct
        </p>

        {!allCorrect && (
          <>
            <p className="muted">You missed {summary.missed.length} question(s):</p>
            <ul className="missed-list">
              {summary.missed.map((q, i) => (
                <li key={i}>{q.question}</li>
              ))}
            </ul>
            <button type="button" className="btn btn-primary" onClick={retestWrong}>
              Retest {summary.missed.length} wrong answer{summary.missed.length > 1 ? "s" : ""}
            </button>
          </>
        )}

        <button type="button" className="btn btn-ghost" onClick={restartAll}>
          Restart full quiz
        </button>
      </div>
    );
  }

  return (
    <QuizRound
      key={roundIndex}
      questions={currentRound.questions}
      roundLabel={currentRound.label}
      onFinish={handleFinish}
    />
  );
}
