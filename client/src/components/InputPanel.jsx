const EXAMPLE =
  "The mitochondria is the organelle responsible for producing ATP through cellular respiration. " +
  "It has a double membrane: the outer membrane is smooth, while the inner membrane is folded into " +
  "cristae to increase surface area. The matrix inside contains enzymes for the Krebs cycle. " +
  "Mitochondria have their own DNA and ribosomes, supporting the endosymbiotic theory that they " +
  "originated from free-living bacteria engulfed by an early eukaryotic cell.";

export default function InputPanel({ value, onChange, onSubmit, disabled }) {
  function handleKeyDown(e) {
    // Cmd/Ctrl+Enter submits without leaving the textarea
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      onSubmit();
    }
  }

  return (
    <section className="input-panel" aria-label="Study material input">
      <label htmlFor="notes-input" className="input-label">
        Paste your notes, or just type a topic
      </label>
      <textarea
        id="notes-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="e.g. paste your biology notes, or just type “the French Revolution”"
        rows={6}
        maxLength={8000}
        disabled={disabled}
      />
      <div className="input-footer">
        <button
          type="button"
          className="btn btn-link"
          onClick={() => onChange(EXAMPLE)}
          disabled={disabled}
        >
          Use an example
        </button>
        <div className="input-footer-right">
          <span className="char-count">{value.length}/8000</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onSubmit}
            disabled={disabled || !value.trim()}
          >
            {disabled ? "Generating…" : "Generate study set"}
          </button>
        </div>
      </div>
    </section>
  );
}
