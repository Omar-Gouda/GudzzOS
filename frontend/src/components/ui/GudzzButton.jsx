import './GudzzButton.css'

function GudzzButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}) {
  return (
    <div className={`gudzz-button-wrap ${className}`}>
      <button
        type={type}
        className="gudzz-button"
        onClick={onClick}
        disabled={disabled}
      >
        <span>{children}</span>
      </button>

      <div className="gudzz-button-shadow" />
    </div>
  )
}

export default GudzzButton