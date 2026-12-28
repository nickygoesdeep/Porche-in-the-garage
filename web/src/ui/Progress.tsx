/** How far along something is, in words and as a bar. */
export const Progress = ({ step, of }: { step: number; of: number }) => (
  <div className="progress-top">
    <p className="hint">
      Step {step} of {of}
    </p>
    <div className="progress" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={i < step ? 'done' : undefined} />
      ))}
    </div>
  </div>
)
